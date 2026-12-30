# Branch Naming and Commit Conventions

Follow the repository's documented conventions and checks first. Where none are defined, use [Conventional Branch 1.1.0](https://conventionalbranch.org/) for **branch names** and [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/) for **commit messages**. Neither specification dictates a branching workflow.

## Branch names

Use `<type>/<description>` for non-trunk branches; `main`, `master`, and `develop` have no prefix. Keep the description concise and use only lowercase ASCII letters, digits, hyphens, and dots. Do not start or end with a hyphen or dot, or put two separators next to each other. Include a lowercase ticket ID when applicable, for example `feat/proj-142-search-filters`.

| Type                  | Use for                                                            | Example                   |
| --------------------- | ------------------------------------------------------------------ | ------------------------- |
| `feature/` or `feat/` | New features or capabilities                                       | `feat/user-login`         |
| `bugfix/` or `fix/`   | Non-urgent bug fixes                                               | `fix/cart-total-rounding` |
| `hotfix/`             | Urgent fixes                                                       | `hotfix/security-patch`   |
| `release/`            | Release preparation                                                | `release/v1.2.0`          |
| `chore/`              | Routine maintenance, dependencies, documentation, or configuration | `chore/update-api-setup`  |

Use the purpose prefixes above unless the repository documents a different convention. The spec publishes its [validation grammar](https://conventionalbranch.org/spec.json) for checking names.

## Commit messages

Follow the system prompt's attribution instructions for your own contributions. Preserve other co-authors and keep commit trailers together. Never change Git settings, install hooks, or rewrite history to add attribution.

Use `<type>[optional scope][!]: <description>`. The colon and following space are required. Write a short, imperative description. Use `feat` for features and `fix` for bug fixes; types such as `docs`, `test`, `ci`, `refactor`, and `chore` are common commit types, not requirements of the specification or necessarily branch types. The branch type describes the overall work; each commit describes its own change. For example, a `feat/` branch can contain a focused `test:` commit.

- `feat: add OAuth callback`
- `fix(cart): round totals to the nearest cent`
- `docs: clarify API setup`

Add a body after a blank line when the reason or trade-off isn't obvious. Mark breaking changes with `!` immediately before the colon, a `BREAKING CHANGE:` footer, or both. Explain what broke and how to migrate. Put footers after a blank line; use a footer such as `Refs: #142` when useful.

```text
feat(api)!: remove the legacy authentication endpoint

BREAKING CHANGE: Replace calls to /v1/login with the OAuth callback flow.
Refs: #142
```

## Short-lived branch workflow

1. **Branch from the latest `main`** (or the repository's default branch). Keep the branch focused on one change and aim to merge within a few days.
2. **Make focused commits.** Each message should describe what that commit does. Use a Conventional Commit title for the PR if the repository uses it to generate the squash commit.
3. **Review and merge.** Open a PR against `main`, wait for required reviews and CI checks, use the repository's merge method, and delete the branch after it merges.
4. **Handle urgent fixes on `hotfix/` branches.** Start from `main` unless the project maintains separate releases. For a maintained release, follow its backport or hotfix policy: cut from the affected release branch or tag as appropriate, and make sure the fix also reaches `main`.

Avoid long-lived development branches unless the release process requires them. These conventions guide authorized Git work; they are not permission to create or switch branches, commit, push, open or merge pull requests, or delete branches on the user's behalf.
