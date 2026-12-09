import { existsSync, readFileSync } from "node:fs";
import {
  localPolicyJsonPath,
  managedPolicyJsonPath,
  policyJsonPath,
} from "../utils/paths.js";
import {
  emptyPolicy,
  PolicyFileSchema,
  type EffectivePolicy,
  type PolicyFile,
} from "./schema.js";

function readPolicyFile(filePath: string): PolicyFile | null {
  if (!filePath || !existsSync(filePath)) {
    return null;
  }
  try {
    const raw = JSON.parse(readFileSync(filePath, "utf8")) as unknown;
    const parsed = PolicyFileSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Merges policy layers additively so lower-precedence layers (user/project)
 * can tighten restrictions but never weaken a higher-precedence (org/managed)
 * deny, requireApproval, or secretScan enforcement rule.
 */
export function mergePolicies(
  layers: readonly (PolicyFile | null | undefined)[],
): EffectivePolicy {
  const merged = emptyPolicy();
  let secretScanEnabled = false;
  let secretScanBlockOnMatch = false;

  for (const layer of layers) {
    if (!layer) {
      continue;
    }
    if (layer.deny) {
      merged.deny.push(...layer.deny);
    }
    if (layer.requireApproval) {
      merged.requireApproval.push(...layer.requireApproval);
    }
    if (layer.secretScan) {
      if (layer.secretScan.enabled === true) {
        secretScanEnabled = true;
      }
      if (layer.secretScan.blockOnMatch === true) {
        secretScanBlockOnMatch = true;
      }
      if (layer.secretScan.customPatterns) {
        merged.secretScan.customPatterns.push(
          ...layer.secretScan.customPatterns,
        );
      }
    }
  }

  merged.secretScan.enabled = secretScanEnabled;
  // When secretScan is enabled without explicit blockOnMatch, default to blocking.
  merged.secretScan.blockOnMatch =
    secretScanEnabled &&
    (secretScanBlockOnMatch ||
      !layers.some((layer) => layer?.secretScan?.blockOnMatch === false));

  return merged;
}

export type LoadPolicyOptions = {
  cwd?: string;
  managedPath?: string;
  projectPath?: string;
  userPath?: string;
};

/**
 * Loads the effective policy for the current workspace by merging:
 *   1. Managed / org policy (`HOOMAN_POLICY_PATH` or `~/.hooman/managed-policy.json`)
 *   2. Project policy (`<cwd>/.hooman/policy.json`)
 *   3. User policy (`~/.hooman/policy.json`)
 */
export function loadEffectivePolicy(
  options: LoadPolicyOptions = {},
): EffectivePolicy {
  const managed = readPolicyFile(
    options.managedPath ?? managedPolicyJsonPath(),
  );
  const project = readPolicyFile(
    options.projectPath ?? localPolicyJsonPath(options.cwd),
  );
  const user = readPolicyFile(options.userPath ?? policyJsonPath());
  return mergePolicies([managed, project, user]);
}
