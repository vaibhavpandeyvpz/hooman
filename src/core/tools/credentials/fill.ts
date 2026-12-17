import { tool } from "@strands-agents/sdk";
import { z } from "zod";
import { PasswordService } from "../../passwords/index.js";
import { secrets } from "../../secrets/index.js";
import { secretParts } from "../../secrets/reference.js";
import { getCwd } from "../../utils/cwd-context.js";
import {
  browserTargetSchema,
  desktopTargetSchema,
  fillBrowserCredential,
  fillDesktopCredential,
} from "./backends/index.js";

const inputSchema = z
  .strictObject({
    target_type: z.enum(["desktop_app", "browser"]),
    target: z
      .string()
      .trim()
      .min(1)
      .describe(
        "Current browser selector or snapshot ref, or qualified desktop ref such as @s123:e1.",
      ),
    source_type: z.enum(["password", "secret"]),
    source: z
      .string()
      .min(1)
      .describe(
        "Exact source returned by search_credentials or qualified service--name from the OS vault. Never pass a literal credential.",
      ),
    field: z
      .enum(["username", "password"])
      .optional()
      .describe("Required for password entries. Omit for secrets."),
    session: browserTargetSchema.shape.session.describe(
      "Optional session used to obtain the target. Desktop sessions must have tracing disabled.",
    ),
    action: desktopTargetSchema.shape.action
      .unwrap()
      .optional()
      .describe("Desktop only. Defaults to type."),
  })
  .refine(
    (input) =>
      input.source_type === "password"
        ? input.field !== undefined
        : input.field === undefined,
    {
      path: ["field"],
      message: "Specify field only for password entries, where it is required.",
    },
  )
  .refine(
    (input) =>
      input.source_type === "secret"
        ? secretParts.safeParse(input.source.split("--")).success
        : !!input.source.trim() && !/[\p{Cc}]/u.test(input.source),
    {
      path: ["source"],
      message:
        "Expected a saved password name or a qualified service--name for secrets.",
    },
  )
  .refine(
    (input) =>
      input.target_type !== "desktop_app" ||
      desktopTargetSchema.shape.ref.safeParse(input.target).success,
    {
      path: ["target"],
      message: "Expected a qualified desktop field ref.",
    },
  )
  .refine(
    (input) =>
      input.target_type === "desktop_app" || input.action === undefined,
    {
      path: ["action"],
      message: "Action applies only to desktop targets.",
    },
  );

async function readCredential({
  source_type,
  source,
  field,
}: z.infer<typeof inputSchema>) {
  if (source_type === "secret")
    return secrets.get(...secretParts.parse(source.split("--")));
  if (!field) return undefined;
  const service = await PasswordService.open();
  try {
    return Buffer.from(await service.get(source, field));
  } finally {
    await service.close();
  }
}

export function createFillCredentialTool({
  browser = fillBrowserCredential,
  desktop = fillDesktopCredential,
} = {}) {
  return tool({
    name: "fill_credential",
    description:
      "Privately fill one verified browser or desktop field from a saved Hooman login or OS secret. Choose username or password for a login and omit field for a secret. Returns only status and does not submit. Load hooman-credentials first.",
    inputSchema,
    callback: async (input, context) => {
      const cancel = context?.cancelSignal ?? context?.agent.cancelSignal;
      const deadline = AbortSignal.timeout(30_000);
      const signal = cancel ? AbortSignal.any([cancel, deadline]) : deadline;
      let value: Buffer | undefined;
      try {
        signal.throwIfAborted();
        const cwd = getCwd();
        value = await readCredential(input);
        signal.throwIfAborted();
        if (!value) return { status: "secret_unavailable" } as const;
        const { target, session, action } = input;
        const result =
          input.target_type === "browser"
            ? await browser({ target, session }, value, cwd, signal)
            : await desktop(
                { ref: target, session, action: action ?? "type" },
                value,
                cwd,
                signal,
              );
        signal.throwIfAborted();
        return { status: result.status };
      } catch {
        // Never include storage or automation errors in agent-visible results.
        if (cancel?.aborted) return { status: "cancelled" } as const;
        if (deadline.aborted) return { status: "timed_out" } as const;
        return { status: "failed" } as const;
      } finally {
        value?.fill(0);
      }
    },
  });
}
