import { useState, useMemo } from "react";
import { Box, Text, useInput, useWindowSize } from "ink";
import { stripVTControlCharacters } from "node:util";
import wrap from "wrap-ansi";
import { theme } from "../../core/theme.js";

export type DetailPage = { title: string; body: string };
export function DetailPanel({
  pages,
  onClose,
}: {
  pages: DetailPage[];
  onClose: () => void;
}) {
  const { rows, columns } = useWindowSize();
  const [index, setIndex] = useState(0);
  const [scroll, setScroll] = useState(0);
  const page = pages[index]!;
  const lines = useMemo(
    () =>
      wrap(
        stripVTControlCharacters(page.body).replaceAll("\t", "  "),
        Math.max(10, columns - 7),
        { hard: true, trim: false },
      ).split("\n"),
    [page.body, columns],
  );
  const count = Math.max(2, rows - 9);
  const end = Math.max(0, lines.length - count);
  const start = Math.min(end, scroll);
  useInput((input, key) => {
    if (
      key.escape ||
      key.return ||
      input === "q" ||
      (key.ctrl && input === "c")
    )
      return onClose();
    if (key.leftArrow || key.rightArrow) {
      setScroll(0);
      setIndex(
        (index + (key.leftArrow ? -1 : 1) + pages.length) % pages.length,
      );
      return;
    }
    const delta = key.pageDown
      ? count
      : key.pageUp
        ? -count
        : key.downArrow || input === "j"
          ? 1
          : key.upArrow || input === "k"
            ? -1
            : 0;
    if (delta) setScroll(Math.max(0, Math.min(end, start + delta)));
  });
  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor={theme.primary}
      paddingX={1}
    >
      <Text bold color={theme.primary} wrap="truncate-end">
        {pages.length > 1 ? index + 1 + "/" + pages.length + " · " : ""}
        {page.title}
      </Text>
      {lines.slice(start, start + count).map((line, i) => (
        <Text key={i} wrap="truncate-end">
          {line || " "}
        </Text>
      ))}
      <Text color={theme.muted}>
        {pages.length > 1 ? "←→ Browse · " : ""}
        {end > 0
          ? "↑↓ " +
            (start + 1) +
            "–" +
            (start + count) +
            "/" +
            lines.length +
            " · "
          : ""}
        Esc Close
      </Text>
    </Box>
  );
}
