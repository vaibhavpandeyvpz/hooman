import { useMemo } from "react";
import {
  approvalPreview,
  redactText,
} from "../../core/approvals/presentation.js";
import { Box, Text } from "ink";
import type { ChatLine } from "../types.js";
import { useFileToolResult } from "./file-tool-diff/file-tool-result.js";
import { compactInline } from "./shared.js";
import { ToolHeading } from "./ToolProgress.js";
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
    <Box
      flexDirection="column"
      paddingLeft={1}
      marginLeft={1}
      borderStyle="single"
      borderLeft
      borderTop={false}
      borderRight={false}
      borderBottom={false}
      borderColor={theme.secondary}
    >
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

  if (
    line.done &&
    !line.failed &&
    line.resultContent !== undefined &&
    !line.shellJobId
  )
    return (
      <Box flexDirection="column">
        <ToolHeading line={line} expanded={expanded} />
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

  const result = line.resultContent
    ? compactInline(displayToolValue(line.resultContent), 256)
    : null;

  return (
    <Box flexDirection="column" width="100%">
      <ToolHeading line={line} />
      {result ? <Text color={theme.muted}>{result}</Text> : null}
    </Box>
  );
}
