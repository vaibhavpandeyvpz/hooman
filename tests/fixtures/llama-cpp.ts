// Minimal node-llama-cpp surface for testing allocation without native binaries.
export const LlamaLogLevel = { error: "error" };
export class InsufficientMemoryError extends Error {}
export const resolveChatWrapper = (_model: object, options: object) => options;
export const titleCalls: object[] = [];
export const loads: number[] = [];
export const allocations: unknown[] = [];
export const preloads: unknown[] = [];
export let checkpoints = 0;
class FakeSequence {
  constructor(readonly context: object) {}
  needsCheckpoints = true;
  tokenMeter = { usedInputTokens: 0, usedOutputTokens: 0 };
  nextTokenIndex = 0;
  async takeCheckpoint() {
    checkpoints++;
  }
  async clearHistory() {
    this.nextTokenIndex = 0;
  }
}
export let liveContexts = 0;
export const getLlama = async () => ({
  async loadModel({ gpuLayers }: { gpuLayers: number }) {
    loads.push(gpuLayers);
    return {
      async createContext(options: { contextSize?: number | { max: number } }) {
        allocations.push(options);
        const size = options.contextSize;
        if (size === undefined) throw new Error("Failed to create context");
        if (size === 8192) throw new InsufficientMemoryError();
        if (typeof size === "object" && size.max === 8192)
          throw new Error("Estimated window failed");
        if (size === 262144) throw new Error("Failed to create context");
        if (size === 65536) throw new InsufficientMemoryError();
        if (size === 32768) throw new Error("Unsupported backend");
        liveContexts++;
        return {
          contextSize:
            typeof size === "number" ? size : Math.min(size.max, 92672),
          getSequence() {
            return new FakeSequence(this);
          },
          async dispose() {
            liveContexts--;
          },
        };
      },
    };
  },
});

export class LlamaChat {
  readonly context;
  readonly sequence;
  readonly chatWrapper;
  constructor({
    contextSequence,
    chatWrapper,
  }: {
    contextSequence: FakeSequence;
    chatWrapper: object;
  }) {
    this.context = contextSequence.context;
    this.sequence = contextSequence;
    this.chatWrapper = chatWrapper;
  }

  async loadChatAndCompleteUserMessage(
    history: unknown[],
    options: { maxTokens: number; initialUserPrompt?: string },
  ) {
    preloads.push([history, options.maxTokens]);
    if (!this.sequence.nextTokenIndex)
      this.sequence.tokenMeter.usedInputTokens += 100;
    this.sequence.nextTokenIndex = 100;
  }
  async generateResponse(
    _history: unknown,
    options: { budgets: { thoughtTokens: number }; maxTokens: number },
  ) {
    if (options.budgets.thoughtTokens !== 0) {
      this.sequence.tokenMeter.usedInputTokens += 10;
      this.sequence.tokenMeter.usedOutputTokens += 5;
      this.sequence.nextTokenIndex += 15;
      return { metadata: { stopReason: "endTurn" }, response: "Hello" };
    }
    titleCalls.push({
      wrapper: this.chatWrapper,
      budgets: options.budgets,
      maxTokens: options.maxTokens,
    });
    return { response: "Greeting" };
  }

  dispose({ disposeSequence }: { disposeSequence: boolean }) {
    if (disposeSequence) throw Error("The chat still owns this sequence");
  }
}
