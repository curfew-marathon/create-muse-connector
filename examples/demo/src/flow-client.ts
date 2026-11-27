import { createHash, randomBytes } from "node:crypto";

export interface FlowOptions {
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  scope?: string;
}

export interface Tokens {
  access_token: string;
  token_type: string;
  expires_in: number;
  scope: string;
}

export function newPkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

export function authorizeUrl(o: FlowOptions, challenge: string, state: string): string {
  const url = new URL("/authorize", o.baseUrl);
  const params = {
    response_type: "code",
    client_id: o.clientId,
    redirect_uri: o.redirectUri,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
    resource: `${o.baseUrl}/mcp`,
    ...(o.scope ? { scope: o.scope } : {}),
  };
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return url.toString();
}

/** Plays the user: loads the consent page, presses a button, returns the redirect Location. */
export async function decide(url: string, decision: "approve" | "deny"): Promise<URL> {
  const page = await fetch(url, { redirect: "manual" });
  const html = await page.text();
  const txn = /name="txn" value="([^"]+)"/.exec(html)?.[1];
  const cookie = page.headers.get("set-cookie")?.split(";")[0];
  if (page.status !== 200 || !txn || !cookie) throw new Error(`consent page failed (${page.status})`);
  const res = await fetch(new URL("/authorize", url), {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded", cookie },
    body: new URLSearchParams({ txn, decision }),
  });
  const location = res.headers.get("location");
  if (res.status !== 302 || !location) throw new Error(`expected redirect, got ${res.status}`);
  return new URL(location);
}

export function tokenRequest(o: FlowOptions, fields: Record<string, string>): Promise<Response> {
  return fetch(new URL("/token", o.baseUrl), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: o.clientId, client_secret: o.clientSecret, ...fields }),
  });
}

/** Full authorization-code + PKCE flow as the demo user. */
export async function linkAccount(o: FlowOptions): Promise<Tokens> {
  const { verifier, challenge } = newPkce();
  const state = randomBytes(8).toString("hex");
  const redirect = await decide(authorizeUrl(o, challenge, state), "approve");
  return exchangeCallback(o, redirect, state, verifier);
}

export async function exchangeCallback(o: FlowOptions, redirect: URL, state: string, verifier: string): Promise<Tokens> {
  if (redirect.searchParams.get("state") !== state || redirect.searchParams.get("iss") !== o.baseUrl) {
    throw new Error("OAuth callback state or issuer mismatch.");
  }
  const code = redirect.searchParams.get("code");
  if (!code) throw new Error(`Authorization failed: ${redirect.searchParams.get("error") ?? "missing code"}.`);
  const res = await tokenRequest(o, {
    grant_type: "authorization_code",
    code,
    redirect_uri: o.redirectUri,
    code_verifier: verifier,
    resource: `${o.baseUrl}/mcp`,
  });
  if (!res.ok) throw new Error(`token request failed: ${res.status} ${await res.text()}`);
  return (await res.json()) as Tokens;
}

export interface RpcResult {
  status: number;
  headers: Headers;
  body: any; // JSON-RPC envelope; shape checked by callers
}

/** POST one JSON-RPC message to /mcp, accepting either a JSON or an SSE reply. */
export async function mcpPost(baseUrl: string, token: string | undefined, message: object): Promise<RpcResult> {
  const res = await fetch(new URL("/mcp", baseUrl), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(message),
  });
  const text = await res.text();
  let body: unknown = undefined;
  if (text) {
    const data = res.headers.get("content-type")?.includes("text/event-stream")
      ? text.split("\n").find((l) => l.startsWith("data:"))?.slice(5).trim()
      : text;
    body = data ? JSON.parse(data) : undefined;
  }
  return { status: res.status, headers: res.headers, body };
}

export const initializeMessage = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "musekit-flow", version: "0.0.0" } },
};
