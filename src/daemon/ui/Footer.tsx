import { Box, Text } from "ink";
import { theme } from "../../core/theme.js";

export function Footer({
  showingDiagnostics,
}: {
  showingDiagnostics: boolean;
}) {
  return (
    <Box marginTop={1}>
      <Text color={theme.muted}>
        ↑↓ Card · ←→ Lane · Enter View · L {showingDiagnostics ? "Hide" : "Log"}{" "}
        · Q Stop
      </Text>
    </Box>
  );
}
