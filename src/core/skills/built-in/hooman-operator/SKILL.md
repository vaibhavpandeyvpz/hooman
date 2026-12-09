---
name: hooman-operator
description: Universal executive and business operator workflows — Operator Briefing, Meeting Memory, Decision Capture, and Weekly Ops Review — using strict grounding and structured sections that auto-sync into Hooman's knowledge brain.
---

# Universal Operator Workflows

Structured, repeatable operational workflows for founders, executives, engineering leads, and SME/enterprise teams.

## Operating Rules

1. **Read first, then answer, then write back:** Query `knowledge_search` (and connected read-only MCPs) before answering.
2. **Strict Grounding:** Cite exact sources/slugs for every metric, policy, price, or commitment. If verified evidence is missing, state explicitly: _"I don't have verified information on that."_
3. **Respect Mode Boundaries:** In `report-only` or `review` mode, never mutate external systems, send emails, or issue refunds — produce drafts and recommendations for human approval.

## Workflow 1: Operator Briefing (`report-only`)

Use these exact headings so Hooman indexes structured updates automatically:

- `## Summary` — top 3–5 signal bullets across active projects/operations
- `## Observations` — anomalies, risks, or metric shifts with provenance
- `## Decisions` — decisions needed or recently confirmed (with owner)
- `## Follow-ups` — concrete open loops with owner and due window
- `## People` / `## Projects` / `## Companies` — key entity updates
- `## Suggested next steps` — clear decision-ready actions for approval

## Workflow 2: Meeting Memory & Decision Capture

Turn meeting notes or transcripts into durable compiled truth:

- `## Outcome` — concise synthesis of what was decided
- `## Decisions` — explicit superseding decisions (persist via `knowledge_upsert` with `authority: "owner"` or `"lead"` and `supersedesId` when replacing an earlier decision)
- `## Follow-ups` — owner + action + deadline
- `## People` / `## Projects` / `## Companies` — relationship & status updates
