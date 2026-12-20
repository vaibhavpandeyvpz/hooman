import assert from "node:assert/strict";
import { test } from "node:test";
import { pruneOptionalNulls } from "../src/core/models/llama-cpp/gbnf-schema.js";
import { createShellTools } from "../src/core/shell/tools.js";

test("llama.cpp strips optional null markers from single and batched shell command objects", () => {
  const schema = createShellTools().find((tool) => tool.name === "shell")!
    .toolSpec.inputSchema;
  const command = {
    command: "node -v",
    timeout: 10,
    work_dir: null,
    stdin: null,
  };
  const expected = { command: "node -v", timeout: 10 };
  for (const [input, output] of [
    [command, expected],
    [
      [command, "node --version"],
      [expected, "node --version"],
    ],
    ["node -v", "node -v"],
  ]) {
    assert.deepEqual(
      pruneOptionalNulls({ command: input, ready: null }, schema),
      { command: output },
    );
  }
});

test("nested alternatives keep explicit nullable and required fields", () => {
  const schema = {
    oneOf: [
      { type: "string" },
      {
        anyOf: [
          { type: "array", items: { type: "string" } },
          {
            type: "object",
            required: ["required"],
            properties: {
              optional: { type: "string" },
              nullable: { anyOf: [{ type: "string" }, { type: "null" }] },
              required: { type: "string" },
            },
          },
        ],
      },
    ],
  };
  assert.deepEqual(
    pruneOptionalNulls(
      { optional: null, nullable: null, required: null },
      schema,
    ),
    { nullable: null, required: null },
  );
});
