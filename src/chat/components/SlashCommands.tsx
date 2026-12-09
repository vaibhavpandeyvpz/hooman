import { Box, Text } from "ink";
import { theme } from "../../core/theme.js";

type SlashCommandItem = {
  name: string;
  description: string;
};

type SlashCommandsProps = {
  items: readonly SlashCommandItem[];
  highlightIndex: number;
};

/** Rows shown at once; the window follows the highlighted command. */
const MAX_VISIBLE = 8;

export function SlashCommands({ items, highlightIndex }: SlashCommandsProps) {
  if (items.length === 0) {
    return null;
  }

  const safeIndex = Math.min(Math.max(0, highlightIndex), items.length - 1);
  const start = Math.min(
    Math.max(0, safeIndex - Math.floor(MAX_VISIBLE / 2)),
    Math.max(0, items.length - MAX_VISIBLE),
  );
  const visible = items.slice(start, start + MAX_VISIBLE);
  const hidden = items.length - visible.length;

  return (
    <Box flexDirection="column" marginBottom={1}>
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
      <Text dimColor>
        {hidden > 0 ? `${safeIndex + 1}/${items.length} • ` : ""}↑↓ • tab
        complete • enter submit
      </Text>
    </Box>
  );
}
