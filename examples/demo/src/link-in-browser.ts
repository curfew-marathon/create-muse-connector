import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { authorizeUrl, exchangeCallback, newPkce, type FlowOptions, type Tokens } from "./flow-client.js";

export async function linkInBrowser(options: FlowOptions): Promise<Tokens> {
  const callback = new URL(options.redirectUri);
  if (callback.protocol !== "http:" || callback.hostname !== "127.0.0.1" || !callback.port) {
    throw new Error("demo:link requires a registered http://127.0.0.1 callback with an explicit port.");
  }
  const { verifier, challenge } = newPkce();
  const state = randomBytes(32).toString("base64url");
  const listener = createServer();
  const result = new Promise<URL>((resolve) => {
    listener.on("request", (request, response) => {
      const url = new URL(request.url ?? "/", callback.origin);
      response.setHeader("content-type", "text/plain; charset=utf-8");
      response.setHeader("cache-control", "no-store");
      if (request.method !== "GET" || url.pathname !== callback.pathname || url.origin !== callback.origin) {
        response.writeHead(404).end("Not found.");
        return;
      }
      if (url.searchParams.get("state") !== state || url.searchParams.get("iss") !== options.baseUrl) {
        response.writeHead(400).end("The callback could not be verified.");
        return;
      }
      response.end("Consent received. Return to the terminal for the account report.");
      resolve(url);
    });
  });
  listener.listen(Number(callback.port), callback.hostname);
  await once(listener, "listening");
  console.log(`Open this URL in your browser:\n${authorizeUrl(options, challenge, state)}`);
  try {
    return await exchangeCallback(options, await result, state, verifier);
  } finally {
    listener.close();
  }
}
