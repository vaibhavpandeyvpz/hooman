import {
  PROMPT_TIMEOUT_MS,
  waitForInput,
} from "../approvals/prompt-deadline.js";
import { rmSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tool } from "@strands-agents/sdk";
import type { JSONValue, ToolContext } from "@strands-agents/sdk";
import { z } from "zod";

import { notifyAttention } from "../notifications/index.js";

export const ASK_USER_TOOL_NAME = "ask_user";

const MIN_OPTIONS = 2;
const MAX_OPTIONS = 6;

/**
 * Optional per-agent ask-user backend.
 *
 * When a frontend has an interactive human available (chat TUI, exec with a
 * TTY, an ACP client), it registers a backend here and the `ask_user` tool
 * routes questions through it, blocking the tool call until the user answers
 * or dismisses. When no backend is registered (daemon mode, non-interactive
 * exec, subagents), the tool reports that no user is available so the model
 * can proceed autonomously.
 */
export type AskUserRequest = {
  /** The question to present to the user. */
  question: string;
  /** 2–6 answer choices, in display order. */
  options: string[];
  /** Request masked text entry instead of choices. */
  secret?: boolean;
  /** Tool-use id of the `ask_user` call, for frontends that key UI on it. */
  toolUseId?: string;
  /** Turn cancel signal; backends should resolve as dismissed on abort. */
  signal?: AbortSignal;
  expiresAt?: number;
};

export type AskUserResponse =
  | {
      kind: "answered";
      /** One of {@link AskUserRequest.options} or free text typed by the user. */
      answer: string;
    }
  | { kind: "secret_file"; path: string }
  | { kind: "dismissed" }
  /**
   * The backend exists but could not reach a user for this particular call
   * (e.g. a channel job whose originating server does not relay questions).
   * Reported to the model the same as having no backend at all.
   */
  | { kind: "unavailable" };

export type AskUserBackend = {
  supportsSecret?: boolean;
  ask(request: AskUserRequest): Promise<AskUserResponse>;
};

/** Keyed by the Strands agent instance so backends are never serialized. */
const backends = new WeakMap<object, AskUserBackend>();

export function setAskUserBackend(
  agent: object,
  backend: AskUserBackend,
): void {
  backends.set(agent, backend);
}

export function getAskUserBackend(
  agent: object | undefined,
): AskUserBackend | undefined {
  return agent ? backends.get(agent) : undefined;
}

function toJsonValue(value: unknown): JSONValue {
  return JSON.parse(JSON.stringify(value)) as JSONValue;
}

const secretDirs = new Set<string>();

function removeSecretDirsOnExit() {
  for (const dir of secretDirs) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Exit cleanup is best effort.
    }
  }
}

async function saveSecret(answer: string, signal?: AbortSignal) {
  const dir = await mkdtemp(join(tmpdir(), "hooman-secret-"));
  const path = join(dir, "value");
  if (secretDirs.size === 0) process.once("exit", removeSecretDirsOnExit);
  secretDirs.add(dir);
  const cleanup = async () => {
    try {
      await rm(dir, { recursive: true, force: true });
      secretDirs.delete(dir);
      if (secretDirs.size === 0) {
        process.removeListener("exit", removeSecretDirsOnExit);
      }
    } catch {
      // Leave it registered for exit cleanup if the timer could not remove it.
    }
  };
  try {
    await writeFile(path, answer, { mode: 0o600, flag: "wx", signal });
    signal?.throwIfAborted();
  } catch (error) {
    await cleanup();
    throw error;
  }
  setTimeout(() => void cleanup(), 10 * 60_000).unref();
  return path;
}

export function createAskUserTools() {
  return [
    tool({
      name: ASK_USER_TOOL_NAME,
      description:
        "Ask one question and wait for the user's answer. Use 2–6 choices for ordinary questions. For credentials, pass secret: true and omit options; the tool returns a scratch-file path, never the value.",
      inputSchema: z.object({
        question: z
          .string()
          .min(1)
          .describe(
            "The question to present to the user. Keep it short and specific.",
          ),
        options: z
          .array(z.string().min(1))
          .min(MIN_OPTIONS)
          .max(MAX_OPTIONS)
          .describe(
            `Between ${MIN_OPTIONS} and ${MAX_OPTIONS} short answer choices, recommended option first. Omit for secret input.`,
          )
          .optional(),
        secret: z
          .boolean()
          .default(false)
          .describe(
            "Collect masked input and return only a scratch-file path.",
          ),
      }),
      callback: async (input, context?: ToolContext) => {
        const noUserAvailable = () =>
          toJsonValue({
            status: "no_user_available",
            message: input.secret
              ? "No masked input is available. Do not ask for the secret in chat."
              : "No interactive user is available to answer questions in this environment. Proceed with your best judgement and state the assumption you made.",
          });
        const backend = getAskUserBackend(context?.agent);
        if (!backend || (input.secret && !backend.supportsSecret)) {
          return noUserAvailable();
        }
        if (!input.secret && !input.options) {
          throw new Error("Ordinary questions require 2–6 options.");
        }
        const signal = context?.cancelSignal ?? context?.agent.cancelSignal;
        const request = {
          question: input.question,
          options: input.secret ? [] : (input.options ?? []),
          secret: input.secret,
          toolUseId: context?.toolUse.toolUseId,
          signal,
        };
        const ask = () =>
          waitForInput<AskUserResponse>(
            PROMPT_TIMEOUT_MS.question,
            signal,
            { kind: "dismissed" },
            (deadline) => {
              void notifyAttention(context?.agent, "input");
              return backend.ask({ ...request, ...deadline });
            },
          );
        if (input.secret) {
          try {
            const response = await ask();
            if (signal?.aborted || response.kind === "dismissed") {
              return toJsonValue({ status: "dismissed" });
            }
            if (response.kind === "unavailable") return noUserAvailable();
            if (response.kind === "answered" && !response.answer) {
              return toJsonValue({ status: "dismissed" });
            }
            const path =
              response.kind === "secret_file"
                ? response.path
                : await saveSecret(response.answer, signal);
            return toJsonValue({ status: "answered", secret_path: path });
          } catch {
            return toJsonValue({
              status: signal?.aborted ? "dismissed" : "secret_input_failed",
            });
          }
        }
        const response = await ask();
        if (response.kind === "unavailable") {
          return noUserAvailable();
        }
        if (response.kind !== "answered") {
          return toJsonValue({
            status: "dismissed",
            message:
              "The user dismissed the question without answering. Proceed with your best judgement, or continue with the parts of the task that do not depend on the answer.",
          });
        }
        return toJsonValue({
          status: "answered",
          question: input.question,
          answer: response.answer,
        });
      },
    }),
  ];
}
