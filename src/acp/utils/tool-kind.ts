import type { ToolKind } from "@agentclientprotocol/sdk";
import type { Tool } from "@strands-agents/sdk";
import {
  INTERNAL_ALWAYS_ALLOWED,
  SWITCH_MODE_TOOL,
} from "../../core/state/tool-approvals.js";

const KNOWN_TOOL_KINDS = new Map<string, ToolKind>([
  ["read_file", "read"],
  ["read_multiple_files", "read"],
  ["edit_file", "edit"],
  ["edit_multiple_files", "edit"],
  ["create_directory", "edit"],
  ["list_directory", "read"],
  ["directory_tree", "read"],
  ["move_file", "move"],
  ["grep", "search"],
  ["get_file_info", "read"],
  ["shell", "execute"],
  ["fill_credentials_browser", "execute"],
  ["fill_credentials_desktop", "execute"],
  ["shell_output", "execute"],
  ["shell_stop", "execute"],
  ["sleep", "other"],
  ["fetch", "fetch"],
  ["web_search", "search"],
  ["skills", "other"],
  ["retrieve_context", "read"],
  ["search_memory", "search"],
  ["search_sessions", "search"],
  ["add_memory", "other"],
  ["strands_structured_output", "other"],
  ["think", "think"],
  ["launch_subagent", "other"],
  ["update_todos", "other"],
  ["ask_user", "other"],
  ["preview_design", "other"],
  ["stop_design_preview", "other"],
  ["export_design", "other"],
  ["get_current_time", "other"],
  ["convert_time", "other"],
  [SWITCH_MODE_TOOL, "switch_mode"],
]);

export { INTERNAL_ALWAYS_ALLOWED };

export function inferToolKind(toolName: string): ToolKind {
  return KNOWN_TOOL_KINDS.get(toolName) ?? "other";
}

export function toolDisplayTitle(
  toolName: string,
  tool: Tool | undefined,
): string {
  const desc = tool?.description?.trim();
  if (desc && desc.length <= 120) {
    return `${toolName}: ${desc}`;
  }
  return toolName;
}
