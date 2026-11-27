#!/usr/bin/env node
import { basename, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { scaffold } from "./scaffold.js";

const help = `Usage: create-muse-connector [directory] [options]

  --name <name>       Unscoped npm project name (defaults to the directory name)
  --dir <directory>   Destination directory (defaults to the project name)
  --template <name>   Template to use (read-only)
  --yes, -y           Accept defaults without prompting
  --no-install        Create files without installing dependencies
  --help, -h          Show this help
`;

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      name: { type: "string" },
      dir: { type: "string" },
      template: { type: "string", default: "read-only" },
      yes: { type: "boolean", short: "y" },
      "no-install": { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log(help);
  } else {
    if (positionals.length > 1 || (positionals.length && values.dir !== undefined)) {
      throw new Error("Supply one destination using either the positional directory or --dir.");
    }
    if (values.template !== "read-only") throw new Error("Available template: read-only.");
    let directory = values.dir ?? positionals[0];
    let name = values.name ?? (directory ? basename(resolve(directory)) : undefined);
    if (!values.yes && process.stdin.isTTY && (values.name === undefined || directory === undefined)) {
      const prompt = createInterface({ input: process.stdin, output: process.stdout });
      try {
        if (values.name === undefined) name = (await prompt.question(`Project name [${name ?? "my-connector"}]: `)).trim() || name;
        if (directory === undefined) directory = (await prompt.question(`Directory [${name ?? "my-connector"}]: `)).trim() || undefined;
      } finally {
        prompt.close();
      }
    }
    name ??= directory ? basename(resolve(directory)) : "my-connector";
    directory ??= name;
    await scaffold({ name, directory, install: !values["no-install"] });
    console.log(`Created ${name} in ${resolve(directory)}.\nRun ${values["no-install"] ? "npm install, then " : ""}npm test and npm run dev in that directory.`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
