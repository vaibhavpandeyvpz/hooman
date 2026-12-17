import { useMemo } from "react";
import { toolTarget } from "./shared.js";
import { Box, Text } from "ink";
import type { ChatLine } from "../types.js";
import { theme } from "../../core/theme.js";
import { Spinner } from "./Spinner.js";

export function toolDuration(line: ChatLine) {
  if (!line.startedAt) return "";
  return (
    (
      Math.max(0, (line.finishedAt ?? Date.now()) - line.startedAt) / 1000
    ).toFixed(1) + "s"
  );
}

export function ToolHeading({
  line,
  expanded,
  target,
}: {
  line: ChatLine;
  expanded?: boolean;
  target?: string;
}) {
  const running = line.phase === "running";
  const duration = toolDuration(line);
  const summary = useMemo(
    () => target ?? toolTarget(line.content),
    [line.content, target],
  );
  return (
    <Box width="100%" gap={1}>
      <Box flexShrink={0}>
        {running ? (
          <Spinner type="dots" color={theme.warning} />
        ) : (
          <Text color={line.failed ? theme.error : theme.success}>
            {line.failed ? "✗" : line.resultContent !== undefined ? "✓" : "–"}
          </Text>
        )}
      </Box>
      <Box flexGrow={1} flexBasis={0} minWidth={0}>
        <Text wrap="truncate-end">
          <Text bold>{line.toolName ?? "Tool"}</Text>
          {expanded !== undefined && (
            <Text color={theme.secondary}>{expanded ? " ▾" : " ▸"}</Text>
          )}
          {summary && !expanded && <Text color={theme.muted}> {summary}</Text>}
        </Text>
      </Box>
      <Box flexShrink={0}>
        <Text
          color={
            line.failed ? theme.error : running ? theme.warning : theme.muted
          }
        >
          {[running ? "Running" : line.failed ? "Failed" : "", duration]
            .filter(Boolean)
            .join(" ")}
        </Text>
      </Box>
    </Box>
  );
}
