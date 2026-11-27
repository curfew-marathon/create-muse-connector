import { isLoopback, schemeProblem } from "../http.js";
import { result, type CheckResult, type ValidateOptions } from "../types.js";

/** Parses the endpoint and applies the https rule. `url` is only set when it is safe to send requests to. */
export function checkEndpoint(options: ValidateOptions): { result: CheckResult; url?: URL } {
  const title = "MCP endpoint uses HTTPS";
  let url: URL;
  try {
    url = new URL(options.endpoint);
  } catch {
    return { result: result("endpoint", "endpoint.https", title, "fail", `not a valid URL: ${options.endpoint}`) };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { result: result("endpoint", "endpoint.https", title, "fail", `unsupported scheme ${url.protocol}`) };
  }
  const problem = schemeProblem(url, options.allowHttp === true);
  if (problem) return { result: result("endpoint", "endpoint.https", title, "fail", `${url.href} ${problem}`) };
  const detail = url.protocol === "https:" ? url.href : `${url.href} (http allowed for ${isLoopback(url) ? "loopback" : "dev"} via --allow-http)`;
  return { result: result("endpoint", "endpoint.https", title, "pass", detail), url };
}
