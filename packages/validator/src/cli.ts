#!/usr/bin/env node
import { parseArgs } from "node:util";
import { formatReport } from "./format.js";
import { validate } from "./validate.js";

const USAGE = `Usage: muse-validate <mcp-endpoint-url> [options]

Checks a Muse connector's live endpoint and submission assets before you submit.

Endpoint and wire protocol
  --token <token>       Bearer token for the authenticated initialize -> tools/list probe
                        (or set MUSE_VALIDATE_TOKEN; prefer the variable, flags show in process lists)
  --allow-http          Permit http:// for localhost / 127.0.0.1 only (development and CI)
  --wire-only           Skip the submission-asset checks below

Submission assets (all required unless --wire-only)
  --icon <file|url>     512x512 PNG (square up to 4096x4096) or SVG, at most 256 KiB
  --website <url>       Product website
  --privacy <url>       Privacy Policy URL
  --terms <url>         Terms of Service URL
  --support <email|url> Support contact
  --work-email <email>  Work email (warns on free consumer domains)
  --prompt <text>       Example prompt; repeat for several

Output
  --json                Machine-readable report on stdout
  --timeout <ms>        Per-request timeout (default 10000)
  -h, --help            Show this help

Exit codes: 0 all required checks pass (warnings allowed), 1 a required check failed, 2 usage error.`;

function usageError(message: string): never {
  console.error(`muse-validate: ${message}\n\n${USAGE}`);
  process.exit(2);
}

let parsed;
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: {
      token: { type: "string" },
      "allow-http": { type: "boolean" },
      "wire-only": { type: "boolean" },
      icon: { type: "string" },
      website: { type: "string" },
      privacy: { type: "string" },
      terms: { type: "string" },
      support: { type: "string" },
      "work-email": { type: "string" },
      prompt: { type: "string", multiple: true },
      json: { type: "boolean" },
      timeout: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
} catch (e) {
  usageError(e instanceof Error ? e.message : String(e));
}

const { values, positionals } = parsed;
if (values.help) {
  console.log(USAGE);
  process.exit(0);
}
if (positionals.length !== 1) usageError("expected exactly one argument: the MCP endpoint URL");
const timeoutMs = values.timeout === undefined ? undefined : Number(values.timeout);
if (timeoutMs !== undefined && (!Number.isInteger(timeoutMs) || timeoutMs <= 0)) usageError("--timeout must be a positive integer (milliseconds)");

const report = await validate({
  endpoint: positionals[0]!,
  token: values.token ?? process.env["MUSE_VALIDATE_TOKEN"],
  allowHttp: values["allow-http"],
  wireOnly: values["wire-only"],
  icon: values.icon,
  website: values.website,
  privacy: values.privacy,
  terms: values.terms,
  support: values.support,
  workEmail: values["work-email"],
  prompts: values.prompt,
  timeoutMs,
});

if (values.json) console.log(JSON.stringify(report, null, 2));
else console.log(formatReport(report, process.stdout.isTTY === true && !process.env["NO_COLOR"]));
process.exit(report.ok ? 0 : 1);
