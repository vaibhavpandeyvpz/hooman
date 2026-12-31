import React from "react";
import { Box, Text } from "ink";
import { splitLineAtCursor } from "./prompt-input/render.js";
import {
  usePromptInputController,
  type PromptSubmission,
  type SlashCommandMenuProps,
} from "./prompt-input/hooks/usePromptInputController.js";
import { theme } from "../../core/theme.js";

export type PromptInputProps = {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value: PromptSubmission) => void;
  placeholder?: string;
  suggestion?: string;
  focus?: boolean;
  maxVisibleLines?: number;
  slashMenu?: SlashCommandMenuProps | undefined;
};

export function PromptInput({
  value,
  onChange,
  onSubmit,
  placeholder = "",
  suggestion,
  focus = true,
  maxVisibleLines = 4,
  slashMenu,
}: PromptInputProps): React.JSX.Element {
  const { view } = usePromptInputController({
    value,
    onChange,
    onSubmit,
    focus,
    maxVisibleLines,
    slashMenu,
    suggestion,
  });

  if (view.showPlaceholder) {
    return (
      <Text>
        {focus ? <Text inverse> </Text> : null}
        <Text color={theme.muted}>{suggestion ?? placeholder}</Text>
      </Text>
    );
  }

  return (
    <Box flexDirection="column">
      {view.visibleLines.map((line, index) => {
        const isCursorLine = focus && index === view.cursorLineInView;
        if (!isCursorLine) {
          return <Text key={`${view.lineOffset + index}`}>{line}</Text>;
        }
        const safeColumn = Math.min(Math.max(0, view.cursorCol), line.length);
        const parts = splitLineAtCursor(line, safeColumn);
        return (
          <Text key={`${view.lineOffset + index}`}>
            {parts.left}
            <Text inverse>{parts.at}</Text>
            {parts.right}
          </Text>
        );
      })}
    </Box>
  );
}
