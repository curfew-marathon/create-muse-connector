# Contributor rules

## Workspace

- `packages/cli` builds `create-muse-connector` and bundles the starter and validator.
- `packages/validator` implements `muse-validate` over HTTP and JSON-RPC using `fetch`.
- `examples/demo` runs the read-only Fastify/MCP connector and provides the starter sources.

## Build and test

Use Node.js 22 or later. Run `fnm use` to select the pinned development version.

```sh
npm ci
npm run build
npm test
```

Use strict TypeScript, ESM, and `node:test`. Prefer Node built-ins. Check npm for stable versions when adding dependencies and verify the lockfile. Update the public docs when changing a contract. Keep sample data fictional and credentials out of Git.

## SDK boundary

`@muse-code/sdk` may appear only as a development or optional dependency in a dedicated end-to-end harness. Connector runtime code, starter templates, generated projects, and the validator must stay free of this dependency. `npm test` and CI check manifests, runtime sources, and generated projects for boundary violations.
