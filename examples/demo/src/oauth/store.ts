import { createHash, randomBytes } from "node:crypto";

export interface AuthRequest {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  scope: string;
  resource: string;
  state: string | undefined;
}

interface Pending {
  browserToken: string;
  request: AuthRequest;
  expiresAt: number;
}

export interface AuthCode extends AuthRequest {
  userId: string;
  expiresAt: number;
  used: boolean;
  tokenHashes: string[];
}

export interface AccessToken {
  userId: string;
  clientId: string;
  scopes: string[];
  resource: string;
  expiresAt: number;
}

const random = () => randomBytes(32).toString("base64url");
// Tokens are stored by hash so a memory dump or debug print never exposes a usable credential.
const hash = (value: string) => createHash("sha256").update(value).digest("hex");

/** In-memory OAuth state. Demo-grade: lost on restart, no eviction of expired entries beyond lookup. */
export class OAuthStore {
  private pending = new Map<string, Pending>();
  private codes = new Map<string, AuthCode>();
  private tokens = new Map<string, AccessToken>();

  constructor(private now: () => number) {}

  /** Parks a validated authorization request while the user decides; returns a transaction ID and a separate browser secret. */
  createPending(request: AuthRequest, ttlSeconds: number): { txn: string; browserToken: string } {
    const txn = random();
    const browserToken = random();
    this.pending.set(txn, { request, browserToken, expiresAt: this.now() + ttlSeconds * 1000 });
    return { txn, browserToken };
  }

  takePending(txn: string, browserToken: string): AuthRequest | undefined {
    const entry = this.pending.get(txn);
    if (!entry || entry.browserToken !== browserToken) return undefined;
    this.pending.delete(txn);
    if (this.isExpired(entry)) return undefined;
    return entry.request;
  }

  createCode(request: AuthRequest, userId: string, ttlSeconds: number): string {
    const code = random();
    this.codes.set(hash(code), { ...request, userId, expiresAt: this.now() + ttlSeconds * 1000, used: false, tokenHashes: [] });
    return code;
  }

  getCode(code: string): AuthCode | undefined {
    return this.codes.get(hash(code));
  }

  isExpired(entry: { expiresAt: number }): boolean {
    return entry.expiresAt <= this.now();
  }

  /** Issues a token and remembers it against its code so a replayed code can revoke it. */
  issueToken(code: AuthCode, ttlSeconds: number): { token: string; expiresIn: number } {
    const token = random();
    const tokenHash = hash(token);
    this.tokens.set(tokenHash, {
      userId: code.userId,
      clientId: code.clientId,
      scopes: code.scope.split(" "),
      resource: code.resource,
      expiresAt: this.now() + ttlSeconds * 1000,
    });
    code.tokenHashes.push(tokenHash);
    return { token, expiresIn: ttlSeconds };
  }

  revokeTokensOf(code: AuthCode): void {
    for (const tokenHash of code.tokenHashes) this.tokens.delete(tokenHash);
    code.tokenHashes = [];
  }

  getToken(token: string): AccessToken | undefined {
    return this.tokens.get(hash(token));
  }

  /** Test seam: register a token with arbitrary claims (wrong audience, no scope, ...). */
  putToken(token: string, value: AccessToken): void {
    this.tokens.set(hash(token), value);
  }
}
