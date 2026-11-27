# Connections and protocol handshakes

Every network interaction in order. Exact header and field names follow the MCP authorization spec and RFC 9728 (protected resource metadata); Milestone 2 pins them against the current spec version and updates this file. `(unverified)` marks details not yet checked.

## 1. Transport: Streamable HTTP

- Single endpoint, `POST /mcp`, JSON-RPC 2.0 request bodies.
- Responses are either `application/json` or an SSE stream (`text/event-stream`) at the server's choice per request.
- Session handling: the demo is stateless (no `Mcp-Session-Id`) unless a tool needs server push. Stateless keeps horizontal scaling and tests simple.
- TLS is required in production; local development uses plain HTTP on `localhost`.

## 2. Discovery: `401` + `WWW-Authenticate`

An unauthenticated `POST /mcp` (and `GET`/`DELETE`) returns, as observed from the Milestone 2 server:

```
HTTP/1.1 401 Unauthorized
WWW-Authenticate: Bearer error="invalid_token", error_description="Missing Authorization header", scope="read:account", resource_metadata="https://<host>/.well-known/oauth-protected-resource"
```

The header is produced by `bearerAuthChallengeResponse` from `@modelcontextprotocol/server`; its exact parameters follow that library. The validator asserts: status is exactly `401`, `WWW-Authenticate` uses the `Bearer` scheme, `resource_metadata` is present and points at `/.well-known/oauth-protected-resource` on the connector's origin, and that URL returns `200`.

Other failures: unknown, revoked, expired, or wrong-audience token → `401 invalid_token`; valid token missing `read:account` → `403 insufficient_scope`.

## 3. Protected resource metadata

`GET /.well-known/oauth-protected-resource` (no auth) returns JSON (RFC 9728), observed:

```json
{
  "resource": "https://<host>/mcp",
  "authorization_servers": ["https://<host>"],
  "scopes_supported": ["read:account"],
  "resource_name": "Muse demo connector"
}
```

The path-aware form `/.well-known/oauth-protected-resource/mcp` serves the same document. `resource` is the exact URL clients connect to and the audience tokens are bound to.

## 4. Scoped OAuth account linking

Design decision (2026-11-23): **static pre-registered clients**. Muse's public guidelines ask developers to supply "OAuth client credentials" (Guideline 5.4); whether the submission form asks for a client ID/secret and lists a Muse redirect URI is still to be confirmed (see VERIFIED.md). Dynamic Client Registration is not implemented; if required, `/register` is a self-contained addition.

- **Clients:** configured `client_id`, `client_secret`, and an exact-match `redirect_uri` allowlist (no wildcards, no prefix matching). Dev defaults exist only outside `NODE_ENV=production`; production requires `PUBLIC_BASE_URL` (with `DEMO_BASE_URL` supported as an alias), `DEMO_CLIENT_ID`, `DEMO_CLIENT_SECRET`, and `DEMO_REDIRECT_URIS`. The public origin and callbacks must use HTTPS in production.
- **Flow:** authorization code with PKCE. Only `code_challenge_method=S256`; `plain` and missing challenges are rejected. Only `grant_type=authorization_code`; no refresh tokens in v1 (access tokens last 1 hour; whether Muse needs refresh is open).
- **Discovery:** `GET /.well-known/oauth-authorization-server` (RFC 8414) advertises `authorization_endpoint`, `token_endpoint`, `code_challenge_methods_supported: ["S256"]`, `token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post"]`, `scopes_supported: ["read:account"]`, and `authorization_response_iss_parameter_supported: true`. Authorization responses carry `iss` (RFC 9207).
- **Scope:** `read:account` ("Read Only") is the only scope. Omitted scope defaults to it; any other value is `invalid_scope`. The `resource` parameter (RFC 8707), if sent, must equal `https://<host>/mcp` or the request fails with `invalid_target`.
- **`GET /authorize`:** validates `client_id` and `redirect_uri` first; if either is bad it shows a `400` page and never redirects. Other errors redirect to the client with `error`, `error_description`, and `state`. A valid request stores a single-use, 10-minute transaction, renders the form with its transaction ID, and sets a separate browser secret in an `HttpOnly; SameSite=Strict` cookie. HTTPS uses a `Secure`, host-only cookie with a `__Host-` prefix.
- **`POST /authorize`:** requires the matching cookie and an explicit decision in the URL-encoded form. When present, the browser’s `Origin` must match the consent page origin. Scope, state, and callback come from the stored transaction. Approve consumes the transaction and redirects with `code`, `state`, and `iss`. Deny consumes it and redirects with `error=access_denied`, `state`, and `iss`. A missing or mismatched cookie, injected form fields, or an unknown, reused, or expired transaction returns `400` without a redirect.
- **`POST /token`:** client authentication by Basic or body credentials (`invalid_client` → `401`). Codes are single-use, expire in 2 minutes, are bound to client and `redirect_uri`, and are burned by any failed attempt. Replaying a used code is `invalid_grant` and revokes tokens that code already produced. Responses carry `Cache-Control: no-store`. Duplicate parameters are rejected.
- **Tokens:** opaque, random (`node:crypto`), stored by SHA-256 hash, and bound to the MCP audience and the fictional demo user selected at consent.
- **Consent screen:** server-rendered, script-free HTML shows the client ID, **Read Only (`read:account`)**, and the **Continue as Demo User - Read Only** and **Deny** buttons. The consent document uses `Referrer-Policy: strict-origin` so same-origin form submissions retain a usable `Origin` for the SDK guard. The redirect response uses `no-referrer`.
- **Host header:** requests whose `Host` is not the configured public hostname (plus loopback names for local runs) get `403` (DNS rebinding protection).

