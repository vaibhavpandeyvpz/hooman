import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import matter from "gray-matter";
import { localProfilesPath } from "../../core/utils/paths.js";
import {
  DaemonProfileSchema,
  type ChannelPolicy,
  type DaemonProfile,
} from "./schema.js";

export function loadDaemonProfiles(dir?: string): DaemonProfile[] {
  const profilesDir = dir ?? localProfilesPath();
  if (!existsSync(profilesDir)) {
    return [];
  }
  const files = readdirSync(profilesDir)
    .filter((f) => /\.(?:json|ya?ml)$/i.test(f))
    .sort((a, b) => a.localeCompare(b));

  const profiles: DaemonProfile[] = [];
  for (const file of files) {
    const filePath = join(profilesDir, file);
    try {
      const raw = readFileSync(filePath, "utf8");
      const data = file.toLowerCase().endsWith(".json")
        ? JSON.parse(raw)
        : matter(raw.trimStart().startsWith("---") ? raw : `---\n${raw}\n---\n`)
            .data;
      const parsed = DaemonProfileSchema.safeParse(data);
      if (parsed.success) {
        profiles.push(parsed.data);
      }
    } catch {
      continue;
    }
  }
  return profiles;
}

export type ChannelGateResult =
  | { allowed: true }
  | { allowed: false; reason: string; redirectMessage?: string };

/**
 * Enforces Shopify River / QRStuff T26-1605 channel governance:
 * - Blocks DMs when `allowDm: false` (Lehrwerkstatt public-by-default rule)
 * - Fail-closed channel allowlist when `failClosed: true`
 */
export function evaluateChannelPolicy(
  policy: ChannelPolicy | undefined,
  context: { channelId?: string; isDm?: boolean },
): ChannelGateResult {
  if (!policy) {
    return { allowed: true };
  }
  if (context.isDm && !policy.allowDm) {
    return {
      allowed: false,
      reason:
        "Direct messages are disabled for this profile (public-channel policy).",
      ...(policy.redirectMessage
        ? { redirectMessage: policy.redirectMessage }
        : {}),
    };
  }
  const channel = context.channelId?.trim();
  if (policy.failClosed) {
    if (!channel || !policy.allowedChannels.includes(channel)) {
      return {
        allowed: false,
        reason: `Channel "${channel || "(none)"}" is not in allowedChannels (fail-closed policy).`,
      };
    }
  } else if (
    policy.allowedChannels.length > 0 &&
    channel &&
    !policy.allowedChannels.includes(channel)
  ) {
    return {
      allowed: false,
      reason: `Channel "${channel}" is not in allowedChannels.`,
    };
  }
  return { allowed: true };
}

export function routeProfileForChannel(
  profiles: readonly DaemonProfile[],
  channelId?: string,
): DaemonProfile | null {
  if (!channelId) {
    return profiles[0] ?? null;
  }
  return (
    profiles.find((p) =>
      p.channelPolicy?.allowedChannels.includes(channelId.trim()),
    ) ??
    profiles[0] ??
    null
  );
}
