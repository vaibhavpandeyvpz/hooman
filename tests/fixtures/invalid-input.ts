import assert from "node:assert/strict";
import type { InvokableTool } from "@strands-agents/sdk";

// Negative tests deliberately exercise the runtime schema with input that
// a typed caller could not construct. Keep normal invocations fully typed.
export function assertInvalidInput(
  tool: InvokableTool<unknown, unknown>,
  input: unknown,
) {
  return assert.rejects(tool.invoke(input));
}
