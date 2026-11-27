import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import {
  authorizeUrl,
  decide,
  initializeMessage,
  linkAccount,
  mcpPost,
  newPkce,
  tokenRequest,
} from "./flow-client.js";
import { READ_SCOPE } from "./config.js";
import { DEMO_USER_ID } from "./account-service/index.js";
import { buildApp } from "./app.js";
import { REDIRECT_URI, startTestServer, type TestServer } from "./testing.js";

let s: TestServer;
before(async () => {
  s = await startTestServer();
});
after(async () => {
  await s.close();
});

const PRM = "/.well-known/oauth-protected-resource";

/** Runs authorize -> code, returning what a token request needs. */
async function getCode(extra: { scope?: string } = {}) {
  const { verifier, challenge } = newPkce();
  const redirect = await decide(authorizeUrl({ ...s.flow, ...extra }, challenge, "st"), "approve");
  return { code: redirect.searchParams.get("code")!, verifier, redirect };
}
const exchange = (fields: Record<string, string>) =>
  tokenRequest(s.flow, { grant_type: "authorization_code", redirect_uri: REDIRECT_URI, ...fields });

describe("discovery and 401 enforcement", () => {
  test("unauthenticated POST /mcp is 401 with resource_metadata challenge", async () => {
    const res = await mcpPost(s.baseUrl, undefined, initializeMessage);
    assert.equal(res.status, 401);
    const challenge = res.headers.get("www-authenticate") ?? "";
    assert.match(challenge, /^Bearer /);
    assert.ok(challenge.includes(`resource_metadata="${s.baseUrl}${PRM}"`), challenge);
  });

  test("the advertised metadata URL resolves, without auth, to the right document", async () => {
    const res = await fetch(`${s.baseUrl}${PRM}`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      resource: `${s.baseUrl}/mcp`,
      authorization_servers: [s.baseUrl],
      scopes_supported: [READ_SCOPE],
      resource_name: "Muse demo connector",
    });
  });

  test("path-aware metadata variant serves the same document", async () => {
    const [bare, aware] = await Promise.all([fetch(`${s.baseUrl}${PRM}`), fetch(`${s.baseUrl}${PRM}/mcp`)]);
    assert.equal(aware.status, 200);
    assert.deepEqual(await aware.json(), await bare.json());
  });

  test("health probes can use an internal Host while connector routes require the public Host", async () => {
    const { app } = buildApp({
      baseUrl: "https://connector.example",
      clients: [],
      now: Date.now,
      codeTtlSeconds: 120,
      tokenTtlSeconds: 3600,
    });
    try {
      const headers = { host: "internal-probe:3000" };
      const health = await app.inject({ url: "/healthz", headers });
      assert.equal(health.statusCode, 200);
      assert.deepEqual(health.json(), { ok: true });
      assert.equal((await app.inject({ url: PRM, headers })).statusCode, 403);
      assert.equal((await app.inject({ method: "POST", url: "/mcp", headers, payload: {} })).statusCode, 403);

      const publicHeaders = { host: "connector.example" };
      const metadata = await app.inject({ url: PRM, headers: publicHeaders });
      assert.equal(metadata.statusCode, 200);
      assert.equal(metadata.json().resource, "https://connector.example/mcp");
      const unauthenticated = await app.inject({ method: "POST", url: "/mcp", headers: publicHeaders, payload: {} });
      assert.equal(unauthenticated.statusCode, 401);
      assert.match(String(unauthenticated.headers["www-authenticate"]), /resource_metadata="https:\/\/connector\.example\//);
    } finally {
      await app.close();
    }
  });

  test("authorization server metadata: S256 only, authorization_code only, read scope only", async () => {
    const res = await fetch(`${s.baseUrl}/.well-known/oauth-authorization-server`);
    assert.equal(res.status, 200);
    const m = (await res.json()) as Record<string, unknown>;
    assert.equal(m["issuer"], s.baseUrl);
    assert.equal(m["authorization_endpoint"], `${s.baseUrl}/authorize`);
    assert.equal(m["token_endpoint"], `${s.baseUrl}/token`);
    assert.deepEqual(m["code_challenge_methods_supported"], ["S256"]);
    assert.deepEqual(m["grant_types_supported"], ["authorization_code"]);
    assert.deepEqual(m["scopes_supported"], [READ_SCOPE]);
  });

  test("regression: discovery stays public and unknown well-known paths 404", async () => {
    assert.equal((await fetch(`${s.baseUrl}/.well-known/nope`)).status, 404);
  });

  test("unknown token is 401 invalid_token", async () => {
    const res = await mcpPost(s.baseUrl, "not-a-real-token", initializeMessage);
    assert.equal(res.status, 401);
    assert.match(res.headers.get("www-authenticate") ?? "", /invalid_token/);
  });

  test("DNS rebinding: a foreign Host header is refused", async () => {
    // fetch() forbids overriding Host, so use node:http.
    const status = await new Promise<number>((resolve, reject) => {
      const req = request(`${s.baseUrl}${PRM}`, { headers: { host: "evil.example" } }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      req.on("error", reject).end();
    });
    assert.equal(status, 403);
  });
});

describe("authorization endpoint", () => {
  const { challenge } = newPkce();
  const base = () => new URL(authorizeUrl(s.flow, challenge, "st"));
  const get = (url: URL) => fetch(url, { redirect: "manual" });

  test("unregistered redirect_uri is a 400 page, never a redirect", async () => {
    const url = base();
    url.searchParams.set("redirect_uri", "http://evil.example/cb");
    const res = await get(url);
    assert.equal(res.status, 400);
    assert.equal(res.headers.get("location"), null);
  });

  test("redirect_uri must match exactly, not by prefix", async () => {
    const url = base();
    url.searchParams.set("redirect_uri", `${REDIRECT_URI}/extra`);
    assert.equal((await get(url)).status, 400);
  });

  test("unknown client is a 400 page", async () => {
    const url = base();
    url.searchParams.set("client_id", "nobody");
    assert.equal((await get(url)).status, 400);
  });

  test("missing code_challenge redirects with invalid_request and state", async () => {
    const url = base();
    url.searchParams.delete("code_challenge");
    const res = await get(url);
    assert.equal(res.status, 302);
    const loc = new URL(res.headers.get("location")!);
    assert.equal(loc.searchParams.get("error"), "invalid_request");
    assert.equal(loc.searchParams.get("state"), "st");
  });

  test("code_challenge_method=plain is rejected", async () => {
    const url = base();
    url.searchParams.set("code_challenge_method", "plain");
    const loc = new URL((await get(url)).headers.get("location")!);
    assert.equal(loc.searchParams.get("error"), "invalid_request");
  });

  test("any scope other than read:account is invalid_scope", async () => {
    for (const scope of ["write:account", `${READ_SCOPE} write:account`, "read"]) {
      const url = base();
      url.searchParams.set("scope", scope);
      const loc = new URL((await get(url)).headers.get("location")!);
      assert.equal(loc.searchParams.get("error"), "invalid_scope", scope);
    }
  });

  test("resource other than this server's /mcp is invalid_target", async () => {
    const url = base();
    url.searchParams.set("resource", "https://other.example/mcp");
    const loc = new URL((await get(url)).headers.get("location")!);
    assert.equal(loc.searchParams.get("error"), "invalid_target");
  });

  test("deny redirects with access_denied and state, issuing no code", async () => {
    const redirect = await decide(authorizeUrl(s.flow, challenge, "st"), "deny");
    assert.equal(redirect.searchParams.get("error"), "access_denied");
    assert.equal(redirect.searchParams.get("state"), "st");
    assert.equal(redirect.searchParams.get("code"), null);
  });

  test("approval redirect carries code, state and iss", async () => {
    const redirect = await decide(authorizeUrl(s.flow, challenge, "st"), "approve");
    assert.ok(redirect.searchParams.get("code"));
    assert.equal(redirect.searchParams.get("state"), "st");
    assert.equal(redirect.searchParams.get("iss"), s.baseUrl);
  });

  async function consent() {
    const response = await get(base());
    const html = await response.text();
    const txn = /name="txn" value="([^"]+)"/.exec(html)?.[1];
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(txn && cookie);
    return { txn, cookie, html, response };
  }

  const post = (fields: Record<string, string>, cookie?: string, origin = s.baseUrl) =>
    fetch(`${s.baseUrl}/authorize`, {
      method: "POST",
      redirect: "manual",
      headers: { "content-type": "application/x-www-form-urlencoded", origin, ...(cookie ? { cookie } : {}) },
      body: new URLSearchParams(fields),
    });

  test("the consent page names its client and scope and has accessible native actions", async () => {
    const { html, response } = await consent();
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") ?? "", /^text\/html/);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("referrer-policy"), "strict-origin");
    const csp = response.headers.get("content-security-policy") ?? "";
    assert.match(csp, /frame-ancestors 'none'/);
    assert.ok(csp.includes(`form-action 'self' ${new URL(REDIRECT_URI).origin}`));
    assert.match(response.headers.get("set-cookie") ?? "", /Max-Age=600; HttpOnly; SameSite=Strict/);
    assert.match(html, /<dt>Requesting client<\/dt><dd>test-client<\/dd>/);
    assert.match(html, /Read Only <code>\(read:account\)<\/code>/);
    assert.match(html, /<form method="post" action="\/authorize">/);
    assert.match(html, /<button[^>]*value="approve"[^>]*>Continue as Demo User - Read Only<\/button>/);
    assert.match(html, /<button[^>]*value="deny">Deny<\/button>/);
    assert.doesNotMatch(html, /<script\b|<input[^>]*name="state"/i);
  });

  test("approval and denial require the matching browser cookie and reject injected OAuth fields", async () => {
    const first = await consent();
    const second = await consent();
    for (const decision of ["approve", "deny"]) {
      const fields = { txn: first.txn, decision };
      assert.equal((await post(fields)).status, 400);
      assert.equal((await post(fields, second.cookie)).status, 400);
      assert.equal((await post(fields, first.cookie, "http://127.0.0.1:1")).status, 400);
      assert.equal((await post({ ...fields, txn: "forged" }, first.cookie)).status, 400);
      for (const [key, value] of [["state", "forged"], ["scope", "write:account"], ["redirect_uri", "https://other.example"]] as const) {
        const res = await post({ ...fields, [key]: value }, first.cookie);
        assert.equal(res.status, 400);
        assert.equal(res.headers.get("location"), null);
      }
    }

    const approve = () => post({ txn: first.txn, decision: "approve" }, first.cookie);
    const race = await Promise.all([approve(), approve()]);
    assert.deepEqual(race.map(({ status }) => status).sort(), [302, 400]);
    const success = race.find(({ status }) => status === 302)!;
    assert.match(success.headers.get("set-cookie") ?? "", /Max-Age=0/);
    const location = new URL(success.headers.get("location")!);
    assert.equal(location.origin + location.pathname, REDIRECT_URI);
    assert.equal(location.searchParams.get("state"), "st");
    assert.equal((await post({ txn: second.txn, decision: "deny" }, second.cookie)).status, 302);
  });

  test("an expired consent form shows recovery instructions and issues no redirect", async () => {
    const { txn, cookie } = await consent();
    s.clock.now += 600_000;
    try {
      const res = await post({ txn, decision: "approve" }, cookie);
      assert.equal(res.status, 400);
      assert.equal(res.headers.get("location"), null);
      assert.match(await res.text(), /Start again from the requesting app/);
    } finally {
      s.clock.now -= 600_000;
    }
  });

  test("HTTPS consent escapes the registered client ID and uses a host-bound secure cookie", async () => {
    const baseUrl = "https://demo.example";
    const clientId = 'reviewer <script>alert("x")</script>';
    const { app } = buildApp({
      baseUrl,
      clients: [{ clientId, clientSecret: s.flow.clientSecret, redirectUris: [REDIRECT_URI] }],
      now: Date.now,
      codeTtlSeconds: 120,
      tokenTtlSeconds: 3600,
    });
    try {
      const url = new URL(authorizeUrl({ ...s.flow, baseUrl, clientId }, challenge, "st"));
      const res = await app.inject({ url: url.pathname + url.search, headers: { host: url.host } });
      assert.equal(res.statusCode, 200);
      assert.match(String(res.headers["set-cookie"]), /^__Host-demo-consent-.*; Path=\/; .*; Secure$/);
      assert.match(res.body, /reviewer &#60;script&#62;/);
      assert.doesNotMatch(res.body, /<script\b/i);
    } finally {
      await app.close();
    }
  });

  test("duplicate OAuth parameters are rejected without rendering a consent form", async () => {
    const url = base();
    url.searchParams.set("scope", READ_SCOPE);
    url.searchParams.append("scope", "write:account");
    const res = await get(url);
    assert.equal(res.status, 400);
    assert.doesNotMatch(await res.text(), /<form/);
  });
});

