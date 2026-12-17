import type { Command } from "commander";
import { SecretError, secrets } from "../core/secrets/index.js";
import { secretParts, secretReferences } from "../core/secrets/reference.js";
import { readSecretInput } from "../core/utils/secret-input.js";

function parseReference(reference: string) {
  const parts = reference.includes(":")
    ? reference.split(":")
    : ["secret", reference];
  const parsed = secretParts.safeParse(parts);
  if (!parsed.success)
    throw new SecretError("Use a non-reserved name or service:name.");
  return parsed.data;
}

export function registerSecrets(program: Command, service = secrets) {
  const secret = program
    .command("secret")
    .description("Manage secrets in the OS credential store")
    .addHelpText(
      "after",
      "\nUse service:name or a bare name for the default secret service.\nUse ${secret:service:name} in config.json and mcp.json credential fields.",
    );

  async function run(action: () => Promise<void>) {
    try {
      await action();
    } catch (error) {
      // Provider errors can contain the supplied secret.
      const message =
        error instanceof SecretError
          ? error.message
          : error instanceof Error && error.name === "ExitPromptError"
            ? "Cancelled."
            : "Secret operation failed. Check access to the OS credential store.";
      process.stderr.write(message + "\n");
      process.exitCode = 1;
    }
  }

  async function list(query?: string) {
    const entries =
      query === undefined ? await service.list() : await service.search(query);
    const names = secretReferences(entries);
    for (const name of names.sort()) process.stdout.write(name + "\n");
  }

  secret
    .command("list")
    .description("List qualified secret names")
    .action(() => run(() => list()));
  secret
    .command("search <query>")
    .description("Search service and secret names, ignoring case")
    .action((query: string) => run(() => list(query)));

  for (const mode of ["create", "update"] as const) {
    secret
      .command(mode + " <name>")
      .description(
        mode === "create"
          ? "Save a new secret from a hidden prompt or stdin"
          : "Replace an existing secret from a hidden prompt or stdin",
      )
      .action((reference: string) =>
        run(async () => {
          const [namespace, name] = parseReference(reference);
          const value = await readSecretInput("Secret");
          if (!value) throw new SecretError("Enter a nonempty secret.");
          await service[mode](namespace, name, value);
        }),
      );
  }

  secret
    .command("get <name>")
    .description("Print the secret value to stdout")
    .action((reference: string) =>
      run(async () => {
        const value = await service.get(...parseReference(reference));
        if (!value) throw new SecretError("Secret not found.");
        try {
          await new Promise<void>((resolve, reject) => {
            process.stdout.write(value, (error) =>
              error ? reject(error) : resolve(),
            );
          });
        } finally {
          value.fill(0);
        }
      }),
    );

  secret
    .command("delete <name>")
    .description("Remove a secret permanently")
    .action((reference: string) =>
      run(() => service.delete(...parseReference(reference))),
    );
}
