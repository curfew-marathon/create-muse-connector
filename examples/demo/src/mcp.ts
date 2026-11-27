import type { FastifyInstance, FastifyReply } from "fastify";
import { NodeStreamableHTTPServerTransport } from "@modelcontextprotocol/node";
import {
  McpServer,
  OAuthError,
  OAuthErrorCode,
  bearerAuthChallengeResponse,
  verifyBearerToken,
  type AuthInfo,
  type OAuthTokenVerifier,
} from "@modelcontextprotocol/server";
import { READ_SCOPE, type DemoConfig } from "./config.js";
import type { OAuthStore } from "./oauth/store.js";
import type { AccountService } from "./account-service/index.js";
import { ACCOUNT_REPORT_TOOL, accountReportSchema, getAccountReport } from "./tools.js";

export const PRM_PATH = "/.well-known/oauth-protected-resource";

export function createMcpServer(accounts: AccountService): McpServer {
  const server = new McpServer({ name: "musekit-demo", version: "0.0.0" });
  server.registerTool(
    ACCOUNT_REPORT_TOOL,
    {
      title: "Account report",
      description: "Reports the linked account’s status, invoices needing attention, and recent activity and invoices.",
      outputSchema: accountReportSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (ctx) => getAccountReport(accounts, ctx.http?.authInfo),
  );
  return server;
}

function tokenVerifier(config: DemoConfig, store: OAuthStore): OAuthTokenVerifier {
  return {
    async verifyAccessToken(token: string): Promise<AuthInfo> {
      const record = store.getToken(token);
      if (!record) throw new OAuthError(OAuthErrorCode.InvalidToken, "Unknown or revoked token.");
      // Enforced with the injected clock; the SDK helper below re-checks against real time.
      if (record.expiresAt <= config.now()) throw new OAuthError(OAuthErrorCode.InvalidToken, "Token expired.");
      return {
        token,
        clientId: record.clientId,
        scopes: record.scopes,
        extra: { userId: record.userId },
        resource: new URL(record.resource),
        // The bearer helper requires seconds since epoch and rejects tokens at or past it.
        expiresAt: Math.floor(record.expiresAt / 1000),
      };
    },
  };
}

async function sendWebResponse(reply: FastifyReply, response: Response): Promise<FastifyReply> {
  reply.status(response.status);
  response.headers.forEach((value, name) => reply.header(name, value));
  return reply.send(await response.text());
}

export function registerMcpRoute(app: FastifyInstance, config: DemoConfig, store: OAuthStore, accounts: AccountService): void {
  const resourceUrl = new URL(`${config.baseUrl}/mcp`);
  const authOptions = {
    verifier: tokenVerifier(config, store),
    requiredScopes: [READ_SCOPE],
    resourceMetadataUrl: `${config.baseUrl}${PRM_PATH}`,
    expectedResource: resourceUrl,
  };

  app.route({
    method: ["GET", "POST", "DELETE"],
    url: "/mcp",
    handler: async (request, reply) => {
      // The auth gate runs before the transport ever sees the request.
      let authInfo: AuthInfo;
      try {
        authInfo = await verifyBearerToken(request.headers.authorization, authOptions);
      } catch (error) {
        return sendWebResponse(reply, bearerAuthChallengeResponse(error, authOptions));
      }

      // Stateless server: no standalone SSE stream and no sessions to terminate.
      if (request.method !== "POST") {
        return reply
          .status(405)
          .header("allow", "POST")
          .send({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null });
      }

      // One server + transport per request (stateless mode).
      const server = createMcpServer(accounts);
      const transport = new NodeStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      await server.connect(transport);
      reply.raw.on("close", () => {
        void transport.close();
        void server.close();
      });

      // The node transport forwards `req.auth` to tool handlers as authInfo.
      (request.raw as typeof request.raw & { auth?: AuthInfo }).auth = authInfo;
      reply.hijack();
      await transport.handleRequest(request.raw, reply.raw, request.body);
    },
  });
}
