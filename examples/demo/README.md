# Deploy the demo connector

Set the build context to the repository root and the Dockerfile path to
`examples/demo/Dockerfile`. The Node 26 Alpine image runs as the non-root
`node` user. Build it locally from the repository root.

```sh
docker build -f examples/demo/Dockerfile -t create-muse-connector-demo .
```

Use one instance because the OAuth store is in memory. Terminate TLS at the
hosting proxy and preserve the public `Host` header for connector requests.
Set the platform's HTTP health check to `GET /healthz`. It returns
`200 {"ok":true}` without OAuth and accepts internal probe hosts.

The server binds to `HOST` (default `0.0.0.0`) and `PORT` (default `3000`).
Use the port supplied by the host if it sets one. For a deployment without Docker,
run `npm ci` and `npm run build` at the repository root, then
`npm start -w examples/demo`. Set `NODE_ENV=production` on the host. The image sets
it automatically.

| Required production variable | Value |
|---|---|
| `PUBLIC_BASE_URL` | Public HTTPS origin, without an endpoint path. OAuth discovery and the MCP resource audience use this origin. |
| `DEMO_CLIENT_ID` | The registered OAuth client ID used by your MCP client. |
| `DEMO_CLIENT_SECRET` | A unique OAuth client secret. Store it in the host's secret settings. |
| `DEMO_REDIRECT_URIS` | The client's exact HTTPS callback URL, or a comma-separated allowlist. |

## Validate the live HTTPS demo

In a local shell, export the same four production variables and export
`WORK_EMAIL` with your submission work address. Run from the repository root.

```sh
npm ci
npm run build
DEMO_ORIGIN="${PUBLIC_BASE_URL%/}"
curl -fsS "$DEMO_ORIGIN/healthz"
MUSE_VALIDATE_TOKEN=$(NODE_ENV=production npm run -s demo:token -w examples/demo) &&
  test -n "$MUSE_VALIDATE_TOKEN" &&
  MUSE_VALIDATE_TOKEN="$MUSE_VALIDATE_TOKEN" npm run -s validate -- \
    "$DEMO_ORIGIN/mcp" --json \
    --icon "$DEMO_ORIGIN/icon.svg" --website "$DEMO_ORIGIN/" \
    --privacy "$DEMO_ORIGIN/privacy" --terms "$DEMO_ORIGIN/terms" \
    --support "$DEMO_ORIGIN/support" --work-email "$WORK_EMAIL" \
    --prompt "What needs attention on my demo account?"
unset MUSE_VALIDATE_TOKEN
```

The token helper exchanges a PKCE code using the first configured redirect URI.
The validator checks the public OAuth metadata, authenticates to `/mcp`, and checks
the icon and public pages. Confirm zero failures, zero skips, and no issuer or
resource origin warnings.
