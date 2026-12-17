import type { Command } from "commander";

import { finalizeExit } from "./runtime.js";
import { quietChatLogs } from "../core/utils/logging.js";
import { createRuntimeConfig } from "../core/runtime-config.js";

const REDACTED = "[REDACTED]";
const SENSITIVE_KEY_PATTERN =
  /(api[_-]?key|token|secret|password|authorization|cookie|accesskeyid|secretaccesskey|sessiontoken|headers|env|clientid|clientsecret)/i;

function redactSensitiveValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(() => REDACTED);
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>).map((key) => [
        key,
        REDACTED,
      ]),
    );
  }
  return REDACTED;
}

function redactCredentials(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => redactCredentials(item));
  }
  if (!value || typeof value !== "object") {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        return [key, redactSensitiveValue(entry)];
      }
      return [key, redactCredentials(entry)];
    }),
  );
}

export function registerConfig(program: Command) {
  program
    .command("config")
    .description(
      "Open the interactive configuration UI, or dump redacted runtime config with --debug.",
    )
    .option(
      "-d, --debug",
      "Dump merged runtime config.json for this working directory with secrets redacted.",
    )
    .action(async (options: { debug?: boolean }) => {
      if (options.debug) {
        const appConfig = createRuntimeConfig();
        const payload = {
          name: appConfig.name,
          providers: appConfig.providers,
          llms: appConfig.llms,
          transcriptions: appConfig.transcriptions,
          voice: appConfig.voice,
          search: appConfig.search,
          prompts: appConfig.prompts,
          tools: appConfig.tools,
          compaction: appConfig.compaction,
          daemon: appConfig.daemon,
        };
        const redacted = redactCredentials(payload);
        console.log(JSON.stringify(redacted, null, 2));
        return;
      }
      quietChatLogs();
      const { configure } = await import("../configure/index.js");
      await configure();
      finalizeExit(0);
    });
}
