import type { SessionConfigOption } from "@agentclientprotocol/sdk";
import type { Config } from "../core/config.js";
import { MODE_DEFINITIONS } from "../core/modes/definitions.js";
import type { SessionMode } from "../core/modes/schema.js";
import {
  REASONING_EFFORT_LEVELS,
  REASONING_EFFORT_OFF,
} from "../core/utils/reasoning-effort.js";

/** Config option id for the session mode selector (mirrors `session/set_mode`). */
export const CONFIG_ID_MODE = "mode";
/** Config option id for the language-model selector. */
export const CONFIG_ID_MODEL = "model";
/** Config option id for the reasoning-effort selector. */
export const CONFIG_ID_EFFORT = "effort";
/** Config option id for the yolo (auto-approve) boolean toggle. */
export const CONFIG_ID_YOLO = "yolo";

/** Name of the currently-active (default) named LLM, if any are configured. */
export function currentModelName(config: Config): string | undefined {
  return (
    config.llms.find((entry) => entry.default)?.name ?? config.llms[0]?.name
  );
}

/**
 * Build the ACP `configOptions` advertised for a session: a language-model
 * selector (the requested feature) followed by the session-mode selector.
 *
 * Session Config Options supersede the older `modes` field; agents that expose
 * mode-like config should send both and keep them in sync during the transition
 * (see https://agentclientprotocol.com/protocol/v1/session-config-options).
 */
export function buildSessionConfigOptions(
  config: Config,
  currentMode: SessionMode,
  yoloOn = false,
): SessionConfigOption[] {
  const options: SessionConfigOption[] = [];

  const modelValues = config.llms.map((llm) => ({
    value: llm.name,
    name: llm.name,
    description: `${llm.provider}/${llm.options.model}`,
  }));
  const currentModel = currentModelName(config);
  if (modelValues.length > 0 && currentModel) {
    options.push({
      id: CONFIG_ID_MODEL,
      name: "Model",
      description: "Language model used for this session",
      category: "model",
      type: "select",
      currentValue: currentModel,
      options: modelValues,
    });
  }

  // Reasoning effort stays in this session. The `off` value
  // disables optional reasoning (see reasoning-effort helpers). Tagged as
  // `model_config`: per the model-config-category RFD this is a secondary
  // model parameter that clients group alongside the primary `model` selector.
  // https://agentclientprotocol.com/rfds/model-config-category
  if (modelValues.length > 0 && currentModel) {
    options.push({
      id: CONFIG_ID_EFFORT,
      name: "Reasoning Effort",
      description:
        "Reasoning effort for this session only. Starts off and follows model switches.",
      category: "model_config",
      type: "select",
      currentValue: config.sessionEffort ?? REASONING_EFFORT_OFF,
      options: [
        {
          value: REASONING_EFFORT_OFF,
          name: REASONING_EFFORT_OFF,
          description: "Disable optional reasoning",
        },
        ...REASONING_EFFORT_LEVELS.map((level) => ({
          value: level,
          name: level,
          description: `${level} reasoning effort`,
        })),
      ],
    });
  }

  options.push({
    id: CONFIG_ID_MODE,
    name: "Session Mode",
    description: "Controls the tool surface and permission behaviour",
    category: "mode",
    type: "select",
    currentValue: currentMode,
    options: MODE_DEFINITIONS.map((mode) => ({
      value: mode.id,
      name: mode.name,
      description: mode.description,
    })),
  });

  // Yolo (auto-approve all tool calls) is a boolean toggle rather than a mode
  // value. Tagged `model_config` so clients group it alongside the other
  // per-session model controls instead of the mode selector.
  options.push({
    id: CONFIG_ID_YOLO,
    name: "Yolo",
    description: "Auto-approve tool calls without prompting",
    category: "model_config",
    type: "boolean",
    currentValue: yoloOn,
  });

  return options;
}
