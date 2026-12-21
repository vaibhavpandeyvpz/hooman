import {
  createMemo,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import {
  Copy,
  KeyRound,
  LockKeyhole,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-solid";
import type { Entry, Store, VaultAction } from "../../src/shared/vault";
import { onHostMessage, post } from "../lib/vscode-api";

const inputClass = "field-control";

export default function VaultView() {
  const [store, setStore] = createSignal<Store>("passwd");
  const password = () => store() === "passwd";
  const noun = () => (password() ? "password" : "secret");
  const [entries, setEntries] = createSignal<Entry[]>([]);
  const [query, setQuery] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [notice, setNotice] = createSignal("");
  const [draft, setDraft] = createSignal<{ original?: Entry }>();
  const matches = createMemo(() =>
    entries().filter((row) =>
      [row.name, row.username, row.app].some((field) =>
        field?.toLowerCase().includes(query().trim().toLowerCase()),
      ),
    ),
  );
  function send(action: VaultAction) {
    if (busy()) return;
    setBusy(true);
    setError("");
    setNotice("");
    post({ type: "vaultAction", action });
  }
  function load(next = store()) {
    if (next !== store()) {
      setStore(next);
      setQuery("");
      setEntries([]);
    }
    setDraft(undefined);
    send({ type: "list", store: next });
  }
  onMount(() => {
    onCleanup(
      onHostMessage((message) => {
        if (message.type !== "vaultResult") return;
        const result = message.result;
        setBusy(false);
        if (result.entries) setEntries(result.entries);
        if (result.error) setError(result.error);
        if (result.saved) {
          setQuery("");
          load();
        }
        if (result.notice) setNotice(result.notice);
      }),
    );
    load();
  });
  function edit(original?: Entry) {
    setError("");
    setNotice("");
    setDraft({ original });
  }
  return (
    <div class="flex h-full min-h-0 flex-col bg-[var(--vscode-editor-background)] text-foreground">
      <header class="flex items-center justify-between gap-3 border-b border-border bg-background px-3 py-3 sm:px-5">
        <div>
          <h1 class="text-lg font-semibold leading-tight">
            Hooman passwords and secrets
          </h1>
          <p class="text-xs text-muted">
            Values stay hidden. Copy sends them to the clipboard.
          </p>
        </div>
        <button
          class="btn btn-ghost btn-control border border-border"
          disabled={busy() || !!draft()}
          onClick={() => load()}
        >
          <RefreshCw size={13} class={busy() ? "animate-spin" : ""} />
          Refresh
        </button>
      </header>
      <main class="scroll-thin min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">
        <div class="mx-auto max-w-3xl space-y-4">
          <div class="flex gap-5 border-b border-border">
            <For each={["passwd", "secret"] as const}>
              {(kind) => (
                <button
                  class={
                    "flex items-center gap-1.5 border-b-2 pb-2 text-xs font-medium " +
                    (store() === kind
                      ? "border-primary text-secondary"
                      : "border-transparent text-muted")
                  }
                  aria-pressed={store() === kind}
                  disabled={busy() || !!draft()}
                  onClick={() => load(kind)}
                >
                  {kind === "passwd" ? (
                    <>
                      <KeyRound size={14} />
                      Passwords
                    </>
                  ) : (
                    <>
                      <LockKeyhole size={14} />
                      Secrets
                    </>
                  )}
                </button>
              )}
            </For>
          </div>
          <Show
            when={draft()}
            keyed
            fallback={
              <>
                <div class="flex flex-wrap items-center gap-2">
                  <label class="relative min-w-36 flex-1">
                    <Search
                      size={14}
                      class="absolute left-2 top-1/2 -translate-y-1/2 text-muted"
                    />
                    <input
                      type="search"
                      class={inputClass + " pl-7"}
                      aria-label="Search entries"
                      placeholder={
                        password()
                          ? "Search names, usernames or apps"
                          : "Search services or names"
                      }
                      value={query()}
                      onInput={(e) => setQuery(e.currentTarget.value)}
                    />
                  </label>
                  <button
                    class="btn btn-primary btn-control"
                    disabled={busy()}
                    onClick={() => edit()}
                  >
                    <Plus size={14} />
                    Add {noun()}
                  </button>
                </div>
                <div class="flex justify-between text-xs text-muted">
                  <span>
                    {password()
                      ? "Encrypted password vault"
                      : "OS credential store"}
                  </span>
                  <span>
                    {matches().length} of {entries().length}
                  </span>
                </div>
                <Show when={matches().length || (!busy() && !error())}>
                  <div class="divide-y divide-border rounded-md border border-border">
                    <For
                      each={matches()}
                      fallback={
                        <div class="p-8 text-center text-xs text-muted">
                          {entries().length
                            ? "No matching entries."
                            : "No " + noun() + "s saved yet."}
                        </div>
                      }
                    >
                      {(row) => (
                        <div class="flex flex-wrap items-center gap-2 px-3 py-3 hover:bg-panel">
                          <div class="min-w-0 flex-1 basis-32">
                            <div class="whitespace-pre-wrap break-all text-sm font-medium">
                              {row.name}
                            </div>
                            <div class="break-all text-xs text-muted">
                              {[row.username, row.app]
                                .filter(Boolean)
                                .join(" · ")}
                            </div>
                          </div>
                          <div class="flex flex-wrap items-center gap-1">
                            <Show
                              when={
                                store() === "secret" && !/[{}]/.test(row.name)
                              }
                            >
                              <button
                                class="btn btn-secondary py-1"
                                title="Copy a config reference without reading the secret"
                                disabled={busy()}
                                onClick={() =>
                                  send({
                                    type: "reference",
                                    store: "secret",
                                    name: row.name,
                                  })
                                }
                              >
                                <Copy size={12} /> Copy reference
                              </button>
                            </Show>
                            <button
                              class="btn btn-secondary py-1"
                              title={"Copy " + noun() + " to system clipboard"}
                              disabled={busy()}
                              onClick={() =>
                                send({
                                  type: "copy",
                                  store: store(),
                                  name: row.name,
                                })
                              }
                            >
                              <Copy size={12} />
                              Copy {noun()}
                            </button>
                            <button
                              class="btn-icon"
                              title={"Edit " + row.name}
                              disabled={busy()}
                              onClick={() => edit(row)}
                            >
                              <Pencil size={14} />
                            </button>
                            <button
                              class="btn-icon"
                              title={"Delete " + row.name}
                              disabled={busy()}
                              onClick={() =>
                                send({
                                  type: "delete",
                                  store: store(),
                                  name: row.name,
                                })
                              }
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      )}
                    </For>
                  </div>
                </Show>
              </>
            }
          >
            {({ original }) => {
              const [replace, setReplace] = createSignal(
                !original || !password(),
              );
              return (
                <form
                  class="space-y-4 rounded-md border border-border bg-panel p-4 text-xs"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const data = new FormData(event.currentTarget);
                    const name =
                      original?.name ?? String(data.get("name")).trim();
                    if (!name) {
                      setError("Enter a name.");
                      return;
                    }
                    send({
                      store: store(),
                      type: original ? "update" : "create",
                      entry: {
                        name,
                        username: data.get("username") as string | null,
                        app: data.get("app") as string | null,
                      },
                      replace: replace(),
                    });
                  }}
                >
                  <h2 class="text-sm font-semibold">
                    {original ? "Edit" : "Add"} {noun()}
                  </h2>
                  <label class="block space-y-1">
                    <span>Name</span>
                    <input
                      required
                      class={inputClass}
                      name="name"
                      value={original?.name ?? ""}
                      readOnly={!!original}
                      placeholder={password() ? "Work email" : "service:name"}
                    />
                  </label>
                  <Show when={!password()}>
                    <p class="text-muted">
                      Use service:name or a bare name for the default secret
                      service.
                    </p>
                  </Show>
                  <Show when={password()}>
                    <div class="grid gap-3 sm:grid-cols-2">
                      <label class="space-y-1">
                        <span>Username (optional)</span>
                        <input
                          name="username"
                          class={inputClass}
                          value={original?.username ?? ""}
                        />
                      </label>
                      <label class="space-y-1">
                        <span>App (optional)</span>
                        <input
                          name="app"
                          class={inputClass}
                          value={original?.app ?? ""}
                        />
                      </label>
                    </div>
                    <Show when={original}>
                      <label class="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={replace()}
                          onChange={(e) => setReplace(e.currentTarget.checked)}
                        />
                        Replace password
                      </label>
                    </Show>
                  </Show>
                  <Show when={replace()}>
                    <p class="flex items-center gap-2 text-muted">
                      <LockKeyhole size={13} />
                      VS Code will ask for the new {noun()} in a masked prompt.
                    </p>
                  </Show>
                  <div class="flex gap-2">
                    <button
                      type="submit"
                      class="btn btn-primary btn-control"
                      disabled={busy()}
                    >
                      {replace() ? "Enter " + noun() + "…" : "Save changes"}
                    </button>
                    <button
                      type="button"
                      class="btn btn-ghost btn-control"
                      disabled={busy()}
                      onClick={() => {
                        setDraft(undefined);
                        setError("");
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              );
            }}
          </Show>
          <Show when={error()}>
            <p role="alert" class="text-xs text-error">
              {error()}
            </p>
          </Show>
          <p role="status" class="text-xs text-muted">
            {busy() ? "Working…" : notice()}
          </p>
        </div>
      </main>
    </div>
  );
}
