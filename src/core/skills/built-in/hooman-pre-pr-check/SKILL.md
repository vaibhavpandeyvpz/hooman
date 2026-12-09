---
name: hooman-pre-pr-check
description: Shift-left local verification workflow run before opening or updating a pull request. Reads shared PR_REVIEW_LESSONS.md, runs deterministic repo lint/typecheck/test/build checks, scans for accidental secrets, and emits a verifiable Self-check summary.
---

# Pre-PR Check (`pre-pr-check`)

Catch bugs, type errors, security issues, and repeated team pitfalls locally _before_ pushing a branch or opening a pull request.

## Procedure

1. **Load team lessons:**
   - Check if `PR_REVIEW_LESSONS.md`, `.hooman/PR_REVIEW_LESSONS.md`, or `AGENTS.md` exist in the target repository (or child repository in a multi-repo `.hooman/workspace.json`).
   - Read those rules and inspect `git diff` against them.
2. **Verify scope & cleanliness:**
   - Run `git status -sb` and `git diff --stat` to confirm no stray debug files, temp scripts, or unintended repo edits are staged.
   - Scan diffs for hardcoded credentials, API keys, debug tokens, or unsafe bind addresses (`0.0.0.0` where `127.0.0.1` is required).
3. **Run deterministic gates:**
   - Run the repository's configured verification commands (from `.hooman/workspace.json` `verifyCommand`, `AGENTS.md`, or `package.json` — e.g. `typecheck`, `lint`, `test`, `build`).
   - Fix any failure before proceeding; never report skipped or partial checks as full passes.
4. **Emit verifiable self-check stamp:**
   - Record the exact commit hash (`git rev-parse --short HEAD`), commands run, and pass status in the format:
     `Self-check: passed at <short-sha> (<commands verified>)`
   - If a new general lesson was caught during self-review, append one concise rule to `PR_REVIEW_LESSONS.md`.
