import { buildApp } from "./app.js";
import { configFromEnv } from "./config.js";

const { config, host, port } = configFromEnv();
const { app } = buildApp(config);
await app.listen({ host, port });
console.log(`demo connector: ${config.baseUrl}/mcp (client_id=${config.clients[0]?.clientId})`);
