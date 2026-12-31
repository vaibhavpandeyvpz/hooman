import { theme } from "../../core/theme.js";
import { useState } from "react";
import { Box, Text, useInput } from "ink";
import type { ReasoningDisplay } from "../../core/config.js";
import type { ChatLine } from "../types.js";
import { ChatMessage } from "./ChatMessage.js";
import { ThoughtEvent } from "./ThoughtEvent.js";
import { ToolEvent } from "./ToolEvent.js";
import { RetryEvent } from "./RetryEvent.js";

type TranscriptLineProps = {
  line: ChatLine;
  expanded?: boolean;
  assistantName?: string;
  reasoningDisplay?: ReasoningDisplay;
  agent?: object;
};

/** Renders a single transcript entry by role. Shared by the committed (Static) history and the live region. */
export function TranscriptLine({
  line,
  expanded,
  assistantName,
  reasoningDisplay,
  agent,
}: TranscriptLineProps) {
  return (
    <Box
      flexDirection="column"
      marginBottom={line.role === "tool" && line.done && !line.failed ? 0 : 1}
      width="100%"
    >
      {line.role === "tool" ? (
        <ToolEvent expanded={expanded} line={line} agent={agent} />
      ) : line.role === "thought" ? (
        <ThoughtEvent
          line={line}
          assistantName={assistantName}
          reasoningDisplay={reasoningDisplay}
        />
      ) : line.role === "retry" ? (
        <RetryEvent line={line} />
      ) : (
        <ChatMessage line={line} assistantName={assistantName} />
      )}
    </Box>
  );
}

type LiveTranscriptProps = {
  lines: ChatLine[];
  interactive?: boolean;
  readOnlyExpanded?: boolean;
  assistantName?: string;
  reasoningDisplay?: ReasoningDisplay;
  agent?: object;
};

function isInspectable(line: ChatLine) {
  return (
    line.role === "tool" &&
    line.done &&
    !line.failed &&
    !line.shellJobId &&
    line.resultContent !== undefined &&
    line.toolName !== "write_file" &&
    line.toolName !== "edit_file"
  );
}

// Ink cannot redraw scrollback. Keep only a bounded, chronological tail
// interactive, and never commit past an unfinished parallel call.
export function scrollbackCount(lines: ChatLine[]) {
  let end = 0;
  while (end < lines.length && lines[end]?.done) end++;
  let start = end;
  for (let i = end - 1; i >= Math.max(0, end - 5); i--) {
    const line = lines[i]!;
    if (line.role === "user") break;
    if (isInspectable(line)) start = Math.min(start, i);
  }
  return start;
}

/** Render recent calls alongside streaming entries, leaving older lines in scrollback. */
export function LiveTranscript({
  lines,
  interactive = true,
  readOnlyExpanded,
  assistantName,
  reasoningDisplay,
  agent,
}: LiveTranscriptProps) {
  const [expandedId, setExpandedId] = useState<string>();
  const newest = lines.findLast(isInspectable)?.id;
  const expanded = Boolean(newest && expandedId === newest);
  useInput(
    (input, key) => {
      if (key.ctrl && input.toLowerCase() === "o")
        setExpandedId(expanded ? undefined : newest);
    },
    { isActive: interactive && Boolean(newest) },
  );
  if (lines.length === 0) {
    return null;
  }
  return (
    <Box flexDirection="column">
      {lines.map((line) => (
        <TranscriptLine
          key={line.id}
          expanded={
            isInspectable(line)
              ? (readOnlyExpanded ?? (interactive ? expanded : undefined))
              : undefined
          }
          line={line}
          assistantName={assistantName}
          reasoningDisplay={reasoningDisplay}
          agent={agent}
        />
      ))}
      {interactive && newest && (
        <Text color={theme.muted} wrap="truncate-end">
          {" "}
          Ctrl+O {expanded ? "Collapse" : "Expand"} · /tools History
        </Text>
      )}
    </Box>
  );
}
