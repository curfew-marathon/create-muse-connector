import { createServer } from "node:net";
import { buildApp, type DemoApp } from "./app.js";
import type { DemoConfig } from "./config.js";
import type { FlowOptions } from "./flow-client.js";

export const CLIENT_ID = "test-client";
export const CLIENT_SECRET = "test-secret";
export const REDIRECT_URI = "http://127.0.0.1:9999/callback";

export interface TestServer extends DemoApp {
  baseUrl: string;
  flow: FlowOptions;
  clock: { now: number };
  close: () => Promise<void>;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });
}

/** Starts the demo on an ephemeral port with a controllable clock. */
export async function startTestServer(): Promise<TestServer> {
  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  // Starts at real time: the SDK bearer helper also checks expiry against Date.now().
  const clock = { now: Date.now() };
  const config: DemoConfig = {
    baseUrl,
    clients: [{ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, redirectUris: [REDIRECT_URI] }],
    now: () => clock.now,
    codeTtlSeconds: 120,
    tokenTtlSeconds: 3600,
  };
  const built = buildApp(config);
  await built.app.listen({ host: "127.0.0.1", port });
  return {
    ...built,
    baseUrl,
    clock,
    flow: { baseUrl, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, redirectUri: REDIRECT_URI },
    close: () => built.app.close(),
  };
}
