import { chmod, cp, mkdir, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const bundle = new URL("packages/cli/dist/", root);

async function assemble(destination, source, files) {
  const target = new URL(destination, bundle);
  await rm(target, { recursive: true, force: true });
  for (const file of files) {
    const output = new URL(file, target);
    await mkdir(new URL("./", output), { recursive: true });
    await cp(fileURLToPath(new URL(file, new URL(source, root))), fileURLToPath(output));
  }
}

await Promise.all([
  assemble("template/", "examples/demo/", [
    "src/account-service/index.ts", "src/oauth/routes.ts", "src/oauth/store.ts",
    "src/app.ts", "src/config.ts", "src/flow.ts", "src/flow-client.ts", "src/link-in-browser.ts",
    "src/main.ts", "src/mcp.ts", "src/pages.ts", "src/token.ts", "src/tools.ts",
    "data/accounts.json", "public/icon.svg", "public/styles.css",
  ]),
  assemble("validator/", "packages/validator/dist/", [
    "cli.js", "format.js", "http.js", "image.js", "types.js", "validate.js",
    "checks/assets.js", "checks/endpoint.js", "checks/metadata.js", "checks/wire.js",
  ]),
  cp(fileURLToPath(new URL("tsconfig.base.json", root)), fileURLToPath(new URL("packages/cli/dist/starter-tsconfig.json", root))),
]);

await Promise.all([
  chmod(new URL("cli.js", bundle), 0o755),
  chmod(new URL("validator/cli.js", bundle), 0o755),
]);
