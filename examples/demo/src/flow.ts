import { configFromEnv } from "./config.js";
import { initializeMessage, linkAccount, mcpPost } from "./flow-client.js";
import { linkInBrowser } from "./link-in-browser.js";
import { ACCOUNT_REPORT_TOOL } from "./tools.js";

const { config } = configFromEnv();
const mode = process.argv[2];
const linkInBrowserMode = mode === "--link";
const reportOnly = mode === "--report";
const baseUrl = (process.argv[linkInBrowserMode || reportOnly ? 3 : 2] ?? config.baseUrl).replace(/\/+$/, "");
const client = config.clients[0]!;

const link = linkInBrowserMode ? linkInBrowser : linkAccount;
const tokens = await link({
  baseUrl,
  clientId: client.clientId,
  clientSecret: client.clientSecret,
  redirectUri: client.redirectUris[0]!,
});

const init = await mcpPost(baseUrl, tokens.access_token, initializeMessage);
if (init.status !== 200 || !init.body?.result) throw new Error(`initialize failed (${init.status}).`);
const initialized = await mcpPost(baseUrl, tokens.access_token, { jsonrpc: "2.0", method: "notifications/initialized" });
if (initialized.status !== 202) throw new Error(`initialized notification failed (${initialized.status}).`);

if (!reportOnly && !linkInBrowserMode) {
  console.log(`token issued: scope=${tokens.scope} expires_in=${tokens.expires_in}`);
  console.log(`initialize -> ${init.status} server=${init.body.result.serverInfo.name}`);
  const list = await mcpPost(baseUrl, tokens.access_token, { jsonrpc: "2.0", id: 2, method: "tools/list" });
  if (list.status !== 200 || !list.body?.result) throw new Error(`tools/list failed (${list.status}).`);
  console.log(`tools/list -> ${list.status} tools=${list.body.result.tools.map((t: { name: string }) => t.name).join(",")}`);
}

const call = await mcpPost(baseUrl, tokens.access_token, {
  jsonrpc: "2.0",
  id: 3,
  method: "tools/call",
  params: { name: ACCOUNT_REPORT_TOOL, arguments: {} },
});
const result = call.body?.result;
if (call.status !== 200 || result?.isError || !result?.structuredContent) {
  throw new Error(`${ACCOUNT_REPORT_TOOL} failed (${call.status}).`);
}
if (!reportOnly) console.log(result.content[0]?.text);
console.log(JSON.stringify(result.structuredContent, null, 2));
