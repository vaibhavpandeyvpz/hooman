import { basename } from "node:path";
import { Box, Text, useWindowSize } from "ink";
import { ASCII_ART } from "./ascii-logo.js";
import { theme } from "../../core/theme.js";

export function EmptyChatBanner({ model }: { model: string }) {
  const { columns, rows } = useWindowSize();
  const cwd = process.cwd();
  const project = basename(cwd) || cwd;
  if (columns < 60 || rows < 24)
    return (
      <Box flexDirection="column">
        <Text bold wrap="truncate-middle">
          <Text color={theme.primary}>Hooman</Text> {project}{" "}
          <Text color={theme.muted}>· {model}</Text>
        </Text>
        <Text color={theme.muted}>/model /sessions /help</Text>
      </Box>
    );
  return (
    <Box justifyContent="center" marginY={1}>
      <Box flexDirection="column" width={56}>
        {ASCII_ART.map((line, i) => (
          <Text key={i} color={i < 4 ? theme.primary : theme.secondary} bold>
            {line}
          </Text>
        ))}
        <Box marginTop={1} flexDirection="column">
          <Box gap={2}>
            <Box flexGrow={1} flexBasis={0}>
              <Text bold wrap="truncate-end">
                {project}
              </Text>
            </Box>
            <Box maxWidth={30}>
              <Text wrap="truncate-end" color={theme.info}>
                {model}
              </Text>
            </Box>
          </Box>
          <Text wrap="truncate-middle" color={theme.muted}>
            {cwd}
          </Text>
        </Box>
        <Box marginTop={1} justifyContent="space-between">
          {["/model", "/sessions", "/help"].map((cmd, i) => (
            <Box key={cmd} flexDirection="column">
              <Text color={theme.secondary} bold>
                {cmd}
              </Text>
              <Text color={theme.muted}>
                {["Choose model", "Resume chat", "Shortcuts"][i]}
              </Text>
            </Box>
          ))}
        </Box>
      </Box>
    </Box>
  );
}
