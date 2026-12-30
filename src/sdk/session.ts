import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import {
  tool,
  BeforeToolCallEvent,
  AfterToolCallEvent,
  HookOrder,
} from "@strands-agents/sdk";
import { setAskUserBackend } from "../core/tools/ask-user.js";
import { setBrowserPreviewBackend } from "../core/utils/browser.js";
import { bootstrap } from "../core/index.js";
import { HoomanToolApprovalIntervention } from "../core/approvals/intervention.js";
import { closeAgentSession } from "../core/memory/index.js";
import { isKnownSessionMode } from "../core/modes/schema.js";
import { createSessionConfig } from "../core/session-config.js";
import { setSessionMode } from "../core/state/session-mode.js";
import { setYoloEnabled } from "../core/state/yolo.js";
import { getCwd, runWithCwd } from "../core/utils/cwd-context.js";
import { REASONING_EFFORT_LEVELS } from "../core/utils/reasoning-effort.js";
import { sessionExtensions, connectExtensions } from "./extensions.js";
import type { Hooman, HoomanOptions } from "./index.js";
import { createSessionHandle } from "./turns.js";

export async function openSession(options: HoomanOptions): Promise<Hooman> {
  const cwd = resolve(getCwd(), options.cwd ?? ".");
  const sessionId = options.sessionId ?? randomUUID();
  const mode = options.mode ?? "agent";
  if (
    typeof sessionId !== "string" ||
    !sessionId.trim() ||
    sessionId.includes("\0") ||
    /[/\\:]|[. ]$/.test(sessionId)
  )
    throw new Error("Invalid session ID. Use a single non-empty file name.");
  if (!isKnownSessionMode(mode))
    throw new Error("Unknown Hooman mode: " + mode);
  if (!(await stat(cwd)).isDirectory())
    throw new Error("Expected a project directory: " + cwd);
  const { approve, model, effort, instructions, tools = [], host } = options;
  const yolo = options.yolo === true;
  if (effort !== undefined && !REASONING_EFFORT_LEVELS.includes(effort))
    throw new Error("Unknown reasoning effort: " + effort);
  return runWithCwd(cwd, async () => {
    const config = createSessionConfig();
    if (options.config) config.update(options.config);
    if (model !== undefined) {
      if (!config.resolveLlm(model))
        throw new Error("Unknown configured model: " + model);
      config.update({
        llms: config.llms.map((entry) => ({
          ...entry,
          default: entry.name === model,
        })),
      });
    }
    config.sessionEffort = effort;
    const extensions = sessionExtensions(cwd, options);
    const { agent, mcp } = await bootstrap(
      "exec",
      {
        userId: "default",
        ...extensions,
        sessionId,
        mode,
        instructions,
        yolo,
        desktopNotifications: host?.desktopNotifications,
        interventions: [
          new HoomanToolApprovalIntervention({
            ask: async (request, _event, deadline) => {
              const response = await approve?.(request, deadline);
              if (response === true) return "allow";
              return response || "reject";
            },
          }),
        ],
      },
      host?.print ?? false,
      config,
    );

    async function dispose() {
      try {
        await closeAgentSession(agent);
      } finally {
        await mcp.manager.disconnect();
      }
    }

    try {
      await connectExtensions(mcp.manager, extensions);
      // A restored session may have been saved by a different client.
      setYoloEnabled(agent, yolo);
      setSessionMode(agent, mode);
      if (host?.questions) setAskUserBackend(agent, host.questions);
      if (host?.openBrowser)
        setBrowserPreviewBackend(agent, { open: host.openBrowser });
      if (host?.onToolStart) {
        agent.addHook(
          BeforeToolCallEvent,
          ({ toolUse, cancel }) => {
            if (!cancel) host.onToolStart?.(toolUse.toolUseId, toolUse.name);
          },
          { order: HookOrder.SDK_LAST },
        );
      }
      if (host?.onToolEnd) {
        agent.addHook(AfterToolCallEvent, ({ toolUse, result }) =>
          host.onToolEnd?.(toolUse.toolUseId, result.status === "success"),
        );
      }
      for (const definition of tools) {
        const { name, description, inputSchema } = definition;
        if (agent.toolRegistry.get(name))
          throw new Error("Duplicate tool: " + name);
        agent.toolRegistry.add(
          tool({
            name,
            description,
            inputSchema,
            callback: (input, context) =>
              definition.execute(input, {
                cwd,
                sessionId,
                signal: context?.cancelSignal ?? agent.cancelSignal,
              }),
          }),
        );
      }
    } catch (error) {
      await dispose();
      throw error;
    }

    return createSessionHandle(agent, cwd, sessionId, dispose);
  });
}
