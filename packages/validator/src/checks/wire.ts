import { describeError, parseRpcBody, schemeProblem, send } from "../http.js";
import { result, type CheckResult, type ValidateOptions } from "../types.js";

const PRM_PATH = "/.well-known/oauth-protected-resource";
const PROTOCOL_VERSION = "2025-11-25";

/** Extracts auth-params from a `Bearer ...` challenge. Returns undefined if it is not a Bearer challenge. */
export function parseBearerChallenge(header: string | null): Record<string, string> | undefined {
  if (!header || !/^Bearer(\s|$)/i.test(header)) return undefined;
  const params: Record<string, string> = {};
  for (const m of header.slice(6).matchAll(/([A-Za-z_][\w-]*)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^\s,]+))/g)) {
    params[m[1]!.toLowerCase()] = (m[2] ?? m[3] ?? "").replace(/\\(.)/g, "$1");
  }
  return params;
}

const asUrl = (value: unknown): URL | undefined => {
  if (typeof value !== "string") return undefined;
  try {
    return new URL(value);
  } catch {
    return undefined;
  }
};
const sameUrl = (a: string, b: string) => a.replace(/\/+$/, "") === b.replace(/\/+$/, "");
const fail = (id: string, title: string, detail: string) => result("wire", id, title, "fail", detail);
const pass = (id: string, title: string, detail: string) => result("wire", id, title, "pass", detail);

async function getJson(url: URL, timeoutMs: number): Promise<{ status: number; json?: Record<string, unknown>; error?: string }> {
  try {
    const res = await send(url, { headers: { accept: "application/json" } }, timeoutMs);
    const text = await res.text();
    if (res.status !== 200) return { status: res.status };
    try {
      const json = JSON.parse(text) as unknown;
      if (json && typeof json === "object" && !Array.isArray(json)) return { status: 200, json: json as Record<string, unknown> };
      return { status: 200, error: "body is not a JSON object" };
    } catch {
      return { status: 200, error: "body is not valid JSON" };
    }
  } catch (e) {
    return { status: 0, error: describeError(e) };
  }
}

