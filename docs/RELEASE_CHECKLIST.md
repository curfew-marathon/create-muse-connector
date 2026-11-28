# Release checklist

Use the same version in the CLI manifest, lockfile, changelog, Git tag, npm package, and GitHub Release.

1. Update `packages/cli/package.json` and refresh the root lockfile with `npm install --package-lock-only`. Add a matching entry to `packages/cli/CHANGELOG.md`.
2. From a clean install, run `npm test` and `npm pack --dry-run --workspace create-muse-connector`. Inspect a temporary tarball for both executable bins, the README, license, and changelog. Smoke-test scaffolding and validation from that tarball.
3. Commit the release and create `v<version>` on that exact commit. Confirm the checkout is clean and the tag resolves to `HEAD`. Push the commit and tag and confirm CI passed for the tagged commit.
4. Publish the audited workspace from the tagged checkout after maintainer approval. Check `npm view create-muse-connector@<version> version bin dist.integrity` and smoke-test the registry install. If npm is still processing the package, wait for verification before retrying any publish.
5. Copy the matching changelog section into the GitHub Release notes. Create the release against the existing tag with `gh release create --verify-tag` and verify the release, Git tag, and npm package all show the same version.

The [v0.1.0 release notes draft](./releases/v0.1.0.md) matches the published changelog entry.
