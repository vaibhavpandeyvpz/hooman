import { PanelBody, PanelHeader, PanelFooter } from "./Chrome.js";
import { useState, type ReactNode } from "react";
import { Box, Text, useInput, useWindowSize } from "ink";
import type { MenuActionErrorHandler, MenuItem } from "../types.js";
import { SelectMenuItem } from "./SelectMenuItem.js";
import { theme } from "../../core/theme.js";

export type ExpansionState = readonly [boolean, (value: boolean) => void];
type MenuScreenProps = {
  expansion?: ExpansionState;
  title?: string;
  overlay?: ReactNode;
  maxRows?: number;
  filterable?: boolean;
  confirm?: boolean;
  chat?: boolean;
  description?: string;
  items: MenuItem[];
  footerHint?: string | ((item: MenuItem | undefined) => string);
  initialIndex?: number;
  onShortcut?: (
    input: string,
    item: MenuItem | undefined,
  ) => void | Promise<void>;
  onActionError?: MenuActionErrorHandler;
};

export function Confirmation({
  title,
  description,
  cancelLabel,
  confirmLabel,
  onCancel,
  onConfirm,
  onActionError,
  chat,
}: {
  title: string;
  description?: string;
  cancelLabel: string;
  confirmLabel: string;
  onCancel: MenuItem["value"];
  onConfirm: MenuItem["value"];
  onActionError?: MenuActionErrorHandler;
  chat?: boolean;
}) {
  return (
    <MenuScreen
      key={description}
      chat={chat}
      confirm
      title={title}
      description={description}
      items={[
        { label: cancelLabel, value: onCancel },
        { label: confirmLabel, value: onConfirm },
      ]}
      onActionError={onActionError}
    />
  );
}

export function MenuScreen(props: MenuScreenProps) {
  return <Menu key={props.title} {...props} />;
}

