export interface PasswordFields {
  username?: string | null;
  app?: string | null;
}

export interface EncryptedPassword extends PasswordFields {
  ciphertext: Uint8Array<ArrayBuffer>;
}

export interface PasswordBackend {
  list(): Promise<({ name: string } & PasswordFields)[]>;
  get(name: string): Promise<EncryptedPassword | null>;
  create(name: string, data: EncryptedPassword): Promise<void>;
  update(name: string, data: Partial<EncryptedPassword>): Promise<boolean>;
  delete(name: string): Promise<boolean>;
  close(): Promise<void>;
}

export class PasswordError extends Error {}