describe("token endpoint", () => {
  test("issued token carries read:account only and responses are not cacheable", async () => {
    const { code, verifier } = await getCode();
    const res = await exchange({ code, code_verifier: verifier });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body["token_type"], "Bearer");
    assert.equal(body["scope"], READ_SCOPE);
    assert.equal(body["expires_in"], 3600);
  });

  test("wrong code_verifier is invalid_grant", async () => {
    const { code } = await getCode();
    const res = await exchange({ code, code_verifier: newPkce().verifier });
    assert.equal(res.status, 400);
    assert.equal(((await res.json()) as { error: string }).error, "invalid_grant");
  });

  test("a failed PKCE attempt burns the code", async () => {
    const { code, verifier } = await getCode();
    await exchange({ code, code_verifier: newPkce().verifier });
    assert.equal((await exchange({ code, code_verifier: verifier })).status, 400);
  });

  test("missing code_verifier is rejected", async () => {
    const { code } = await getCode();
    assert.equal((await exchange({ code })).status, 400);
  });

  test("code reuse is rejected and revokes the token it already produced", async () => {
    const { code, verifier } = await getCode();
    const first = (await (await exchange({ code, code_verifier: verifier })).json()) as { access_token: string };
    assert.equal((await mcpPost(s.baseUrl, first.access_token, initializeMessage)).status, 200);
    assert.equal((await exchange({ code, code_verifier: verifier })).status, 400);
    assert.equal((await mcpPost(s.baseUrl, first.access_token, initializeMessage)).status, 401);
  });

  test("expired code is invalid_grant", async () => {
    const { code, verifier } = await getCode();
    s.clock.now += 121_000;
    try {
      assert.equal((await exchange({ code, code_verifier: verifier })).status, 400);
    } finally {
      s.clock.now -= 121_000;
    }
  });

  test("redirect_uri must match the one used at /authorize", async () => {
    const { code, verifier } = await getCode();
    const res = await exchange({ code, code_verifier: verifier, redirect_uri: "http://127.0.0.1:9999/other" });
    assert.equal(res.status, 400);
  });

  test("wrong client secret is 401 invalid_client", async () => {
    const { code, verifier } = await getCode();
    const res = await tokenRequest(s.flow, {
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      redirect_uri: REDIRECT_URI,
      client_secret: "wrong",
    });
    assert.equal(res.status, 401);
  });

  test("client_secret_basic works", async () => {
    const { code, verifier } = await getCode();
    const res = await fetch(`${s.baseUrl}/token`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        authorization: `Basic ${Buffer.from(`${s.flow.clientId}:${s.flow.clientSecret}`).toString("base64")}`,
      },
      body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: REDIRECT_URI }),
    });
    assert.equal(res.status, 200);
  });

  test("other grant types are unsupported", async () => {
    const res = await tokenRequest(s.flow, { grant_type: "client_credentials" });
    assert.equal(res.status, 400);
    assert.equal(((await res.json()) as { error: string }).error, "unsupported_grant_type");
  });

  test("duplicate parameters are rejected", async () => {
    const res = await fetch(`${s.baseUrl}/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "grant_type=authorization_code&grant_type=authorization_code",
    });
    assert.equal(res.status, 400);
  });
});

describe("authenticated MCP lifecycle", () => {
  test("initialize -> tools/list -> tools/call get_account_report succeeds with a linked token", async () => {
    const { access_token } = await linkAccount(s.flow);
    const init = await mcpPost(s.baseUrl, access_token, initializeMessage);
    assert.equal(init.status, 200);
    assert.equal(init.body.result.serverInfo.name, "musekit-demo");

    const list = await mcpPost(s.baseUrl, access_token, { jsonrpc: "2.0", id: 2, method: "tools/list" });
    assert.equal(list.status, 200);
    const tools = list.body.result.tools as Array<{ name: string; annotations?: { readOnlyHint?: boolean } }>;
    assert.deepEqual(tools.map((t) => t.name), ["get_account_report"]);
    assert.equal(tools[0]!.annotations?.readOnlyHint, true);
    assert.deepEqual(list.body.result.tools[0].outputSchema.required, [
      "accountId", "owner", "status", "needsAttention", "recentActivity", "invoices",
    ]);

    const call = await mcpPost(s.baseUrl, access_token, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "get_account_report", arguments: {} },
    });
    assert.equal(call.status, 200);
    assert.equal(call.body.result.isError, undefined);
    assert.match(call.body.result.content[0].text, /Demo User's account is active/);
    const report = call.body.result.structuredContent;
    assert.equal(report.accountId, "demo-001");
    assert.equal(report.status, "active");
    assert.deepEqual(report.needsAttention.map((item: { invoiceId: string }) => item.invoiceId), ["INV-1042"]);
    assert.equal(report.recentActivity[0].id, "ACT-3");
    assert.equal(report.invoices[0].amountMinor, 4800);
  });

  test("a token for a different audience is 401", async () => {
    s.store.putToken("wrong-aud", {
      userId: DEMO_USER_ID,
      clientId: "test-client",
      scopes: [READ_SCOPE],
      resource: "https://other.example/mcp",
      expiresAt: s.clock.now + 60_000,
    });
    assert.equal((await mcpPost(s.baseUrl, "wrong-aud", initializeMessage)).status, 401);
  });

  test("an expired token is 401", async () => {
    const { access_token } = await linkAccount(s.flow);
    s.clock.now += 3601_000;
    try {
      assert.equal((await mcpPost(s.baseUrl, access_token, initializeMessage)).status, 401);
    } finally {
      s.clock.now -= 3601_000;
    }
  });

  test("a valid token without the read scope is 403 insufficient_scope", async () => {
    s.store.putToken("no-scope", {
      userId: DEMO_USER_ID,
      clientId: "test-client",
      scopes: [],
      resource: `${s.baseUrl}/mcp`,
      expiresAt: s.clock.now + 60_000,
    });
    const res = await mcpPost(s.baseUrl, "no-scope", initializeMessage);
    assert.equal(res.status, 403);
    assert.match(res.headers.get("www-authenticate") ?? "", /insufficient_scope/);
  });

  test("GET and DELETE /mcp are 405 when authenticated and 401 when not", async () => {
    const { access_token } = await linkAccount(s.flow);
    for (const method of ["GET", "DELETE"]) {
      const authed = await fetch(`${s.baseUrl}/mcp`, { method, headers: { authorization: `Bearer ${access_token}` } });
      assert.equal(authed.status, 405, method);
      assert.equal(authed.headers.get("allow"), "POST");
      assert.equal((await fetch(`${s.baseUrl}/mcp`, { method })).status, 401, method);
    }
  });

  test("the server holds no tool that mutates state: every listed tool is read-only", async () => {
    const { access_token } = await linkAccount(s.flow);
    const list = await mcpPost(s.baseUrl, access_token, { jsonrpc: "2.0", id: 2, method: "tools/list" });
    for (const tool of list.body.result.tools as Array<{ annotations?: { readOnlyHint?: boolean } }>) {
      assert.equal(tool.annotations?.readOnlyHint, true);
    }
  });
});

describe("account report identity and repeatability", () => {
  test("a scoped token for an unknown user receives a tool error without account data", async () => {
    s.store.putToken("unknown-user", {
      userId: "unknown",
      clientId: "test-client",
      scopes: [READ_SCOPE],
      resource: `${s.baseUrl}/mcp`,
      expiresAt: s.clock.now + 60_000,
    });
    const res = await mcpPost(s.baseUrl, "unknown-user", {
      jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "get_account_report", arguments: {} },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.result.isError, true);
    assert.equal(res.body.result.structuredContent, undefined);
  });

  test("calling the tool twice returns identical results (no hidden state)", async () => {
    const { access_token } = await linkAccount(s.flow);
    const call = () =>
      mcpPost(s.baseUrl, access_token, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "get_account_report", arguments: {} } });
    assert.deepEqual((await call()).body.result, (await call()).body.result);
  });
});

describe("public pages and assets", () => {
  for (const [path, heading] of [
    ["/", "A complete demo account report"],
    ["/privacy", "Privacy Policy"],
    ["/terms", "Terms of Service"],
    ["/support", "Support"],
  ]) {
    test(`${path} is public and serves the intended page and navigation`, async () => {
      const res = await fetch(`${s.baseUrl}${path}`);
      assert.equal(res.status, 200);
      assert.match(res.headers.get("content-type") ?? "", /^text\/html/);
      const html = await res.text();
      assert.ok(html.includes(`<h1>${heading}</h1>`));
      for (const link of ["/privacy", "/terms", "/support", "/styles.css", "/icon.svg"]) {
        assert.ok(html.includes(`href="${link}"`), link);
      }
      assert.doesNotMatch(html, /<script\b/i);
    });
  }

  test("icon and stylesheet are public and have the correct type", async () => {
    const icon = await fetch(`${s.baseUrl}/icon.svg`);
    assert.equal(icon.status, 200);
    assert.match(icon.headers.get("content-type") ?? "", /^image\/svg\+xml/);
    const svg = await icon.text();
    assert.match(svg, /<svg[^>]*width="512" height="512" viewBox="0 0 512 512"/);
    assert.ok(Buffer.byteLength(svg) <= 256 * 1024);

    const css = await fetch(`${s.baseUrl}/styles.css`);
    assert.equal(css.status, 200);
    assert.match(css.headers.get("content-type") ?? "", /^text\/css/);
    assert.match(await css.text(), /:focus-visible/);
  });
});
