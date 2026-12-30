import {
  MessageAddedEvent,
  OffloadedBlock,
  ToolResultBlock,
  ToolUseBlock,
  type Message,
} from "@strands-agents/sdk";
import type { ContextStrategy } from "@strands-agents/sdk/context-manager";
import type { Node } from "typescript";

const SOURCE_FILE = /\.(?:[cm]?[jt]s|[jt]sx)$/i;

/** Parse only reads which Strands already decided to truncate. Never re-read a
 * file from disk: it may have changed, or originated in an unsaved editor. */
export function withCodePreviews(
  truncate: ContextStrategy,
  budget: number,
): ContextStrategy {
  return {
    name: truncate.name,
    apply: (context) => truncate.apply(context),
    init(agent, archive) {
      truncate.init?.(agent, archive);
      if (!archive) return;
      agent.addHook(MessageAddedEvent, async ({ message }) => {
        for (const [index, result] of message.content.entries()) {
          if (
            !(result instanceof ToolResultBlock) ||
            result.status !== "success" ||
            result.content.length !== 1
          )
            continue;
          const placeholder = result.content[0];
          if (
            !(placeholder instanceof OffloadedBlock) ||
            placeholder.method !== "truncate" ||
            !placeholder.ref
          )
            continue;
          const call = findCall(agent.messages, result.toolUseId);
          if (
            !call ||
            (call.name !== "read_file" && call.name !== "read_multiple_files")
          )
            continue;
          const input = call.input;
          if (
            !input ||
            typeof input !== "object" ||
            Array.isArray(input) ||
            input.binary
          )
            continue;
          const paths = call.name === "read_file" ? [input.path] : input.paths;
          if (
            !Array.isArray(paths) ||
            !paths.every(
              (path) => typeof path === "string" && SOURCE_FILE.test(path),
            )
          )
            continue;
          try {
            const original = await archive.retrieve(`${placeholder.ref}_0`);
            const data = original?.data;
            if (
              !data ||
              typeof data !== "object" ||
              !("text" in data) ||
              typeof data.text !== "string"
            )
              continue;
            const text = await codePreview(
              typeof input.path === "string" ? input.path : undefined,
              data.text,
              budget,
              paths.length,
            );
            if (!text) continue;
            const preview = new OffloadedBlock({
              text: `${text} [ref: ${placeholder.ref}]`,
              method: "truncate",
              tokens: placeholder.tokens,
              ref: placeholder.ref,
            });
            message.content[index] = result.with({ content: [preview] });
          } catch {
            // Parsing or reading an archive entry must never break a tool call.
            // The original SDK preview and reference are already in place.
          }
        }
      });
    },
  };
}

function findCall(messages: Message[], id: string) {
  for (let i = messages.length - 1; i >= 0; i--) {
    for (const block of messages[i]!.content) {
      if (block instanceof ToolUseBlock && block.toolUseId === id) return block;
    }
  }
  return undefined;
}

async function codePreview(
  path: string | undefined,
  text: string,
  budget: number,
  count: number,
) {
  const sections = path ? [text] : text.split(/\n\n(?===> .+ <==\n)/);
  if (sections.length !== count) return;
  const parts = [
    "[Code signatures only. Use retrieve_context for the original.]",
  ];
  for (const section of sections) {
    const header = path ? undefined : /^==> (.+) <==\n/.exec(section);
    const file = path ?? header?.[1];
    if (!file || !SOURCE_FILE.test(file)) return;
    const raw = section.slice(header?.[0].length ?? 0);
    if (raw.startsWith("[Showing lines ") || raw.startsWith("[Error:")) return;
    const instructions = raw.indexOf(
      "\n\n[AGENTS.md instructions for this file, from:",
    );
    const source = instructions < 0 ? raw : raw.slice(0, instructions);
    const signatures = await outline(file, source);
    if (!signatures.length) return;
    parts.push(`==> ${file} <==`, ...signatures);
    if (instructions >= 0) parts.push(raw.slice(instructions));
  }
  const preview = parts.join("\n");
  return preview.length <= budget && preview.length < text.length
    ? preview
    : undefined;
}

async function outline(path: string, source: string) {
  const { default: ts } = await import("typescript");
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  if (
    "parseDiagnostics" in file &&
    Array.isArray(file.parseDiagnostics) &&
    file.parseDiagnostics.length
  )
    return [];
  const lines: string[] = [];
  function visit(node: Node) {
    if (ts.isFunctionLike(node) && "body" in node && node.body) {
      const parent = node.parent;
      const start =
        ts.isVariableDeclaration(parent) &&
        ts.isVariableDeclarationList(parent.parent)
          ? (parent.parent.declarations.length === 1
              ? parent.parent.parent
              : parent
            ).getStart(file)
          : ts.isPropertyDeclaration(parent) || ts.isPropertyAssignment(parent)
            ? parent.getStart(file)
            : node.getStart(file);
      const line = file.getLineAndCharacterOfPosition(start).line + 1;
      const owner =
        ts.isClassLike(parent) && parent.name ? `[${parent.name.text}] ` : "";
      const signature = source.slice(start, node.body.getStart(file)).trim();
      lines.push(`L${line} ${owner}${signature} …`);
      return;
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return lines;
}
