import { readFile } from "node:fs/promises";
import { describeError, readCapped, schemeProblem, send } from "../http.js";
import { parseImage } from "../image.js";
import { result, type CheckResult, type ValidateOptions } from "../types.js";

export const ICON_MIN = 512;
export const ICON_MAX = 4096;
// The 256 KiB cap comes from the project brief; the Muse form states dimensions and formats only (docs/VERIFIED.md).
export const ICON_MAX_BYTES = 256 * 1024;
// Never read more than this while sizing an icon; anything larger is already over the cap.
const READ_LIMIT = 4 * 1024 * 1024;

async function loadIcon(source: string, timeoutMs: number): Promise<{ bytes: Buffer; truncated: boolean; contentType?: string }> {
  if (/^https?:\/\//i.test(source)) {
    const res = await send(source, {}, timeoutMs);
    if (res.status !== 200) throw new Error(`GET ${source} -> ${res.status}`);
    const { bytes, truncated } = await readCapped(res, READ_LIMIT);
    return { bytes, truncated, contentType: res.headers.get("content-type") ?? undefined };
  }
  const bytes = await readFile(source);
  return { bytes: bytes.subarray(0, READ_LIMIT), truncated: bytes.length > READ_LIMIT };
}

export async function checkIcon(options: ValidateOptions): Promise<CheckResult> {
  const title = "Icon is a 512x512 PNG/SVG, at most 256 KiB";
  const id = "assets.icon";
  if (!options.icon) return result("assets", id, title, "fail", "required; pass --icon <file or URL>");

  let loaded;
  try {
    loaded = await loadIcon(options.icon, options.timeoutMs ?? 10_000);
  } catch (e) {
    return result("assets", id, title, "fail", `cannot read ${options.icon}: ${describeError(e)}`);
  }
  const { bytes, truncated } = loaded;
  const problems: string[] = [];
  const notes: string[] = [];

  const size = truncated ? undefined : bytes.length;
  if (size === undefined || size > ICON_MAX_BYTES) {
    problems.push(`${size === undefined ? `larger than ${READ_LIMIT / 1024 / 1024} MiB` : `${(size / 1024).toFixed(1)} KiB`} exceeds the 256 KiB limit`);
  }

  const image = parseImage(bytes);
  if (!image) {
    problems.push("not a PNG or SVG (checked file signature / <svg> header)");
  } else {
    problems.push(...image.problems);
    const { width, height } = image;
    if (width === undefined || height === undefined) {
      if (image.kind === "svg") notes.push("SVG has no width/height/viewBox; make sure it is square");
      else problems.push("could not read PNG dimensions");
    } else if (image.kind === "png") {
      if (width !== height) problems.push(`${width}x${height} is not square`);
      else if (width < ICON_MIN) problems.push(`${width}x${height} is smaller than ${ICON_MIN}x${ICON_MIN}`);
      else if (width > ICON_MAX) problems.push(`${width}x${height} is larger than ${ICON_MAX}x${ICON_MAX}`);
      else if (width > ICON_MIN) notes.push(`${width}x${height} will be scaled down to ${ICON_MIN}x${ICON_MIN}`);
    } else if (Math.abs(width - height) > 0.001) {
      problems.push(`SVG ${width}x${height} is not square`);
    }
  }

  const summary = image ? `${image.kind.toUpperCase()} ${image.width ?? "?"}x${image.height ?? "?"}, ${(bytes.length / 1024).toFixed(1)} KiB` : "";
  if (problems.length) return result("assets", id, title, "fail", problems.join("; "));
  return result("assets", id, title, notes.length ? "warn" : "pass", [summary, ...notes].join("; "));
}

/** Product website, Privacy Policy and Terms URLs must be publicly reachable without auth. */
export async function checkPublicUrl(
  id: string,
  label: string,
  value: string | undefined,
  options: ValidateOptions,
): Promise<CheckResult> {
  const title = `${label} URL is publicly reachable (HTTP 200)`;
  if (!value) return result("assets", id, title, "fail", `required; pass --${id.split(".")[1]} <url>`);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return result("assets", id, title, "fail", `not a valid URL: ${value}`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return result("assets", id, title, "fail", `unsupported scheme ${url.protocol}`);
  }
  try {
    const res = await send(url, { redirect: "follow" }, options.timeoutMs ?? 10_000);
    await res.body?.cancel();
    if (res.status !== 200) return result("assets", id, title, "fail", `GET ${url.href} -> ${res.status}`);
    const insecure = schemeProblem(new URL(res.url || url.href), options.allowHttp === true);
    const redirected = res.url && res.url !== url.href ? ` (redirected to ${res.url})` : "";
    return result("assets", id, title, insecure ? "warn" : "pass", insecure ? `200 but ${insecure}` : `200${redirected}`);
  } catch (e) {
    return result("assets", id, title, "fail", `GET ${url.href} failed: ${describeError(e)}`);
  }
}
