import React from "react";
import { Box, Text, useWindowSize } from "ink";
import { ASCII_ART } from "./ascii-logo.js";
import { theme } from "../../core/theme.js";

export function EmptyChatBanner({
  model,
}: {
  model: string;
}): React.JSX.Element {
  const { columns, rows } = useWindowSize();
  if (columns < 60 || rows < 22)
    return (
      <Text bold wrap="truncate-end" color={theme.primary}>
        Hooman · {model}
      </Text>
    );
  return (
    <Box flexDirection="column" width="100%">
      <Box
        width="100%"
        flexDirection="row"
        justifyContent="center"
        paddingY={1}
      >
        <Box flexDirection="column" width={56}>
          {ASCII_ART.map((line, i) => (
            <Text key={i} color={theme.primary} bold>
              {line}
            </Text>
          ))}
          <Text wrap="truncate-middle" bold>
            {model}
          </Text>
          <Text wrap="truncate-middle" color={theme.secondary}>
            {process.cwd()}
          </Text>
          <Text color={theme.muted}>
            /model Choose model /sessions Resume /help Shortcuts
          </Text>
        </Box>
      </Box>
    </Box>
  );
}
