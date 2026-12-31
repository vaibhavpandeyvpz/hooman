import type { LanguageModelV3StreamPart as Part } from "@ai-sdk/provider";
import {
  VercelModel as StrandsVercelModel,
  type VercelModelOptions,
} from "@strands-agents/sdk/models/vercel";

import { ContentBlocks } from "./content-blocks.js";

export type { VercelModelConfig } from "@strands-agents/sdk/models/vercel";

function sequentialBlocks() {
  const blocks = new ContentBlocks<Part>();
  return new TransformStream<Part, Part>({
    transform(part, controller) {
      let ready: Part[];
      switch (part.type) {
        case "text-start":
        case "reasoning-start":
        case "tool-input-start":
        case "text-delta":
        case "reasoning-delta":
        case "tool-input-delta":
        case "text-end":
        case "reasoning-end":
        case "tool-input-end": {
          const kind = part.type.slice(0, part.type.lastIndexOf("-"));
          const phase = part.type.endsWith("-start")
            ? "start"
            : part.type.endsWith("-end")
              ? "end"
              : "delta";
          ready = blocks.push(kind + ":" + part.id, part, phase);
          break;
        }
        case "tool-call":
          // Keep complete calls behind any incremental inputs. Strands skips
          // the final snapshot when it has seen that ID's input already.
          ready = blocks.push("tool-call:" + part.toolCallId, part, "complete");
          break;
        default:
          if (part.type === "finish") blocks.finish();
          controller.enqueue(part);
          return;
      }
      for (const next of ready) controller.enqueue(next);
    },
  });
}

export class VercelModel extends StrandsVercelModel {
  constructor({ provider, ...options }: VercelModelOptions) {
    super({
      ...options,
      provider: {
        specificationVersion: provider.specificationVersion,
        provider: provider.provider,
        modelId: provider.modelId,
        supportedUrls: provider.supportedUrls,
        doGenerate: (args) => provider.doGenerate(args),
        async doStream(args) {
          const result = await provider.doStream(args);
          return {
            ...result,
            stream: result.stream.pipeThrough(sequentialBlocks()),
          };
        },
      },
    });
  }
}
