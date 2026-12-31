import { Box, Text, useWindowSize } from "ink";
import SelectInput from "ink-select-input";
import { modeDisplayName } from "../../core/approvals/intervention.js";
import { SWITCH_MODE_TOOL } from "../../core/state/tool-approvals.js";
import type { ApprovalDecision, ApprovalRequest } from "../types.js";
import { theme } from "../../core/theme.js";

type ApprovalPromptProps = {
  request: ApprovalRequest | null;
  onDecision: (decision: ApprovalDecision, reason?: string) => void;
};

function PlanPreview({ preview }: { preview: string }) {
  const { rows } = useWindowSize();
  const limit = Math.max(1, Math.min(12, rows - 13));
  const lines = preview.split("\n");
  const shown = lines.slice(0, limit);
  const hidden = lines.length - shown.length;
  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor={theme.muted}
      paddingX={1}
      marginBottom={1}
    >
      {shown.map((line, index) => (
        <Text key={index} color={theme.muted} wrap="truncate-end">
          {line.length > 0 ? line : " "}
        </Text>
      ))}
      {hidden > 0 ? (
        <Text color={theme.muted} dimColor>
          … {hidden} more line{hidden === 1 ? "" : "s"}
        </Text>
      ) : null}
    </Box>
  );
}

function SwitchModeApprovalPrompt({
  request,
  onDecision,
}: {
  request: ApprovalRequest;
  onDecision: (decision: ApprovalDecision, reason?: string) => void;
}) {
  const targetName = modeDisplayName(request.targetMode ?? "agent");
  const currentName = modeDisplayName(request.currentMode ?? "agent");
  const startsFreshPlan = request.switchModeAction === "start_fresh_plan";
  const allowLabel = startsFreshPlan
    ? "Start a new plan"
    : `Switch to ${targetName} mode`;
  const rejectLabel = startsFreshPlan
    ? "Keep current plan"
    : `Stay in ${currentName} mode`;

  return (
    <Box flexDirection="column">
      <Text color={theme.warning}>
        {startsFreshPlan
          ? "The agent proposes starting a new plan."
          : "The agent proposes switching session mode."}
      </Text>
      {request.preview ? <PlanPreview preview={request.preview} /> : null}
      <SelectInput<ApprovalDecision>
        items={[
          { label: allowLabel, value: "allow" },
          { label: rejectLabel, value: "reject" },
        ]}
        onSelect={(item) => {
          if (item.value === "reject") {
            onDecision(
              "reject",
              startsFreshPlan
                ? "User chose to keep the current plan."
                : `User chose to stay in ${currentName} mode.`,
            );
            return;
          }
          onDecision("allow");
        }}
      />
      <Box marginTop={1}>
        <Text color={theme.muted}>↑↓ Choose · Enter Confirm</Text>
      </Box>
    </Box>
  );
}

export function ApprovalPrompt({ request, onDecision }: ApprovalPromptProps) {
  if (request?.toolName === SWITCH_MODE_TOOL) {
    return (
      <SwitchModeApprovalPrompt request={request} onDecision={onDecision} />
    );
  }

  return (
    <Box flexDirection="column">
      {request && (
        <>
          <Text bold color={theme.warning}>
            Approve {request.toolName}?
          </Text>
          <Text wrap="truncate-end">{request.inputPreview}</Text>
          {request.alwaysScope && (
            <Text color={theme.warning}>
              Always allow · {request.alwaysScope}
            </Text>
          )}
        </>
      )}
      <SelectInput<ApprovalDecision>
        items={[
          { label: "Allow once", value: "allow" },
          ...(request?.alwaysScope
            ? [
                {
                  label: "Always allow in this project",
                  value: "always" as const,
                },
              ]
            : []),
          { label: "Deny", value: "reject" },
        ]}
        onSelect={(item) => onDecision(item.value)}
      />
      <Box marginTop={1}>
        <Text color={theme.muted}>↑↓ Choose · Enter Confirm</Text>
      </Box>
    </Box>
  );
}
