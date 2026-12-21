import { useState } from "react";
import { Box, Text, useWindowSize } from "ink";
import SelectInput from "ink-select-input";
import TextInput from "ink-text-input";
import type { ChatQuestion } from "../questions.js";
import { theme } from "../../core/theme.js";

const FREE_TEXT_VALUE = "__free_text__";
const DISMISS_VALUE = "__dismiss__";

type QuestionPromptProps = {
  question: ChatQuestion;
  onAnswer: (answer: string) => void;
  onDismiss: () => void;
};

export function QuestionPrompt({
  question,
  onAnswer,
  onDismiss,
}: QuestionPromptProps) {
  const { rows } = useWindowSize();
  const [freeTextMode, setFreeTextMode] = useState(false);
  const [freeText, setFreeText] = useState("");

  if (freeTextMode || question.secret) {
    return (
      <Box flexDirection="column">
        <Text color={theme.primary} bold>
          {question.question}
        </Text>
        <Box marginTop={1}>
          <Text color={theme.muted}>{"> "}</Text>
          <TextInput
            value={freeText}
            onChange={setFreeText}
            onSubmit={(value) => {
              const answer = question.secret ? value : value.trim();
              setFreeText("");
              if (answer) {
                onAnswer(answer);
              } else {
                onDismiss();
              }
            }}
            mask={question.secret ? "*" : undefined}
            placeholder={question.secret ? "Enter secret" : "Type your answer"}
          />
        </Box>
        <Box marginTop={1}>
          <Text color={theme.muted}>enter submit • empty answer dismisses</Text>
        </Box>
      </Box>
    );
  }

  return (
    <Box flexDirection="column">
      <Text color={theme.primary} bold>
        {question.question}
      </Text>
      <SelectInput<string>
        limit={Math.max(2, rows - 11)}
        items={[
          ...question.options.map((option) => ({
            label: option,
            value: option,
          })),
          { label: "Type your own answer…", value: FREE_TEXT_VALUE },
          { label: "Dismiss", value: DISMISS_VALUE },
        ]}
        onSelect={(item) => {
          if (item.value === FREE_TEXT_VALUE) {
            setFreeTextMode(true);
            return;
          }
          if (item.value === DISMISS_VALUE) {
            onDismiss();
            return;
          }
          onAnswer(item.value);
        }}
      />
      <Box marginTop={1}>
        <Text color={theme.muted}>up/down - choose - enter select</Text>
      </Box>
    </Box>
  );
}
