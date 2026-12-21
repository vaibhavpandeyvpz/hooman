import { useState } from "react";
import type { SetupStatus } from "../../shared/ipc-contract.js";
import { Button } from "./Button.js";
import { Input } from "./ui/input.js";

export function Setup({
  providers,
  onReady,
}: {
  providers: SetupStatus["providers"];
  onReady: () => void;
}) {
  const [provider, setProvider] = useState(providers[0]!);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  return (
    <main className="flex h-screen items-center justify-center">
      <form
        className="w-96 space-y-4 text-[13px]"
        onSubmit={async (event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          setSaving(true);
          setError("");
          try {
            await window.hooman.setup({
              provider: provider.id,
              providerOptions: Object.fromEntries(
                provider.fields.map(({ key }) => [
                  key,
                  String(data.get(key) ?? "").trim(),
                ]),
              ),
            });
            onReady();
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : String(cause));
            setSaving(false);
          }
        }}
      >
        <h1 className="text-lg font-medium">Set up Hooman</h1>
        <label className="block">
          Model provider
          <select
            className="mt-1 block h-8 w-full rounded-md border border-border bg-card px-2"
            disabled={saving}
            value={provider.id}
            onChange={(e) => {
              setProvider(providers[e.target.selectedIndex]!);
              setError("");
            }}
          >
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        {provider.fields.map((field) => (
          <label className="block" key={provider.id + field.key}>
            {field.label}
            <Input
              name={field.key}
              className="mt-1 h-8"
              type={field.sensitive ? "password" : "text"}
              autoComplete="off"
              required={field.required}
              placeholder={field.placeholder}
              defaultValue={provider.defaults[field.key]}
              disabled={saving}
            />
          </label>
        ))}
        <p className="text-hooman-muted">
          You can change providers and enable web search in Settings.
        </p>
        {error && (
          <p role="alert" className="break-words text-hooman-error">
            {error}
          </p>
        )}
        <Button type="submit" disabled={saving}>
          {saving ? "Checking provider…" : "Continue"}
        </Button>
      </form>
    </main>
  );
}
