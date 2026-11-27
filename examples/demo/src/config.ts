/** The only scope this connector issues or accepts. */
export const READ_SCOPE = "read:account";

export interface StaticClient {
  clientId: string;
  clientSecret: string;
  /** Exact-match allowlist; no wildcards, no prefix matching. */
  redirectUris: string[];
}

export interface DemoConfig {
  /** Public origin of this server, no trailing slash. Used for issuer, resource and metadata URLs. */
  baseUrl: string;
  clients: StaticClient[];
  /** Milliseconds since epoch; injectable so tests can expire codes and tokens. */
  now: () => number;
  codeTtlSeconds: number;
  tokenTtlSeconds: number;
}

export interface RuntimeConfig {
  config: DemoConfig;
  host: string;
  port: number;
}

// Dev-only defaults let `npm run dev` work with zero setup.
const DEV_CLIENT_ID = "muse-demo";
const DEV_CLIENT_SECRET = "dev-only-secret-change-me";
const DEV_REDIRECT_URI = "http://127.0.0.1:8976/callback";

export function configFromEnv(env: NodeJS.ProcessEnv = process.env): RuntimeConfig {
  const production = env["NODE_ENV"] === "production";
  const port = Number(env["PORT"] ?? "3000");
  const host = env["HOST"] ?? "0.0.0.0";

  const required = (name: string, fallback: string): string => {
    const value = env[name];
    if (value) return value;
    if (production) throw new Error(`${name} is required when NODE_ENV=production`);
    return fallback;
  };

  const configuredUrl = env["PUBLIC_BASE_URL"] || env["DEMO_BASE_URL"];
  if (production && !configuredUrl) throw new Error("PUBLIC_BASE_URL is required when NODE_ENV=production");
  const publicUrl = new URL(configuredUrl || `http://127.0.0.1:${port}`);
  const baseUrl = publicUrl.origin;
  if (!["https:", "http:"].includes(publicUrl.protocol) || publicUrl.href !== `${baseUrl}/`) {
    throw new Error("PUBLIC_BASE_URL must be an HTTP or HTTPS origin.");
  }
  if (production && publicUrl.protocol !== "https:") throw new Error("PUBLIC_BASE_URL must use HTTPS in production.");
  const redirectUris = required("DEMO_REDIRECT_URIS", DEV_REDIRECT_URI)
    .split(",")
    .map((uri) => uri.trim())
    .filter(Boolean);
  if (redirectUris.length === 0 || redirectUris.some((uri) => {
    const redirect = new URL(uri);
    return redirect.hash || redirect.username || redirect.password ||
      (redirect.protocol !== "https:" && (production || redirect.protocol !== "http:"));
  })) throw new Error("DEMO_REDIRECT_URIS must contain valid callback URLs (HTTPS in production).");

  const clientId = required("DEMO_CLIENT_ID", DEV_CLIENT_ID);
  const clientSecret = required("DEMO_CLIENT_SECRET", DEV_CLIENT_SECRET);
  if (production && clientSecret === DEV_CLIENT_SECRET) throw new Error("Set a unique DEMO_CLIENT_SECRET in production.");

  return {
    host,
    port,
    config: {
      baseUrl,
      clients: [
        {
          clientId,
          clientSecret,
          redirectUris,
        },
      ],
      now: Date.now,
      codeTtlSeconds: 120,
      tokenTtlSeconds: 3600,
    },
  };
}
