import { resolve } from "node:path";

export type DockerSandboxOptions = {
  image?: string;
  workspaceDir: string;
  hoomanDataDir?: string;
  readOnlyWorkspace?: boolean;
  network?: "none" | "bridge";
  cpus?: number;
  memoryMb?: number;
  env?: Record<string, string>;
  commandArgs: string[];
};

const DEFAULT_IMAGE = "ghcr.io/vaibhavpandeyvpz/hooman:latest";

/**
 * Builds hardened `docker run` arguments wrapping Hooman's multi-arch image
 * with scoped workspace mounts, resource caps, and network isolation.
 */
export function buildDockerSandboxArgs(
  options: DockerSandboxOptions,
): string[] {
  const args: string[] = [
    "run",
    "--rm",
    "--init",
    "--ipc=host",
    `--network=${options.network ?? "none"}`,
    `--cpus=${options.cpus ?? 2}`,
    `--memory=${options.memoryMb ?? 2048}m`,
    "--security-opt=no-new-privileges",
  ];

  const workspace = resolve(options.workspaceDir);
  args.push(
    "-v",
    `${workspace}:/workspace${options.readOnlyWorkspace ? ":ro" : ""}`,
  );
  if (options.hoomanDataDir) {
    args.push("-v", `${resolve(options.hoomanDataDir)}:/home/hooman/.hooman`);
  }

  if (options.env) {
    for (const [key, value] of Object.entries(options.env)) {
      args.push("-e", `${key}=${value}`);
    }
  }

  args.push(options.image ?? DEFAULT_IMAGE, ...options.commandArgs);
  return args;
}
