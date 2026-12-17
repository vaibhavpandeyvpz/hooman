import { useMemo } from "react";
import {
  approvalPreview,
  redactText,
} from "../../core/approvals/presentation.js";
import { Box, Text } from "ink";
import type { ChatLine } from "../types.js";
import { useFileToolResult } from "./file-tool-diff/file-tool-result.js";
import { compactInline, formatToolArgs } from "./shared.js";
import { ToolProgress, toolDuration } from "./ToolProgress.js";
import { ToolEventFileResult } from "./ToolEventFileResult.js";
import { ShellToolEvent } from "./ShellToolEvent.js";
import { theme } from "../../core/theme.js";

type ToolEventProps = {
  line: ChatLine;
  agent?: object;
  expanded?: boolean;
};

export function displayToolValue(raw: string, limit = 64000) {
  try {
    return approvalPreview(JSON.parse(raw), limit);
  } catch {
    const safe = redactText(raw);
    return safe.length > limit ? safe.slice(0, limit) + "…" : safe;
  }
}

function InlineResult({ line }: { line: ChatLine }) {
  const args = useMemo(
    () => displayToolValue(line.content, 512),
    [line.content],
  );
  const result = useMemo(
    () => compactInline(displayToolValue(line.resultContent ?? "", 1024), 512),
    [line.resultContent],
  );
  return (
    <Box flexDirection="column" paddingLeft={2}>
      <Text wrap="truncate-end">
        <Text color={theme.muted}>Input </Text>
        {args}
      </Text>
      <Text wrap="truncate-end">
        <Text color={theme.muted}>Result </Text>
        {result || "No output"}
      </Text>
    </Box>
  );
}

export function ToolEvent({ line, agent, expanded }: ToolEventProps) {
  const fileToolResult = useFileToolResult(line);
  if (fileToolResult) {
    return <ToolEventFileResult line={line} result={fileToolResult} />;
  }

  const duration = toolDuration(line);
  if (
    line.done &&
    !line.failed &&
    line.resultContent !== undefined &&
    !line.shellJobId
  )
    return (
      <Box flexDirection="column">
        <Text wrap="truncate-end">
          <Text color={theme.success}>✓ </Text>
          {expanded !== undefined && (
            <Text color={theme.primary}>{expanded ? "▾ " : "▸ "}</Text>
          )}
          <Text bold>{line.toolName}</Text>
          <Text color={theme.muted}>
            {duration && " · " + duration}
            {expanded !== undefined ? " · Ctrl+O" : ""} · /tools
          </Text>
        </Text>
        {expanded && <InlineResult line={line} />}
      </Box>
    );
  if (
    line.toolName === "shell" ||
    line.toolName === "shell_output" ||
    line.shellJobId
  ) {
    return <ShellToolEvent line={line} agent={agent} />;
  }

  const args = formatToolArgs(line.content)[0] ?? "";
  const result = line.resultContent
    ? compactInline(displayToolValue(line.resultContent), 256)
    : null;

  return (
    <Box flexDirection="column" width="100%">
      <Text color={line.failed ? theme.error : theme.warning} bold>
        {line.failed ? "Tool failed" : "Tool"}
      </Text>
      <Text>
        <Text bold>{line.toolName ?? "unknown"}</Text>
        <Text>{args ? `: ${args}` : ""}</Text>
      </Text>
      <ToolProgress line={line} />
      {result ? <Text color={theme.muted}>{result}</Text> : null}
    </Box>
  );
}
