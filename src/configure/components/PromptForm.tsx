import { PanelBody, PanelHeader, FieldInput } from "./Chrome.js";
import React, { useEffect, useState } from "react";
import { Text } from "ink";
import type { PromptState } from "../types.js";
import { theme } from "../../core/theme.js";

type PromptFormProps = {
  prompt: PromptState;
  onSubmit: (value: string) => void | Promise<void>;
};

export function PromptForm({
  prompt,
  onSubmit,
}: PromptFormProps): React.JSX.Element {
  const [value, setValue] = useState(prompt.initialValue ?? "");

  useEffect(() => {
    setValue(prompt.initialValue ?? "");
  }, [prompt.initialValue, prompt.title, prompt.label]);

  return (
    <PanelBody>
      <PanelHeader>{prompt.title}</PanelHeader>
      <Text color={theme.muted}>{prompt.label}</Text>
      {prompt.credential && (
        <Text color={theme.muted}>
          {
            "Use ${secret:service:name} or a literal. Manage with hooman secret."
          }
        </Text>
      )}
      {prompt.note ? <Text color={theme.muted}>{prompt.note}</Text> : null}
      <FieldInput
        sensitive={prompt.credential}
        value={value}
        onChange={setValue}
        onSubmit={() => void onSubmit(value)}
        placeholder={prompt.placeholder}
      >
        Enter Submit · Esc Cancel · Ctrl+C Exit
      </FieldInput>
    </PanelBody>
  );
}
