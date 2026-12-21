import { CredentialStore } from "credicrypt";
import { nativeBackend } from "credicrypt/native";
import type { SecretBackend } from "./types.js";

export class NativeSecretBackend
  extends CredentialStore
  implements SecretBackend
{
  constructor() {
    super(nativeBackend(), "hooman");
  }
}
