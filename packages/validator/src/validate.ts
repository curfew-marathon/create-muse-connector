import { checkIcon, checkPublicUrl } from "./checks/assets.js";
import { checkEndpoint } from "./checks/endpoint.js";
import { checkPrompts, checkSupport, checkWorkEmail } from "./checks/metadata.js";
import { checkWire } from "./checks/wire.js";
import { MANUAL_CHECKLIST, result, type CheckResult, type Report, type Status, type ValidateOptions } from "./types.js";

export async function validate(options: ValidateOptions): Promise<Report> {
  const results: CheckResult[] = [];

  const endpoint = checkEndpoint(options);
  results.push(endpoint.result);
  if (endpoint.url) {
    results.push(...(await checkWire(endpoint.url, options)));
  } else {
    // Never probe (or send a token to) an endpoint that failed the https rule.
    results.push(result("wire", "wire.skipped", "Wire-protocol probe", "skip", "endpoint check failed; no requests were sent"));
  }

  if (!options.wireOnly) {
    results.push(
      await checkIcon(options),
      await checkPublicUrl("assets.website", "Product website", options.website, options),
      await checkPublicUrl("assets.privacy", "Privacy Policy", options.privacy, options),
      await checkPublicUrl("assets.terms", "Terms of Service", options.terms, options),
      checkSupport(options),
      checkWorkEmail(options),
      checkPrompts(options),
    );
  }

  const summary: Record<Status, number> = { pass: 0, warn: 0, fail: 0, skip: 0 };
  for (const r of results) summary[r.status]++;
  return { endpoint: options.endpoint, ok: summary.fail === 0, summary, results, manual: options.wireOnly ? [] : MANUAL_CHECKLIST };
}
