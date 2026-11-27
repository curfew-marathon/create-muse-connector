import { result, type CheckResult, type ValidateOptions } from "../types.js";

const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

/** Free consumer mailbox providers; the Muse form wants a work email on a custom domain. */
export const CONSUMER_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "yahoo.com", "ymail.com",
  "icloud.com", "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com", "pm.me", "gmx.com", "gmx.net",
  "mail.com", "zoho.com", "yandex.com", "qq.com", "163.com",
]);

export const isEmail = (value: string): boolean => EMAIL.test(value);

export function checkSupport(options: ValidateOptions): CheckResult {
  const title = "Support contact is an email or URL";
  const value = options.support?.trim();
  if (!value) return result("metadata", "metadata.support", title, "fail", "required; pass --support <email or URL>");
  if (isEmail(value)) return result("metadata", "metadata.support", title, "pass", value);
  try {
    const url = new URL(value);
    if (url.protocol === "https:" || url.protocol === "http:") {
      return result("metadata", "metadata.support", title, url.protocol === "https:" ? "pass" : "warn", url.protocol === "https:" ? value : `${value} is not https`);
    }
  } catch {
    // fall through
  }
  return result("metadata", "metadata.support", title, "fail", `neither an email address nor an http(s) URL: ${value}`);
}

export function checkWorkEmail(options: ValidateOptions): CheckResult {
  const title = "Work email is valid and on a custom domain";
  const value = options.workEmail?.trim();
  if (!value) return result("metadata", "metadata.workEmail", title, "fail", "required; pass --work-email <address>");
  if (!isEmail(value)) return result("metadata", "metadata.workEmail", title, "fail", `not a valid email address: ${value}`);
  const domain = value.slice(value.lastIndexOf("@") + 1).toLowerCase();
  if (CONSUMER_DOMAINS.has(domain)) {
    return result("metadata", "metadata.workEmail", title, "warn", `${domain} is a free consumer domain; the form asks for a work email on a custom domain`);
  }
  return result("metadata", "metadata.workEmail", title, "pass", value);
}

export function checkPrompts(options: ValidateOptions): CheckResult {
  const title = "Example prompts are provided";
  const prompts = (options.prompts ?? []).map((p) => p.trim());
  if (prompts.length === 0) return result("metadata", "metadata.prompts", title, "fail", 'required; pass --prompt "..." (repeatable)');
  if (prompts.some((p) => p.length === 0)) return result("metadata", "metadata.prompts", title, "fail", "a prompt is empty");
  const short = prompts.filter((p) => p.length < 10);
  if (short.length) return result("metadata", "metadata.prompts", title, "warn", `very short prompt(s): ${short.map((p) => `"${p}"`).join(", ")}; show a realistic request`);
  return result("metadata", "metadata.prompts", title, "pass", `${prompts.length} prompt(s)`);
}
