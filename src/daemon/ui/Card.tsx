import { Box, Text } from "ink";
import { theme } from "../../core/theme.js";

import type { DaemonSessionCard } from "../dashboard/types.js";
import {
  disposeReasonLabel,
  formatElapsed,
  originLabel,
  phaseLabel,
} from "./format.js";

function phaseColor(card: DaemonSessionCard): string {
  if (card.errorMessage) {
    return theme.error;
  }
  switch (card.phase) {
    case "waiting_slot":
    case "queued":
      return theme.warning;
    case "approval":
      return theme.secondary;
    default:
      return card.status === "in_progress" ? theme.success : theme.muted;
  }
}

function statusBadge(card: DaemonSessionCard): string {
  if (card.status === "in_progress") {
    return `\u25cf ${phaseLabel(card.phase)}`;
  }
  if (card.status === "disposed") {
    return `\u25cb ${disposeReasonLabel(card.disposeReason)}`;
  }
  return "idle";
}

export type CardProps = {
  card: DaemonSessionCard;
  now: number;
  width: number;
  selected: boolean;
  compact: boolean;
};

export function Card({ card, now, width, selected, compact }: CardProps) {
  const identity = card.title?.trim() || originLabel(card);
  const age = formatElapsed(
    card.status === "disposed" ? (card.disposedAt ?? now) : card.lastActiveAt,
    now,
  );
  const preview =
    card.errorMessage ||
    card.toolLabel ||
    card.streamPreview ||
    card.promptPreview;
  const status = statusBadge(card);
  return (
    <Box
      width={width}
      flexDirection="column"
      marginBottom={compact ? 0 : 1}
      borderStyle="single"
      borderLeft
      borderRight={false}
      borderTop={false}
      borderBottom={false}
      borderColor={selected ? theme.primary : theme.muted}
      paddingLeft={1}
    >
      <Box gap={1}>
        <Box flexGrow={1} flexBasis={0} minWidth={0}>
          <Text
            wrap="truncate-end"
            bold
            color={selected ? theme.primary : undefined}
          >
            {selected ? "❯ " : ""}
            {identity}
          </Text>
        </Box>
        <Box flexShrink={0}>
          <Text color={theme.muted}>{age}</Text>
        </Box>
      </Box>
      <Text wrap="truncate-end">
        <Text color={phaseColor(card)}>{status}</Text>
        {card.queueDepth > 1 && (
          <Text color={theme.warning}> · {card.queueDepth - 1} waiting</Text>
        )}
        {compact && preview && (
          <Text color={card.errorMessage ? theme.error : theme.muted}>
            {" "}
            · {preview}
          </Text>
        )}
      </Text>
      {!compact && (
        <Text
          wrap="truncate-end"
          color={
            card.errorMessage
              ? theme.error
              : card.toolLabel
                ? theme.secondary
                : theme.muted
          }
        >
          {preview || " "}
        </Text>
      )}
    </Box>
  );
}
