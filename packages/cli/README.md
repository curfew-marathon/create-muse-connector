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

Muse needs a public HTTPS deployment for this Custom Connector setup. Deploy the reference demo from `examples/demo/Dockerfile` on Fly.io, Render, or Railway. Localhost is for local testing with `muse-validate` and Claude Code. [Deployment guide](https://github.com/curfew-marathon/create-muse-connector/blob/main/examples/demo/README.md)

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

See the [verification matrix](https://github.com/curfew-marathon/create-muse-connector/blob/main/docs/VERIFIED.md) for Node 22, 24, and 26 test results, the SDK boundary guard, the local Docker smoke test, and a wire probe of the published package.

## Deploy and run the full validator

For production, set `NODE_ENV=production` and configure `PUBLIC_BASE_URL`, `DEMO_CLIENT_ID`, `DEMO_CLIENT_SECRET`, and `DEMO_REDIRECT_URIS`. Build with `npm run build` and start with `npm start` behind an HTTPS proxy that preserves the public Host header. See the generated README for deployment and submission asset checks.

```sh
npx --yes --package=create-muse-connector -- muse-validate --help
```