Token checks on every `/mcp` request, before the MCP transport runs: token known, unexpired, `read:account` present, audience equals the `/mcp` URL.

## 5. MCP lifecycle

With `Authorization: Bearer <token>`:

1. **`initialize`**: the demo is tested with `protocolVersion` `2025-11-25` (the SDK's latest at install time; it also supports `2025-06-18`, `2025-03-26`, `2024-11-05`, `2024-10-07`). Client sends `protocolVersion`, `capabilities`, `clientInfo`. Server replies with its `protocolVersion`, `capabilities` (`tools` only), `serverInfo`. Client then sends the `notifications/initialized` notification.
2. **`tools/list`**: returns tool names, descriptions, and JSON Schema `inputSchema`. Every tool in v1 is read-only and annotated as such (`readOnlyHint: true`).
3. **`tools/call`**: runs a tool. Results carry `content` (text) and, for the demo, `structuredContent` with the account report. Tool errors return `isError: true` with a plain message; protocol errors use JSON-RPC error codes.

The validator's authenticated check runs steps 1 and 2 and requires a non-empty tool list.

### Account report tool

`get_account_report` takes no arguments, requires `read:account`, and uses the validated token’s user ID to read the linked account. It is annotated read-only and has no write side effects. `tools/list` advertises its output schema.

| Result field | Contents |
|---|---|
| `content[0].text` | Account status and a brief overview of items needing attention |
| `structuredContent.accountId`, `owner`, `status` | Linked account identifier, fictional user’s name, and account status |
| `structuredContent.needsAttention` | Overdue invoice IDs and action messages |
| `structuredContent.recentActivity` | Up to five recent activities, newest first |
| `structuredContent.invoices` | Invoices ordered by due date, newest first, with status, date, and amount in the specified currency’s minor units |

Missing scope at the HTTP gate returns `403 insufficient_scope`. A scoped token without a linked account returns a tool result with `isError: true`. The tool also checks scope itself.

## 6. Hosting and health checks

`GET /healthz` returns HTTP 200 with `{"ok":true}`. Hosting probes can use an internal Host header on this route. Connector routes still require the configured public Host. The TLS proxy must preserve that header, and the server uses `PUBLIC_BASE_URL` to advertise its external HTTPS origin. See the [demo deployment guide](../examples/demo/README.md).

## 7. Pre-flight validator connections

The validator makes only these requests, in this order, and sends nothing if the endpoint fails the https rule (so a token is never sent in clear text):

1. `POST <endpoint>` with `initialize`, no credentials: must be `401` with a Bearer challenge whose `resource_metadata` path is `/.well-known/oauth-protected-resource` (a path-aware suffix is accepted). Redirects are not followed.
2. `GET` the `resource_metadata` URL: valid RFC 9728 JSON with `resource` and `authorization_servers`.
3. `GET /.well-known/oauth-authorization-server` (with the issuer's path appended per RFC 8414) for the first authorization server: `issuer` equal to the server URL, `authorization_endpoint` and `token_endpoint` as URLs, `code_challenge_methods_supported` including `S256`. Endpoints must be https unless `--allow-http` on a loopback host.
4. With a token: `POST initialize`, `POST notifications/initialized`, `POST tools/list`. Replies may be JSON or SSE; `MCP-Protocol-Version` and `Mcp-Session-Id` are echoed when the server provides them. At least one tool must be listed; tools without `readOnlyHint: true` produce a warning.
5. Unless `--wire-only`: `GET` of the icon (URL or local file), website, Privacy and Terms URLs, plus format checks on the support contact, work email and example prompts.

It never calls `tools/call`, so it cannot change data or consume quota. Origin mismatches between the probed endpoint and the advertised `resource` / `issuer` / `resource_metadata` are warnings.

## Failure modes worth knowing

| Symptom | Likely cause |
|---|---|
| Validator: `401` without header | auth hook returns early before setting `WWW-Authenticate` |
| Metadata `resource` mismatch | reverse proxy changes host/scheme; set the public base URL explicitly |
| `initialize` fails with valid token | transport mounted before the auth hook, or wrong `Accept` header |
| Icon check fails | not exactly 512×512, or over 256 KiB, or served with wrong content type |
