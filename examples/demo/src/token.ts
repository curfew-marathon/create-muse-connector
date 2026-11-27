// `npm run -s demo:token -w examples/demo [baseUrl]`: link as the demo user and print only the access token.
import { configFromEnv } from "./config.js";
import { linkAccount } from "./flow-client.js";

const { config } = configFromEnv();
const client = config.clients[0]!;
const tokens = await linkAccount({
  baseUrl: (process.argv[2] ?? config.baseUrl).replace(/\/+$/, ""),
  clientId: client.clientId,
  clientSecret: client.clientSecret,
  redirectUri: client.redirectUris[0]!,
});
console.log(tokens.access_token);
