export type Status = "pass" | "warn" | "fail" | "skip";
export type Group = "endpoint" | "wire" | "assets" | "metadata";

export interface CheckResult {
  id: string;
  group: Group;
  title: string;
  status: Status;
  detail: string;
}

export interface ValidateOptions {
  /** Full URL of the MCP endpoint, e.g. https://example.com/mcp */
  endpoint: string;
  /** Permit http:// for loopback hosts only (local development and CI). */
  allowHttp?: boolean;
  /** Bearer token for the authenticated initialize -> tools/list probe. Never printed or included in reports. */
  token?: string;
  /** Skip submission-asset checks and run only the endpoint and wire-protocol checks. */
  wireOnly?: boolean;
  /** Icon file path or URL. */
  icon?: string;
  website?: string;
  privacy?: string;
  terms?: string;
  /** Support email address or URL. */
  support?: string;
  workEmail?: string;
  prompts?: string[];
  timeoutMs?: number;
}

export interface Report {
  endpoint: string;
  ok: boolean;
  summary: Record<Status, number>;
  results: CheckResult[];
  /** Form fields that cannot be checked from outside; shown as a reminder, never scored. */
  manual: string[];
}

export const MANUAL_CHECKLIST = [
  "Connector name",
  "Company/developer",
  "Legal name",
  "Payments declaration (accepts / does not accept payments)",
  "Example prompts show a specific, authenticated use case (Guideline 1.2: add value beyond the browser)",
  "Consent screen offers a Read Only option (Guideline 3.1)",
];

export const result = (group: Group, id: string, title: string, status: Status, detail: string): CheckResult => ({
  group,
  id,
  title,
  status,
  detail,
});
