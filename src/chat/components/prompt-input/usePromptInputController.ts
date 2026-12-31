import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useInput } from "ink";
import fs from "node:fs/promises";
import path from "node:path";
import type { InputState } from "./input-model.js";
import {
  clampCursor,
  deleteBackward,
  deleteForward,
  deleteToLineEnd,
  deleteToLineStart,
  deleteWordBackward,
  deleteWordForward,
  insertText,
  moveCursorDown,
  moveCursorLeft,
  moveCursorLineEnd,
  moveCursorLineStart,
  moveCursorRight,
  moveCursorUp,
  moveCursorWordLeft,
  moveCursorWordRight,
} from "./input-model.js";
import {
  formatAttachmentRef,
  expandPasteRefs,
  formatPasteRef,
  normalizePastedText,
  parseAttachmentRefs,
  parsePastedFilePathCandidates,
  parsePasteRefs,
  shouldCollapsePaste,
} from "./paste.js";
import { getPromptView, type PromptView } from "./render.js";
import { getCwd } from "../../../core/utils/cwd-context.js";
import { saveClipboardImageAsAttachment } from "./clipboard-image.js";
import { isMouseInput } from "../../mouse.js";

const MAX_PROMPT_HISTORY = 500;

type PromptHistoryEntry = {
  /** Raw buffer including `[paste #n]` / `[attachment #n]` tokens. */
  value: string;
  pastes: Record<number, string>;
  attachments: Record<number, string>;
};

function nextPasteAttachmentId(map: Record<number, string>): number {
  const ids = Object.keys(map)
    .map((k) => Number.parseInt(k, 10))
    .filter((n) => Number.isFinite(n));
  return ids.length === 0 ? 1 : Math.max(...ids) + 1;
}

/** First slash-command token after `/` (no spaces/newlines inside token). Lowercase. Null if input does not start with `/` after trim. */
function slashFirstCommandToken(value: string): string | null {
  const trimmed = value.trimStart();
  if (!trimmed.startsWith("/")) {
    return null;
  }
  const rest = trimmed.slice(1);
  const m = /^([^\s\n]*)/.exec(rest);
  const segment = m?.[1] ?? "";
  return segment.toLowerCase();
}

export type PromptSubmission = {
  text: string;
  attachments: string[];
};

export type SlashCommandMenuProps = {
  itemCount: number;
  highlightIndex: number;
  /** Name of the highlighted command (e.g. `model`). Used so Enter completes partial `/` instead of submitting. */
  highlightedCommandName: string;
  onHighlightChange: (index: number) => void;
  completeSelected: () => void;
};

type Args = {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value: PromptSubmission) => void;
  focus: boolean;
  maxVisibleLines: number;
  /** When set and `itemCount > 0`, ↑/↓ cycle selection; Tab completes; Enter completes if the typed token still mismatches the highlight, otherwise submits. */
  suggestion?: string;
  slashMenu?: SlashCommandMenuProps | undefined;
};

type Result = {
  view: PromptView;
};

