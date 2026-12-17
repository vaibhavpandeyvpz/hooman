import { stripVTControlCharacters } from "node:util";

type Output = { isTTY?: boolean; write: (line: string) => unknown };

// Append sparse updates rather than moving the cursor over streamed output.
// Readline owns the terminal while waiting for answers and approvals.
export class ExecProgress {
  private readonly calls = new Map<string, { name: string; start: number }>();
  private timer?: NodeJS.Timeout;
  private prompts = 0;
  private pending: string[] = [];
  constructor(private readonly stream: Output = process.stderr) {}
  start(id: string, name: string) {
    if (!this.stream.isTTY) return;
    this.calls.set(id, {
      name: stripVTControlCharacters(name).replace(/\p{Cc}/gu, " "),
      start: Date.now(),
    });
    if (!this.timer) this.schedule(5000);
  }
  private schedule(delay: number) {
    this.timer = setTimeout(() => {
      if (!this.prompts) {
        const now = Date.now();
        const active = Array.from(
          this.calls.values(),
          (call) =>
            call.name + " " + Math.floor((now - call.start) / 1000) + "s",
        );
        this.stream.write(
          "Running · " +
            active.slice(0, 3).join(" · ") +
            (active.length > 3 ? " · +" + (active.length - 3) : "") +
            "\n",
        );
      }
      this.schedule(Math.min(delay * 2, 60000));
    }, delay);
    this.timer.unref();
  }
  finish(id: string, success: boolean) {
    const call = this.calls.get(id);
    if (!call) return;
    this.calls.delete(id);
    if (!this.calls.size) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    const message =
      call.name +
      " · " +
      (success ? "Done" : "Failed") +
      " · " +
      ((Date.now() - call.start) / 1000).toFixed(1) +
      "s\n";
    if (this.prompts) this.pending.push(message);
    else this.stream.write(message);
  }
  async prompt<T>(ask: () => Promise<T>): Promise<T> {
    this.prompts++;
    try {
      return await ask();
    } finally {
      this.prompts--;
      if (!this.prompts && this.pending.length)
        this.stream.write(this.pending.splice(0).join(""));
    }
  }
  stop() {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.calls.clear();
  }
}