function Menu({
  title,
  overlay,
  maxRows,
  filterable,
  confirm,
  description,
  items: entries,
  expansion,
  footerHint,
  initialIndex = 0,
  onShortcut,
  onActionError,
  chat,
}: MenuScreenProps) {
  const { rows, columns } = useWindowSize();
  const [cursor, setCursor] = useState(initialIndex);
  const [filter, setFilter] = useState<string | null>(null);
  const localExpansion = useState(false);
  const [expanded, setExpanded] = expansion ?? localExpansion;
  const advanced = entries.filter((item) => item.advanced);
  const first = entries.findIndex((item) => item.advanced);
  const items =
    first === -1
      ? entries
      : [
          ...entries.slice(0, first),
          {
            key: "advanced",
            label: (expanded ? "▾ " : "▸ ") + "Advanced options",
            summary:
              advanced.length +
              " " +
              (advanced.length === 1 ? "setting" : "settings"),
            value: () => {
              setFilter(null);
              setCursor(first);
              setExpanded(!expanded);
            },
          },
          ...(expanded || filter ? advanced : []),
          ...entries.slice(first).filter((item) => !item.advanced),
        ];
  const matches = filter
    ? items.filter((item) =>
        [
          item.label,
          item.section,
          item.summary,
          item.detail,
          item.isDefault ? "default" : "",
        ]
          .join(" ")
          .toLowerCase()
          .includes(filter.toLowerCase()),
      )
    : items;
  const index = Math.max(0, Math.min(cursor, matches.length - 1));
  const selected = matches[index];
  const hint =
    typeof footerHint === "function" ? footerHint(selected) : footerHint;
  const toggle = selected?.checked !== undefined;
  // Reserve the longest toggle hint so moving between rows doesn't shift headings.
  const hintRows = items.reduce((max, item) => {
    if (item.checked === undefined) return max;
    const text =
      typeof footerHint === "function" ? footerHint(item) : footerHint;
    return Math.max(
      max,
      Math.ceil((text?.length ?? 0) / Math.max(1, columns - 4)),
    );
  }, 0);
  const limit = Math.max(
    2,
    (maxRows ??
      rows - (chat ? 10 : description ? 9 : 6) - (columns < 65 ? 2 : 0)) -
      (selected?.detail ? 2 : 0) -
      hintRows -
      (filter !== null ? 1 : 0),
  );
  // Section labels are decoration. Keep every keypress tied to a selectable row.
  const sections = new Set(items.map((item) => item.section).filter(Boolean))
    .size;
  const grouped =
    filter === null && sections > 0 && limit >= items.length + sections;
  const spacious = grouped && limit >= items.length + sections * 2;
  const start = Math.max(
    0,
    Math.min(index - Math.floor(limit / 2), matches.length - limit),
  );
  const summaryWidth = items.some((item) => item.isDefault)
    ? Math.min(40, Math.round(columns * 0.5))
    : Math.min(32, Math.round(columns * 0.45));
  const searchable =
    filterable || advanced.length > 0 || items.length >= 6 || filter !== null;
  useInput(
    (input, key) => {
      if (key.ctrl && input === "u") {
        setFilter(null);
        if (selected?.advanced) setExpanded(true);
        const visible =
          expanded || selected?.advanced
            ? items
            : items.filter((item) => !item.advanced);
        setCursor(selected ? visible.indexOf(selected) : 0);
        return;
      }
      if (key.ctrl || key.meta || key.escape) return;
      const move =
        key.upArrow || (filter === null && input === "k")
          ? -1
          : key.downArrow || (filter === null && input === "j")
            ? 1
            : 0;
      if (move && matches.length) {
        setCursor((index + move + matches.length) % matches.length);
        return;
      }
      if (key.pageDown || key.pageUp) {
        setCursor(
          Math.max(
            0,
            Math.min(
              matches.length - 1,
              index + (key.pageDown ? limit : -limit),
            ),
          ),
        );
        return;
      }
      if (key.return || (filter === null && toggle && input === " ")) {
        if (selected)
          void Promise.resolve()
            .then(() => selected.value())
            .catch((error) => onActionError?.(error));
        return;
      }
      if (filter !== null) {
        if (key.backspace || key.delete)
          setFilter(filter ? Array.from(filter).slice(0, -1).join("") : null);
        else if (input && !/[\x00-\x1f]/.test(input)) setFilter(filter + input);
        else return;
        setCursor(0);
      } else if (searchable && input === "/") {
        setFilter("");
        setCursor(0);
      } else if (input) void onShortcut?.(input, selected);
    },
    { isActive: !overlay },
  );
  if (overlay) return <>{overlay}</>;
  return (
    <PanelBody compact={chat}>
      <Box justifyContent="space-between">
        <PanelHeader confirm={confirm}>{title}</PanelHeader>
        {searchable && (
          <Text color={theme.muted}>
            {matches.length ? index + 1 : 0}/{matches.length}{" "}
            {filter === null ? "/ Filter" : "Ctrl+U Clear"}
          </Text>
        )}
      </Box>
      {description && <Text color={theme.muted}>{description}</Text>}
      {filter !== null && (
        <Text color={theme.primary} wrap="truncate-start">
          Filter › {filter}▏
        </Text>
      )}
      <Box flexDirection="column" marginY={chat ? 0 : 1}>
        {!matches.length && <Text color={theme.muted}>No matches</Text>}
        {matches.slice(start, start + limit).map((item, i) => {
          const active = start + i === index;
          return (
            <Box key={item.key ?? start + i} flexDirection="column">
              {grouped &&
                item.section &&
                item.section !== matches[start + i - 1]?.section && (
                  <Box marginTop={spacious && i > 0 ? 1 : 0}>
                    <Text color={theme.secondary} bold>
                      {item.section}
                    </Text>
                  </Box>
                )}
              <Box
                paddingLeft={item.advanced && !filter ? 2 : 0}
                marginTop={spacious && !item.section ? 1 : 0}
              >
                <Text color={theme.primary}>{active ? "❯ " : "  "}</Text>
                <Box
                  flexGrow={item.summary ? 0 : 1}
                  flexBasis={item.summary ? summaryWidth : 0}
                  minWidth={0}
                >
                  <SelectMenuItem
                    label={item.label}
                    boldSubstring={item.boldSubstring}
                    oauthStatus={item.oauthStatus}
                    isSelected={active}
                  />
                  {item.isDefault && (
                    <Box marginLeft={1} flexShrink={0}>
                      <Text color={theme.secondary} bold>
                        [Default]
                      </Text>
                    </Box>
                  )}
                </Box>
                {item.summary && (
                  <Box flexGrow={1} flexBasis={0} minWidth={0} marginLeft={1}>
                    <Text
                      wrap="truncate-end"
                      color={active ? theme.info : theme.muted}
                    >
                      {item.summary}
                    </Text>
                  </Box>
                )}
                {item.choice && <Text color={theme.success}> ● Selected</Text>}
                {item.checked !== undefined && (
                  <Text color={item.checked ? theme.success : theme.muted}>
                    {" "}
                    {item.checked ? "● On " : "○ Off"}
                  </Text>
                )}
              </Box>
            </Box>
          );
        })}
      </Box>
      {selected?.detail && (
        <Box height={2} overflow="hidden">
          <Text color={theme.muted}>{selected.detail}</Text>
        </Box>
      )}
      {toggle && hint && <Text color={theme.muted}>{hint}</Text>}
      <PanelFooter>
        {confirm
          ? "↑↓ Move · Enter Select · Esc Cancel"
          : filter !== null
            ? "↑↓ Move · Enter Select · Ctrl+U Clear"
            : toggle
              ? "Space Toggle & save · Esc Back"
              : (hint ??
                (chat
                  ? "↑↓ Move · Enter Select · Esc Cancel"
                  : "↑↓ Move · Enter Select · Esc Back"))}
      </PanelFooter>
    </PanelBody>
  );
}
