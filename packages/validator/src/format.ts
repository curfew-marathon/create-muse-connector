import type { Group, Report, Status } from "./types.js";

const SYMBOL: Record<Status, string> = { pass: "✔", warn: "!", fail: "✖", skip: "-" };
const COLOR: Record<Status, string> = { pass: "32", warn: "33", fail: "31", skip: "90" };
const GROUPS: Array<[Group, string]> = [
  ["endpoint", "Endpoint"],
  ["wire", "Wire protocol"],
  ["assets", "Submission assets"],
  ["metadata", "Submission metadata"],
];

export function formatReport(report: Report, color = false): string {
  const paint = (code: string, text: string) => (color ? `\u001b[${code}m${text}\u001b[0m` : text);
  const lines = [`muse-validate  ${report.endpoint}`];
  for (const [group, heading] of GROUPS) {
    const rows = report.results.filter((r) => r.group === group);
    if (rows.length === 0) continue;
    lines.push("", paint("1", heading));
    for (const r of rows) {
      lines.push(`  ${paint(COLOR[r.status], SYMBOL[r.status])} ${r.title}`);
      if (r.detail) lines.push(`      ${paint(r.status === "pass" ? "90" : COLOR[r.status], r.detail)}`);
    }
  }
  if (report.manual.length) {
    lines.push("", paint("1", "Check by hand (not verifiable from outside)"), ...report.manual.map((m) => `  [ ] ${m}`));
  }
  const s = report.summary;
  lines.push(
    "",
    `${s.pass} passed, ${s.warn} warning${s.warn === 1 ? "" : "s"}, ${s.fail} failed, ${s.skip} skipped. ` +
      paint(report.ok ? "32" : "31", report.ok ? "OK" : "NOT READY"),
  );
  return lines.join("\n");
}
