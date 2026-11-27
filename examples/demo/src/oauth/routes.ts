import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyReply } from "fastify";
import { DEMO_USER_ID } from "../account-service/index.js";
import { READ_SCOPE, type DemoConfig, type StaticClient } from "../config.js";
import { renderConsent, renderConsentError } from "../pages.js";
import type { AuthRequest, OAuthStore } from "./store.js";

const CODE_CHALLENGE = /^[A-Za-z0-9_-]{43,128}$/;
const PENDING_TTL_SECONDS = 600;
const TRANSACTION_ID = /^[A-Za-z0-9_-]{43}$/;

type Params = Record<string, string>;

/** Parses a urlencoded body; returns undefined if any parameter repeats (RFC 6749 section 3.1). */
export function parseForm(body: string): Params | undefined {
  const params: Params = {};
  for (const [key, value] of new URLSearchParams(body)) {
    if (key in params) return undefined;
    params[key] = value;
  }
  return params;
}

function secretsEqual(a: string, b: string): boolean {
  // Hash first so timingSafeEqual sees equal-length buffers and length never leaks.
  const digest = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(digest(a), digest(b));
}

type Validation =
  | { ok: true; request: AuthRequest }
  // Cannot trust redirect_uri: show an error page, never redirect.
  | { ok: false; fatal: string }
  | { ok: false; redirectUri: string; state: string | undefined; error: string; description: string };

