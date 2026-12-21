import { readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { z } from "zod";
import { discoverWalkUpFiles, findGitRoot } from "../utils/discover-files.js";
import { APP_FOLDER, basePath } from "../utils/paths.js";

const filename = "hooks.json";
export const hookEvents = [
  "BeforeToolCallEvent",
  "AfterToolCallEvent",
  "BeforeInvocationEvent",
  "AfterInvocationEvent",
  "AfterToolsEvent",
  "InterruptEvent",
] as const;

export type HookEventName = (typeof hookEvents)[number];

const absolutePath = z.string().refine(isAbsolute, "Expected an absolute path");
const hookSchema = z
  .strictObject({
    event: z.enum(hookEvents),
    enabled: z.boolean().default(true),
    match: z
      .strictObject({ tools: z.array(z.string().min(1)).min(1) })
      .optional(),
    includeToolInput: z.boolean().default(false),
    command: absolutePath,
    args: z.array(z.string()).default([]),
    timeoutMs: z.int().min(1).max(60_000).default(5_000),
    onError: z.enum(["warn", "block"]).default("warn"),
  })
  .superRefine((hook, ctx) => {
    const toolCall =
      hook.event === "BeforeToolCallEvent" ||
      hook.event === "AfterToolCallEvent";
    if (hook.match && !toolCall) {
      ctx.addIssue({
        code: "custom",
        path: ["match"],
        message: "Only supported on individual tool calls",
      });
    }
    if (hook.includeToolInput && !toolCall) {
      ctx.addIssue({
        code: "custom",
        path: ["includeToolInput"],
        message: "Only supported on individual tool calls",
      });
    }
    if (hook.onError === "block" && hook.event !== "BeforeToolCallEvent") {
      ctx.addIssue({
        code: "custom",
        path: ["onError"],
        message: "Only BeforeToolCallEvent can block",
      });
    }
  });

export type CommandHook = z.output<typeof hookSchema> & { id: string };

const layerSchema = z.strictObject({
  version: z.literal(1),
  hooks: z.record(z.string(), z.unknown()).optional(),
});
const homeSchema = layerSchema.extend({
  trustedProjects: z.array(absolutePath).optional(),
});

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function merge(base: unknown, overlay: unknown): unknown {
  if (!isObject(base) || !isObject(overlay)) return overlay;
  return Object.fromEntries([
    ...Object.entries(base),
    ...Object.entries(overlay).map(([key, value]) => [
      key,
      merge(Object.hasOwn(base, key) ? base[key] : undefined, value),
    ]),
  ]);
}

function canonical(path: string): string | undefined {
  try {
    return realpathSync(path);
  } catch {
    return undefined;
  }
}

export function loadCommandHooks(
  cwd: string,
  homePath = join(basePath(), filename),
  warn: (message: string) => void = console.warn,
): CommandHook[] {
  const definitions = new Map<string, { raw: unknown; hook: CommandHook }>();
  const apply = (path: string, hooks: Record<string, unknown> = {}) => {
    for (const [id, patch] of Object.entries(hooks)) {
      if (!/^[\w.-]+$/.test(id)) {
        warn(`Hooks: ${path}: invalid hook ID ${JSON.stringify(id)}`);
        continue;
      }
      const raw = merge(definitions.get(id)?.raw, patch);
      const parsed = hookSchema.safeParse(raw);
      if (!parsed.success) {
        const issues = parsed.error.issues.map(
          (issue) => `${issue.path.join(".") || "rule"}: ${issue.message}`,
        );
        warn(`Hooks: ${path}: ${id}: ${issues.join("; ")}`);
        continue;
      }
      definitions.set(id, { raw, hook: { id, ...parsed.data } });
    }
  };
  function read<S extends typeof homeSchema | typeof layerSchema>(
    path: string,
    schema: S,
  ): z.output<S> | undefined {
    try {
      const parsed = schema.safeParse(JSON.parse(readFileSync(path, "utf8")));
      if (parsed.success) return parsed.data as z.output<S>;
      warn(
        `Hooks: ${path}: ${parsed.error.issues.map((issue) => `${issue.path.join(".") || "file"}: ${issue.message}`).join("; ")}`,
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        warn(
          `Hooks: could not read ${path} (${error instanceof SyntaxError ? "invalid JSON" : "read error"})`,
        );
      }
    }
    return undefined;
  }
  const home = read(homePath, homeSchema);
  if (home) apply(homePath, home.hooks);

  const workdir = canonical(cwd) ?? cwd;
  const project = findGitRoot(workdir);
  if (home?.trustedProjects?.some((path) => canonical(path) === project)) {
    const homeCanonical = canonical(homePath);
    for (const path of discoverWalkUpFiles(
      join(APP_FOLDER, filename),
      workdir,
    )) {
      const resolved = canonical(path);
      if (!resolved || resolved === homeCanonical) continue;
      // Do not read hook config symlinked outside the trusted checkout.
      if (resolved !== path) {
        warn(`Hooks: skipping symlinked project configuration ${path}`);
        continue;
      }
      const layer = read(path, layerSchema);
      if (layer) apply(path, layer.hooks);
    }
  }
  return [...definitions.values()]
    .map(({ hook }) => hook)
    .filter(({ enabled }) => enabled);
}
