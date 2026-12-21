import { Box, Text, useWindowSize } from "ink";
import { theme } from "../../core/theme.js";

type SlashCommandItem = {
  name: string;
  description: string;
};

type SlashCommandsProps = {
  items: readonly SlashCommandItem[];
  highlightIndex: number;
};

export function SlashCommands({ items, highlightIndex }: SlashCommandsProps) {
  const { rows } = useWindowSize();
  const limit = Math.max(2, Math.min(8, Math.floor(rows / 3) - 1));
  if (items.length === 0) {
    return null;
  }

  const safeIndex = Math.min(Math.max(0, highlightIndex), items.length - 1);
  const start = Math.min(
    Math.max(0, safeIndex - Math.floor(limit / 2)),
    Math.max(0, items.length - limit),
  );
  const visible = items.slice(start, start + limit);
  const hidden = items.length - visible.length;

  return (
    <Box flexDirection="column" marginBottom={rows < 20 ? 0 : 1}>
      {visible.map((item, offset) => {
        const selected = start + offset === safeIndex;
        const cmd = `/${item.name}`;
        const desc = item.description ? ` — ${item.description}` : "";
        return selected ? (
          <Text key={item.name} inverse wrap="truncate-end">
            <Text bold>{cmd}</Text>
            <Text dimColor>{desc}</Text>
          </Text>
        ) : (
          <Text key={item.name} color={theme.muted} wrap="truncate-end">
            <Text bold>{cmd}</Text>
            <Text dimColor>{desc}</Text>
          </Text>
        );
      })}
      <Text dimColor wrap="truncate-end">
        {hidden > 0 ? `${safeIndex + 1}/${items.length} • ` : ""}↑↓ Move · Tab
        Fill · Enter Send
      </Text>
    </Box>
  );
}
