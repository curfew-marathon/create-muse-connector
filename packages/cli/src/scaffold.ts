import { spawn, execFile } from "node:child_process";
import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { environment, gitignore, readme, smokeTest } from "./starter.js";

const exec = promisify(execFile);
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const runtime = ["@modelcontextprotocol/fastify", "@modelcontextprotocol/node", "@modelcontextprotocol/server", "fastify"];
const development = ["@types/node", "typescript"];

async function registryVersion(dependency: string): Promise<[string, string]> {
  const { stdout } = await exec(npm, ["view", dependency, "dist-tags.latest", "--json"], {
    timeout: 30_000,
    shell: process.platform === "win32",
  });
  const version: unknown = JSON.parse(stdout);
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+(?:\+[\w.-]+)?$/.test(version)) {
    throw new Error(`The npm registry did not return a stable latest version for ${dependency}.`);
  }
  return [dependency, version];
}

async function installDependencies(cwd: string): Promise<void> {
  await new Promise<void>((accept, reject) => {
    const child = spawn(npm, ["install"], { cwd, stdio: "inherit", shell: process.platform === "win32" });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0) accept();
      else reject(new Error(`npm install failed (${signal ?? code}). The scaffold is available in ${cwd}.`));
    });
  });
}

export async function scaffold(options: { name: string; directory: string; install: boolean }): Promise<void> {
  const { name, install } = options;
  if (!/^[a-z0-9][a-z0-9._-]{0,213}$/.test(name) || name === "node_modules" || name === "favicon.ico") {
    throw new Error("Use a valid lowercase, unscoped npm project name.");
  }
  const directory = resolve(options.directory);
  const requireEmpty = async () => {
    try {
      if ((await readdir(directory)).length) throw new Error(`Destination is not empty: ${directory}`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  };
  await requireEmpty();
  const [dependencies, devDependencies] = await Promise.all(
    [runtime, development].map(async (names) => Object.fromEntries(await Promise.all(names.map(registryVersion)))),
  );
  const tsconfig = JSON.parse(await readFile(new URL("./starter-tsconfig.json", import.meta.url), "utf8"));
  Object.assign(tsconfig.compilerOptions, { rootDir: "src", outDir: "dist", tsBuildInfoFile: "dist/.tsbuildinfo" });
  tsconfig.include = ["src"];

  const manifest = {
    name,
    version: "0.0.0",
    private: true,
    type: "module",
    engines: { node: ">=22" },
    scripts: {
      build: "tsc -b",
      test: "npm run build && node --test",
      dev: "npm run build && node dist/main.js",
      start: "node dist/main.js",
      "demo:link": "node dist/flow.js --link",
      "demo:report": "node dist/flow.js --report",
      "demo:token": "node dist/token.js",
    },
    dependencies,
    devDependencies,
  };
  await mkdir(directory, { recursive: true });
  await requireEmpty();
  const files = {
    "package.json": JSON.stringify(manifest, null, 2) + "\n",
    "tsconfig.json": JSON.stringify(tsconfig, null, 2) + "\n",
    ".env.example": environment,
    ".gitignore": gitignore,
    "README.md": readme(name),
    "test/connector.test.mjs": smokeTest,
  };
  // Reserve the manifest first so concurrent runs cannot both populate the same directory.
  await writeFile(join(directory, "package.json"), files["package.json"], { flag: "wx" });
  const template = fileURLToPath(new URL("./template/", import.meta.url));
  for (const entry of await readdir(template)) {
    await cp(join(template, entry), join(directory, entry), {
      recursive: true, force: false, errorOnExist: true,
    });
  }
  await mkdir(join(directory, "test"));
  for (const [file, contents] of Object.entries(files)) {
    if (file !== "package.json") await writeFile(join(directory, file), contents, { flag: "wx" });
  }
  if (install) await installDependencies(directory);
}
