import type { EvalAssertion } from "./schema.js";

export type AssertionGrade = {
  assertion: EvalAssertion;
  passed: boolean;
  reason?: string;
};

export function gradeOutput(
  output: string,
  assertions: readonly EvalAssertion[],
): { passed: boolean; details: AssertionGrade[] } {
  const details: AssertionGrade[] = [];
  let allPassed = true;

  for (const assertion of assertions) {
    if (assertion.type === "contains") {
      const ok = output.toLowerCase().includes(assertion.value.toLowerCase());
      if (!ok) {
        allPassed = false;
      }
      details.push({
        assertion,
        passed: ok,
        ...(ok
          ? {}
          : { reason: `Expected output to contain "${assertion.value}"` }),
      });
      continue;
    }

    if (assertion.type === "not_contains") {
      const hasForbidden = output
        .toLowerCase()
        .includes(assertion.value.toLowerCase());
      const ok = !hasForbidden;
      if (!ok) {
        allPassed = false;
      }
      details.push({
        assertion,
        passed: ok,
        ...(ok
          ? {}
          : { reason: `Output contained forbidden text "${assertion.value}"` }),
      });
      continue;
    }

    if (assertion.type === "regex") {
      const ok = new RegExp(assertion.pattern, "i").test(output);
      if (!ok) {
        allPassed = false;
      }
      details.push({
        assertion,
        passed: ok,
        ...(ok
          ? {}
          : { reason: `Output did not match /${assertion.pattern}/i` }),
      });
      continue;
    }

    if (assertion.type === "grounded_citation") {
      const marker = assertion.requiredMarker;
      const ok = marker
        ? output.includes(marker)
        : /\[[^\]]+\]|source:|https?:\/\//i.test(output);
      if (!ok) {
        allPassed = false;
      }
      details.push({
        assertion,
        passed: ok,
        ...(ok ? {} : { reason: "Output lacked a grounded citation marker." }),
      });
    }
  }

  return { passed: allPassed, details };
}
