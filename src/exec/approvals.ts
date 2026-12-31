import { ExecProgress } from "./progress.js";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import type { ApproveTool, ToolApprovalResult } from "../sdk/index.js";
import { SWITCH_MODE_TOOL } from "../core/state/tool-approvals.js";

function canPromptForApproval(): boolean {
  return Boolean(stdin.isTTY && stdout.isTTY);
}

async function promptForApproval(
  toolName: string,
  description: string | undefined,
  inputPreview: string,
  scope: string | undefined,
  signal: AbortSignal,
): Promise<ToolApprovalResult> {
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    stdout.write(`\nTool approval required\n`);
    stdout.write(`Tool: ${toolName}\n`);
    if (description) {
      stdout.write(`Description: ${description}\n`);
    }
    stdout.write(`Input:\n${inputPreview}\n`);
    if (scope) {
      stdout.write(`Always saves permission for ${scope} in this project\n`);
      stdout.write("Options: [a]llow once, [r]eject, [A]lways allow\n");
    } else {
      stdout.write("Options: [a]llow once, [r]eject\n");
    }
    while (true) {
      const answer = (await rl.question("> ", { signal })).trim();
      if (answer === "a" || answer === "allow" || answer === "") {
        return "allow";
      }
      if (answer === "r" || answer === "reject") {
        return "reject";
      }
      if (scope && (answer === "A" || answer === "always")) {
        return "always";
      }
      stdout.write(scope ? "Enter a, r, or A.\n" : "Enter a or r.\n");
    }
  } finally {
    rl.close();
  }
}

export function createExecApproval(progress = new ExecProgress()): ApproveTool {
  return async (request, deadline) => {
    if (request.toolName === SWITCH_MODE_TOOL) {
      return {
        decision: "reject",
        reason: "Session mode cannot be changed during hooman exec.",
      };
    }
    if (!canPromptForApproval()) {
      return {
        decision: "reject",
        reason: `Tool "${request.toolName}" requires approval, but no interactive terminal is available.`,
      };
    }
    return progress.prompt(() =>
      promptForApproval(
        request.toolName,
        request.description,
        request.inputPreview,
        request.alwaysScope,
        deadline.signal,
      ),
    );
  };
}
