import { type Command, Option } from "commander";
import { readSecretInput } from "../core/utils/secret-input.js";
import {
  PasswordError,
  PasswordService,
  type PasswordField,
  type PasswordFields,
} from "../core/passwords/index.js";

export function registerPasswords(
  program: Command,
  open = () => PasswordService.open(),
) {
  const passwd = program
    .command("passwd")
    .description("Manage encrypted passwords in the local vault");

  async function run(action: (service: PasswordService) => Promise<void>) {
    try {
      const service = await open();
      try {
        await action(service);
      } finally {
        await service.close();
      }
    } catch (error) {
      // Native provider and database errors may contain sensitive details.
      const message =
        error instanceof PasswordError
          ? error.message
          : error instanceof Error && error.name === "ExitPromptError"
            ? "Cancelled."
            : "Password operation failed. Check access to the OS credential store and Hooman home directory.";
      process.stderr.write(message + "\n");
      process.exitCode = 1;
    }
  }

  passwd
    .command("list")
    .description("List entry names")
    .option("--json", "Include names, usernames and apps as JSON")
    .action(({ json }: { json?: boolean }) =>
      run(async (service) => {
        if (json) {
          process.stdout.write(
            JSON.stringify(await service.listMetadata()) + "\n",
          );
          return;
        }
        for (const name of await service.list())
          process.stdout.write(name + "\n");
      }),
    );
  passwd
    .command("search <query>")
    .description("Search names, usernames and apps, ignoring case")
    .action((query: string) =>
      run(async (service) => {
        for (const name of await service.search(query))
          process.stdout.write(name + "\n");
      }),
    );
  const fields = (cmd: Command) =>
    cmd
      .option("-u, --username <username>", "Login username")
      .option("-a, --app <app>", "Application name");

  fields(passwd.command("create <name>"))
    .description("Save a new password from a hidden prompt or stdin")
    .action((name: string, options: PasswordFields) =>
      run(async (service) => {
        await service.create(name, await readSecretInput("Password"), options);
      }),
    );

  fields(passwd.command("update <name>"))
    .description(
      "Update selected fields, or replace the password when no fields are given",
    )
    .option(
      "--password",
      "Also read a replacement password from the prompt or stdin",
    )
    .addOption(
      new Option("--clear-username", "Remove the username").conflicts(
        "username",
      ),
    )
    .addOption(new Option("--clear-app", "Remove the app").conflicts("app"))
    .action(
      (
        name: string,
        options: PasswordFields & {
          password?: boolean;
          clearUsername?: boolean;
          clearApp?: boolean;
        },
      ) =>
        run(async (service) => {
          const username = options.clearUsername ? null : options.username;
          const app = options.clearApp ? null : options.app;
          const changePassword =
            options.password || (username === undefined && app === undefined);
          await service.update(
            name,
            changePassword ? await readSecretInput("Password") : undefined,
            { username, app },
          );
        }),
    );

  passwd
    .command("get <name>")
    .description("Print one decrypted field to stdout")
    .addOption(
      new Option("--field <field>", "Field to print")
        .choices(["password", "username", "app"])
        .default("password"),
    )
    .action((name: string, options: { field: PasswordField }) =>
      run(async (service) => {
        process.stdout.write(await service.get(name, options.field));
      }),
    );
  passwd
    .command("delete <name>")
    .description("Remove a password permanently")
    .action((name: string) => run((service) => service.delete(name)));
}
