import { text } from "node:stream/consumers";

export async function readSecretInput(message: string) {
  if (!process.stdin.isTTY)
    return (await text(process.stdin)).replace(/\r?\n$/, "");
  const { default: password } = await import("@inquirer/password");
  return password({ message, toggleMask: false }, { output: process.stderr });
}
