import { describe, expect, it } from "vitest";
import {
  getModeDefinition,
  getModeIds,
  isKnownSessionMode,
  MODE_IDS,
} from "../src/core/modes/index.js";
import {
  isToolVisible,
  readOnlyModeWriteRejectionMessage,
} from "../src/core/state/tool-approvals.js";
import { MODE_STATE_KEY } from "../src/core/state/session-mode.js";

function makeAgent(mode: string) {
  const map = new Map<string, unknown>([[MODE_STATE_KEY, mode]]);
  return {
    appState: {
      get: <T = unknown>(key: string) => map.get(key) as T,
      set: (key: string, value: unknown) => {
        map.set(key, value);
      },
    },
  };
}

describe("session modes hardening & operator modes", () => {
  it("exposes agent, ask, plan, review, report-only, and design modes", () => {
    expect(MODE_IDS).toEqual([
      "agent",
      "ask",
      "plan",
      "review",
      "report-only",
      "design",
    ]);
    expect([...getModeIds()].sort()).toEqual([...MODE_IDS].sort());
    expect(isKnownSessionMode("review")).toBe(true);
    expect(isKnownSessionMode("report-only")).toBe(true);
    expect(isKnownSessionMode("nonexistent")).toBe(false);
  });

  it("removes mutating tools structurally from ask, review, and report-only modes", () => {
    for (const mode of ["ask", "review", "report-only"] as const) {
      const def = getModeDefinition(mode);
      expect(def).not.toBeNull();
      expect(def?.tools).not.toContain("edit_file");
      expect(def?.tools).not.toContain("edit_multiple_files");
      expect(def?.tools).not.toContain("shell");
      expect(def?.tools).not.toContain("create_directory");
      expect(def?.tools).not.toContain("move_file");
      expect(isToolVisible(mode, "read_file")).toBe(true);
      expect(isToolVisible(mode, "edit_file")).toBe(false);
      expect(
        isToolVisible(mode, "mcp_readonly", { mcpReadOnlyHint: true }),
      ).toBe(true);
      expect(
        isToolVisible(mode, "mcp_mutating", { mcpReadOnlyHint: false }),
      ).toBe(false);
    }
  });

  it("deterministically rejects mutating tools and fetch save_as in read-only modes", () => {
    for (const mode of ["ask", "review", "report-only"] as const) {
      const agent = makeAgent(mode);
      expect(
        readOnlyModeWriteRejectionMessage(agent, "edit_file", { path: "a.ts" }),
      ).toContain("read-only mode");
      expect(
        readOnlyModeWriteRejectionMessage(agent, "shell", {
          command: "rm -rf .",
        }),
      ).toContain("read-only mode");
      expect(
        readOnlyModeWriteRejectionMessage(agent, "fetch", {
          url: "https://example.com",
          save_as: "out.txt",
        }),
      ).toContain("save_as");
      expect(
        readOnlyModeWriteRejectionMessage(agent, "fetch", {
          url: "https://example.com",
        }),
      ).toBeNull();
      expect(
        readOnlyModeWriteRejectionMessage(agent, "read_file", { path: "a.ts" }),
      ).toBeNull();
    }

    const agentMode = makeAgent("agent");
    expect(
      readOnlyModeWriteRejectionMessage(agentMode, "edit_file", {
        path: "a.ts",
      }),
    ).toBeNull();
  });
});
