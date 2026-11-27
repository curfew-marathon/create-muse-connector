import { readFileSync } from "node:fs";
import type { FastifyInstance, FastifyReply } from "fastify";
import { READ_SCOPE } from "./config.js";

const htmlEscape = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function layout(title: string, body: string, consent = false): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} | Muse Demo Connector</title>
  <link rel="icon" href="/icon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/styles.css">
</head>
<body>
  <div class="shell${consent ? " shell--consent" : ""}">
    <header><a class="brand" href="/"><img src="/icon.svg" width="32" height="32" alt="">Muse Demo Connector</a></header>
    <main><article class="panel">
      <h1>${title}</h1>
      ${body}
    </article></main>
    <footer><nav aria-label="Legal and support">
      <a href="/privacy">Privacy Policy</a>
      <a href="/terms">Terms of Service</a>
      <a href="/support">Support</a>
    </nav></footer>
  </div>
</body>
</html>`;
}

function sendHtml(reply: FastifyReply, html: string, formAction = "'none'"): FastifyReply {
  return reply
    .type("text/html; charset=utf-8")
    // Keep the browser's Origin on same-origin form POSTs for the SDK's origin guard.
    .header("referrer-policy", formAction === "'none'" ? "no-referrer" : "strict-origin")
    .header("content-security-policy", `default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action ${formAction}`)
    .header("x-content-type-options", "nosniff")
    .send(html);
}

export function renderConsent(reply: FastifyReply, clientId: string, txn: string, redirectUri: string): FastifyReply {
  return sendHtml(reply, layout("Link the demo account", `
      <dl><dt>Requesting client</dt><dd>${htmlEscape(clientId)}</dd></dl>
      <section class="permission">
        <h2>Read Only <code>(${READ_SCOPE})</code></h2>
        <p>View the demo account’s status, items needing attention, recent activity, and invoices.</p>
        <p class="secondary">This permission cannot change account settings, pay invoices, or make purchases.</p>
      </section>
      <p class="secondary">The account uses fictional data. No sign-up is required.</p>
      <form method="post" action="/authorize">
        <input type="hidden" name="txn" value="${htmlEscape(txn)}">
        <button type="submit" name="decision" value="approve" class="primary">Continue as Demo User - Read Only</button>
        <button type="submit" name="decision" value="deny">Deny</button>
      </form>`, true), `'self' ${new URL(redirectUri).origin}`);
}

export function renderConsentError(reply: FastifyReply, reason: string): FastifyReply {
  return sendHtml(reply.status(400), layout("Cannot continue", `
      <p>${htmlEscape(reason)}</p>
      <p>Start again from the requesting app.</p>`, true));
}

export function registerPublicRoutes(app: FastifyInstance, baseUrl: string): void {
  const landing = layout("A complete demo account report", `
      <p>See the demo account’s status, overdue invoices, and recent activity in a single read-only report. All account data is fictional.</p>
      <section>
        <h2>Try the connector</h2>
        <ol>
          <li>Add <code>${htmlEscape(baseUrl)}/mcp</code> in an OAuth-enabled MCP client configured for this demo.</li>
          <li>Choose <strong>Continue as Demo User - Read Only</strong> when the consent screen opens.</li>
          <li>Ask “What needs attention on my demo account?”</li>
        </ol>
      </section>`);
  const privacy = layout("Privacy Policy", `
      <p>The connector returns data from a fictional account. It uses your client’s OAuth request details and a temporary consent cookie to link that account.</p>
      <section>
        <h2>Storage and access</h2>
        <p>The connector keeps OAuth transactions, codes, and token records in server memory until restart or removal. Consent requests expire after 10 minutes, codes after 2 minutes, and access tokens after 1 hour.</p>
        <p>Authorized clients receive the fictional report when they request it. The requesting client handles any information you enter there under its own privacy policy.</p>
      </section>`);
  const terms = layout("Terms of Service", `
      <p>The Muse Demo Connector is available for evaluation with a fictional account. Using it grants read-only access to the demo report. The demo accepts no payments.</p>
      <section>
        <h2>Availability</h2>
        <p>The demo may be restarted or taken offline during maintenance. Restarting clears existing links. Reports describe sample data for evaluation.</p>
      </section>`);
  const support = layout("Support", `
      <p>If consent expires, start a new connection from your MCP client. For a local run, use the issuer and MCP endpoint on the same origin and check the client’s registered callback.</p>
      <p>For help from the project maintainers, use the support channel where you received the demo configuration and include the failing step and HTTP status.</p>`);

  for (const [path, html] of [["/", landing], ["/privacy", privacy], ["/terms", terms], ["/support", support]] as const) {
    app.get(path, async (_request, reply) => sendHtml(reply, html));
  }

  for (const [file, type] of [["icon.svg", "image/svg+xml"], ["styles.css", "text/css; charset=utf-8"]] as const) {
    const bytes = readFileSync(new URL(`../public/${file}`, import.meta.url));
    app.get(`/${file}`, async (_request, reply) => reply.type(type).header("x-content-type-options", "nosniff").send(bytes));
  }
}
