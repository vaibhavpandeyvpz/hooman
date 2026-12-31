// Strands builds one content block at a time. Provider IDs/indices are lost
// when input deltas reach Strands, so order each response before conversion.
export class ContentBlocks<T> {
  private readonly blocks = new Map<
    string | number,
    { parts: T[]; done: boolean }
  >();

  push(
    id: string | number,
    part: T,
    phase: "start" | "delta" | "end" | "complete",
  ): T[] {
    let block = this.blocks.get(id);
    if (!block) {
      // Some Responses streams send bare text deltas without a start or end.
      if (phase === "delta" || phase === "end") return [part];
      block = { parts: [], done: false };
      this.blocks.set(id, block);
    }
    block.parts.push(part);
    block.done = phase === "end" || phase === "complete";

    // Stream the first block immediately. Only overlapping blocks wait, in
    // first-seen order even if their final fragments arrive in reverse.
    const ready: T[] = [];
    for (const [key, current] of this.blocks) {
      for (const item of current.parts) ready.push(item);
      current.parts.length = 0;
      if (!current.done) break;
      this.blocks.delete(key);
    }
    return ready;
  }

  finish() {
    if (this.blocks.size > 1)
      throw new Error(
        "Model finished with overlapping content blocks still pending",
      );
  }
}
