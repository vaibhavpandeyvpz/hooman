import type {
  AgentResultEvent,
  BeforeToolsEvent,
  Message,
} from "@strands-agents/sdk";
import { voiceTarget } from "../../agent/voice-action.js";
import { SpeechOutput, spokenSummary } from "../audio/output.js";

const interval = 7000;
type Line = { text: string; key: string; final: boolean; at: number };

function assistantText(message: Message) {
  if (message.role !== "assistant") return "";
  return message.content
    .filter((b) => b.type === "textBlock")
    .map((b) => b.text)
    .join(" ")
    .trim();
}

// The SDK stream never waits on playback. A newer update replaces a waiting
// update; a final answer displaces any backlog without cutting off a sentence.
export class SpeechCoordinator {
  private generation = 0;
  private active = false;
  private next?: Line;
  private lastProgress = -Infinity;
  private spoken = new Set<string>();
  private signal?: AbortSignal;
  private readonly cancel = () => this.interrupt();
  constructor(
    private output: SpeechOutput,
    private playback: (active: boolean) => void,
    private failure: () => void,
    private now = () => performance.now(),
  ) {}

  progress({ agent, message, cancel }: BeforeToolsEvent) {
    if (agent.cancelSignal.aborted || cancel) return;
    const tools = message.content.filter((b) => b.type === "toolUseBlock");
    if (!tools.length || tools.some((b) => voiceTarget(agent, b.toolUseId)))
      return;
    const text = assistantText(message);
    // Progress is a short, complete user-facing line, never a code fragment,
    // structured data, or reasoning. Reject the entire message if unsuitable.
    if (
      text.length > 180 ||
      /[\r\n`{}]|[\p{L}\p{M}]\s*[:=：]\s*\S/iu.test(text)
    )
      return;
    if (!this.signal) {
      this.signal = agent.cancelSignal;
      this.signal.addEventListener("abort", this.cancel, { once: true });
    }
    this.enqueue(text, false);
  }
  finish({ agent, result }: AgentResultEvent) {
    if (agent.cancelSignal.aborted || result.stopReason !== "endTurn") {
      this.interrupt();
      return;
    }
    this.detach();
    this.final(assistantText(result.lastMessage));
  }
  final(text: string) {
    this.next = undefined;
    this.enqueue(text, true);
  }
  private enqueue(raw: string, final: boolean) {
    const text = spokenSummary(raw);
    const key = text
      .normalize("NFC")
      .toLowerCase()
      .replace(/[\p{P}\s]+/gu, "");
    const at = this.now();
    if (
      !key ||
      this.spoken.has(key) ||
      (!final && at - this.lastProgress < interval)
    )
      return;
    const line = { text, key, at, final };
    if (this.active) this.next = line;
    else this.play(line);
  }
  private play(line: Line) {
    const generation = this.generation;
    this.active = true;
    this.spoken.add(line.key);
    if (!line.final) this.lastProgress = this.now();
    this.output.speak(
      line.text,
      () => {
        if (generation !== this.generation) return;
        this.active = false;
        this.next = undefined;
        this.failure();
      },
      (active) => {
        if (generation !== this.generation) return;
        if (active) return this.playback(true);
        this.active = false;
        const next = this.next;
        this.next = undefined;
        if (next && (next.final || this.now() - next.at < interval))
          this.play(next);
        else this.playback(false);
      },
    );
  }
  private detach() {
    this.signal?.removeEventListener("abort", this.cancel);
    this.signal = undefined;
  }
  interrupt() {
    this.generation++;
    this.detach();
    this.next = undefined;
    this.spoken.clear();
    this.lastProgress = -Infinity;
    this.output.interrupt();
    if (this.active) this.playback(false);
    this.active = false;
  }
  stop() {
    this.interrupt();
    this.output.stop();
  }
}
