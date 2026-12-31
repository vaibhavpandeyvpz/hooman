import { Box, Text, useWindowSize } from "ink";
import { PromptInput } from "./PromptInput.js";
import type {
  PromptSubmission,
  SlashCommandMenuProps,
} from "./prompt-input/hooks/usePromptInputController.js";
import { theme } from "../../core/theme.js";

type ComposerProps = {
  input: string;
  running: boolean;
  disabled: boolean;
  hint: string;
  suggestion?: string;
  onChange: (value: string) => void;
  onSubmit: (value: PromptSubmission) => void;
  slashMenu?: SlashCommandMenuProps | undefined;
};

export function Composer({
  input,
  running,
  disabled,
  hint,
  suggestion,
  onChange,
  onSubmit,
  slashMenu,
}: ComposerProps) {
  const { rows } = useWindowSize();
  return (
    <>
      <Box
        borderStyle="single"
        borderColor={theme.muted}
        borderTop
        borderBottom
        borderLeft={false}
        borderRight={false}
        paddingY={0}
        paddingX={0}
      >
        <PromptInput
          value={input}
          onChange={onChange}
          onSubmit={onSubmit}
          slashMenu={slashMenu}
          suggestion={suggestion}
          placeholder={
            running ? "Queue a message…" : "Message Hooman or / for commands"
          }
          focus={!disabled}
          maxVisibleLines={rows < 20 ? 2 : 4}
        />
      </Box>

      <Box>
        <Text color={theme.muted} wrap="truncate-end">
          {hint}
        </Text>
      </Box>
    </>
  );
}