export function registerOAuthRoutes(app: FastifyInstance, config: DemoConfig, store: OAuthStore): void {
  const resource = `${config.baseUrl}/mcp`;
  const { protocol } = new URL(config.baseUrl);
  const secure = protocol === "https:";
  const cookieName = (txn: string) => `${secure ? "__Host-" : ""}demo-consent-${txn}`;
  const consentCookie = (txn: string, value: string, maxAge: number) =>
    `${cookieName(txn)}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${secure ? "; Secure" : ""}`;
  const findClient = (id: string | undefined): StaticClient | undefined => config.clients.find((c) => c.clientId === id);

  app.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (_req, body, done) => {
    const params = parseForm(body as string);
    if (!params) {
      const err = Object.assign(new Error("duplicate parameter"), { statusCode: 400 });
      done(err, undefined);
      return;
    }
    done(null, params);
  });

  function validateAuthRequest(p: Params): Validation {
    const client = findClient(p["client_id"]);
    if (!client) return { ok: false, fatal: "Unknown client_id." };
    const redirectUri = p["redirect_uri"];
    if (!redirectUri || !client.redirectUris.includes(redirectUri)) {
      return { ok: false, fatal: "redirect_uri is missing or not registered for this client." };
    }
    const state = p["state"];
    const fail = (error: string, description: string): Validation => ({ ok: false, redirectUri, state, error, description });

    if (p["response_type"] !== "code") return fail("unsupported_response_type", "Only response_type=code is supported.");
    const challenge = p["code_challenge"];
    if (!challenge || !CODE_CHALLENGE.test(challenge)) return fail("invalid_request", "code_challenge is required.");
    if (p["code_challenge_method"] !== "S256") return fail("invalid_request", "code_challenge_method must be S256.");

    const scope = p["scope"] ?? READ_SCOPE;
    if (scope.split(" ").some((s) => s !== READ_SCOPE)) return fail("invalid_scope", `Only ${READ_SCOPE} is supported.`);
    const requested = p["resource"];
    if (requested !== undefined && requested !== resource) return fail("invalid_target", `resource must be ${resource}.`);

    return {
      ok: true,
      request: { clientId: client.clientId, redirectUri, codeChallenge: challenge, scope: READ_SCOPE, resource, state },
    };
  }

  const redirectTo = (reply: FastifyReply, redirectUri: string, params: Record<string, string | undefined>) => {
    const url = new URL(redirectUri);
    for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, v);
    url.searchParams.set("iss", config.baseUrl); // RFC 9207
    return reply.redirect(url.toString(), 302);
  };

  app.get("/authorize", async (request, reply) => {
    reply.header("cache-control", "no-store").header("referrer-policy", "no-referrer");
    const params = parseForm(new URL(request.url, config.baseUrl).search);
    if (!params) return renderConsentError(reply, "The request contains repeated parameters.");
    const result = validateAuthRequest(params);
    if (!result.ok) {
      if ("fatal" in result) return renderConsentError(reply, result.fatal);
      return redirectTo(reply, result.redirectUri, { error: result.error, error_description: result.description, state: result.state });
    }
    const { txn, browserToken } = store.createPending(result.request, PENDING_TTL_SECONDS);
    reply.header("set-cookie", consentCookie(txn, browserToken, PENDING_TTL_SECONDS));
    return renderConsent(reply, result.request.clientId, txn, result.request.redirectUri);
  });

  app.post("/authorize", async (request, reply) => {
    reply.header("cache-control", "no-store").header("referrer-policy", "no-referrer");
    const invalid = () => renderConsentError(reply, "This consent request is invalid or has expired.");
    const contentType = request.headers["content-type"]?.split(";")[0]?.trim().toLowerCase();
    if (contentType !== "application/x-www-form-urlencoded") return invalid();
    const origin = request.headers.origin;
    if (origin && origin !== new URL(`${protocol}//${request.host}`).origin) return invalid();

    const { txn, decision, ...extra } = (request.body ?? {}) as Params;
    if (!txn || !TRANSACTION_ID.test(txn) || Object.keys(extra).length !== 0 ||
        (decision !== "approve" && decision !== "deny")) {
      return invalid();
    }
    const prefix = `${cookieName(txn)}=`;
    const browserToken = request.headers.cookie?.split(";").map((part) => part.trim())
      .find((part) => part.startsWith(prefix))?.slice(prefix.length);
    const pending = browserToken ? store.takePending(txn, browserToken) : undefined;
    if (!pending) return invalid();

    reply.header("set-cookie", consentCookie(txn, "", 0));
    if (decision === "deny") {
      return redirectTo(reply, pending.redirectUri, { error: "access_denied", state: pending.state });
    }
    const code = store.createCode(pending, DEMO_USER_ID, config.codeTtlSeconds);
    return redirectTo(reply, pending.redirectUri, { code, state: pending.state });
  });

  const oauthError = (reply: FastifyReply, status: number, error: string, description: string) =>
    reply
      .status(status)
      .header("cache-control", "no-store")
      .header("pragma", "no-cache")
      .send({ error, error_description: description });

  function authenticateClient(headers: Record<string, unknown>, body: Params): StaticClient | undefined {
    let id = body["client_id"];
    let secret = body["client_secret"];
    const authorization = headers["authorization"];
    if (typeof authorization === "string" && authorization.startsWith("Basic ")) {
      const decoded = Buffer.from(authorization.slice(6), "base64").toString("utf8");
      const sep = decoded.indexOf(":");
      if (sep < 0) return undefined;
      // RFC 6749 section 2.3.1: credentials are form-urlencoded before base64.
      id = decodeURIComponent(decoded.slice(0, sep).replace(/\+/g, " "));
      secret = decodeURIComponent(decoded.slice(sep + 1).replace(/\+/g, " "));
    }
    const client = findClient(id);
    if (!client || secret === undefined || !secretsEqual(secret, client.clientSecret)) return undefined;
    return client;
  }

  app.post("/token", async (request, reply) => {
    const body = (request.body ?? {}) as Params;
    const client = authenticateClient(request.headers, body);
    if (!client) return oauthError(reply, 401, "invalid_client", "Client authentication failed.");
    if (body["grant_type"] !== "authorization_code") {
      return oauthError(reply, 400, "unsupported_grant_type", "Only authorization_code is supported.");
    }

    const code = body["code"] ? store.getCode(body["code"]) : undefined;
    if (!code || code.clientId !== client.clientId) return oauthError(reply, 400, "invalid_grant", "Unknown authorization code.");
    if (code.used) {
      // Replay: treat as theft, revoke whatever this code already produced (RFC 6749 section 4.1.2).
      store.revokeTokensOf(code);
      return oauthError(reply, 400, "invalid_grant", "Authorization code already used.");
    }
    code.used = true; // burn on any failure below as well

    const challenge = createHash("sha256")
      .update(body["code_verifier"] ?? "")
      .digest("base64url");
    if (store.isExpired(code)) return oauthError(reply, 400, "invalid_grant", "Authorization code expired.");
    if (body["redirect_uri"] !== code.redirectUri) return oauthError(reply, 400, "invalid_grant", "redirect_uri mismatch.");
    if (!body["code_verifier"] || !secretsEqual(challenge, code.codeChallenge)) {
      return oauthError(reply, 400, "invalid_grant", "PKCE verification failed.");
    }
    if (body["resource"] !== undefined && body["resource"] !== code.resource) {
      return oauthError(reply, 400, "invalid_target", `resource must be ${code.resource}.`);
    }

    const { token, expiresIn } = store.issueToken(code, config.tokenTtlSeconds);
    return reply
      .header("cache-control", "no-store")
      .header("pragma", "no-cache")
      .send({ access_token: token, token_type: "Bearer", expires_in: expiresIn, scope: code.scope });
  });
}
