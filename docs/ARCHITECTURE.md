# Architecture

npm package names and versions were checked on 2026-11-23 (see [VERIFIED.md](./VERIFIED.md)). Items marked `(unverified)` come from the project brief and need Muse platform docs; see the open list in VERIFIED.md.

## Packages

```
create-muse-connector/
├─ packages/cli        create-muse-connector: scaffolder, ships templates
├─ packages/validator  muse-validate: library + CLI, fetch only
├─ examples/demo       hosted connector + local demo account service + consent UI
└─ e2e/ (optional)     only place @muse-code/sdk may appear
```

| Package | Runtime deps (target) | Depends on |
|---|---|---|
| `packages/cli` | Node built-ins and the invoking npm installation | template and validator files assembled at build time |
| `packages/validator` | none (global `fetch`, `node:crypto`) | nothing |
| `examples/demo` | `fastify`, `@modelcontextprotocol/fastify` (v2+), `@modelcontextprotocol/server`, `@modelcontextprotocol/node` | nothing in this repo |
| `e2e/` | `@muse-code/sdk` (optional) | the demo, over HTTP only |

No package imports another package’s source at runtime. The root build assembles the scaffolder tarball from an allowlist of demo sources and compiled validator modules. The tarball exposes both `create-muse-connector` and `muse-validate` without runtime workspace dependencies. The generated project has its own manifest, configuration, and tests. The validator probes the demo and the generated project over HTTP.

## Request/response flow

```
Muse ──POST /mcp (no token)──────────────▶ Fastify
     ◀─401 WWW-Authenticate: Bearer resource_metadata=".../.well-known/oauth-protected-resource"

Muse ──GET /.well-known/oauth-protected-resource──▶ { resource, authorization_servers, scopes_supported }
Muse ──authorization server discovery + /authorize──▶ consent screen (Read Only)
     ◀─code ── POST /token ──▶ access token (scope: read:account)

Muse ──POST /mcp  Authorization: Bearer …──▶ auth hook ─▶ MCP transport ─▶ tool handler
     initialize ▶ tools/list ▶ tools/call
```

Server layers, outside in:
1. **Fastify app**: routing, JSON parsing, logging.
2. **Auth hook**: validates the bearer token and scope before the MCP transport. Invalid tokens receive `401` and missing scopes receive `403`, both with a `WWW-Authenticate` challenge.
3. **MCP transport**: `@modelcontextprotocol/fastify` + `@modelcontextprotocol/node` bridging Streamable HTTP to `@modelcontextprotocol/server`.
4. **Tools**: read through the `AccountService` interface using the token’s user ID. The demo loads fictional user, account, activity, and invoice records from `examples/demo/data/accounts.json` and derives a report in memory. It returns snapshots so callers cannot alter the fixture.

The demo also serves the landing page, Privacy Policy, Terms of Service, support page, stylesheet, and SVG icon on the same origin. These public routes are outside the MCP auth gate. The separate `/healthz` route also accepts internal platform probe hosts. The demo ships a multi-stage Node 26 Alpine Dockerfile built with the repository root as its build context.

Details of each handshake: [CONNECTIONS.md](./CONNECTIONS.md).

## Why `@muse-code/sdk` is isolated

MCP (the Muse Connector Platform, what we build) and MSP (`@muse-code/sdk`, a client) answer different questions. A connector is a server; Muse talks to it over HTTP. If runtime code imported the SDK:
- the connector would be tested against one client's assumptions, hiding spec violations other clients would hit;
- scaffolded projects would inherit an unneeded dependency and its release cadence;
- the validator could pass only because it shares code with the thing it tests.

An optional E2E harness may use the SDK as a client over HTTP. CI checks package manifests, runtime sources, and compiled template assets for forbidden references. The packed-CLI test also checks the generated project.

## Reuse in later projects

The reusable parts are patterns, not a framework:
- **Auth hook + protected-resource metadata**: a few dozen lines, copyable.
- **`AccountService` interface**: tools depend on an interface, not an API client.
- **Validator as a black-box conformance suite**: checks are plain functions `(target) => Result`, so any HTTP MCP server can be tested regardless of the client used to build against it.
- **Scaffolder templates as plain files**: the build copies the reference sources and static assets. At generation time, the CLI writes a manifest with concrete registry versions and adds standalone project configuration, documentation, and smoke tests.

Nothing couples to a single SDK client, so a future project can reuse these with a different client, or none.

## Testing layers

- Unit: `node:test`, per package.
- Integration: start the demo on an ephemeral port, drive it with `fetch`, run the validator against it.
- E2E (optional): `@muse-code/sdk` harness against the same running demo.