export function usePromptInputController({
  value,
  onChange,
  onSubmit,
  focus,
  maxVisibleLines,
  slashMenu,
  suggestion,
}: Args): Result {
  const [cursor, setCursor] = useState(value.length);
  const [col, setCol] = useState<number | null>(null);
  const [pastes, setPastes] = useState<Record<number, string>>({});
  const [attachments, setAttachments] = useState<Record<number, string>>({});

  const valueRef = useRef(value);
  const cursorRef = useRef(cursor);
  const pastesRef = useRef(pastes);
  const attachmentsRef = useRef(attachments);
  const nextPasteIdRef = useRef(1);
  const nextAttachmentIdRef = useRef(1);
  const chunksRef = useRef<string[]>([]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Previous `value` from the parent (controlled); used to snap caret after slash completion. */
  const prevControlledValueRef = useRef<string | null>(null);

  const promptHistoryRef = useRef<PromptHistoryEntry[]>([]);
  /** Index into promptHistoryRef while browsing with ↑/↓; `null` when editing freely. */
  const historyBrowseIndexRef = useRef<number | null>(null);

  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  useEffect(() => {
    cursorRef.current = cursor;
  }, [cursor]);

  useEffect(() => {
    pastesRef.current = pastes;
  }, [pastes]);

  useEffect(() => {
    attachmentsRef.current = attachments;
  }, [attachments]);

  useEffect(() => {
    const idx = historyBrowseIndexRef.current;
    if (idx !== null) {
      const expected = promptHistoryRef.current[idx]?.value;
      if (expected !== undefined && value !== expected) {
        historyBrowseIndexRef.current = null;
      }
    }
  }, [value]);

  useEffect(() => {
    const prev = prevControlledValueRef.current;
    prevControlledValueRef.current = value;
    setCursor((prevCursor) => {
      let next = clampCursor(value, prevCursor);
      if (
        prev !== null &&
        value.length > prev.length &&
        value.startsWith(prev) &&
        /^\/[^\s]*$/.test(prev)
      ) {
        next = value.length;
      }
      return next;
    });
    setCol(null);
  }, [value]);

  useEffect(
    () => () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    },
    [],
  );

  useEffect(() => {
    const ids = new Set(parsePasteRefs(value));
    setPastes((prev) => {
      const entries = Object.entries(prev);
      const hasOrphans = entries.some(([raw]) => {
        const id = Number.parseInt(raw, 10);
        return !ids.has(id);
      });
      if (!hasOrphans) {
        return prev;
      }
      const next: Record<number, string> = {};
      for (const [raw, text] of entries) {
        const id = Number.parseInt(raw, 10);
        if (ids.has(id)) {
          next[id] = text;
        }
      }
      return next;
    });
  }, [value]);

  useEffect(() => {
    const ids = new Set(parseAttachmentRefs(value));
    setAttachments((prev) => {
      const entries = Object.entries(prev);
      const hasOrphans = entries.some(([raw]) => {
        const id = Number.parseInt(raw, 10);
        return !ids.has(id);
      });
      if (!hasOrphans) {
        return prev;
      }
      const next: Record<number, string> = {};
      for (const [raw, attachmentPath] of entries) {
        const id = Number.parseInt(raw, 10);
        if (ids.has(id)) {
          next[id] = attachmentPath;
        }
      }
      return next;
    });
  }, [value]);

  const apply = useCallback(
    (next: InputState) => {
      const clamped = clampCursor(next.value, next.cursor);
      setCursor(clamped);
      setCol(null);
      if (next.value !== valueRef.current) {
        onChange(next.value);
      }
    },
    [onChange],
  );

  const resetPasteAttachmentMaps = useCallback(() => {
    pastesRef.current = {};
    attachmentsRef.current = {};
    setPastes({});
    setAttachments({});
    nextPasteIdRef.current = 1;
    nextAttachmentIdRef.current = 1;
  }, []);

  const applyHistoryEntry = useCallback(
    (entry: PromptHistoryEntry) => {
      const p = { ...entry.pastes };
      const a = { ...entry.attachments };
      pastesRef.current = p;
      attachmentsRef.current = a;
      setPastes(p);
      setAttachments(a);
      nextPasteIdRef.current = nextPasteAttachmentId(p);
      nextAttachmentIdRef.current = nextPasteAttachmentId(a);
      apply({ value: entry.value, cursor: entry.value.length });
    },
    [apply],
  );

  const getState = useCallback(
    (): InputState => ({
      value: valueRef.current,
      cursor: clampCursor(valueRef.current, cursorRef.current),
    }),
    [],
  );

  const submit = useCallback(() => {
    const raw = valueRef.current;
    const expanded = expandPasteRefs(raw, pastesRef.current);
    const attachmentIds = parseAttachmentRefs(raw);
    const attachmentPaths = attachmentIds
      .map((id) => attachmentsRef.current[id])
      .filter((value): value is string => Boolean(value));
    const trimmed = raw.trim();
    if (trimmed.length > 0) {
      const pastesSnap: Record<number, string> = {};
      for (const id of parsePasteRefs(trimmed)) {
        const blob = pastesRef.current[id];
        if (blob !== undefined) {
          pastesSnap[id] = blob;
        }
      }
      const attachmentsSnap: Record<number, string> = {};
      for (const id of parseAttachmentRefs(trimmed)) {
        const path = attachmentsRef.current[id];
        if (path !== undefined) {
          attachmentsSnap[id] = path;
        }
      }
      const entry: PromptHistoryEntry = {
        value: trimmed,
        pastes: pastesSnap,
        attachments: attachmentsSnap,
      };
      const h = promptHistoryRef.current;
      const last = h[h.length - 1];
      if (!last || last.value !== entry.value) {
        promptHistoryRef.current = [...h, entry].slice(-MAX_PROMPT_HISTORY);
      }
    }
    historyBrowseIndexRef.current = null;
    onSubmit({ text: expanded, attachments: [...new Set(attachmentPaths)] });
    resetPasteAttachmentMaps();
    setCol(null);
  }, [onSubmit, resetPasteAttachmentMaps]);

  const normalizeCandidatePath = useCallback((candidate: string): string => {
    const expanded =
      candidate === "~" || candidate.startsWith("~/")
        ? path.join(process.env.HOME ?? "", candidate.slice(1))
        : candidate;
    return path.isAbsolute(expanded)
      ? path.resolve(expanded)
      : path.resolve(getCwd(), expanded);
  }, []);

  const readAttachmentPath = useCallback(
    async (candidate: string): Promise<string | null> => {
      const filePath = normalizeCandidatePath(candidate);
      try {
        const info = await fs.stat(filePath);
        return info.isFile() ? filePath : null;
      } catch {
        return null;
      }
    },
    [normalizeCandidatePath],
  );

  const applyAttachmentPaths = useCallback(
    (paths: string[]) => {
      if (paths.length === 0) {
        return false;
      }
      let state = getState();
      const nextAttachments: Record<number, string> = {};
      for (const attachmentPath of paths) {
        const id = nextAttachmentIdRef.current;
        nextAttachmentIdRef.current += 1;
        nextAttachments[id] = attachmentPath;
        const prefix =
          state.value.length > 0 &&
          state.cursor > 0 &&
          !/\s/.test(state.value[state.cursor - 1] ?? "")
            ? " "
            : "";
        state = insertText(state, `${prefix}${formatAttachmentRef(id)}`);
      }
      setAttachments((prev) => ({ ...prev, ...nextAttachments }));
      apply(state);
      return true;
    },
    [apply, getState],
  );

  const applyTextPaste = useCallback(
    (text: string) => {
      const state = getState();
      const collapse = text.length > 1 && shouldCollapsePaste(text);
      if (collapse) {
        const id = nextPasteIdRef.current;
        nextPasteIdRef.current += 1;
        setPastes((prev) => ({
          ...prev,
          [id]: text,
        }));
        apply(insertText(state, formatPasteRef(id)));
        return;
      }
      apply(insertText(state, text));
    },
    [apply, getState],
  );

  const applyPaste = useCallback(
    (raw: string) => {
      const text = normalizePastedText(raw);
      if (text.length === 0) {
        return;
      }
      const candidates = parsePastedFilePathCandidates(text);
      if (candidates.length > 0) {
        void Promise.all(
          candidates.map((candidate) => readAttachmentPath(candidate)),
        ).then((paths) => {
          const valid = paths.filter((value): value is string =>
            Boolean(value),
          );
          if (
            valid.length === candidates.length &&
            applyAttachmentPaths(valid)
          ) {
            return;
          }
          applyTextPaste(text);
        });
        return;
      }
      applyTextPaste(text);
    },
    [applyAttachmentPaths, applyTextPaste, readAttachmentPath],
  );

  const applyClipboardImage = useCallback(() => {
    void saveClipboardImageAsAttachment().then((attachmentPath) => {
      if (attachmentPath) {
        applyAttachmentPaths([attachmentPath]);
      }
    });
  }, [applyAttachmentPaths]);

  const clearChunkTimer = useCallback(() => {
    if (!timerRef.current) {
      return;
    }
    clearTimeout(timerRef.current);
    timerRef.current = null;
  }, []);

  const drainChunks = useCallback((): string | null => {
    if (chunksRef.current.length === 0) {
      return null;
    }
    clearChunkTimer();
    const raw = chunksRef.current.join("");
    chunksRef.current = [];
    return raw;
  }, [clearChunkTimer]);

  const flush = useCallback((): boolean => {
    const raw = drainChunks();
    if (!raw) {
      return false;
    }
    applyPaste(raw);
    return true;
  }, [applyPaste, drainChunks]);

  const queueChunk = useCallback(
    (chunk: string) => {
      clearChunkTimer();
      chunksRef.current.push(chunk);
      timerRef.current = setTimeout(() => {
        const raw = drainChunks();
        if (!raw) {
          return;
        }
        applyPaste(raw);
      }, 40);
    },
    [applyPaste, clearChunkTimer, drainChunks],
  );

  const ctrlMoves = useMemo(
    () =>
      ({
        a: moveCursorLineStart,
        b: moveCursorLeft,
        d: deleteForward,
        e: moveCursorLineEnd,
        f: moveCursorRight,
        k: deleteToLineEnd,
        u: deleteToLineStart,
        w: deleteWordBackward,
      }) as const,
    [],
  );

  const metaMoves = useMemo(
    () =>
      ({
        b: moveCursorWordLeft,
        f: moveCursorWordRight,
        d: deleteWordForward,
      }) as const,
    [],
  );

  const slashMenuRef = useRef(slashMenu);
  slashMenuRef.current = slashMenu;

  useInput(
    (input, key) => {
      if (isMouseInput(input)) {
        return;
      }

      const state = getState();
      const menu = slashMenuRef.current;
      const slashNavActive =
        menu && menu.itemCount > 0 && !key.ctrl && !key.meta && !key.super;

      if (slashNavActive && key.upArrow) {
        menu.onHighlightChange(
          (menu.highlightIndex - 1 + menu.itemCount) % menu.itemCount,
        );
        return;
      }
      if (slashNavActive && key.downArrow) {
        menu.onHighlightChange((menu.highlightIndex + 1) % menu.itemCount);
        return;
      }

      if (key.return) {
        if (flush()) {
          return;
        }
        const hasBackslash =
          !key.shift &&
          !key.meta &&
          state.cursor > 0 &&
          state.value[state.cursor - 1] === "\\";
        if (hasBackslash) {
          const withoutBackslash = deleteBackward(state);
          apply(insertText(withoutBackslash, "\n"));
          return;
        }
        if (key.shift || key.meta) {
          apply(insertText(state, "\n"));
          return;
        }
        const menuEnter = slashMenuRef.current;
        if (
          menuEnter &&
          menuEnter.itemCount > 0 &&
          menuEnter.highlightedCommandName
        ) {
          const token = slashFirstCommandToken(state.value);
          if (
            token !== null &&
            token !== menuEnter.highlightedCommandName.toLowerCase()
          ) {
            menuEnter.completeSelected();
            return;
          }
        }
        submit();
        return;
      }

      if (key.leftArrow && (key.ctrl || key.meta || key.super)) {
        apply(moveCursorWordLeft(state));
        return;
      }
      if (key.rightArrow && (key.ctrl || key.meta || key.super)) {
        apply(moveCursorWordRight(state));
        return;
      }

      if (key.leftArrow) {
        apply(moveCursorLeft(state));
        return;
      }
      if (key.rightArrow) {
        apply(moveCursorRight(state));
        return;
      }
      if (key.home) {
        apply(moveCursorLineStart(state));
        return;
      }
      if (key.end) {
        apply(moveCursorLineEnd(state));
        return;
      }

      const singleLine = !state.value.includes("\n");
      if (singleLine && !slashNavActive && key.upArrow) {
        const h = promptHistoryRef.current;
        if (h.length === 0) {
          return;
        }
        let idx = historyBrowseIndexRef.current;
        if (idx === null) {
          idx = h.length - 1;
        } else {
          idx = Math.max(0, idx - 1);
        }
        historyBrowseIndexRef.current = idx;
        applyHistoryEntry(h[idx]!);
        return;
      }
      if (singleLine && !slashNavActive && key.downArrow) {
        const h = promptHistoryRef.current;
        const idx = historyBrowseIndexRef.current;
        if (idx === null) {
          const moved = moveCursorDown(state, col ?? undefined);
          setCol(moved.targetColumn);
          setCursor(moved.state.cursor);
          return;
        }
        if (idx >= h.length - 1) {
          historyBrowseIndexRef.current = null;
          apply({ value: "", cursor: 0 });
          setCol(null);
          resetPasteAttachmentMaps();
          return;
        }
        const nextIdx = idx + 1;
        historyBrowseIndexRef.current = nextIdx;
        applyHistoryEntry(h[nextIdx]!);
        return;
      }

      if (key.upArrow) {
        const moved = moveCursorUp(state, col ?? undefined);
        setCol(moved.targetColumn);
        setCursor(moved.state.cursor);
        return;
      }
      if (key.downArrow) {
        const moved = moveCursorDown(state, col ?? undefined);
        setCol(moved.targetColumn);
        setCursor(moved.state.cursor);
        return;
      }

      if (key.backspace) {
        if (key.ctrl || key.meta) {
          apply(deleteWordBackward(state));
        } else {
          apply(deleteBackward(state));
        }
        return;
      }
      if (key.delete) {
        if (key.meta) {
          apply(deleteToLineEnd(state));
        } else if (key.ctrl) {
          apply(deleteWordForward(state));
        } else {
          apply(deleteForward(state));
        }
        return;
      }

      if (key.ctrl) {
        const lower = input.toLowerCase();
        if (lower === "v") {
          applyClipboardImage();
          return;
        }
        if (lower in ctrlMoves) {
          const op = ctrlMoves[lower as keyof typeof ctrlMoves];
          apply(op(state));
        }
        return;
      }

      if (key.meta) {
        const lower = input.toLowerCase();
        if (lower in metaMoves) {
          const op = metaMoves[lower as keyof typeof metaMoves];
          apply(op(state));
        }
        return;
      }

      if (key.tab && !key.shift && !key.ctrl && !key.meta) {
        const tabMenu = slashMenuRef.current;
        if (tabMenu && tabMenu.itemCount > 0) {
          tabMenu.completeSelected();
          return;
        }
        if (!state.value && suggestion && !key.super) {
          if (flush()) return;
          apply(insertText(state, suggestion));
          return;
        }
        apply(insertText(state, "    "));
        return;
      }

      if (input.length === 0 || key.escape) {
        return;
      }

      const isPasteChunk =
        input.length > 1 &&
        !key.ctrl &&
        !key.meta &&
        !key.tab &&
        !key.return &&
        !key.escape;
      if (isPasteChunk) {
        queueChunk(input);
        return;
      }

      applyPaste(input);
    },
    { isActive: focus },
  );

  const view = useMemo(
    () => getPromptView(value, cursor, maxVisibleLines),
    [cursor, maxVisibleLines, value],
  );

  return { view };
}
