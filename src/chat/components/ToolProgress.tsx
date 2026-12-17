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

export function ToolProgress({ line }: { line: ChatLine }) {
  if (line.phase !== "running") return null;
  return (
    <Box>
      <Spinner type="dots" color={theme.warning} />
      <Text color={theme.muted}> Running {toolDuration(line)}</Text>
    </Box>
  );
}
