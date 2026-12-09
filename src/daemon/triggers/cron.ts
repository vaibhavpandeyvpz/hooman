import type { CronTrigger } from "../profiles/schema.js";

function matchField(expr: string, value: number): boolean {
  const trimmed = expr.trim();
  if (trimmed === "*") {
    return true;
  }
  for (const part of trimmed.split(",")) {
    const p = part.trim();
    if (!p) {
      continue;
    }
    if (p.startsWith("*/")) {
      const step = Number(p.slice(2));
      if (Number.isInteger(step) && step > 0 && value % step === 0) {
        return true;
      }
      continue;
    }
    if (p.includes("-")) {
      const [startRaw, endRaw] = p.split("-");
      const start = Number(startRaw);
      const end = Number(endRaw);
      if (
        Number.isInteger(start) &&
        Number.isInteger(end) &&
        value >= start &&
        value <= end
      ) {
        return true;
      }
      continue;
    }
    const num = Number(p);
    if (Number.isInteger(num) && num === value) {
      return true;
    }
  }
  return false;
}

/** Evaluates a standard 5-field cron expression (`min hour dom month dow`) against `date`. */
export function matchesCronExpression(expr: string, date: Date): boolean {
  const fields = expr.trim().split(/\s+/);
  if (fields.length !== 5) {
    return false;
  }
  const [min, hour, dom, month, dow] = fields as [
    string,
    string,
    string,
    string,
    string,
  ];
  return (
    matchField(min, date.getMinutes()) &&
    matchField(hour, date.getHours()) &&
    matchField(dom, date.getDate()) &&
    matchField(month, date.getMonth() + 1) &&
    matchField(dow, date.getDay())
  );
}

export class CronTriggerScheduler {
  private readonly weeklyCounts = new Map<
    string,
    { weekKey: string; count: number }
  >();

  private currentWeekKey(date: Date): string {
    const d = new Date(
      Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()),
    );
    const day = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - day);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil(
      ((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7,
    );
    return `${d.getUTCFullYear()}-W${weekNo}`;
  }

  /**
   * Checks whether a cron trigger should fire at `date`, enforcing `enabled`
   * feature flag and `maxRunsPerWeek` hard cap.
   */
  public shouldRun(trigger: CronTrigger, date: Date = new Date()): boolean {
    if (!trigger.enabled) {
      return false;
    }
    if (!matchesCronExpression(trigger.schedule, date)) {
      return false;
    }
    if (trigger.maxRunsPerWeek !== undefined) {
      const weekKey = this.currentWeekKey(date);
      const record = this.weeklyCounts.get(trigger.id);
      if (
        record &&
        record.weekKey === weekKey &&
        record.count >= trigger.maxRunsPerWeek
      ) {
        return false;
      }
      const nextCount =
        record && record.weekKey === weekKey ? record.count + 1 : 1;
      this.weeklyCounts.set(trigger.id, { weekKey, count: nextCount });
    }
    return true;
  }
}
