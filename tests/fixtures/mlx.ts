import type { JsGenerateOptions, JsPromptCacheConfig } from "mlex.js";

export const loads: JsPromptCacheConfig[] = [];
export const calls: JsGenerateOptions[] = [];

export class MlexModel {
  static async load(_: string, options: JsPromptCacheConfig) {
    loads.push(options);
    return new MlexModel();
  }

  supportsImages() {
    return true;
  }

  async generate(messages: { content: string }[], options: JsGenerateOptions) {
    calls.push(options);
    if (messages.at(-1)?.content.endsWith("wait")) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error("Missing cancellation")),
          2000,
        );
        options.signal!.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true },
        );
      });
    }
    return {
      text: "done",
      toolCalls: [],
      usage: { promptTokens: 10, cachedTokens: 3, completionTokens: 1 },
      finishReason: options.signal?.aborted ? "aborted" : "stop",
    };
  }
}
