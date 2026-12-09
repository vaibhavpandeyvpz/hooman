import React from "react";
import { Box, Text } from "ink";
import { loadEffectiveHooks } from "../../core/hooks/index.js";
import { loadEffectivePolicy } from "../../core/policy/index.js";
import { loadWorkspaceMap } from "../../core/prompts/runtime/workspace.js";
import { listInstalledPacks } from "../../core/packs/index.js";
import { theme } from "../../core/theme.js";
import { ASCII_ART } from "./ascii-logo.js";

export function EmptyChatBanner(): React.JSX.Element {
  const policy = loadEffectivePolicy();
  const hooks = loadEffectiveHooks();
  const workspace = loadWorkspaceMap();
  const packs = listInstalledPacks(process.cwd());

  const denyCount = policy.deny.length + policy.requireApproval.length;
  const hookCount =
    hooks.PreToolUse.length + hooks.PostToolUse.length + hooks.Stop.length;

  return (
    <Box flexDirection="column" width="100%">
      <Box
        width="100%"
        flexDirection="row"
        justifyContent="center"
        paddingTop={2}
        paddingBottom={1}
      >
        <Box flexDirection="column">
          {ASCII_ART.map((line, i) => (
            <Text key={i} color={theme.primary} bold>
              {line}
            </Text>
          ))}
        </Box>
      </Box>
      <Box flexDirection="column" alignItems="center" paddingBottom={1}>
        <Text color={theme.muted}>
          {workspace
            ? `workspace: ${workspace.name ?? "multi-repo"} (${workspace.repos.length} repos)`
            : `cwd: ${process.cwd()}`}
          {` • policy: ${denyCount} rules${policy.secretScan.enabled ? "+secrets" : ""}`}
          {` • hooks: ${hookCount}${hooks.untrustedProjectHooksPath ? " (untrusted)" : ""}`}
          {packs.length > 0 ? ` • packs: ${packs.length}` : ""}
        </Text>
        <Text color={theme.muted}>
          <Text color={theme.secondary}>Starters: </Text>
          {
            "/mode review • /mode report-only • hooman-operator • hooman-pre-pr-check • hooman-compound"
          }
        </Text>
      </Box>
    </Box>
  );
}