export async function checkWire(endpoint: URL, options: ValidateOptions): Promise<CheckResult[]> {
  const timeoutMs = options.timeoutMs ?? 10_000;
  const allowHttp = options.allowHttp === true;
  const out: CheckResult[] = [];
  const initialize = {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "muse-validate", version: "0.0.0" } },
  };
  const mcpHeaders = { "content-type": "application/json", accept: "application/json, text/event-stream" };

  // 1. Unauthenticated request must be challenged.
  const title = "Unauthenticated request is challenged with 401";
  let metadataUrl: URL | undefined;
  try {
    const res = await send(endpoint, { method: "POST", headers: mcpHeaders, body: JSON.stringify(initialize), redirect: "manual" }, timeoutMs);
    await res.arrayBuffer();
    const header = res.headers.get("www-authenticate");
    const challenge = parseBearerChallenge(header);
    if (res.status !== 401) {
      out.push(fail("wire.challenge", title, `expected 401, got ${res.status}. Unauthenticated requests must not reach the MCP transport.`));
    } else if (!challenge) {
      out.push(fail("wire.challenge", title, header ? `WWW-Authenticate is not a Bearer challenge: ${header}` : "401 has no WWW-Authenticate header"));
    } else {
      const meta = asUrl(challenge["resource_metadata"]);
      if (!meta) {
        out.push(fail("wire.challenge", title, 'WWW-Authenticate has no valid resource_metadata="<url>" parameter'));
      } else if (meta.pathname !== PRM_PATH && !meta.pathname.startsWith(`${PRM_PATH}/`)) {
        out.push(fail("wire.challenge", title, `resource_metadata path is ${meta.pathname}, expected ${PRM_PATH}`));
      } else {
        metadataUrl = meta;
        const note = meta.origin === endpoint.origin ? "" : ` (WARNING origin ${meta.origin} differs from endpoint origin ${endpoint.origin})`;
        out.push(
          result("wire", "wire.challenge", title, note ? "warn" : "pass", `401, Bearer, resource_metadata=${meta.href}${note}`),
        );
      }
    }
  } catch (e) {
    out.push(fail("wire.challenge", title, `request failed: ${describeError(e)}`));
    return out; // nothing further can work
  }

  // 2. Protected resource metadata (RFC 9728).
  const prmTitle = "Protected resource metadata is valid (RFC 9728)";
  const prmUrl = metadataUrl ?? new URL(PRM_PATH, endpoint.origin);
  const prm = await getJson(prmUrl, timeoutMs);
  let issuerFromPrm: URL | undefined;
  if (prm.status !== 200 || !prm.json) {
    out.push(fail("wire.prm", prmTitle, `GET ${prmUrl.href} -> ${prm.error ?? prm.status}; expected 200 JSON without authentication`));
  } else {
    const problems: string[] = [];
    const warnings: string[] = [];
    const resource = asUrl(prm.json["resource"]);
    if (!resource) problems.push("`resource` is missing or not a URL");
    else {
      if (resource.origin !== endpoint.origin) {
        warnings.push(`resource origin ${resource.origin} differs from endpoint origin ${endpoint.origin} (check PUBLIC_BASE_URL / proxy headers)`);
      } else if (!sameUrl(resource.href, endpoint.href)) {
        warnings.push(`resource ${resource.href} is not the endpoint URL ${endpoint.href}`);
      }
    }
    const servers = prm.json["authorization_servers"];
    if (!Array.isArray(servers) || servers.length === 0 || !servers.every((s) => asUrl(s))) {
      problems.push("`authorization_servers` must be a non-empty array of URLs");
    } else {
      issuerFromPrm = asUrl(servers[0]);
      const bad = issuerFromPrm && schemeProblem(issuerFromPrm, allowHttp);
      if (bad) problems.push(`authorization server ${issuerFromPrm?.href} ${bad}`);
    }
    out.push(
      problems.length
        ? fail("wire.prm", prmTitle, problems.join("; "))
        : result("wire", "wire.prm", prmTitle, warnings.length ? "warn" : "pass", [`resource=${String(prm.json["resource"])}`, ...warnings].join("; ")),
    );
  }

  // 3. Authorization server metadata (RFC 8414).
  const asTitle = "Authorization server metadata is valid (RFC 8414, OAuth 2.1 + PKCE S256)";
  if (!issuerFromPrm) {
    out.push(result("wire", "wire.asm", asTitle, "skip", "no valid authorization server in protected resource metadata"));
  } else {
    const path = issuerFromPrm.pathname === "/" ? "" : issuerFromPrm.pathname.replace(/\/+$/, "");
    const asUrlToFetch = new URL(`/.well-known/oauth-authorization-server${path}`, issuerFromPrm.origin);
    const asm = await getJson(asUrlToFetch, timeoutMs);
    if (asm.status !== 200 || !asm.json) {
      out.push(fail("wire.asm", asTitle, `GET ${asUrlToFetch.href} -> ${asm.error ?? asm.status}; expected 200 JSON`));
    } else {
      const m = asm.json;
      const problems: string[] = [];
      const warnings: string[] = [];
      if (typeof m["issuer"] !== "string") problems.push("`issuer` is missing");
      else if (!sameUrl(m["issuer"], issuerFromPrm.href)) problems.push(`issuer ${m["issuer"]} does not match authorization server ${issuerFromPrm.href}`);
      for (const field of ["authorization_endpoint", "token_endpoint"] as const) {
        const u = asUrl(m[field]);
        if (!u) problems.push(`\`${field}\` is missing or not a URL`);
        else {
          const bad = schemeProblem(u, allowHttp);
          if (bad) problems.push(`${field} ${u.href} ${bad}`);
        }
      }
      const methods = m["code_challenge_methods_supported"];
      if (!Array.isArray(methods) || !methods.includes("S256")) problems.push("`code_challenge_methods_supported` must include S256");
      const responseTypes = m["response_types_supported"];
      if (Array.isArray(responseTypes) && !responseTypes.includes("code")) problems.push("`response_types_supported` must include code");
      const grants = m["grant_types_supported"];
      if (Array.isArray(grants) && !grants.includes("authorization_code")) problems.push("`grant_types_supported` must include authorization_code");
      if (Array.isArray(methods) && methods.includes("plain")) warnings.push("advertises PKCE method `plain`; OAuth 2.1 allows S256 only");
      if (typeof m["issuer"] === "string" && asUrl(m["issuer"])?.origin !== endpoint.origin) {
        warnings.push(`issuer origin ${asUrl(m["issuer"])?.origin} differs from endpoint origin ${endpoint.origin} (fine for an external IdP; otherwise check PUBLIC_BASE_URL)`);
      }
      out.push(
        problems.length
          ? fail("wire.asm", asTitle, problems.join("; "))
          : result("wire", "wire.asm", asTitle, warnings.length ? "warn" : "pass", [`issuer=${String(m["issuer"])}`, ...warnings].join("; ")),
      );
    }
  }

  // 4. Authenticated handshake. Never sends tools/call.
  const authTitle = "Authenticated initialize -> tools/list succeeds";
  if (!options.token) {
    out.push(result("wire", "wire.auth", authTitle, "skip", "no token supplied (use --token or MUSE_VALIDATE_TOKEN)"));
    return out;
  }
  const rpc = async (body: object, extra: Record<string, string> = {}) => {
    const res = await send(endpoint, { method: "POST", headers: { ...mcpHeaders, authorization: `Bearer ${options.token}`, ...extra }, body: JSON.stringify(body) }, timeoutMs);
    const text = await res.text();
    let json: unknown;
    try {
      json = parseRpcBody(res.headers.get("content-type"), text);
    } catch {
      json = undefined;
    }
    return { res, json: json as { result?: Record<string, unknown>; error?: { message?: string } } | undefined };
  };
  try {
    const init = await rpc(initialize);
    if (init.res.status !== 200) {
      out.push(fail("wire.auth", authTitle, `initialize with token -> ${init.res.status}${init.res.status === 401 || init.res.status === 403 ? " (token rejected: check scope, audience and expiry)" : ""}`));
      return out;
    }
    const version = init.json?.result?.["protocolVersion"];
    if (typeof version !== "string" || !init.json?.result?.["serverInfo"]) {
      out.push(fail("wire.auth", authTitle, `initialize reply is not a valid InitializeResult${init.json?.error ? `: ${init.json.error.message}` : ""}`));
      return out;
    }
    const session = init.res.headers.get("mcp-session-id");
    const followUp: Record<string, string> = { "mcp-protocol-version": version, ...(session ? { "mcp-session-id": session } : {}) };
    const notified = await send(endpoint, {
      method: "POST",
      headers: { ...mcpHeaders, authorization: `Bearer ${options.token}`, ...followUp },
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    }, timeoutMs);
    await notified.arrayBuffer();

    const list = await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list" }, followUp);
    const tools = list.json?.result?.["tools"];
    if (list.res.status !== 200 || !Array.isArray(tools)) {
      out.push(fail("wire.auth", authTitle, `tools/list -> ${list.res.status}${list.json?.error ? `: ${list.json.error.message}` : ""}`));
    } else if (tools.length === 0) {
      out.push(fail("wire.auth", authTitle, "tools/list returned no tools; a connector needs at least one"));
    } else {
      const names = tools.map((t) => String((t as { name?: unknown }).name));
      out.push(pass("wire.auth", authTitle, `protocol ${version}, ${tools.length} tool(s): ${names.join(", ")}`));
      const writable = tools.filter((t) => (t as { annotations?: { readOnlyHint?: boolean } }).annotations?.readOnlyHint !== true);
      out.push(
        writable.length === 0
          ? pass("wire.readonly", "Every tool is annotated read-only", "all tools set readOnlyHint: true")
          : result("wire", "wire.readonly", "Every tool is annotated read-only", "warn", `not annotated readOnlyHint: true: ${writable.map((t) => String((t as { name?: unknown }).name)).join(", ")}`),
      );
    }
  } catch (e) {
    out.push(fail("wire.auth", authTitle, `request failed: ${describeError(e)}`));
  }
  return out;
}
