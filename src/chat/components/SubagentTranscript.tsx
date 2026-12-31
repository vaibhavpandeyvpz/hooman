import { useMemo, useRef, useState } from "react";
import {
  Box,
  Text,
  useBoxMetrics,
  useInput,
  useWindowSize,
  type DOMElement,
} from "ink";
import { stripVTControlCharacters } from "node:util";
import type { SubagentSnapshot } from "../../core/subagents/types.js";
import {
  subagentMessages,
  type SubagentMessage,
} from "../../core/subagents/transcript.js";
import { theme } from "../../core/theme.js";
import type { ChatLine } from "../types.js";
import { LiveTranscript } from "./Transcript.js";

export function transcriptLines(
  messages: SubagentMessage[],
  userTitle = "Parent",
): ChatLine[] {
  return messages.map((message) => ({
    id: message.id,
    role: message.role === "error" ? "system" : message.role,
    title:
      message.role === "error"
        ? "Error"
        : message.id === "assignment"
          ? "Assignment"
          : userTitle,
    content: stripVTControlCharacters(message.text),
    resultContent: message.result && stripVTControlCharacters(message.result),
    toolName: message.tool,
    failed: message.failed,
    startedAt: message.startedAt,
    finishedAt: message.finishedAt,
    phase: message.finishedAt ? "done" : "running",
    done: !!message.finishedAt,
    estimatedTokens:
      message.role === "thought"
        ? Math.ceil(message.text.length / 4)
        : undefined,
  }));
}

export function SubagentTranscript({
  runs,
  onStop,
  onClose,
}: {
  runs: SubagentSnapshot[];
  onStop: (id: string) => void;
  onClose: () => void;
}) {
  const [selected, select] = useState(
    () => (runs.find((r) => !r.finishedAt) ?? runs.at(-1))?.id,
  );
  const [scroll, setScroll] = useState<number>();
  const [expanded, setExpanded] = useState(false);
  const viewport = useRef<DOMElement>(null);
  const { height } = useBoxMetrics(viewport);
  const { rows } = useWindowSize();
  const count = Math.max(3, rows - 6);
  const end = Math.max(0, height - count);
  const offset = Math.min(scroll ?? end, end);
  const index = Math.max(
    0,
    runs.findIndex((r) => r.id === selected),
  );
  const run = runs[index];
  const lines = useMemo(
    () => (run ? transcriptLines(subagentMessages(run)) : []),
    [run],
  );
  useInput((input, key) => {
    if (key.escape || input === "q" || (key.ctrl && input === "c"))
      return onClose();
    if (!run) return;
    if (key.leftArrow || key.rightArrow) {
      select(
        runs[(index + (key.leftArrow ? -1 : 1) + runs.length) % runs.length]!
          .id,
      );
      setScroll(undefined);
    }
    if (key.ctrl && input === "o") setExpanded((value) => !value);
    if (input === "s" && run.status === "running") onStop(run.id);
    const delta = key.pageDown
      ? count
      : key.pageUp
        ? -count
        : key.upArrow || input === "k"
          ? -1
          : key.downArrow || input === "j"
            ? 1
            : 0;
    if (delta)
      setScroll(
        offset + delta >= end ? undefined : Math.max(0, offset + delta),
      );
  });
  return (
    <Box
      flexDirection="column"
      width="100%"
      borderStyle="round"
      borderColor={theme.primary}
      paddingX={1}
    >
      <Text bold color={theme.primary} wrap="truncate-end">
        {run
          ? `${index + 1}/${runs.length} · ${run.name} · ${run.status}`
          : "Subagents"}
        {run?.model ? " · " + run.model : ""}
      </Text>
      <Box height={count} flexDirection="column" overflowY="hidden">
        <Box
          ref={viewport}
          flexDirection="column"
          flexShrink={0}
          marginTop={-offset}
        >
          {!run && (
            <Text color={theme.muted}>
              No subagents have run in this session.
            </Text>
          )}
          {run?.truncated && (
            <Text color={theme.muted}>Earlier activity trimmed</Text>
          )}
          <LiveTranscript
            lines={lines}
            interactive={false}
            readOnlyExpanded={expanded}
            assistantName={run?.name}
            reasoningDisplay={expanded ? "full" : "collapsed"}
          />
        </Box>
      </Box>
      <Text color={theme.muted} wrap="truncate-end">
        {end ? `${offset + 1}–${offset + count}/${height} · ` : ""}
        {run?.thinkingTokens ? `~${run.thinkingTokens} thinking tokens · ` : ""}
        {run?.tokens ? `${run.tokens} tokens · ` : ""}Read only
      </Text>
      <Text color={theme.muted} wrap="truncate-end">
        Esc Back{run?.status === "running" ? " · s Stop" : ""}
        {runs.length > 1 ? " · ←→ Browse" : ""} · ↑↓ Scroll · Ctrl+O{" "}
        {expanded ? "Collapse" : "Expand"}
      </Text>
    </Box>
  );
}
