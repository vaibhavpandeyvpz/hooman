import { Box, Text } from "ink";
import { theme } from "../../core/theme.js";
import type { DaemonSessionCard } from "../dashboard/types.js";
import { Card } from "./Card.js";

export type LaneProps = {
  title: string;
  cards: DaemonSessionCard[];
  now: number;
  width: number;
  maxVisible: number;
  selectedIndex: number | undefined;
  compact: boolean;
  accent: string;
};

export function Lane({
  title,
  cards,
  now,
  width,
  maxVisible,
  selectedIndex,
  compact,
  accent,
}: LaneProps) {
  const start = Math.max(0, (selectedIndex ?? 0) - maxVisible + 1);
  const visible = cards.slice(start, start + maxVisible);
  return (
    <Box flexDirection="column" width={width}>
      <Box marginBottom={compact ? 0 : 1}>
        <Text bold color={accent}>
          {selectedIndex !== undefined ? "❯ " : ""}
          {title} ·{" "}
          {selectedIndex !== undefined && cards.length
            ? selectedIndex + 1 + "/"
            : ""}
          {cards.length}
        </Text>
      </Box>
      {visible.length === 0 ? (
        <Text color={theme.muted}>none</Text>
      ) : (
        visible.map((card, index) => (
          <Card
            key={card.externalKey + (card.disposedAt ?? "")}
            card={card}
            now={now}
            width={width - 1}
            compact={compact}
            selected={start + index === selectedIndex}
          />
        ))
      )}
    </Box>
  );
}
