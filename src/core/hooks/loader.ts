import { existsSync, readFileSync } from "node:fs";
import { hooksJsonPath, localHooksJsonPath } from "../utils/paths.js";
import {
  emptyHooks,
  HOOK_EVENT_NAMES,
  HooksFileSchema,
  type EffectiveHooks,
  type HooksFile,
} from "./schema.js";
import { isProjectHooksTrusted } from "./trust.js";

function readHooksFile(filePath: string): HooksFile | null {
  if (!filePath || !existsSync(filePath)) {
    return null;
  }
  try {
    const raw = JSON.parse(readFileSync(filePath, "utf8")) as unknown;
    const parsed = HooksFileSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export type LoadHooksOptions = {
  cwd?: string;
  userPath?: string;
  projectPath?: string;
  trustStorePath?: string;
  /** Bypass project trust check (e.g. unit tests or explicitly trusted contexts). */
  trustProject?: boolean;
};

/**
 * Loads hooks from user (`~/.hooman/hooks.json`) and — when trusted — project
 * (`<cwd>/.hooman/hooks.json`), concatenating entries per lifecycle event.
 */
export function loadEffectiveHooks(
  options: LoadHooksOptions = {},
): EffectiveHooks {
  const effective = emptyHooks();
  const userHooks = readHooksFile(options.userPath ?? hooksJsonPath());
  const projectFile = options.projectPath ?? localHooksJsonPath(options.cwd);

  let projectHooks: HooksFile | null = null;
  if (existsSync(projectFile)) {
    const trusted =
      options.trustProject === true ||
      isProjectHooksTrusted(projectFile, {
        storePath: options.trustStorePath,
      });
    if (trusted) {
      projectHooks = readHooksFile(projectFile);
    } else {
      effective.untrustedProjectHooksPath = projectFile;
    }
  }

  for (const eventName of HOOK_EVENT_NAMES) {
    if (userHooks?.[eventName]) {
      effective[eventName].push(...userHooks[eventName]);
    }
    if (projectHooks?.[eventName]) {
      effective[eventName].push(...projectHooks[eventName]);
    }
  }

  return effective;
}
