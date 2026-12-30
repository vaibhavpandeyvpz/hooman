import { readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { z } from "zod";
import { HOOMAN_NAMESPACE } from "../plugins/constants.js";
import { executable } from "../plugins/paths.js";
import schema from "../plugins/schemas/hooks.schema.json" with { type: "json" };
import { discoverWalkUpFiles } from "../utils/discover-files.js";
import { APP_FOLDER, basePath } from "../utils/paths.js";
import { isProjectTrusted } from "../utils/project-registry.js";

// Infer the literal names here so the public declaration needs no JSON import.
function eventNames<T extends object>(events: T) {
  return Object.keys(events) as (keyof T)[];
}
export const hookEvents = eventNames(schema.properties.hooks.properties);
export type HookEventName = (typeof hookEvents)[number];

type Definition = {
  command: string;
  args?: string[];
  extensions?: Record<string, Record<string, unknown>>;
};
type PluginContext = {
  name: string;
  env: Record<string, string>;
  prepareData: () => void;
  expand: (value: string) => string;
};
export type HookHandler = {
  source: string;
  event: HookEventName;
  root: string;
  command: string;
  args: string[];
  env: Record<string, string>;
  timeoutMs: number;
  onError: "warn" | "block";
  tools?: string[];
};

// Validate the document, event lists and individual handlers separately so
// an invalid entry never suppresses valid siblings (Agent Plugins §7.3.2).
const ajv = new Ajv2020({ ownProperties: true }).addSchema(schema);
const validEnvelope = ajv.compile<{ hooks: Record<string, unknown> }>({
  type: schema.type,
  properties: {
    ...schema.properties,
    hooks: { type: schema.properties.hooks.type },
  },
  required: schema.required,
  additionalProperties: schema.additionalProperties,
});
const validHandler = ajv.compile<Definition>({
  $ref: schema.$id + "#/$defs/handler",
});
const limits = z.object({
  timeoutMs: z.int().min(1).max(60_000).default(10_000),
  onError: z.enum(["warn", "block"]).default("warn"),
});
const localSettings = limits.extend({
  enabled: z.boolean().optional(),
  match: z
    .strictObject({ tools: z.array(z.string().min(1)).min(1) })
    .optional(),
});

export function parseHookHandlers(
  input: unknown,
  root: string,
  warn: (message: string) => void,
  plugin?: PluginContext,
): HookHandler[] {
  if (!validEnvelope(input))
    throw Error(
      `Expected $schema "${schema.$id}" and hooks only. ${ajv.errorsText(validEnvelope.errors)}`,
    );
  const handlers: HookHandler[] = [];
  for (const [name, list] of Object.entries(input.hooks)) {
    const event = hookEvents.find((key) => key === name);
    if (!event || !Array.isArray(list) || !list.length) {
      warn(`${name}: unknown event or empty handler list`);
      continue;
    }
    for (const [index, item] of list.entries()) {
      const label = `${event}/${index}`;
      try {
        if (!validHandler(item))
          throw Error(ajv.errorsText(validHandler.errors));
        const data = item.extensions?.[HOOMAN_NAMESPACE] ?? {};
        // Plugins must deliver each occurrence to every handler. Only local
        // configuration can select which handlers apply to a tool.
        const settings: z.output<typeof localSettings> = plugin
          ? limits.parse(data)
          : localSettings.parse(data);
        if (settings.enabled === false) continue;
        const tools = settings.match?.tools;
        if (tools && event !== "PreToolUse" && event !== "PostToolUse")
          throw Error("match.tools requires a tool event");
        if (settings.onError === "block" && event !== "PreToolUse")
          throw Error("Only PreToolUse supports onError block");
        const command = executable(root, item.command);
        plugin?.prepareData();
        const args = item.args ?? [];
        handlers.push({
          source: plugin
            ? `Plugin ${plugin.name}/${label}`
            : join(root, "hooks.json") + "/" + label,
          event,
          root,
          command,
          args: plugin ? args.map(plugin.expand) : args,
          env: plugin?.env ?? {},
          timeoutMs: settings.timeoutMs,
          onError: settings.onError,
          tools,
        });
      } catch (error) {
        warn(
          `${label}: ${error instanceof Error ? error.message : "invalid handler"}`,
        );
      }
    }
  }
  return handlers;
}

type HookResult =
  | { additional_context: string }
  | { decision: "allow" }
  | { decision: "deny" | "continue"; reason: string };

const outputs = Object.fromEntries(
  hookEvents.map((event) => {
    const key = event[0]!.toLowerCase() + event.slice(1) + "Output";
    return [
      event,
      ajv.compile<HookResult>({ $ref: schema.$id + "#/$defs/" + key }),
    ] as const;
  }),
);

export function parseHookResult(
  event: HookEventName,
  output: string,
): HookResult | undefined {
  if (/^[ \t\r\n]*$/.test(output)) return;
  const value: unknown = JSON.parse(output);
  if (!outputs[event]!(value)) throw Error("Invalid hook result");
  return value;
}

export function loadCommandHooks(
  cwd: string,
  warn: (message: string) => void = console.warn,
  workspaceRoots?: readonly string[],
): HookHandler[] {
  const home = join(basePath(), "hooks.json");
  const handlers: HookHandler[] = [];
  let homeFile: string | undefined;
  function load(path: string, project: boolean) {
    const report = (message: string) => warn(`Hooks: ${path}: ${message}`);
    try {
      const resolved = realpathSync(path);
      if (!project) homeFile = resolved;
      if (project && resolved === homeFile) return;
      if (project && resolved !== path) {
        report("Skipping symlinked project configuration");
        return;
      }
      const json: unknown = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(
          readFileSync(resolved),
        ),
      );
      handlers.push(...parseHookHandlers(json, dirname(resolved), report));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT")
        report(
          error instanceof SyntaxError
            ? "Invalid JSON"
            : error instanceof Error
              ? error.message
              : "Read error",
        );
    }
  }
  load(home, false);
  let workdir: string;
  try {
    workdir = realpathSync(cwd);
  } catch {
    return handlers;
  }
  if (isProjectTrusted(workdir, workspaceRoots)) {
    for (const path of discoverWalkUpFiles(
      join(APP_FOLDER, "hooks.json"),
      workdir,
    )) {
      load(path, true);
    }
  }
  return handlers;
}
