# create-muse-connector

`create-muse-connector` is a TypeScript and Fastify starter for building Streamable HTTP MCP (Model Context Protocol) servers for the Muse Connector Platform. It includes OAuth 2.1 PKCE, RFC 9728 discovery, and the `muse-validate` pre-flight CLI.

[![CI](https://github.com/curfew-marathon/create-muse-connector/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/curfew-marathon/create-muse-connector/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/create-muse-connector)](https://www.npmjs.com/package/create-muse-connector)
[![MIT license](https://img.shields.io/badge/license-MIT-blue)](https://github.com/curfew-marathon/create-muse-connector/blob/main/LICENSE)

## 60-second quickstart

Requires Node.js 22 or later. Scaffold and start the server:

```sh
npx create-muse-connector my-connector --yes
cd my-connector
DEMO_REDIRECT_URIS=http://127.0.0.1:8976/callback,http://localhost:8976/callback npm run dev
```

The server listens at `http://127.0.0.1:3000`. In a second terminal, from `my-connector`, validate the live MCP endpoint with a demo token:

```sh
MUSE_VALIDATE_TOKEN="$(npm run -s demo:token)" &&
  test -n "$MUSE_VALIDATE_TOKEN" &&
  MUSE_VALIDATE_TOKEN="$MUSE_VALIDATE_TOKEN" npx --yes --package=create-muse-connector -- muse-validate \
    http://127.0.0.1:3000/mcp --allow-http --wire-only
```

The package ships both executables. The wire check verifies discovery and authenticated tool listing. To try the report yourself, run `npm run demo:link` and open the URL it prints.

## What the starter sets up

| From scratch | With `npx create-muse-connector` |
|---|---|
| Wire up Streamable HTTP, the MCP handshake, and Bearer challenges. | Start Fastify with an authenticated `/mcp` endpoint and a working read-only tool. |
| Implement OAuth 2.1 PKCE S256, redirect validation, consent, and RFC 9728 discovery. | Configure your client ID, secret, and callback on the provided OAuth server. |
| Create the public pages and icon, then check the endpoint. | Use the included assets and run the bundled `muse-validate` CLI. |

## Test in Claude Code

With the local server running, run these commands from `my-connector`. Enter `dev-only-secret-change-me` at the client secret prompt.

```sh
claude mcp add --transport http --client-id muse-demo --client-secret --callback-port 8976 \
  muse-demo http://127.0.0.1:3000/mcp
claude mcp login muse-demo
```

Approve Read Only access in the browser, then ask Claude Code “What needs attention on my demo account?” [Claude Code MCP setup](https://code.claude.com/docs/en/mcp#use-pre-configured-oauth-credentials)

## Try it in Muse

Muse needs a public HTTPS deployment for this Custom Connector setup. Deploy the reference demo from `examples/demo/Dockerfile` on Fly.io, Render, or Railway. Localhost is for local testing with `muse-validate` and Claude Code. [Deployment guide](./examples/demo/README.md)

Paste this into Muse and replace the example origin with your deployment:

> Create a Custom Connector named Muse Demo for the Streamable HTTP MCP endpoint https://connector.example.com/mcp.

The demo requires a pre-registered OAuth client. If Muse offers static OAuth credentials, supply them through the credential prompt and register the exact callback URI in `DEMO_REDIRECT_URIS`. When the consent screen opens, approve Read Only access and ask “What needs attention on my demo account?” [Meta Help Center](https://www.meta.com/en-gb/help/superintelligence/1687253048996149/)

## What's included

| Feature | Details |
|---|---|
| Fastify and MCP TypeScript SDK v2 | Hosted Streamable HTTP endpoint at `/mcp` |
| OAuth 2.1 | Authorization code with PKCE S256, RFC 9728 protected resource discovery, and RFC 8414 authorization server metadata |
| One-click Read Only consent | `read:account` scope and a fictional account report from `get_account_report` |
| Public pages and icon | Landing page, Privacy Policy, Terms of Service, support page, and a 512 × 512 SVG icon |
| `muse-validate` | Pre-flight checks for the live MCP endpoint, OAuth discovery, and submission assets |

This kit builds the hosted MCP server. `@muse-code/sdk` is a client SDK reserved for optional end-to-end test harnesses and is absent from connector runtime code, generated projects, and the validator.

## Verification

See the [verification matrix](./docs/VERIFIED.md) for Node 22, 24, and 26 test results, the SDK boundary guard, the local Docker smoke test, and a wire probe of the published package.

## Test the CLI from this checkout

From the repository root:

```sh
npm ci
PACK_DIR=$(mktemp -d)
export MUSE_CLI_PACKAGE="$PACK_DIR/$(npm pack --silent --workspace create-muse-connector --pack-destination "$PACK_DIR")"
cd "$PACK_DIR"
npx --yes --package "$MUSE_CLI_PACKAGE" -- create-muse-connector my-connector --yes
cd my-connector
DEMO_REDIRECT_URIS=http://127.0.0.1:8976/callback,http://localhost:8976/callback npm run dev
```

In a second terminal with `MUSE_CLI_PACKAGE` set to the same tarball path, run the quickstart validator command from `my-connector`, replacing `--package=create-muse-connector` with `--package="$MUSE_CLI_PACKAGE"`.

Run the scaffolder without arguments for interactive prompts. In automation, use `--name`, `--dir`, and `--yes`. Use `--no-install` to generate files and install dependencies separately.

## Full pre-flight checks with `muse-validate`

Add submission asset flags to validate a deployed HTTPS connector. From this repository, you can also run `npm run validate -- <endpoint> [options]` after building.

```bash
MUSE_VALIDATE_TOKEN="$TOKEN" npx --package=create-muse-connector -- muse-validate \
  https://your-connector.example.com/mcp \
  --icon ./icon.png \
  --website https://example.com \
  --privacy https://example.com/privacy \
  --terms https://example.com/terms \
  --support support@example.com \
  --work-email you@your-company.com \
  --prompt "Summarize what needs attention on my account" \
  --prompt "Which invoices are due this week?"
```

The argument is the **full MCP endpoint URL**, not the site root.

| Flag | Meaning |
|---|---|
| `--token <token>` | Bearer token for the authenticated `initialize` → `tools/list` probe. Prefer `MUSE_VALIDATE_TOKEN` (flags appear in process lists). Without a token that probe is skipped, not failed. Never printed. |
| `--allow-http` | Permit `http://` for `localhost` / `127.0.0.1` / `[::1]` only. Otherwise the endpoint must be `https://` and no request (or token) is sent. |
| `--wire-only` | Skip every submission-asset check below. |
| `--icon <file\|url>` | PNG 512×512 (or square up to 4096×4096, warns it will be scaled down) or SVG; at most 256 KiB. |
| `--website`, `--privacy`, `--terms <url>` | Must return HTTP 200 without authentication (redirects are followed and reported). |
| `--support <email\|url>` | Support contact. |
| `--work-email <email>` | Valid address; warns on free consumer domains (gmail.com, outlook.com, …). |
| `--prompt <text>` | Example prompt; repeat the flag for several. |
| `--json` | Machine-readable report on stdout (for CI). |
| `--timeout <ms>` | Per-request timeout, default 10000. |

**Checks**
- **Wire protocol:** an unauthenticated `POST` returns `401` with `WWW-Authenticate: Bearer … resource_metadata="…/.well-known/oauth-protected-resource"`; that metadata is valid RFC 9728 (`resource`, `authorization_servers`); the authorization server metadata is valid RFC 8414 (`issuer`, `authorization_endpoint`, `token_endpoint`, `code_challenge_methods_supported` includes `S256`); with a token, `initialize` → `tools/list` returns at least one tool. It never calls `tools/call`.
- **Origin warnings:** a warning (not a failure) if the advertised `resource` or `issuer` origin differs from the origin you probed. This catches a wrong `PUBLIC_BASE_URL` before deploy.
- **Manual checklist:** fields no outside check can verify (connector name, company, legal name, payments declaration) are listed as a reminder.

**Exit codes:** `0` all required checks pass (warnings allowed), `1` a required check failed, `2` usage error.

## Deploy the reference demo

Build from the repository root with `docker build -f examples/demo/Dockerfile -t create-muse-connector-demo .`. The Node 26 Alpine image listens on port 3000 by default and exposes `GET /healthz`. See the [deployment guide](./examples/demo/README.md) for production configuration and authenticated HTTPS validation.

## Monorepo structure

```
packages/
  cli/         create-muse-connector (scaffolder + muse-validate executable)
  validator/   pre-flight validator: submission assets + live wire protocol
examples/
  demo/        hosted demo connector + one-click OAuth consent
docs/
  ARCHITECTURE.md   packages, request flow, MCP/MSP boundary
  CONNECTIONS.md    every handshake, in order
  TRADEOFFS.md      constraints and deliberate non-goals
CLAUDE.md      rules for coding agents
```

## Docs

[Architecture](./docs/ARCHITECTURE.md) · [Connections](./docs/CONNECTIONS.md) · [Tradeoffs](./docs/TRADEOFFS.md) · [Changelog](./packages/cli/CHANGELOG.md) · [Release checklist](./docs/RELEASE_CHECKLIST.md) · [Agent rules](./CLAUDE.md)
