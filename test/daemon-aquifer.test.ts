import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  checkTopicAccess,
  resolveCallerContext,
  type PeopleDirectory,
  type TopicTaxonomy,
} from "../src/core/org/index.js";
import {
  evaluateChannelPolicy,
  routeProfileForChannel,
  type DaemonProfile,
} from "../src/daemon/profiles/index.js";
import {
  CronTriggerScheduler,
  matchesCronExpression,
  verifyHmacSignature,
} from "../src/daemon/triggers/index.js";

describe("Aquifer multi-profile daemon, org role gating & triggers", () => {
  it("enforces fail-closed channel allowlists and public-only DM blocking", () => {
    const policy = {
      allowDm: false,
      allowedChannels: ["C-ENG", "C-OPS"],
      failClosed: true,
      redirectMessage: "Use #ai-workshop instead",
    };

    const dm = evaluateChannelPolicy(policy, { channelId: "D123", isDm: true });
    expect(dm.allowed).toBe(false);
    if (!dm.allowed) {
      expect(dm.redirectMessage).toBe("Use #ai-workshop instead");
    }

    const unknown = evaluateChannelPolicy(policy, {
      channelId: "C-RANDOM",
      isDm: false,
    });
    expect(unknown.allowed).toBe(false);

    const allowed = evaluateChannelPolicy(policy, {
      channelId: "C-ENG",
      isDm: false,
    });
    expect(allowed.allowed).toBe(true);
  });

  it("routes channels to matching daemon profiles and enforces role-based topic access", () => {
    const profiles: DaemonProfile[] = [
      {
        id: "eng",
        name: "Eng Profile",
        isolation: "worktree",
        mode: "agent",
        channelPolicy: {
          allowDm: false,
          allowedChannels: ["C-ENG"],
          failClosed: true,
        },
      },
      {
        id: "ops",
        name: "Ops Profile",
        isolation: "none",
        mode: "report-only",
        channelPolicy: {
          allowDm: false,
          allowedChannels: ["C-OPS"],
          failClosed: true,
        },
      },
    ];

    expect(routeProfileForChannel(profiles, "C-OPS")?.id).toBe("ops");

    const dir: PeopleDirectory = {
      members: [
        {
          id: "u-eng",
          name: "Sam",
          role: "engineer",
          channelIds: ["U111"],
          scopes: ["engineering"],
          canApprove: false,
        },
        {
          id: "u-fin",
          name: "Pat",
          role: "finance",
          channelIds: ["U222"],
          scopes: ["finance"],
          canApprove: true,
        },
      ],
    };
    const taxonomy: TopicTaxonomy = {
      topics: [
        {
          id: "financials",
          name: "Financials",
          owners: ["u-fin"],
          requiredScopes: ["finance"],
        },
      ],
    };

    const sam = resolveCallerContext("U111", dir);
    const pat = resolveCallerContext("U222", dir);
    expect(checkTopicAccess(sam, "financials", taxonomy).allowed).toBe(false);
    expect(checkTopicAccess(pat, "financials", taxonomy).allowed).toBe(true);
  });

  it("evaluates 5-field cron schedules with feature-flag & maxRunsPerWeek caps + HMAC webhooks", () => {
    const monday0730 = new Date(2026, 11, 7, 7, 30, 0); // Mon Dec 7 2026 07:30
    expect(matchesCronExpression("30 7 * * 1", monday0730)).toBe(true);
    expect(matchesCronExpression("0 8 * * 1", monday0730)).toBe(false);

    const scheduler = new CronTriggerScheduler();
    const disabledTrigger = {
      id: "brief",
      schedule: "30 7 * * 1",
      enabled: false,
      draftOnly: true,
      maxRunsPerWeek: 1,
    };
    expect(scheduler.shouldRun(disabledTrigger, monday0730)).toBe(false);

    const enabledTrigger = { ...disabledTrigger, enabled: true };
    expect(scheduler.shouldRun(enabledTrigger, monday0730)).toBe(true);
    expect(scheduler.shouldRun(enabledTrigger, monday0730)).toBe(false);

    const body = JSON.stringify({ event: "pr_opened" });
    const sig = `sha256=${createHmac("sha256", "topsecret").update(body).digest("hex")}`;
    expect(verifyHmacSignature(body, "topsecret", sig)).toBe(true);
    expect(verifyHmacSignature(body, "wrong", sig)).toBe(false);
  });
});
