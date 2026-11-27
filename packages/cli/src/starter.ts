export const environment = `# Local defaults. Export these values in the shell or configure them in your host.
PORT=3000
HOST=127.0.0.1
PUBLIC_BASE_URL=http://127.0.0.1:3000
DEMO_CLIENT_ID=muse-demo
DEMO_CLIENT_SECRET=dev-only-secret-change-me
DEMO_REDIRECT_URIS=http://127.0.0.1:8976/callback
`;

export const gitignore = `node_modules/
dist/
.env
.env.*
!.env.example
`;

export const readme = (name: string) => `# ${name}

A read-only Muse connector for a fictional account. The OAuth consent screen,
account report, and submission pages run on the same Fastify server.

## Run locally

Requires Node.js 22 or later. The scaffolder installs dependencies by default.
Run \`npm install\` first if you scaffolded with \`--no-install\`.

\`\`\`sh
npm test
npm run dev
\`\`\`

Add tests under \`test/\` using a \`.test.js\`, \`.test.cjs\`, or \`.test.mjs\` suffix.
Open http://127.0.0.1:3000 for the landing page. In a second terminal,
run \`npm run demo:link\` and open the printed URL. Select **Continue as Demo User - Read Only**
to print the report in the terminal. The command checks the OAuth callback and
exchanges the code with PKCE S256. Run \`npm run -s demo:report\` for a programmatic walkthrough.

## Validate the connector

With the server running, use the \`muse-validate\` executable shipped with
\`create-muse-connector\`. For an unpublished build, set \`MUSE_CLI_PACKAGE\` to the
absolute path of the scaffolder tarball you used to generate this project.

\`\`\`sh
MUSE_VALIDATE_TOKEN="$(npm run -s demo:token)" &&
  test -n "$MUSE_VALIDATE_TOKEN" &&
  MUSE_VALIDATE_TOKEN="$MUSE_VALIDATE_TOKEN" npx --yes --package="${"$"}{MUSE_CLI_PACKAGE:-create-muse-connector}" -- muse-validate \\
    http://127.0.0.1:3000/mcp --allow-http --icon http://127.0.0.1:3000/icon.svg \\
    --website http://127.0.0.1:3000/ --privacy http://127.0.0.1:3000/privacy \\
    --terms http://127.0.0.1:3000/terms --support http://127.0.0.1:3000/support \\
    --work-email review@example.com --prompt "What needs attention on my demo account?"
\`\`\`

The loopback support URL produces an HTTP warning. Use your app’s actual support
URL and work email for submission.

## Host the demo connector

- Run \`npm ci && npm run build\` and serve \`npm start\` behind an HTTPS reverse proxy
  that preserves the public Host header. Include the \`data/\` and \`public/\` directories in the deployment.
- Set \`NODE_ENV=production\`, \`PUBLIC_BASE_URL\` to the external HTTPS origin, and
  \`DEMO_CLIENT_ID\`, \`DEMO_CLIENT_SECRET\`, and \`DEMO_REDIRECT_URIS\` to your registered
  client credentials and exact HTTPS callbacks. Separate multiple callbacks with commas.
  See \`.env.example\` for the local settings.
- Run one server instance. OAuth transactions, codes, and token records live in memory
  and restart clears them.
- The starter grants access to the same fictional user on each approval. For real
  account data, implement \`AccountService\` with your data source, bind consent to your
  authenticated user, and update the landing, legal, and support copy.
`;

export const smokeTest = `import assert from "node:assert/strict";
import { test } from "node:test";
import { buildApp } from "../dist/app.js";
import { configFromEnv, READ_SCOPE } from "../dist/config.js";
import { DEMO_USER_ID, InMemoryAccountService } from "../dist/account-service/index.js";
import { getAccountReport } from "../dist/tools.js";

test("public assets resolve and the MCP endpoint requires authorization", async () => {
  const { config } = configFromEnv({});
  const { app } = buildApp(config);
  try {
    for (const url of ["/", "/privacy", "/terms", "/support", "/icon.svg", "/healthz"]) {
      assert.equal((await app.inject({ url })).statusCode, 200, url);
    }
    const response = await app.inject({ method: "POST", url: "/mcp", payload: {} });
    assert.equal(response.statusCode, 401);
    assert.match(response.headers["www-authenticate"], /oauth-protected-resource/);
  } finally {
    await app.close();
  }
});

test("the sample report is available only with the read scope", () => {
  const accounts = new InMemoryAccountService();
  const auth = { token: "local-test", clientId: "local-test", extra: { userId: DEMO_USER_ID } };
  assert.equal(getAccountReport(accounts, { ...auth, scopes: [] }).isError, true);
  const result = getAccountReport(accounts, { ...auth, scopes: [READ_SCOPE] });
  assert.equal(result.structuredContent.accountId, "demo-001");
});

test("production requires HTTPS and configured OAuth credentials", () => {
  const env = { NODE_ENV: "production", PUBLIC_BASE_URL: "https://connector.example" };
  assert.throws(() => configFromEnv({ NODE_ENV: "production" }), /PUBLIC_BASE_URL/);
  assert.throws(() => configFromEnv({ ...env, PUBLIC_BASE_URL: "http://connector.example" }), /HTTPS/);
  assert.throws(() => configFromEnv({ ...env, DEMO_REDIRECT_URIS: "http://client.example/cb" }), /HTTPS/);
  const result = configFromEnv({
    ...env,
    DEMO_CLIENT_ID: "example-client",
    DEMO_CLIENT_SECRET: "example-explicit-configuration",
    DEMO_REDIRECT_URIS: "https://client.example/cb",
  });
  assert.equal(result.config.baseUrl, env.PUBLIC_BASE_URL);
  assert.deepEqual(result.config.clients[0].redirectUris, ["https://client.example/cb"]);
});
`;
