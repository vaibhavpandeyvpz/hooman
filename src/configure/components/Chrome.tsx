import { createContext, useContext, type ReactNode } from "react";
import TextInput from "ink-text-input";
import { Box, Text, useWindowSize } from "ink";
import { theme } from "../../core/theme.js";
import { Spinner } from "../../chat/components/Spinner.js";

export const SettingsPath = createContext("");
export function PanelBody({
  children,
  compact = false,
}: {
  children: ReactNode;
  compact?: boolean;
}) {
  const { rows } = useWindowSize();
  return (
    <Box flexDirection="column" marginTop={compact || rows < 20 ? 0 : 1}>
      {children}
    </Box>
  );
}

export function FieldInput({
  value,
  onChange,
  onSubmit,
  sensitive,
  placeholder,
  children,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
  sensitive?: boolean;
  placeholder?: string;
  children: ReactNode;
}) {
  const { rows } = useWindowSize();
  return (
    <>
      <Box
        marginY={rows < 20 ? 0 : 1}
        borderStyle="round"
        borderColor={theme.primary}
        paddingX={1}
      >
        <Text color={theme.muted}>› </Text>
        <TextInput
          value={value}
          onChange={onChange}
          onSubmit={onSubmit}
          placeholder={placeholder ?? ""}
          mask={sensitive ? "*" : undefined}
        />
      </Box>
      <PanelFooter>{children}</PanelFooter>
    </>
  );
}
export function PanelHeader({
  children,
  confirm = false,
}: {
  children: ReactNode;
  confirm?: boolean;
}) {
  const path = useContext(SettingsPath);
  return (
    <Box flexShrink={1} minWidth={0}>
      <Text
        bold
        color={confirm ? theme.warning : theme.secondary}
        wrap="truncate-start"
      >
        {path && <Text color={theme.muted}>{path} › </Text>}
        {children}
      </Text>
    </Box>
  );
}
export function PanelFooter({ children }: { children: ReactNode }) {
  return <Text color={theme.muted}>{children}</Text>;
}
export function LoadingRow({ message }: { message: string }) {
  return (
    <Box>
      <Spinner type="dots" color={theme.primary} />
      <Text> {message}</Text>
    </Box>
  );
}
