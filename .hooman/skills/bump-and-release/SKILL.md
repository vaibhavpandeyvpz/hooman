---
name: bump-and-release
description: Bump and release the Hooman repository by reviewing changes since the latest version tag, choosing a patch or minor bump, updating CLI, VS Code extension and Desktop versions together, verifying builds and packages, updating the VS Code changelog, formatting, committing, pushing, and tagging. Use when the user asks to prepare or perform a release for this repo.
---

# Bump And Release

Use this skill when releasing the Hooman repository.

## Scope

Release the root CLI, the VS Code extension in `src/vscode/` and the Desktop app in `src/desktop/` together. Use Node 24 and install dependencies in all three directories on the host OS and architecture. Desktop includes native dependencies.

Versioning rules:

- Never bump major automatically.
- If changes since the latest tag are fixes only, bump `patch`.
- If any new feature was added, bump `minor`.
- If the changes look like a major-version candidate, stop before bumping and ask the user how they want to proceed.
- The root, VS Code and Desktop versions must match in all three manifests and lockfiles.

## Required workflow

Follow these steps in order.

1. Identify the current release baseline.
   - Read the root `package.json` version.
   - Read `src/vscode/package.json` version.
   - Read `src/desktop/package.json` version.
   - Confirm all three match before proceeding. In each adjacent `package-lock.json`, check both `version` and `packages[""].version` against the manifest.
   - Find the latest git tag, expected in the form `v<version>`.

2. Inspect what changed since the latest tag.
   - Review `git log` from the latest tag to `HEAD`.
   - Review `git diff` from the latest tag to `HEAD`.
   - Understand the actual changes, not just commit messages.
   - Classify the release:
     - `patch` for fixes, chores, docs, maintenance, or other non-feature changes.
     - `minor` if any user-visible or developer-facing feature was added.
     - If the changes include breaking behavior, API removals, or other major-bump candidates, stop and ask the user instead of continuing.

3. Verify the working tree and release readiness.
   - Surface any unexpected uncommitted changes before making release edits.
   - Make sure the repo is in a state suitable for a release bump.

4. Build and verify before changing versions.
   - Run every check in **Build and packaging checks** below using the current version. Review the output before changing versions.

5. Bump versions using npm.
   - Use `npm version <patch|minor> --no-git-tag-version` at the root to update the root package version and root `package-lock.json` together.
   - Capture the resulting new version.
   - In `src/vscode/`, use `npm version <new-version> --no-git-tag-version` so `src/vscode/package.json` and `src/vscode/package-lock.json` are updated together.
   - In `src/desktop/`, use `npm version <new-version> --no-git-tag-version` with that same version to update `src/desktop/package.json` and `src/desktop/package-lock.json`.
   - Repeat the manifest and lockfile checks from step 1 for all three packages. Do not rely on the CD workflow’s Desktop metadata override to correct a mismatch.
   - Use npm-based versioning rather than manual JSON edits where practical.
   - Do not create a major bump.

6. Update release notes.
   - Update `src/vscode/CHANGELOG.md` with the changes included in this release.
   - Write concise, accurate notes based on the actual diff since the previous tag.
   - Include Desktop changes and concrete migration steps for any approved breaking changes. Do not invent changes.

7. Format the repository.
   - Run:
     - `npx prettier . --write` (on Windows with Git CRLF conversion, append `--end-of-line auto`).

8. Re-verify after edits.
   - Repeat **Build and packaging checks** using the new version. Rebuild the CLI bundle before packaging either client.
   - Run `npm run lint` and `npx prettier . --check` at the root (append `--end-of-line auto` to Prettier on Windows). Review `git status --short` and `git diff --check`. Keep generated packages out of the commit.

9. Commit and publish the release.
   - Stage everything with:
     - `git add -A`
   - Commit with:
     - `git commit -m "Bump to <version>"`
   - Push the branch.
   - Create the version tag:
     - `git tag v<version>`
   - Push the tag:
     - `git push origin v<version>`

## Build and packaging checks

Run this sequence both before and after the bump. Use a fresh temporary directory outside the repository for each pass. In the examples, replace placeholders with absolute paths and the version being verified. Run each step from the indicated directory and stop on failure.

