import { z } from "zod";
import { secretNameSchema } from "./index.js";
import { isEncryptionKey } from "../utils/crypt.js";

// Only user-facing references are restricted. CryptService accesses its key directly.
export const secretParts = z
  .tuple([secretNameSchema, secretNameSchema])
  .refine((parts) => !isEncryptionKey(parts));

export function secretReferences(entries: { service: string; name: string }[]) {
  return entries.flatMap(({ service, name }) => {
    const parts = secretParts.safeParse([service, name]);
    return parts.success ? [parts.data.join("--")] : [];
  });
}
