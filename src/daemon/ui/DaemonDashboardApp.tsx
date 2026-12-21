import {
  formatCostUsd,
  formatTokenCount,
} from "../../core/utils/usage-format.js";
import { phaseLabel, disposeReasonLabel } from "./format.js";
import {
  DetailPanel,
  type DetailPage,
} from "../../chat/components/DetailPanel.js";
import { useEffect, useState } from "react";
import { Box, Text, useInput, useWindowSize } from "ink";
import { theme } from "../../core/theme.js";
import type { DaemonDashboardStore } from "../dashboard/store.js";
import type { DaemonDashboardSnapshot } from "../dashboard/types.js";
import { Footer } from "./Footer.js";
import { Header } from "./Header.js";
import { Lane } from "./Lane.js";

const WIDE_COLUMNS = 110;
const LANES = ["idle", "in_progress", "disposed"] as const;
type LaneKey = (typeof LANES)[number];

const LANE_TITLES: Record<LaneKey, string> = {
  idle: "Idle",
  in_progress: "In progress",
  disposed: "Disposed",
};

const LANE_ACCENTS: Record<LaneKey, string> = {
  idle: theme.secondary,
  in_progress: theme.primary,
  disposed: theme.muted,
};

function laneCards(snapshot: DaemonDashboardSnapshot, lane: LaneKey) {
  if (lane === "idle") {
    return snapshot.idle;
  }
  if (lane === "in_progress") {
    return snapshot.inProgress;
  }
  return snapshot.disposed;
}

export type DaemonDashboardAppProps = {
  store: DaemonDashboardStore;
  onQuit: () => void;
};

export function DaemonDashboardApp({ store, onQuit }: DaemonDashboardAppProps) {
  const [snapshot, setSnapshot] = useState<DaemonDashboardSnapshot>(() =>
    store.snapshot(),
  );
  const [focusedLane, setFocusedLane] = useState(1);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const { columns, rows } = useWindowSize();
  const [cursor, setCursor] = useState<{
    externalKey: string;
    disposedAt?: number;
  } | null>(null);
  const [detail, setDetail] = useState<DetailPage | null>(null);
  const current = laneCards(snapshot, LANES[focusedLane]!);
  const selected = Math.max(
    0,
    current.findIndex(
      (card) =>
        card.externalKey === cursor?.externalKey &&
        card.disposedAt === cursor?.disposedAt,
    ),
  );

  useEffect(() => {
    const unsubscribe = store.subscribe(() => setSnapshot(store.snapshot()));
    const timer = setInterval(() => setSnapshot(store.snapshot()), 1000);
    return () => {
      unsubscribe();
      clearInterval(timer);
    };
  }, [store]);

  useInput((input, key) => {
    if (detail) return;
    const card = current[selected];
    if (key.return && card) {
      setDetail({
        title: card.title || card.externalKey,
        body: [
          "Session " + card.externalKey,
          card.acpSessionId && "ACP " + card.acpSessionId,
          [
            card.status === "in_progress"
              ? phaseLabel(card.phase)
              : card.status,
            card.toolLabel,
          ]
            .filter(Boolean)
            .join(" · "),
          "Queued " + card.queueDepth,
          card.usage &&
            "Tokens · " +
              card.usage.inputTokens +
              " in · " +
              card.usage.outputTokens +
              " out",
          card.usage.contextSize &&
            "Context · " +
              formatTokenCount(card.usage.contextUsed ?? 0) +
              " / " +
              formatTokenCount(card.usage.contextSize),
          card.usage.tokensPerSecond !== undefined &&
            "Speed · " + card.usage.tokensPerSecond.toFixed(1) + " tokens/s",
          card.usage.costUsd !== undefined &&
            "Cost · " + formatCostUsd(card.usage.costUsd),
          card.promptPreview && "\nPrompt\n" + card.promptPreview,
          card.streamPreview && "\nLatest output\n" + card.streamPreview,
          card.errorMessage,
          card.disposeReason && disposeReasonLabel(card.disposeReason),
        ]
          .filter(Boolean)
          .join("\n"),
      });
      return;
    }
    if (input.toLowerCase() === "q" || (key.ctrl && input === "c")) {
      onQuit();
      return;
    }
    if (input.toLowerCase() === "l") {
      setShowDiagnostics((prev) => !prev);
      return;
    }
    if (key.upArrow || key.downArrow) {
      const next =
        current[
          Math.max(
            0,
            Math.min(current.length - 1, selected + (key.upArrow ? -1 : 1)),
          )
        ];
      if (next)
        setCursor({
          externalKey: next.externalKey,
          disposedAt: next.disposedAt,
        });
      return;
    }
    if (key.leftArrow || key.rightArrow) setCursor(null);
    if (key.leftArrow) {
      setFocusedLane((prev) => (prev + LANES.length - 1) % LANES.length);
    } else if (key.rightArrow) {
      setFocusedLane((prev) => (prev + 1) % LANES.length);
    }
  });

  if (detail)
    return <DetailPanel pages={[detail]} onClose={() => setDetail(null)} />;
  const wide = columns >= WIDE_COLUMNS;
  const diagnosticRows = showDiagnostics
    ? Math.min(
        Math.max(1, rows - 15),
        6,
        Math.max(1, snapshot.diagnostics.length),
      )
    : 0;
  const availableRows = rows - 8 - (showDiagnostics ? diagnosticRows + 3 : 0);
  const compact = availableRows < 5;
  const maxVisiblePerLane = Math.max(
    1,
    Math.floor(availableRows / (compact ? 2 : 4)),
  );

  return (
    <Box flexDirection="column" width={columns}>
      <Header snapshot={snapshot} />
      {wide ? (
        <Box flexDirection="row" gap={1}>
          {LANES.map((lane, index) => (
            <Lane
              key={lane}
              title={LANE_TITLES[lane]}
              accent={LANE_ACCENTS[lane]}
              cards={laneCards(snapshot, lane)}
              now={snapshot.now}
              width={Math.floor(columns / 3) - 1}
              maxVisible={maxVisiblePerLane}
              compact={compact}
              selectedIndex={index === focusedLane ? selected : undefined}
            />
          ))}
        </Box>
      ) : (
        <Box flexDirection="column">
          <Lane
            title={LANE_TITLES[LANES[focusedLane]!]}
            accent={LANE_ACCENTS[LANES[focusedLane]!]}
            cards={laneCards(snapshot, LANES[focusedLane]!)}
            now={snapshot.now}
            width={columns - 1}
            maxVisible={maxVisiblePerLane}
            compact={compact}
            selectedIndex={selected}
          />
        </Box>
      )}
      {showDiagnostics ? (
        <Box
          flexDirection="column"
          borderStyle="single"
          borderColor={theme.muted}
          paddingX={1}
        >
          <Text bold color={theme.muted}>
            Diagnostics
          </Text>
          {!snapshot.diagnostics.length && (
            <Text color={theme.muted}>No diagnostics yet</Text>
          )}
          {snapshot.diagnostics.slice(-diagnosticRows).map((line, index) => (
            <Text key={index} color={theme.muted} wrap="truncate-end">
              {line}
            </Text>
          ))}
        </Box>
      ) : null}
      <Footer showingDiagnostics={showDiagnostics} />
    </Box>
  );
}