1. **Root** — Run `npm run typecheck` and `npm run build`.
2. **VS Code** — From `src/vscode/`, run `npm run typecheck`, `npm run compile` and `npm run stage:cli`. Run `node runtime/dist/cli.js --help` and check that `node runtime/dist/cli.js --version` prints the expected version. Run `npx vsce package --no-dependencies --out "<temp>/hooman-release-check.vsix"`. Verify the VSIX exists and is nonempty. Packaging catches manifest and VS Code engine validation errors that compilation can miss.
3. **Desktop** — From `src/desktop/`, run `npm run typecheck`. Set `HOOMAN_REUSE_CLI_BUNDLE=1` for the package command only, using the bundle verified in step 2. Run `npm run package -- --publish never "--config.directories.output=<temp>/desktop"`. This runs `npm run build`, stages Node, npm and the CLI, and runs electron-builder. Its `afterPack` hook runs `scripts/verify-runtime.mjs` against the packaged runtime. Confirm that the clean-profile management and ACP test passed. Never publish from this check.
4. **Desktop artifacts and launch** — Verify the expected version and nonempty native artifacts for the host. Windows may append a fourth zero to the executable’s product version (for example, `1.77.0.0` for `1.77.0`). Check the bundled runtime’s `manifest.json` field `rootVersion` against the root version. From `src/desktop/`, run `npm run smoke -- "<absolute path to unpacked executable>"` using the executable in the package output. Keep the unpacked directory intact for this test. Use `xvfb-run -a` on headless Linux.

   | Host    | Native artifacts     | Unpacked executable under the Desktop output |
   | ------- | -------------------- | -------------------------------------------- |
   | Windows | NSIS installer (EXE) | `win-unpacked/Hooman.exe`                    |
   | macOS   | DMG and ZIP          | `mac*/Hooman.app/Contents/MacOS/Hooman`      |
   | Linux   | AppImage and deb     | `linux*-unpacked/hooman-desktop`             |

   Resolve the actual architecture-specific directory and executable name before running the test. Runtime resources are under `resources/runtime/` beside the executable on Windows and Linux, or `Contents/Resources/runtime/` in the macOS app.

5. **Review** — Treat root and VS Code build or packaging warnings, errors and suspicious output as blockers. Investigate Desktop warnings and block on new or unresolved issues, missing artifacts, version mismatches, runtime failures or smoke failures. Remove only the temporary artifacts created for this check after verification. Tagged CD builds and publishes all supported platforms.

### Desktop command example

This example uses Git Bash on Windows from the repository root after staging the CLI. For other hosts, select the executable from the table above. The package command builds the renderer and main process before staging and checking the runtime. For a runtime-only diagnostic, use `npm run desktop:build && npm run desktop:stage-runtime && npm run desktop:verify-runtime` at the root. Still verify the packaged app before release.

```bash
output="$(mktemp -d)" || exit 1
(
  cd src/desktop &&
  npm run typecheck &&
  HOOMAN_REUSE_CLI_BUNDLE=1 npm run package -- --publish never "--config.directories.output=$output"
) || exit 1
npm --prefix src/desktop run smoke -- "$output/win-unpacked/Hooman.exe"
```

## Decision rules

When deciding between patch and minor, prefer evidence from the diff:

- Bump `minor` for newly added commands, options, workflows, MCP capabilities, UI features, extension features, or other net-new behavior.
- Bump `patch` for bug fixes, refactors, docs-only changes, internal cleanup, dependency maintenance, formatting, or behavior corrections without new features.
- If uncertain whether something is breaking enough to justify a major release, stop and ask the user instead of guessing.

## Operating guidance

- Read relevant files before editing them.
- Keep the root, `src/vscode` and `src/desktop` manifests and lockfiles synchronized.
- Verify command output instead of assuming success.
- Summarize the detected changes and why the chosen bump type is correct.
- If there is no prior tag, explain that clearly and ask the user how they want to establish the initial release baseline.
- If pushing, tagging, or committing fails, stop and report the exact blocker.
