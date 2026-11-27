import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { deflateSync } from "node:zlib";

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf: Buffer) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type: string, data: Buffer) => {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
};

/** A structurally valid PNG. `padTo` appends a tEXt chunk so the file is exactly that many bytes. */
export function makePng(width: number, height: number, padTo?: number): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 0, 0, 0, 0], 8); // 8-bit grayscale
  // One scanline of zeros is enough for header-level checks; pixel data is never decoded here.
  const parts = [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.alloc(8)))];
  const end = chunk("IEND", Buffer.alloc(0));
  let png = Buffer.concat([...parts, end]);
  if (padTo !== undefined) {
    const extra = padTo - png.length - 12;
    if (extra < 0) throw new Error("padTo is smaller than the base PNG");
    png = Buffer.concat([...parts, chunk("tEXt", Buffer.alloc(extra, 0x61)), end]);
  }
  return png;
}

export const makeSvg = (attrs = 'width="512" height="512"', body = '<rect width="10" height="10"/>') =>
  Buffer.from(`<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${body}</svg>\n`);

export interface Fake {
  /** MCP endpoint URL. */
  endpoint: string;
  base: string;
  /** Every JSON-RPC method received on /mcp with any bearer token. */
  methods: string[];
  /** Every request path received, in order. */
  requests: string[];
  close: () => Promise<void>;
}

export interface FakeOptions {
  challenge?: "ok" | "200" | "no-header" | "basic" | "no-metadata-param" | "wrong-path" | "foreign-origin";
  prm?: "ok" | "404" | "bad-json" | "no-servers" | "foreign-resource";
  asm?: "ok" | "404" | "no-s256" | "issuer-mismatch" | "no-token-endpoint" | "foreign-issuer";
  tools?: "ok" | "empty" | "writable" | "error";
  /** Extra static routes: path -> response. */
  routes?: Record<string, { status?: number; type?: string; body?: Buffer | string; location?: string }>;
}

export const GOOD_TOKEN = "good-token";

const open: Fake[] = [];
/** Closes every fake started since the last call; tests that start several must not leak servers. */
export async function closeFakes(): Promise<void> {
  await Promise.all(open.splice(0).map((f) => f.close()));
}

/** A configurable fake connector; each option breaks exactly one thing. */
export async function startFake(options: FakeOptions = {}): Promise<Fake> {
  const o = { challenge: "ok", prm: "ok", asm: "ok", tools: "ok", ...options };
  const methods: string[] = [];
  const requests: string[] = [];
  let base = "";

  const json = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { "content-type": "application/json", ...headers });
    res.end(typeof body === "string" ? body : JSON.stringify(body));
  };

  const handler = async (req: IncomingMessage, res: ServerResponse) => {
    const path = (req.url ?? "/").split("?")[0]!;
    requests.push(path);

    const custom = o.routes?.[path];
    if (custom) {
      res.writeHead(custom.status ?? 200, { ...(custom.type ? { "content-type": custom.type } : {}), ...(custom.location ? { location: custom.location } : {}) });
      return res.end(custom.body);
    }

    if (path === "/.well-known/oauth-protected-resource") {
      if (o.prm === "404") return json(res, 404, {});
      if (o.prm === "bad-json") return json(res, 200, "{nope");
      return json(res, 200, {
        resource: o.prm === "foreign-resource" ? "https://elsewhere.example/mcp" : `${base}/mcp`,
        ...(o.prm === "no-servers" ? {} : { authorization_servers: [base] }),
      });
    }

    if (path === "/.well-known/oauth-authorization-server") {
      if (o.asm === "404") return json(res, 404, {});
      return json(res, 200, {
        issuer: o.asm === "issuer-mismatch" ? "https://other.example" : o.asm === "foreign-issuer" ? base : base,
        authorization_endpoint: `${base}/authorize`,
        ...(o.asm === "no-token-endpoint" ? {} : { token_endpoint: `${base}/token` }),
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code"],
        code_challenge_methods_supported: o.asm === "no-s256" ? ["plain"] : ["S256"],
      });
    }

    if (path === "/mcp" && req.method === "POST") {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const message = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as { id?: number; method?: string };
      if (message.method) methods.push(message.method);

      if (req.headers.authorization !== `Bearer ${GOOD_TOKEN}`) {
        const prm = `${base}/.well-known/oauth-protected-resource`;
        const headers: Record<string, string> = {};
        if (o.challenge === "200") return json(res, 200, { jsonrpc: "2.0", id: message.id, result: {} });
        if (o.challenge === "ok") headers["www-authenticate"] = `Bearer resource_metadata="${prm}"`;
        if (o.challenge === "basic") headers["www-authenticate"] = `Basic realm="x"`;
        if (o.challenge === "no-metadata-param") headers["www-authenticate"] = `Bearer realm="x"`;
        if (o.challenge === "wrong-path") headers["www-authenticate"] = `Bearer resource_metadata="${base}/.well-known/something-else"`;
        if (o.challenge === "foreign-origin") headers["www-authenticate"] = `Bearer resource_metadata="https://elsewhere.example/.well-known/oauth-protected-resource"`;
        return json(res, 401, { error: "unauthorized" }, headers);
      }

      if (message.method === "initialize") {
        return json(res, 200, { jsonrpc: "2.0", id: message.id, result: { protocolVersion: "2025-11-25", capabilities: { tools: {} }, serverInfo: { name: "fake", version: "0" } } });
      }
      if (message.method === "notifications/initialized") {
        res.writeHead(202);
        return res.end();
      }
      if (message.method === "tools/list") {
        if (o.tools === "error") return json(res, 200, { jsonrpc: "2.0", id: message.id, error: { code: -32603, message: "boom" } });
        const tools =
          o.tools === "empty"
            ? []
            : [{ name: "read_thing", inputSchema: { type: "object" }, annotations: { readOnlyHint: o.tools !== "writable" } }];
        return json(res, 200, { jsonrpc: "2.0", id: message.id, result: { tools } });
      }
      return json(res, 200, { jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "method not found" } });
    }

    res.writeHead(404);
    res.end();
  };

  const server: Server = createServer((req, res) => void handler(req, res));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const fake: Fake = {
    endpoint: `${base}/mcp`,
    base,
    methods,
    requests,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
  open.push(fake);
  return fake;
}
