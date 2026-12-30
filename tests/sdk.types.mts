import {
  create,
  exec,
  defineTool,
  z,
  LlmProvider,
  type HoomanOptions,
  type HoomanResult,
  type HoomanEvent,
} from "hoomanjs/sdk";
import {
  create as createFromRoot,
  exec as execFromRoot,
  createAgent,
} from "hoomanjs";

createFromRoot satisfies typeof create;
execFromRoot satisfies typeof exec;
// @ts-expect-error the low-level factory retains its original positional arguments
createAgent({});

const lookup = defineTool({
  name: "lookup_ticket",
  description: "Look up a ticket",
  inputSchema: z.object({ ticket: z.number() }),
  execute: async ({ ticket }, { cwd }) => ({ ticket: ticket.toFixed(0), cwd }),
});
const options = {
  mode: "agent",
  yolo: false,
  config: {
    providers: [{ name: "local", provider: LlmProvider.Ollama, options: {} }],
    llms: [{ name: "test", provider: "local", options: { model: "qwen3" } }],
    search: { enabled: false },
  },
  approve: ({ toolName }) => toolName === lookup.name,
  tools: [lookup],
  mcpServers: { docs: { type: "stdio", command: "node", args: ["docs.mjs"] } },
  plugins: ["./review-plugin"],
  skills: [
    "./notes",
    { name: "review", description: "Review code", instructions: "Find bugs." },
  ],
} satisfies HoomanOptions;

await using session = await create(options);
const result: HoomanResult = await session.run("Summarize issue 42", {
  signal: AbortSignal.timeout(5000),
  limits: { turns: 4 },
});
const events: AsyncIterable<HoomanEvent> = session.stream(result.text);
for await (const event of events) {
  switch (event.type) {
    case "text":
      event.text.toUpperCase();
      break;
    case "tool-start":
      event.name.toUpperCase();
      break;
    case "tool-end":
      event.success.valueOf();
      break;
    case "done":
      event.result.text.toUpperCase();
      break;
    default:
      event satisfies never;
  }
}
await exec("review", { mode: "ask", effort: "medium" });
// @ts-expect-error unknown modes cannot silently enable tools
await create({ mode: "autopilot" });
// @ts-expect-error approvals require an explicit boolean
await create({ approve: () => "yes" });
