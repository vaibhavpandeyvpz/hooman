import type { KnownSessionMode, SessionMode } from "./schema.js";

export type ModeDefinition = {
  id: KnownSessionMode;
  name: string;
  instructions: string;
  description: string;
  tools: readonly string[];
};

export const MODE_DEFINITIONS: readonly ModeDefinition[] = [
  {
    id: "agent",
    name: "Agent",
    instructions: "modes/agent.md",
    description: "fully-feature agent surface",
    tools: [
      "fetch",
      "web_search",
      "skills",
      "retrieve_offloaded_content",
      "search_memory",
      "knowledge_search",
      "knowledge_upsert",
      "knowledge_correct",
      "strands_structured_output",
      "update_todos",
      "think",
      "launch_subagent",
      "launch_subagents_parallel",
      "sleep",
      "shell",
      "shell_output",
      "shell_stop",
      "convert_time",
      "get_current_time",
      "directory_tree",
      "get_file_info",
      "list_directory",
      "grep",
      "read_file",
      "read_multiple_files",
      "edit_file",
      "edit_multiple_files",
      "create_directory",
      "move_file",
      "ask_user",
      "search_tools",
      "activate_tools",
      "switch_mode",
    ],
  },
  {
    id: "plan",
    name: "Plan",
    instructions: "modes/plan.md",
    description: "plan a larger piece of work to execute later",
    tools: [
      "fetch",
      "web_search",
      "skills",
      "retrieve_offloaded_content",
      "search_memory",
      "knowledge_search",
      "knowledge_upsert",
      "knowledge_correct",
      "strands_structured_output",
      "update_todos",
      "think",
      "launch_subagent",
      "launch_subagents_parallel",
      "sleep",
      "shell_output",
      "shell_stop",
      "convert_time",
      "get_current_time",
      "directory_tree",
      "get_file_info",
      "list_directory",
      "grep",
      "read_file",
      "read_multiple_files",
      "edit_file",
      "edit_multiple_files",
      "ask_user",
      "search_tools",
      "activate_tools",
      "switch_mode",
    ],
  },
  {
    id: "ask",
    name: "Ask",
    instructions: "modes/ask.md",
    description: "read-only tool surface for questions and answers",
    tools: [
      "fetch",
      "web_search",
      "skills",
      "retrieve_offloaded_content",
      "search_memory",
      "knowledge_search",
      "strands_structured_output",
      "update_todos",
      "think",
      "launch_subagent",
      "launch_subagents_parallel",
      "sleep",
      "shell_output",
      "shell_stop",
      "convert_time",
      "get_current_time",
      "directory_tree",
      "get_file_info",
      "list_directory",
      "grep",
      "read_file",
      "read_multiple_files",
      "ask_user",
      "search_tools",
      "activate_tools",
      "switch_mode",
    ],
  },
  {
    id: "review",
    name: "Review",
    instructions: "modes/review.md",
    description:
      "read-only code, plan, and risk review with structured findings",
    tools: [
      "fetch",
      "web_search",
      "skills",
      "retrieve_offloaded_content",
      "search_memory",
      "knowledge_search",
      "strands_structured_output",
      "update_todos",
      "think",
      "launch_subagent",
      "launch_subagents_parallel",
      "sleep",
      "shell_output",
      "shell_stop",
      "convert_time",
      "get_current_time",
      "directory_tree",
      "get_file_info",
      "list_directory",
      "grep",
      "read_file",
      "read_multiple_files",
      "ask_user",
      "search_tools",
      "activate_tools",
      "switch_mode",
    ],
  },
  {
    id: "report-only",
    name: "Report only",
    instructions: "modes/report-only.md",
    description:
      "strict read-only research, briefings, and reporting without side effects",
    tools: [
      "fetch",
      "web_search",
      "skills",
      "retrieve_offloaded_content",
      "search_memory",
      "knowledge_search",
      "strands_structured_output",
      "update_todos",
      "think",
      "launch_subagent",
      "launch_subagents_parallel",
      "sleep",
      "convert_time",
      "get_current_time",
      "directory_tree",
      "get_file_info",
      "list_directory",
      "grep",
      "read_file",
      "read_multiple_files",
      "ask_user",
      "search_tools",
      "activate_tools",
      "switch_mode",
    ],
  },
  {
    id: "design",
    name: "Design",
    instructions: "modes/design.md",
    description:
      "design artifacts under .hooman/design with craft and DESIGN.md",
    tools: [
      "fetch",
      "web_search",
      "skills",
      "retrieve_offloaded_content",
      "search_memory",
      "knowledge_search",
      "knowledge_upsert",
      "knowledge_correct",
      "strands_structured_output",
      "update_todos",
      "think",
      "launch_subagent",
      "launch_subagents_parallel",
      "convert_time",
      "get_current_time",
      "directory_tree",
      "get_file_info",
      "list_directory",
      "grep",
      "read_file",
      "read_multiple_files",
      "edit_file",
      "edit_multiple_files",
      "ask_user",
      "search_tools",
      "activate_tools",
      "switch_mode",
      "preview_design",
      "stop_design_preview",
      "export_design",
    ],
  },
];

export function getModeDefinition(mode: SessionMode): ModeDefinition | null {
  if (!isModeDefinition(mode)) {
    return null;
  }
  return MODE_DEFINITIONS.find((entry) => entry.id === mode) ?? null;
}

export function getModeTools(mode: SessionMode): readonly string[] | null {
  return getModeDefinition(mode)?.tools ?? null;
}

/** True when a tool name appears on any mode allowlist (built-in tools). */
export function isModeListedTool(toolName: string): boolean {
  return MODE_DEFINITIONS.some((entry) => entry.tools.includes(toolName));
}

export function isModeDefinition(mode: SessionMode): boolean {
  return MODE_DEFINITIONS.some((entry) => entry.id === mode);
}

export function getModeIds(): KnownSessionMode[] {
  return MODE_DEFINITIONS.map((entry) => entry.id);
}

export function getModeOptions(): Array<{
  value: KnownSessionMode;
  name: string;
  description: string;
}> {
  return MODE_DEFINITIONS.map((entry) => ({
    value: entry.id,
    name: entry.name,
    description: entry.description,
  }));
}

export function formatModeNames(): string {
  const ids = getModeIds();
  if (ids.length <= 1) {
    return ids[0] ?? "";
  }
  return `${ids.slice(0, -1).join(", ")}, or ${ids.at(-1)}`;
}
