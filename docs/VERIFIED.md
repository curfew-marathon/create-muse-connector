# Verified facts

Facts checked against live sources, with date and method. Re-run `npm view` at install time; versions here are a snapshot, not a pin.

## Release verification (2026-11-28)

[create-muse-connector@0.1.0](https://www.npmjs.com/package/create-muse-connector/v/0.1.0) is published and bundles both `create-muse-connector` and `muse-validate`. The [GitHub Actions run for the release commit](https://github.com/curfew-marathon/create-muse-connector/actions/runs/45936946448) passed all three matrix jobs.

| Local runtime | Command | Passed | Failed | Skipped | SDK boundary guard |
|---|---|---:|---:|---:|---|
| Node v22.23.5 | `npm test` | 128 | 0 | 0 | Pass |
| Node v24.22.3 | `npm test` | 128 | 0 | 0 | Pass |
| Node v26.13.1 | `npm test` | 128 | 0 | 0 | Pass |

The boundary checks cover manifests, runtime source, starter files, the bundled validator, and the generated project. The suite also confirms the source guard detects a forbidden import in a temporary fixture.

**Container smoke test**

- Built `examples/demo/Dockerfile` with `node:26-alpine` and zero engine warnings. The container ran Node v26.13.1 as UID 1000.
- `GET /healthz` returned `200 {"ok":true}`. An unauthenticated `POST /mcp` returned `401` with a Bearer challenge advertising the configured HTTPS protected resource metadata URL and `read:account`.
- The smoke test ran locally. Public HTTPS deployment and Muse Custom Connector linking remain unverified.

**Published package smoke test**

A fresh npm cache installed the registry package and scaffolded the connector in 3.5 seconds. The generated project's three tests passed. The release notes draft matches the changelog section in the published tarball byte for byte.

The following output came from the bundled validator against that generated server, using a PKCE demo token in `MUSE_VALIDATE_TOKEN`:

```text
muse-validate  http://127.0.0.1:3000/mcp

Endpoint
  ✔ MCP endpoint uses HTTPS
      http://127.0.0.1:3000/mcp (http allowed for loopback via --allow-http)

Wire protocol
  ✔ Unauthenticated request is challenged with 401
      401, Bearer, resource_metadata=http://127.0.0.1:3000/.well-known/oauth-protected-resource
  ✔ Protected resource metadata is valid (RFC 9728)
      resource=http://127.0.0.1:3000/mcp
  ✔ Authorization server metadata is valid (RFC 8414, OAuth 2.1 + PKCE S256)
      issuer=http://127.0.0.1:3000
  ✔ Authenticated initialize -> tools/list succeeds
      protocol 2025-11-25, 1 tool(s): get_account_report
  ✔ Every tool is annotated read-only
      all tools set readOnlyHint: true

6 passed, 0 warnings, 0 failed, 0 skipped. OK
```

## Dependency registry snapshot (checked 2026-11-23, `npm view <pkg> …`, Node v26.13.1 / npm 11.20.0)

| Package | Exists | Latest | Last modified | License | Engines | Peer deps |
|---|---|---|---|---|---|---|
| `@modelcontextprotocol/fastify` | yes (v2+ confirmed) | 2.0.1 | 2026-10-02 | Apache-2.0 | node >=20 | `fastify ^5.2.0`, `@modelcontextprotocol/server ^2.3.0` |
| `@modelcontextprotocol/server` | yes | 2.4.0 | 2026-10-23 | Apache-2.0 | node >=20 | none |
| `@modelcontextprotocol/node` | yes | 2.1.2 | 2026-10-23 | Apache-2.0 | node >=20 | `@modelcontextprotocol/server ^2.4.0` |
| `@muse-code/sdk` | yes | 1.4.25 | 2026-11-21 | MIT | node >=20 | `@types/node >=20` |
| `fastify` | yes | 5.12.8 | 2026-11-02 | MIT | n/a | n/a |
| `typescript` | yes | 7.0.2 | 2026-11-23 | Apache-2.0 | node >=16.20.0 | n/a |
| `@types/node` | yes | 26.6.6 | 2026-10-28 | MIT | n/a | n/a |

Implications:
- `@modelcontextprotocol/fastify` requires `fastify ^5` and `@modelcontextprotocol/server ^2.3`; `@modelcontextprotocol/node` requires `server ^2.4`. The lockfile uses `server` 2.4.0.
- The listed MCP packages and optional client SDK declare `node >=20`. The scaffolder and generated projects require Node.js 22 or later.
- `typescript` 7.0.2 installed and `tsc -b` works with our strict, `nodenext` config.

## Validator packaging

The `packages/validator` workspace is private. The public npm package ships its compiled CLI as a second executable, `muse-validate`.

## Repository toolchain (checked 2026-11-23)

- Node v26.13.1 is pinned in `.node-version` for development.
- As of 2026-11-25, the repository and generated projects require Node.js 22 or later, CI targets Node 22, 24, and 26, and the demo image uses Node 26 Alpine. See the [Node.js release schedule](https://nodejs.org/en/about/previous-releases).

## Muse Connector Platform docs (checked 2026-11-23)

Sources: https://platform.muse.ai/docs ("Connector guidelines"), https://platform.muse.ai/ , https://platform.muse.ai/terms (effective 2026-09-18). Fetched without login. The submission form (`/login?return_to=%2Fsubmission`) is login-gated and was not read.

**Confirmed**
- **Guideline 1.2, "Add value beyond the browser"**: "Muse can already browse websites. Your connector should improve on what's possible in the browser experience through better information, account access, more reliable actions, or fewer steps." Also: "A read-only connector can qualify when the information is the outcome, such as an account report or live inventory analysis. A wrapper around public pages or a list of links alone is not enough." This matches our demo design (authenticated, outcome-first account report). Correction to earlier docs: read-only connectors are explicitly allowed to qualify.
- **Read Only scope**: Guideline 3.1: "When using OAuth to connect to a user's account, offer users the option to limit Muse's permissions to Read Only, where possible." Guideline 3.4: "Connecting an account does not authorize every action."
- **Review process**: three stages (risk assessment, tool review, end-to-end QA) with **no stated timeline**. Guideline 5.7: "Due to submission volume, we cannot respond to individual messages or emails about status." This confirms there is no published review SLA.
- **Submission content (Guideline 5.2/5.4, Terms 4.1/4.3)**: privacy and product terms, support and security contacts; endpoint, authentication setup, requested scopes, and credentials Muse needs "such as OAuth client credentials or an API key"; API or MCP documentation. Terms 4.1 requires uptime and support contact information. Guideline 4.4: "Encrypt data in transit."

**Not found in the public docs (likely behind login or in the submission form)**
- Client registration model (Dynamic Client Registration, static pre-registered client, or Client ID Metadata Document). The only hint is 5.4 asking the developer to supply "OAuth client credentials", which suggests a **static client whose credentials are entered at submission**. This is an inference, not a stated rule.
- OAuth endpoint and metadata requirements (RFC 9728 / RFC 8414), PKCE, Muse's redirect URIs, grant types, token endpoint auth method, refresh tokens.
- MCP spec version and transport (docs mention MCP only generically).
- Explicit HTTPS requirement, and the 256 KiB icon size cap (from the project brief only; the form states dimensions and formats but no size cap was reported).

## Submission form, Step 1 (confirmed 2026-11-23 from the logged-in form at platform.muse.ai)

- **Icon:** 512×512 PNG or SVG. Larger square PNGs up to 4096×4096 are accepted and auto-scaled down.
- **Required fields:** Connector name; Company/developer; Product website; Example prompts; Payments declaration (accepts / does not accept payments); Legal name; Work email (custom domain); Support email or URL; Privacy Policy URL; Terms of Service URL.

Implications for the validator (Milestone 3): accept a square PNG from 512×512 up to 4096×4096 (warn that it will be scaled down), and SVG; the 256 KiB cap is unconfirmed by Muse's form; Milestone 3 enforces it as a failure because the project brief requires it (conservative: a smaller icon is always acceptable). Relax it to a warning if Muse confirms there is no cap. Privacy and Terms URLs and a support email-or-URL are required fields, so missing ones fail. The remaining fields (name, company, website, prompts, payments, legal name, work email) are not machine-checkable from the endpoint; the validator can list them as a manual checklist.

## Decisions taken for Milestone 2 (2026-11-23)

Chosen by the project owner on the strength of Guideline 5.4 ("OAuth client credentials"), without having read the logged-in submission form:
- **Static OAuth clients** (configured `client_id`, `client_secret`, exact `redirect_uri` allowlist). No Dynamic Client Registration.
- **PKCE S256 only**, authorization code grant only, plus both discovery documents (`/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`).
- **Single scope `read:account`** (Read Only), enforced at the consent, token, and `/mcp` layers.

## Still open (check on the logged-in submission form at platform.muse.ai)

1. Does the form ask for a static Client ID and Secret? (confirms the static-client assumption)
2. Does it list a specific Muse redirect URI to allowlist? (the demo's dev redirect is a placeholder)
3. Are refresh tokens, a specific scope string, or a particular MCP protocol version required? (v1 issues 1-hour access tokens, no refresh)
4. ~~Icon, Privacy/Terms, and support-contact field requirements~~: answered by the Step 1 form below.

If the form requires Dynamic Client Registration, add `POST /register` as an isolated route; nothing else should change.

## SDK facts relied on by the demo

- `@modelcontextprotocol/server` 2.4.0 exports `verifyBearerToken`, `bearerAuthChallengeResponse`, `buildOAuthProtectedResourceMetadata`, and `oauthMetadataResponse`; the connector uses these instead of hand-writing the `WWW-Authenticate` header and metadata documents.
- Bearer verification rejects tokens whose `expiresAt` is unset or past (compared with real time) and tokens whose `resource` differs from `expectedResource`.
- `@modelcontextprotocol/fastify` 2.0.1 `createMcpFastifyApp` creates the Fastify instance itself (so no custom logger option) and applies Host-header validation from `allowedHosts`.
- Tool schemas use Standard Schema (read from the installed typings, 2026-11-23). The Milestone 4 `get_account_report` tool takes no inputs and advertises a JSON Schema for its output via the installed SDK’s `fromJsonSchema` adapter.
