# Tradeoffs, constraints, and non-goals

Muse platform claims were checked against the public Connector guidelines on 2026-11-23; see [VERIFIED.md](./VERIFIED.md) for quotes and what is still open.

## Muse Guideline 1.2: public-page wrappers fail

Guideline 1.2 ("Add value beyond the browser") says Muse can already browse websites, and that "a wrapper around public pages or a list of links alone is not enough". A read-only connector can qualify when the information is the outcome, such as an account report. Consequences for this project:
- The demo must do **authenticated, outcome-first work**: it reads a user's account data behind OAuth and returns a finished answer (a structured account report), not raw pages.
- The scaffolder's example tool follows the same shape, so a new connector starts from something reviewable, not from a wrapper that would be rejected.
- Cost: the demo needs a fake account service and an OAuth server, which is more code than a trivial tool. That is the point; it is the thing being demonstrated.

## Validation and review

The validator checks submission assets and the wire protocol. The public demo can be tried directly, and any directory submission is a separate process.

## Why no PyPI wrapper

A Python port would double the surface to maintain (packaging, templates, tests, docs) for a platform whose connectors are hosted servers. Language of the connector's implementation does not matter to Muse; only the wire protocol does. The validator already tests any language's server over HTTP, which serves Python authors without a second scaffolder. Revisit only if there is concrete demand.

## Security and least privilege

- Default and only scope is `read:account` (Read Only). No write tools, no scope upgrade path in v1.
- Tools are annotated read-only and must not mutate state; the validator never calls `tools/call`.
- Tokens are opaque, short-lived, audience-bound; codes are single-use PKCE.
- The demo and starter use one-click consent for a single fictional account. A connector that accesses real account data must authenticate the user and bind consent and tokens to that identity.
- No real third-party credentials in the repo or demo. The demo account service is local and fictional.
- Known gap: the demo's OAuth server is not production-grade (in-memory stores, no rate limiting, no revocation UI). Docs say so plainly.

## Minimal-dependency tradeoffs

Wins: small install, fast `npx`, few supply-chain risks, easy audit, fewer breakages from upstream churn.

Costs:
- We hand-write small pieces (arg parsing via `util.parseArgs`, image dimension reading for PNG/SVG, HTML consent page, token store) that a library would cover. Each is small, tested, and limited to what we need; they are not general-purpose.
- PNG/SVG dimension parsing is minimal: PNG from the IHDR chunk, SVG from `width`/`height`/`viewBox`. Exotic files may be misjudged; the validator reports "could not determine" rather than guessing.
- Latest-only versions mean upstream breaking changes land on us quickly, and `@modelcontextprotocol/*` v2 may still move. We pin exact resolved versions in lockfiles and record what we verified.

## Deliberate non-goals

- Write/mutating tools, multiple scopes, or per-tool scope granularity.
- A hosted multi-tenant connector service.
- Replacing Muse's own review: the validator catches known failure classes only, and a pass does not imply approval.
- A UI framework for the consent screen; it is server-rendered HTML with one stylesheet.
- Supporting `@muse-code/sdk` at runtime (see the MCP/MSP boundary in `CLAUDE.md`).
