---
name: hooman-compound
description: Distill a completed engineering or operational session into permanent, compounding harness improvements — updating AGENTS.md, PR_REVIEW_LESSONS.md, reusable skills, policy rules, or verification hooks so mistakes only happen once.
---

# Compounding Loop (`/compound`)

Turn one-off problem solving, user corrections, and hard-won fixes into permanent organizational leverage.

## When to Run

- After a multi-step debugging session, architecture decision, or non-obvious fix.
- Whenever the user corrected an assumption, caught a pattern mismatch, or had to explain a repo convention twice.
- Before wrapping up a feature or operational sprint.

## Procedure

1. **Audit the session trail:**
   - What failed first (`typecheck`, tests, migrations, APIs, permissions, environment)?
   - What command or pattern finally fixed it?
   - What did the user correct or clarify?
2. **Choose the smallest permanent upgrade layer (prefer higher determinism):**
   - **Invariant / Danger?** -> Propose a `deny` or `requireApproval` rule in `.hooman/policy.json` (non-bypassable even in `--yolo`).
   - **Check / Gate?** -> Propose a `PreToolUse`, `PostToolUse`, or `Stop` hook in `.hooman/hooks.json`.
   - **Repeated Workflow?** -> Create or refine `.hooman/skills/<slug>/SKILL.md` or `.hooman/workflows/<slug>.yaml`.
   - **Repo Convention / Gotcha?** -> Add one crisp, concrete line to `AGENTS.md` or `PR_REVIEW_LESSONS.md` (with why, not prose fluff).
   - **Business / Org Fact or Decision?** -> Save it via `knowledge_upsert` with explicit `authority`, `source`, and `supersedesId` if replacing an older truth.
3. **Verify & Propose cleanly:**
   - Never silently rewrite policy or hook files without surfacing the exact diff.
   - Keep entries concise, testable, and general enough to help the next engineer or agent.
