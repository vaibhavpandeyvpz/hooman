import type { ExecutionLedger } from "../governance/ledger.js";

export type HarnessRetroSummary = {
  sinceIso: string;
  totalEvents: number;
  policyDenies: number;
  hookBlocks: number;
  budgetHalts: number;
  totalCostUsd: number;
  topBlockedTools: Array<{ tool: string; count: number }>;
  markdown: string;
};

/**
 * Generates a periodic compounding harness retro report from `ledger.sqlite`
 * (`hooman retro --since 7d`), clustering denials, hook blocks, and spend.
 */
export function generateHarnessRetro(
  ledger: ExecutionLedger,
  options?: { sinceDays?: number },
): HarnessRetroSummary {
  const days = options?.sinceDays ?? 7;
  const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();
  const events = ledger.query({ sinceIso, limit: 5000 });

  let policyDenies = 0;
  let hookBlocks = 0;
  let budgetHalts = 0;
  let totalCostUsd = 0;
  const blockedCounts = new Map<string, number>();

  for (const ev of events) {
    totalCostUsd += ev.costUsd;
    if (ev.eventType === "policy_deny") {
      policyDenies++;
      const key = ev.toolName ?? "unknown";
      blockedCounts.set(key, (blockedCounts.get(key) ?? 0) + 1);
    } else if (ev.eventType === "hook_block") {
      hookBlocks++;
      const key = ev.toolName ?? "unknown";
      blockedCounts.set(key, (blockedCounts.get(key) ?? 0) + 1);
    } else if (ev.eventType === "budget_halt") {
      budgetHalts++;
    }
  }

  const topBlockedTools = [...blockedCounts.entries()]
    .map(([tool, count]) => ({ tool, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const lines: string[] = [
    `# Hooman Harness Retro (last ${days} days)`,
    "",
    `- Window start: ${sinceIso}`,
    `- Total ledger events: ${events.length}`,
    `- Policy denies: ${policyDenies}`,
    `- Hook blocks: ${hookBlocks}`,
    `- Budget halts: ${budgetHalts}`,
    `- Total tracked spend: $${totalCostUsd.toFixed(4)}`,
    "",
    "## Top blocked tools",
  ];

  if (topBlockedTools.length === 0) {
    lines.push("- None");
  } else {
    for (const item of topBlockedTools) {
      lines.push(`- \`${item.tool}\`: ${item.count} block(s)`);
    }
  }

  lines.push(
    "",
    "## Recommended compounding actions",
    policyDenies + hookBlocks > 0
      ? "- Review blocked tools above and codify clear guidance in `AGENTS.md` or `.hooman/skills/` so agents stop hitting known guardrails."
      : "- Guardrail friction is zero in this window; consider promoting verified patterns into reusable packs.",
  );

  return {
    sinceIso,
    totalEvents: events.length,
    policyDenies,
    hookBlocks,
    budgetHalts,
    totalCostUsd: Number(totalCostUsd.toFixed(6)),
    topBlockedTools,
    markdown: lines.join("\n"),
  };
}
