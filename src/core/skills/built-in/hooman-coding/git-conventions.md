# Branch Naming and Commit Conventions

Follow the repository's documented conventions and checks first. Where none are defined, use the defaults below. [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/) defines **commit messages**, not branch names or a branching model. The branch prefixes below borrow its vocabulary and work with a short-lived trunk-based or GitHub Flow workflow.

## Branch names

Use `<type>/<short-kebab-description>`. Choose the type that describes the branch's primary purpose. If the team tracks work by ticket, include the ID when helpful, for example `feat/PROJ-142-search-filters`.

| Type        | Use for                                          | Example                    |
| ----------- | ------------------------------------------------ | -------------------------- |
| `feat/`     | New user-facing features or capabilities         | `feat/user-login`          |
| `fix/`      | Fixes for broken behavior                        | `fix/cart-total-rounding`  |
| `chore/`    | Routine maintenance, dependencies, or config     | `chore/upgrade-vite`       |
| `refactor/` | Restructuring without changing external behavior | `refactor/auth-middleware` |
| `docs/`     | Documentation or README changes                  | `docs/api-setup`           |
| `test/`     | Test additions or updates                        | `test/checkout-validation` |
| `ci/`       | CI/CD pipeline or workflow changes               | `ci/github-actions-cache`  |

## Commit messages

Use `<type>[optional scope][!]: <description>`. The colon and following space are required. Write a short, imperative description. Use `feat` for features and `fix` for bug fixes; the other types in the table are common conventions, not requirements of the specification. The branch type describes the overall work; each commit describes its own change. For example, a `feat/` branch can contain a focused `test:` commit.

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
4. **Handle hotfixes on `fix/` branches.** Start from `main` unless the project maintains separate releases. For a maintained release, follow its backport or hotfix policy: cut from the affected release branch or tag as appropriate, and make sure the fix also reaches `main`.

Avoid long-lived development branches unless the release process requires them. These conventions guide authorized Git work; they are not permission to create or switch branches, commit, push, open or merge pull requests, or delete branches on the user's behalf.
