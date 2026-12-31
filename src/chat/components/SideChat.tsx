import { useEffect, useRef, useState } from "react";
import {
  Box,
  Text,
  useInput,
  useBoxMetrics,
  useWindowSize,
  type DOMElement,
} from "ink";
import { stripVTControlCharacters } from "node:util";
import { randomUUID } from "node:crypto";
import type { Agent } from "@strands-agents/sdk";
import { sideChat } from "../../core/side/chat.js";
import {
  sideMessages,
  sideQuestion,
  type SideExchange,
} from "../../core/side/types.js";
import { theme } from "../../core/theme.js";
import { LiveTranscript } from "./Transcript.js";
import { PromptInput } from "./PromptInput.js";
import { transcriptLines } from "./SubagentTranscript.js";

export function SideChat({
  agent,
  sessionId,
  initial,
  hidden,
  mainBusy,
  onClose,
  onSend,
}: {
  agent: Agent;
  sessionId: string;
  initial: { question: string };
  hidden: boolean;
  mainBusy: boolean;
  onClose: () => void;
  onSend: (text: string) => void;
}) {
  const [history, setHistory] = useState<SideExchange[]>([]);
  const [pending, setPending] = useState<SideExchange>();
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState("");
  const [review, setReview] = useState<string>();
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [scroll, setScroll] = useState<number>();
  const current = useRef<string>(undefined);
  const viewport = useRef<DOMElement>(null);
  const { height } = useBoxMetrics(viewport);
  const { rows } = useWindowSize();
  const count = Math.max(3, rows - (review !== undefined ? 13 : 10));
  const end = Math.max(0, height - count);
  const offset = Math.min(scroll ?? end, end);
  async function request(question?: string) {
    const id = randomUUID();
    current.current = id;
    setScroll(undefined);
    setError("");
    if (question)
      setPending({ question, answer: "", startedAt: Date.now(), entries: [] });
    try {
      const result = await sideChat(agent).request(
        { sessionId, id, action: question ? "ask" : "load", question },
        (delta) => {
          if (current.current === id) setPending(delta);
        },
      );
      if (current.current === id) setHistory(result);
    } catch (e) {
      if (current.current === id) {
        setError(e instanceof Error ? e.message : String(e));
        if (question) setDraft(question);
      }
    } finally {
      if (current.current === id) {
        current.current = undefined;
        setPending(undefined);
        setLoading(false);
      }
    }
  }
  useEffect(() => {
    return () => {
      const id = current.current;
      current.current = undefined;
      if (id) sideChat(agent).cancel(id);
    };
  }, [agent, sessionId]);
  useEffect(() => {
    setReview(undefined);
    if (current.current) {
      if (initial.question) setDraft(initial.question);
      return;
    }
    if (initial.question) void request(initial.question);
    else void request();
  }, [initial, agent, sessionId]);
  function preview(value?: string) {
    const text = value?.trim() || history.at(-1)?.answer;
    if (text) {
      setReview(stripVTControlCharacters(text));
      setError("");
    } else
      setError("Ask a question first or use /send followed by your message.");
  }
  useInput(
    (input, key) => {
      if (key.ctrl && input === "o") setExpanded((v) => !v);
      if (key.escape) {
        if (review !== undefined) setReview(undefined);
        else onClose();
        return;
      }
      if (key.ctrl && input === "c") {
        if (pending) sideChat(agent).cancel(current.current);
        else onClose();
      }
      if (key.pageUp || key.pageDown) {
        const next = offset + (key.pageUp ? -count : count);
        setScroll(next >= end ? undefined : Math.max(0, next));
      }
    },
    { isActive: !hidden },
  );
  if (hidden) return null;
  const lines = transcriptLines(sideMessages(history, pending), "You");
  return (
    <Box
      width="100%"
      flexDirection="column"
      borderStyle="round"
      borderColor={theme.primary}
      paddingX={1}
    >
      <Box justifyContent="space-between">
        <Text bold color={theme.secondary}>
          Side chat
        </Text>
        <Text color={theme.muted}>Main {mainBusy ? "working" : "idle"}</Text>
      </Box>
      <Box height={count} overflowY="hidden" flexDirection="column">
        <Box
          ref={viewport}
          flexDirection="column"
          flexShrink={0}
          marginTop={-offset}
        >
          {!lines.length && !loading && (
            <Text color={theme.muted}>
              Side messages stay here. Tools share the main workspace.
            </Text>
          )}
          <LiveTranscript
            lines={lines}
            interactive={false}
            assistantName="Hooman"
            readOnlyExpanded={expanded}
            reasoningDisplay={expanded ? "full" : "collapsed"}
          />
        </Box>
      </Box>
      {error && (
        <Text color={theme.error}>{stripVTControlCharacters(error)}</Text>
      )}
      {pending || loading ? (
        <Text color={theme.secondary}>
          {pending
            ? pending.entries.at(-1)?.type === "thinking"
              ? "Thinking…"
              : "Answering…"
            : "Opening…"}
        </Text>
      ) : (
        <>
          {review !== undefined && (
            <Text bold color={theme.warning}>
              Review message to main
            </Text>
          )}
          <Box
            borderStyle="single"
            borderTop
            borderBottom={false}
            borderLeft={false}
            borderRight={false}
            borderColor={theme.muted}
          >
            <PromptInput
              key={review === undefined ? "ask" : "send"}
              value={review ?? draft}
              onChange={review === undefined ? setDraft : setReview}
              placeholder={
                review === undefined
                  ? "Ask a side question…"
                  : "Message for main…"
              }
              maxVisibleLines={review === undefined ? 3 : 5}
              onSubmit={(value) => {
                const text = value.text.trim();
                if (value.attachments.length) {
                  setError("Side chat accepts text only.");
                  return;
                }
                if (review !== undefined) {
                  if (text) onSend(text);
                  return;
                }
                if (!text) return;
                setDraft("");
                const question = sideQuestion(text);
                if (question === "") {
                  onClose();
                  return;
                }
                if (/^\/send(?:\s|$)/i.test(text)) {
                  preview(text.slice(5));
                  return;
                }
                void request(question ?? text);
              }}
            />
          </Box>
        </>
      )}
      <Text color={theme.muted} wrap="truncate-end">
        {review !== undefined
          ? "Enter Send to main · Esc Edit side chat"
          : pending
            ? "Ctrl+C Stop · Esc Back"
            : "Esc Back · /send Review handoff"}{" "}
        · Ctrl+O {expanded ? "Collapse" : "Expand"}
        {end > 0 ? " · PgUp/PgDn Scroll" : ""}
      </Text>
    </Box>
  );
}
