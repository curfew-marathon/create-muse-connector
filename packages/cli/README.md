# create-muse-connector: TypeScript MCP starter for Muse Connector Platform

A TypeScript starter kit and pre-flight validator for remote Model Context Protocol (MCP) servers on the Muse Connector Platform. Use `create-muse-connector` to scaffold a Fastify server over Streamable HTTP and `muse-validate` to check it before you share it.

## 60-second quickstart

Requires Node.js 22 or later. After the npm release, scaffold and start the server:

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

## Test in Claude Code

With the local server running, run these commands from `my-connector`. Enter `dev-only-secret-change-me` at the client secret prompt.

```sh
claude mcp add --transport http --client-id muse-demo --client-secret --callback-port 8976 \
  muse-demo http://127.0.0.1:3000/mcp
claude mcp login muse-demo
```

Approve Read Only access in the browser, then ask Claude Code “What needs attention on my demo account?” [Claude Code MCP setup](https://code.claude.com/docs/en/mcp#use-pre-configured-oauth-credentials)

## Test as a Custom Connector in Muse

Use a publicly reachable HTTPS deployment. Ask Muse:

> Create a Custom Connector named Muse Demo for the Streamable HTTP MCP endpoint https://connector.example.com/mcp.

Replace the example origin with yours. If the setup offers static OAuth client credentials, give it your configured client ID and secret through the credential prompt. Add the exact callback URI provided by the client to `DEMO_REDIRECT_URIS` on the server. The starter requires a pre-registered OAuth client. When the consent screen opens, approve Read Only access and ask “What needs attention on my demo account?” [Meta Help Center](https://www.meta.com/en-gb/help/superintelligence/1687253048996149/)

## What's included

| Feature | Details |
|---|---|
| Fastify and MCP TypeScript SDK v2 | Hosted Streamable HTTP endpoint at `/mcp` |
| OAuth 2.1 | Authorization code with PKCE S256, RFC 9728 protected resource discovery, and RFC 8414 authorization server metadata |
| One-click Read Only consent | `read:account` scope and a fictional account report from `get_account_report` |
| Public pages and icon | Landing page, Privacy Policy, Terms of Service, support page, and a 512 × 512 SVG icon |
| `muse-validate` | Pre-flight checks for the live MCP endpoint, OAuth discovery, and submission assets |

This kit builds the hosted MCP server. `@muse-code/sdk` is a client SDK reserved for optional end-to-end test harnesses and is absent from connector runtime code, generated projects, and the validator.

## Deploy and run the full validator

For production, set `NODE_ENV=production` and configure `PUBLIC_BASE_URL`, `DEMO_CLIENT_ID`, `DEMO_CLIENT_SECRET`, and `DEMO_REDIRECT_URIS`. Build with `npm run build` and start with `npm start` behind an HTTPS proxy that preserves the public Host header. See the generated README for deployment and submission asset checks.

```sh
npx --yes --package=create-muse-connector -- muse-validate --help
```
