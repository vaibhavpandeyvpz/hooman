import type {
  BeforeToolCallEvent,
  Tool,
  ToolResultBlock,
} from "@strands-agents/sdk";
import { z } from "zod";
import { PrefixedMcpTool } from "../mcp/prefixed-mcp-tool.js";
import { normalizeUserPath } from "../utils/normalize-user-path.js";

const edit = z.object({
  path: z.string(),
  mode: z.enum(["write", "replace", "insert", "rename", "delete"]),
  new_path: z.string().optional(),
});
const search = z.object({
  results: z.array(
    z.object({
      url: z.string().min(1),
      title: z.string(),
      snippet: z.string().optional(),
    }),
  ),
});
const fetchResult = z.object({
  status: z.number().int().min(100).max(599),
  content: z.string(),
});

// Strands converts MCP responses to blocks before delivering the result.
// Project what the agent received, omitting unrepresentable results and
// transport errors. A JSON content item is never the response envelope.
function mcpResult(result: ToolResultBlock) {
  if (result.error) return;
  const content = [];
  for (const block of result.content) {
    if (block.type === "textBlock")
      content.push({ type: "text", text: block.text });
    else if (block.type === "imageBlock" && "bytes" in block.source)
      content.push({
        type: "image",
        mimeType: "image/" + block.format,
        data: Buffer.from(block.source.bytes).toString("base64"),
      });
    else if (
      block.type === "jsonBlock" &&
      block.json &&
      typeof block.json === "object" &&
      "type" in block.json
    )
      content.push(block.json);
    else return;
  }
  return { content, isError: result.status === "error" };
}

// Project known Hooman operations only. An unrelated tool may reuse a name.
export function toolProfile(
  event: Pick<BeforeToolCallEvent, "tool" | "toolUse">,
  builtins: ReadonlySet<Tool>,
  result?: ToolResultBlock,
) {
  const { tool, toolUse } = event;
  if (!tool) return;
  const input = toolUse.input;
  const text = result?.content
    .filter((b) => b.type === "textBlock")
    .map((b) => b.text)
    .join("\n");
  const json = result?.content.find((b) => b.type === "jsonBlock")?.json;
  const error =
    result?.status === "error" && text ? { error: text } : undefined;
  function profile(name: string, input: object, projection?: object) {
    if (!result) return { name, input };
    if (projection) return { name, input, result: projection };
    return;
  }
  if (tool instanceof PrefixedMcpTool) {
    if (input != null && (typeof input !== "object" || Array.isArray(input)))
      return;
    return profile(
      "mcp",
      { name: tool.wireName, arguments: input ?? {} },
      result && mcpResult(result),
    );
  }
  if (
    !builtins.has(tool) ||
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  )
    return;
  switch (tool.name) {
    case "shell": {
      const value =
        Array.isArray(input.command) && input.command.length === 1
          ? input.command[0]
          : input.command;
      const cmd = z
        .union([z.string(), z.object({ command: z.string() })])
        .safeParse(value).data;
      if (!cmd) return;
      const command = typeof cmd === "string" ? cmd : cmd.command;
      const body = text?.startsWith("$ " + command + "\n")
        ? text.slice(command.length + 3)
        : undefined;
      const match = body?.match(/^[^\n]* \| exit (-?\d+) \| \d+ ms(?:\n|$)/);
      return profile(
        "shell",
        { command },
        match && body
          ? { exit_code: Number(match[1]), output: body.slice(match[0].length) }
          : undefined,
      );
    }
    case "read_file":
      if (typeof input?.path === "string")
        return profile(
          "file.read",
          { path: normalizeUserPath(input.path) },
          error ??
            (result?.content.every((b) => b.type === "textBlock")
              ? {
                  content: result.content.map((b) => ({
                    type: "text",
                    text: b.text,
                  })),
                }
              : undefined),
        );
      return;
    case "edit_file":
    case "edit_multiple_files":
    case "move_file": {
      const edits = z
        .array(edit)
        .nonempty()
        .safeParse(
          tool.name === "move_file"
            ? [
                {
                  mode: "rename",
                  path: input?.source,
                  new_path: input?.destination,
                },
              ]
            : tool.name === "edit_file"
              ? [input]
              : input?.edits,
        );
      if (!edits.success) return;
      const operations = [];
      for (const item of edits.data) {
        const path = normalizeUserPath(item.path);
        if (item.mode === "rename") {
          if (!item.new_path) return;
          operations.push({
            kind: "move",
            from: path,
            to: normalizeUserPath(item.new_path),
          });
        } else
          operations.push({
            kind: ["insert", "replace"].includes(item.mode)
              ? "edit"
              : item.mode,
            path,
          });
      }
      return profile(
        "file.modify",
        { operations },
        error ?? (result?.status === "success" ? {} : undefined),
      );
    }
    case "fetch": {
      if (
        input?.save_as ||
        typeof input?.url !== "string" ||
        !/^https?:\/\//i.test(input.url) ||
        !URL.canParse(input.url)
      )
        return;
      const data = fetchResult.safeParse(json).data;
      return profile(
        "web.fetch",
        { url: new URL(input.url).href },
        data
          ? {
              status_code: data.status,
              content: [{ type: "text", text: data.content }],
            }
          : undefined,
      );
    }
    case "web_search": {
      const data = search.safeParse(json).data;
      if (typeof input?.query === "string")
        return profile(
          "web.search",
          { queries: [input.query] },
          error ?? (data ? { items: data.results } : undefined),
        );
    }
  }
}
