import Fastify, { type FastifyInstance } from "fastify";
import { hostHeaderValidation, localhostOriginValidation } from "@modelcontextprotocol/fastify";
import { buildOAuthProtectedResourceMetadata, oauthMetadataResponse, type AuthMetadataOptions } from "@modelcontextprotocol/server";
import { InMemoryAccountService } from "./account-service/index.js";
import { READ_SCOPE, type DemoConfig } from "./config.js";
import { PRM_PATH, registerMcpRoute } from "./mcp.js";
import { registerOAuthRoutes } from "./oauth/routes.js";
import { OAuthStore } from "./oauth/store.js";
import { registerPublicRoutes } from "./pages.js";

export interface DemoApp {
  app: FastifyInstance;
  store: OAuthStore;
}

export function buildApp(config: DemoConfig): DemoApp {
  const app = Fastify();
  const store = new OAuthStore(config.now);
  const accounts = new InMemoryAccountService();

  // Platform probes can use the internal Host header.
  app.get("/healthz", async () => ({ ok: true }));

  const publicHost = new URL(config.baseUrl).hostname;
  const loopback = ["localhost", "127.0.0.1", "[::1]"];
  const local = loopback.includes(publicHost);

  const metadataOptions: AuthMetadataOptions = {
    oauthMetadata: {
      issuer: config.baseUrl,
      authorization_endpoint: `${config.baseUrl}/authorize`,
      token_endpoint: `${config.baseUrl}/token`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post"],
      scopes_supported: [READ_SCOPE],
      authorization_response_iss_parameter_supported: true,
    },
    resourceServerUrl: new URL(`${config.baseUrl}/mcp`),
    scopesSupported: [READ_SCOPE],
    resourceName: "Muse demo connector",
    dangerouslyAllowInsecureIssuerUrl: new URL(config.baseUrl).protocol === "http:",
  };

  app.register(async (connector) => {
    connector.addHook("onRequest", hostHeaderValidation(local ? loopback : [publicHost]));
    if (local) connector.addHook("onRequest", localhostOriginValidation());

    // Discovery documents are public; they are registered before and independently of the /mcp auth gate.
    connector.get("/.well-known/*", async (request, reply) => {
      const web = oauthMetadataResponse(new Request(new URL(request.url, config.baseUrl)), metadataOptions);
      if (!web) return reply.status(404).send({ error: "not_found" });
      reply.status(web.status);
      web.headers.forEach((value, name) => reply.header(name, value));
      return reply.send(await web.text());
    });
    // Bare path advertised in the 401 challenge; same document as the path-aware /mcp variant.
    connector.get(PRM_PATH, async (_request, reply) => reply.send(buildOAuthProtectedResourceMetadata(metadataOptions)));

    registerPublicRoutes(connector, config.baseUrl);
    registerOAuthRoutes(connector, config, store);
    registerMcpRoute(connector, config, store, accounts);
  });
  return { app, store };
}
