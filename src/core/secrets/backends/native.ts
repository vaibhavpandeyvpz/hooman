import { CredentialStore } from "creditcrypt";
import { nativeBackend } from "creditcrypt/native";
import type { SecretBackend } from "./types.js";

export class NativeSecretBackend
  extends CredentialStore
  implements SecretBackend
{
  constructor() {
    super(nativeBackend(), "hooman");
  }
}
