import {
  suggestionModes,
  suggestionLabels,
  suggestionDescriptions,
} from "../../../core/suggestions/settings";
import {
  providerLabel as providerKindLabel,
  supportsLlm,
} from "../../../core/models/connections";
import { modelTabs, type ModelGroup } from "../../../core/voice/models";
import {
  Section,
  Drawer,
  DrawerActions,
  SummaryCard,
  Field,
  ToggleRow,
  inputClass,
  primaryButtonClass,
  ghostButtonClass,
  Subsection,
  AdvancedOptions,
} from "./SettingsControls";
import { VoiceSettingsPanel, VoiceModels } from "./VoiceSettingsPanel";
import { createMemo, createSignal, For, Show, type JSX } from "solid-js";
import {
  CircleAlert,
  ArrowUpRight,
  Settings2,
  Mic,
  Wrench,
  FileText,
  Cpu,
  FileCode2,
  Plus,
  Plug,
  RefreshCw,
  Search,
  Shield,
  Trash2,
} from "lucide-solid";
import type {
  ConfigLlmEntryState,
  ConfigProviderEntryState,
  McpServerEntryState,
  SettingsProviderKind as ProviderKind,
  SearchProvider,
  SkillInstalledEntryInfo,
  SkillSearchResultInfo,
} from "../../src/shared/settings";
import {
  DEFAULT_MODEL_BY_PROVIDER,
  LLM_FIELD_DEFINITIONS,
  LLM_METADATA_FIELD_DEFINITIONS,
  PROMPT_LABELS,
  PROVIDER_FIELD_DEFINITIONS,
  SEARCH_PROVIDER_LABELS,
  SETTINGS_PROVIDER_TYPES,
} from "../../src/shared/settings";
import {
  sendConfigEditorAction,
  sendMcpEditorAction,
  sendSkillsViewAction,
  state,
} from "../store";

const credentialHint =
  "Use ${secret:service:name} or a literal. Choose Copy reference in Hooman: Manage passwords and secrets.";

type Mode = "config" | "mcp" | "skills";

export default function SettingsEditorView(props: { mode: Mode }) {
  const configState = createMemo(() => state.configEditorView);
  const mcpState = createMemo(() => state.mcpEditorView);
  const skillsState = createMemo(() => state.skillsView);

  return (
    <div class="flex h-full min-h-0 flex-col bg-[var(--vscode-editor-background)] text-foreground">
      <header class="shrink-0 border-b border-border bg-[var(--vscode-sideBar-background)] px-3 py-2.5 sm:px-5">
        <Header mode={props.mode} />
      </header>

      <div class="scroll-thin min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">
        <Show when={props.mode === "config" && configState()}>
          {(cfg) => <ConfigModeView state={cfg()} />}
        </Show>
        <Show when={props.mode === "mcp" && mcpState()}>
          {(mcp) => <McpModeView state={mcp()} />}
        </Show>
        <Show when={props.mode === "skills" && skillsState()}>
          {(skills) => <SkillsModeView state={skills()} />}
        </Show>
      </div>
    </div>
  );
}

function Header(props: { mode: Mode }) {
  const configState = createMemo(() => state.configEditorView);
  const mcpState = createMemo(() => state.mcpEditorView);
  const skillsState = createMemo(() => state.skillsView);

  const title = createMemo(() => {
    switch (props.mode) {
      case "config":
        return "Hooman configuration";
      case "mcp":
        return "Hooman MCP";
      case "skills":
        return "Hooman skills";
    }
  });

  const subtitle = createMemo(() => {
    switch (props.mode) {
      case "config":
        return configState()?.path;
      case "mcp":
        return mcpState()?.path;
      case "skills":
        return skillsState()?.homePath;
    }
  });

  return (
    <div class="mx-auto flex max-w-4xl items-center justify-between gap-2">
      <div class="min-w-0 flex-1">
        <div class="text-sm font-semibold leading-tight">{title()}</div>
        <div
          title={subtitle()}
          class="mt-0.5 truncate font-mono text-[11px] text-muted"
        >
          {subtitle()}
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="btn btn-ghost h-8"
          disabled={props.mode === "skills" && skillsState()?.busy}
          aria-label="Refresh"
          title="Refresh"
          onClick={() => {
            switch (props.mode) {
              case "config":
                sendConfigEditorAction({ type: "refresh" });
                return;
              case "mcp":
                sendMcpEditorAction({ type: "refresh" });
                return;
              case "skills":
                sendSkillsViewAction({ type: "refresh" });
                return;
            }
          }}
        >
          <RefreshCw size={13} /> <span class="hidden sm:inline">Refresh</span>
        </button>
        <Show when={props.mode !== "skills"}>
          <button
            type="button"
            class="btn btn-ghost h-8"
            aria-label="Open raw"
            title="Open raw"
            onClick={() => {
              switch (props.mode) {
                case "config":
                  sendConfigEditorAction({ type: "openRaw" });
                  return;
                case "mcp":
                  sendMcpEditorAction({ type: "openRaw" });
                  return;
                case "skills":
                  return;
              }
            }}
          >
            <FileCode2 size={13} />{" "}
            <span class="hidden sm:inline">Open raw</span>
          </button>
        </Show>
      </div>
    </div>
  );
}

function FilterList<T extends { name: string }>(props: {
  items: readonly T[];
  label: string;
  empty?: JSX.Element;
  alwaysFilter?: boolean;
  searchText?: (entry: T) => string;
  children: (entry: T) => JSX.Element;
}) {
  const [query, setQuery] = createSignal("");
  const matching = createMemo(() => {
    const needle = query().trim().toLowerCase();
    return needle
      ? props.items.filter((item) =>
          (item.name + " " + (props.searchText?.(item) ?? ""))
            .toLowerCase()
            .includes(needle),
        )
      : props.items;
  });
  return (
    <>
      <Show when={props.alwaysFilter || props.items.length >= 6 || query()}>
        <input
          type="search"
          class={inputClass + " mb-2"}
          aria-label={"Filter " + props.label}
          placeholder={"Filter " + props.label}
          value={query()}
          onInput={(event) => setQuery(event.currentTarget.value)}
        />
      </Show>
      <For
        each={matching()}
        fallback={
          query() ? (
            <p role="status" class="py-2 text-xs text-muted">
              No matching {props.label}
            </p>
          ) : (
            props.empty
          )
        }
      >
        {props.children}
      </For>
    </>
  );
}

function ConfigModeView(props: {
  state: NonNullable<typeof state.configEditorView>;
}) {
  const cfg = () => props.state;
  const [tab, setTab] = createSignal<"providers" | "llm" | ModelGroup>(
    "providers",
  );
  const llmProviders = createMemo(() => cfg().providers.filter(supportsLlm));
  const voiceTab = () => {
    const t = tab();
    return t === "providers" || t === "llm" ? undefined : t;
  };
  const [page, setPage] = createSignal("General");
  const [providerDraftName, setProviderDraftName] = createSignal("");
  const [llmDraftName, setLlmDraftName] = createSignal("");
  const [providerType, setProviderType] = createSignal<ProviderKind>("openai");
  const [editingProvider, setEditingProvider] =
    createSignal<ConfigProviderEntryState | null>(null);
  const [editingLlm, setEditingLlm] = createSignal<ConfigLlmEntryState | null>(
    null,
  );

  return (
    <div class="mx-auto flex max-w-4xl flex-col gap-3">
      <nav
        aria-label="Configuration sections"
        class="grid grid-cols-2 gap-1 rounded-md border border-border bg-background p-1 min-[470px]:grid-cols-4"
      >
        <For each={["General", "Models", "Voice", "Tools & search"]}>
          {(label) => (
            <button
              type="button"
              class="btn min-h-7"
              classList={{
                "btn-secondary": page() === label,
                "btn-ghost": page() !== label,
              }}
              aria-pressed={page() === label}
              onClick={() => setPage(label)}
            >
              {label}
            </button>
          )}
        </For>
      </nav>
      <Show when={page() === "General"}>
        <Section
          title="General"
          icon={<Settings2 size={15} class="text-accent" />}
        >
          <div class="grid gap-3 sm:grid-cols-2">
            <Field label="Agent name">
              <input
                class={inputClass}
                value={cfg().appName}
                onChange={(event) =>
                  sendConfigEditorAction({
                    type: "saveGeneral",
                    appName: event.currentTarget.value,
                    reasoning: cfg().reasoning,
                    compactionRatio: String(cfg().compaction.ratio),
                    compactionKeep: String(cfg().compaction.keep),
                  })
                }
              />
            </Field>
            <Field label="Thought display (CLI only)">
              <select
                class={inputClass}
                value={cfg().reasoning}
                onChange={(event) =>
                  sendConfigEditorAction({
                    type: "saveGeneral",
                    appName: cfg().appName,
                    reasoning: event.currentTarget.value as
                      "collapsed" | "full",
                    compactionRatio: String(cfg().compaction.ratio),
                    compactionKeep: String(cfg().compaction.keep),
                  })
                }
              >
                <option value="collapsed">Collapsed</option>
                <option value="full">Full</option>
              </select>
            </Field>
            <Field label="Compaction ratio">
              <input
                class={inputClass}
                value={String(cfg().compaction.ratio)}
                onChange={(event) =>
                  sendConfigEditorAction({
                    type: "saveGeneral",
                    appName: cfg().appName,
                    reasoning: cfg().reasoning,
                    compactionRatio: event.currentTarget.value,
                    compactionKeep: String(cfg().compaction.keep),
                  })
                }
              />
            </Field>
            <Field label="Messages to keep">
              <input
                class={inputClass}
                value={String(cfg().compaction.keep)}
                onChange={(event) =>
                  sendConfigEditorAction({
                    type: "saveGeneral",
                    appName: cfg().appName,
                    reasoning: cfg().reasoning,
                    compactionRatio: String(cfg().compaction.ratio),
                    compactionKeep: event.currentTarget.value,
                  })
                }
              />
            </Field>
          </div>
          <Show when={cfg().scope === "global"}>
            <fieldset class="mt-4 min-w-0 border-t border-border/70 pt-3">
              <legend class="float-left mb-2 text-xs font-medium">
                Prompt suggestions
              </legend>
              <div class="clear-both grid grid-cols-3 gap-1 rounded-md border border-border bg-background p-1">
                <For each={suggestionModes}>
                  {(mode) => (
                    <label class="relative min-w-0 cursor-pointer">
                      <input
                        type="radio"
                        class="peer sr-only"
                        name="suggestions"
                        value={mode}
                        checked={cfg().suggestions === mode}
                        aria-describedby="suggestion-detail"
                        onChange={() =>
                          sendConfigEditorAction({
                            type: "saveGeneral",
                            appName: cfg().appName,
                            reasoning: cfg().reasoning,
                            suggestions: mode,
                            compactionRatio: String(cfg().compaction.ratio),
                            compactionKeep: String(cfg().compaction.keep),
                          })
                        }
                      />
                      <span class="flex h-full items-center justify-center gap-1.5 rounded px-1 py-1.5 text-center text-xs font-medium text-muted hover:bg-list-hover-bg peer-checked:bg-accent/15 peer-checked:text-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-focus">
                        <span
                          aria-hidden="true"
                          class={
                            cfg().suggestions === mode
                              ? "size-2 shrink-0 rounded-full bg-accent"
                              : "size-2 shrink-0 rounded-full border border-muted/65"
                          }
                        />
                        {suggestionLabels[mode]}
                      </span>
                    </label>
                  )}
                </For>
              </div>
              <p
                id="suggestion-detail"
                class="mt-2 text-[11px] leading-4 text-muted"
              >
                {suggestionDescriptions[cfg().suggestions]}
                <Show when={cfg().suggestions !== "off"}>
                  {" "}
                  Suggestions use the active model and may incur usage charges.
                </Show>
              </p>
            </fieldset>
          </Show>
        </Section>

        <Section
          title="Prompts"
          icon={<FileText size={15} class="text-accent" />}
        >
          <div class="grid gap-x-4 sm:grid-cols-2">
            <For each={Object.entries(PROMPT_LABELS)}>
              {([key, label]) => {
                const promptKey = key as
                  "behaviour" | "communication" | "execution" | "guardrails";
                return (
                  <ToggleRow
                    label={label}
                    checked={cfg().prompts[promptKey]}
                    onChange={(value) =>
                      sendConfigEditorAction({
                        type: "setPromptToggle",
                        key: promptKey,
                        value,
                      })
                    }
                  />
                );
              }}
            </For>
          </div>
        </Section>
      </Show>
      <Show when={page() === "Models"}>
        <nav
          aria-label="Model sections"
          class="flex flex-wrap gap-x-1 border-b border-border"
        >
          <For each={Object.keys(modelTabs) as (keyof typeof modelTabs)[]}>
            {(id) => (
              <button
                type="button"
                class="btn relative -mb-px min-h-8 rounded-b-none px-2.5 text-xs focus-visible:outline-1 focus-visible:outline-focus"
                classList={{
                  "text-foreground font-semibold": tab() === id,
                  "btn-ghost": tab() !== id,
                }}
                aria-pressed={tab() === id}
                onClick={() => setTab(id)}
              >
                {modelTabs[id]}
                <Show when={tab() === id}>
                  <span
                    aria-hidden="true"
                    class="absolute inset-x-1 bottom-0 h-0.5 rounded-t bg-accent"
                  />
                </Show>
              </button>
            )}
          </For>
        </nav>
        <Show when={tab() === "providers"}>
          <Section
            title="Providers"
            icon={<Plug size={15} class="text-accent" />}
          >
            <p class="mb-3 text-xs leading-5 text-muted">
              Save credentials, base URLs and connection settings once. Select
              the provider by name in each compatible model.
            </p>
            <div class="mb-3 flex flex-wrap items-stretch gap-2">
              <input
                class={`${inputClass} flex-1 basis-40`}
                aria-label="New provider name"
                placeholder="New provider name"
                value={providerDraftName()}
                onInput={(event) =>
                  setProviderDraftName(event.currentTarget.value)
                }
              />
              <select
                class={`${inputClass} flex-1 basis-36`}
                aria-label="Provider type"
                value={providerType()}
                onChange={(event) =>
                  setProviderType(event.currentTarget.value as ProviderKind)
                }
              >
                <For each={SETTINGS_PROVIDER_TYPES}>
                  {(kind) => (
                    <option value={kind} selected={kind === providerType()}>
                      {providerKindLabel(kind)}
                    </option>
                  )}
                </For>
              </select>
              <button
                type="button"
                class={primaryButtonClass}
                onClick={() =>
                  setEditingProvider({
                    name: "",
                    provider: providerType(),
                    uses: [],
                    options: {},
                    fields: {
                      name: providerDraftName().trim(),
                    },
                  })
                }
              >
                <Plus size={14} /> Add provider
              </button>
            </div>
            <div class="min-w-0">
              <FilterList
                label="providers"
                searchText={(item) => providerKindLabel(item.provider)}
                items={cfg().providers}
                empty={
                  <p class="py-2 text-xs text-muted">
                    Add a provider to configure your first model.
                  </p>
                }
              >
                {(provider) => (
                  <SummaryCard
                    title={provider.name}
                    subtitle={`${providerKindLabel(provider.provider)} · ${provider.uses.join(" · ") || "Unused"}`}
                    onEdit={() => setEditingProvider(provider)}
                    onDelete={
                      provider.uses.length
                        ? undefined
                        : () =>
                            sendConfigEditorAction({
                              type: "deleteProvider",
                              name: provider.name,
                            })
                    }
                  />
                )}
              </FilterList>
            </div>
          </Section>
        </Show>
        <Show when={tab() === "llm"}>
          <Section
            title="Language models"
            icon={<Cpu size={15} class="text-accent" />}
          >
            <div class="mb-3 flex flex-wrap items-stretch gap-2">
              <input
                class={`${inputClass} min-w-0 flex-1 basis-36`}
                aria-label="New LLM name"
                placeholder="New LLM name"
                value={llmDraftName()}
                onInput={(event) => setLlmDraftName(event.currentTarget.value)}
              />
              <button
                type="button"
                class={primaryButtonClass}
                disabled={!llmProviders().length}
                onClick={() =>
                  setEditingLlm({
                    name: "",
                    provider: llmProviders()[0]?.name ?? "",
                    options: {
                      model: llmProviders()[0]
                        ? DEFAULT_MODEL_BY_PROVIDER[llmProviders()[0].provider]
                        : "",
                      temperature: undefined,
                      topP: undefined,
                      maxTokens: undefined,
                      context: undefined,
                    },
                    metadata: undefined,
                    fields: {
                      name: llmDraftName().trim(),
                      provider: llmProviders()[0]?.name ?? "",
                      model: llmProviders()[0]
                        ? DEFAULT_MODEL_BY_PROVIDER[llmProviders()[0].provider]
                        : "",
                      temperature: "",
                      topP: "",
                      maxTokens: "",
                      context: "",
                      metadataName: "",
                      metadataContext: "",
                      metadataCostInput: "",
                      metadataCostCache: "",
                      metadataCostOutput: "",
                      metadataModalityText: "",
                      metadataModalityImage: "",
                      metadataModalityPdf: "",
                      metadataModalityAudio: "",
                      metadataModalityVideo: "",
                    },

                    default: false,
                  })
                }
              >
                <Plus size={14} /> Add LLM
              </button>
            </div>
            <div class="min-w-0">
              <FilterList
                label="models"
                searchText={(item) => item.provider + " " + item.options.model}
                items={cfg().llms}
                empty={
                  <p class="py-2 text-xs text-muted">
                    No language models configured.
                  </p>
                }
              >
                {(llm) => (
                  <SummaryCard
                    title={llm.name}
                    subtitle={`${llm.provider} · ${llm.options.model}`}
                    isDefault={llm.default}
                    goalJudge={llm.fields.goal === "true"}
                    onEdit={() => setEditingLlm(llm)}
                    onDelete={
                      llm.default
                        ? undefined
                        : () => {
                            sendConfigEditorAction({
                              type: "deleteLlm",
                              name: llm.name,
                            });
                          }
                    }
                    extraAction={
                      llm.default
                        ? undefined
                        : {
                            label: "Set default",
                            onClick: () =>
                              sendConfigEditorAction({
                                type: "setDefaultLlm",
                                name: llm.name,
                              }),
                          }
                    }
                  />
                )}
              </FilterList>
            </div>
          </Section>
        </Show>
      </Show>
      <Show when={page() === "Voice" || (page() === "Models" && voiceTab())}>
        <Show
          when={cfg().scope === "global"}
          fallback={
            <Section title="Voice" icon={<Mic size={15} class="text-accent" />}>
              <p class="mb-3 text-xs text-muted">
                Configure transcription, voice decisions, spoken replies and
                window sharing in your global configuration.
              </p>
              <button
                type="button"
                class={ghostButtonClass}
                onClick={() =>
                  sendConfigEditorAction({ type: "openRelatedGlobal" })
                }
              >
                Open global configuration <ArrowUpRight size={13} />
              </button>
            </Section>
          }
        >
          <Show
            when={page() === "Models" && voiceTab()}
            keyed
            fallback={
              <VoiceSettingsPanel
                value={cfg().voice}
                openSpeech={() => {
                  setTab("speech");
                  setPage("Models");
                }}
              />
            }
          >
            {(group) => (
              <VoiceModels
                group={group}
                data={cfg()}
                openProviders={() => setTab("providers")}
              />
            )}
          </Show>
        </Show>
      </Show>
      <div
        classList={{
          hidden: page() !== "Tools & search",
          "flex flex-col gap-3": page() === "Tools & search",
        }}
      >
        <Section
          title="Built-in tools"
          icon={<Wrench size={15} class="text-accent" />}
        >
          <div class="grid gap-x-4 sm:grid-cols-2">
            <For each={Object.entries(cfg().tools)}>
              {([key, value]) => {
                const toolKey = key as
                  | "todo"
                  | "fetch"
                  | "filesystem"
                  | "shell"
                  | "sleep"
                  | "subagents";
                return (
                  <ToggleRow
                    label={key.charAt(0).toUpperCase() + key.slice(1)}
                    checked={Boolean(value)}
                    onChange={(next) =>
                      sendConfigEditorAction({
                        type: "setToolToggle",
                        key: toolKey,
                        value: next,
                      })
                    }
                  />
                );
              }}
            </For>
          </div>
        </Section>
        <SearchSettings search={cfg().search} />
      </div>
      <Show when={editingProvider()}>
        {(provider) => (
          <ProviderDrawer
            provider={provider()}
            onClose={() => setEditingProvider(null)}
            onSave={(fields, providerKind) => {
              sendConfigEditorAction({
                type: "saveProvider",
                originalName: provider().name || undefined,
                providerType: providerKind,
                fields,
              });
              setProviderDraftName("");
              setEditingProvider(null);
            }}
          />
        )}
      </Show>

      <Show when={editingLlm()}>
        {(llm) => (
          <LlmDrawer
            llm={llm()}
            providers={llmProviders()}
            onClose={() => setEditingLlm(null)}
            onSave={(fields) => {
              sendConfigEditorAction({
                type: "saveLlm",
                originalName: llm().name || undefined,
                fields,
              });
              setLlmDraftName("");
              setEditingLlm(null);
            }}
          />
        )}
      </Show>
    </div>
  );
}

type SearchSettingsState = NonNullable<typeof state.configEditorView>["search"];

function SearchSettings(props: { search: SearchSettingsState }) {
  const [draft, setDraft] = createSignal<SearchSettingsState>();
  const current = () => draft() ?? props.search;
  const provider = () => current().provider;
  const key = () => {
    const selected = provider();
    return selected === "duckduckgo" ? "" : (current()[selected]?.apiKey ?? "");
  };
  function update(field: "apiKey" | "baseURL" | "tool", value: string) {
    const selected = provider();
    setDraft({
      ...current(),
      [selected]: { ...current()[selected], [field]: value },
    });
  }
  function apply() {
    sendConfigEditorAction({
      type: "saveSearch",
      enabled: current().enabled,
      provider: provider(),
      apiKey: key().trim(),
      baseURL: current().litellm.baseURL,
      tool: current().litellm.tool,
    });
    setDraft(undefined);
  }
  return (
    <Section title="Web search" icon={<Search size={15} class="text-accent" />}>
      <ToggleRow
        label="Enable web search"
        checked={current().enabled}
        onChange={(enabled) => setDraft({ ...current(), enabled })}
      />
      <div class="mt-2 grid gap-3 sm:grid-cols-2">
        <Field label="Search provider">
          <select
            class={inputClass}
            value={provider()}
            onChange={(event) =>
              setDraft({
                ...current(),
                provider: event.currentTarget.value as SearchProvider,
              })
            }
          >
            <For each={Object.entries(SEARCH_PROVIDER_LABELS)}>
              {([value, label]) => <option value={value}>{label}</option>}
            </For>
          </select>
        </Field>
        <Show when={provider() !== "duckduckgo"}>
          <Field
            note={credentialHint}
            label={provider() === "litellm" ? "Virtual key" : "API key"}
            error={
              !key().trim() ? "Enter a key to apply this provider." : undefined
            }
          >
            <input
              type="password"
              autocomplete="off"
              class={inputClass}
              value={key()}
              onInput={(e) => update("apiKey", e.currentTarget.value)}
            />
          </Field>
        </Show>
        <Show when={provider() === "litellm"}>
          <Field label="Base URL">
            <input
              class={inputClass}
              value={current().litellm.baseURL ?? ""}
              onInput={(e) => update("baseURL", e.currentTarget.value)}
            />
          </Field>
          <Field label="Search tool name">
            <input
              class={inputClass}
              value={current().litellm.tool ?? ""}
              onInput={(e) => update("tool", e.currentTarget.value)}
            />
          </Field>
        </Show>
      </div>
      <Show when={draft()}>
        <div class="mt-3 flex justify-end gap-2">
          <button
            type="button"
            class={ghostButtonClass}
            onClick={() => setDraft(undefined)}
          >
            Cancel
          </button>
          <button
            type="button"
            class={primaryButtonClass}
            disabled={provider() !== "duckduckgo" && !key().trim()}
            onClick={apply}
          >
            Apply search settings
          </button>
        </div>
      </Show>
    </Section>
  );
}

function McpModeView(props: {
  state: NonNullable<typeof state.mcpEditorView>;
}) {
  const mcp = () => props.state;
  const connectionNotice = () =>
    mcp().restriction ??
    (mcp().dirty ? "Save mcp.json to test connections or sign in." : undefined);
  const [serverDraftName, setServerDraftName] = createSignal("");
  const [editingServer, setEditingServer] =
    createSignal<McpServerEntryState | null>(null);

  return (
    <div class="mx-auto flex max-w-4xl flex-col gap-3">
      <Section
        title="MCP servers"
        icon={<Shield size={15} class="text-accent" />}
      >
        <Show when={connectionNotice()}>
          {(reason) => (
            <p
              role="status"
              class="mb-3 flex items-start gap-2 rounded-md bg-warning-bg px-3 py-2 text-xs leading-5"
            >
              <CircleAlert
                size={14}
                aria-hidden="true"
                class="mt-0.5 shrink-0 text-warning"
              />
              {reason()}
            </p>
          )}
        </Show>
        <div class="mb-3 flex flex-wrap items-stretch gap-2">
          <input
            class={`${inputClass} min-w-0 flex-1 basis-36`}
            aria-label="New server name"
            placeholder="New server name"
            value={serverDraftName()}
            onInput={(event) => setServerDraftName(event.currentTarget.value)}
          />
          <button
            type="button"
            class={primaryButtonClass}
            onClick={() =>
              setEditingServer({
                name: "",
                transportType: "stdio",
                summary: "stdio",
                transport: {},
                fields: {
                  name: serverDraftName().trim(),
                  command: "npx",
                  args: "[]",
                  env: "",
                  cwd: "",
                },
                authStatus: "unsupported",
              })
            }
          >
            <Plus size={14} /> Add server
          </button>
        </div>
        <div class="min-w-0">
          <FilterList
            label="servers"
            searchText={(item) => item.transportType}
            items={mcp().servers}
            empty={
              <p class="py-3 text-xs text-muted">
                No servers yet. Add a server to connect tools over stdio, HTTP
                or SSE.
              </p>
            }
          >
            {(server) => (
              <SummaryCard
                title={server.name}
                subtitle={`${transportTypeLabel(server.transportType)} · ${server.summary}`}
                accent={
                  connectionNotice() ? undefined : displayMcpAuthStatus(server)
                }
                onTest={
                  connectionNotice()
                    ? undefined
                    : () =>
                        sendMcpEditorAction({
                          type: "testServer",
                          name: server.name,
                        })
                }
                onEdit={() => setEditingServer(server)}
                onDelete={() =>
                  sendMcpEditorAction({
                    type: "deleteServer",
                    name: server.name,
                  })
                }
                extraAction={
                  !connectionNotice() &&
                  server.transportType !== "stdio" &&
                  server.authStatus !== "unsupported"
                    ? {
                        label:
                          server.authStatus === "authenticated"
                            ? "Reconnect"
                            : "Sign in",
                        onClick: () =>
                          sendMcpEditorAction({
                            type: "authenticate",
                            name: server.name,
                          }),
                      }
                    : undefined
                }
              />
            )}
          </FilterList>
        </div>
      </Section>

      <Section
        title="Related files"
        icon={<ArrowUpRight size={15} class="text-accent" />}
      >
        <div class="grid gap-3 md:grid-cols-2">
          <RelatedFileCard
            label="Global MCP"
            current={mcp().scope === "global"}
            path={
              mcp().scope === "global" ? mcp().path : mcp().relatedGlobalPath
            }
            onOpen={() => sendMcpEditorAction({ type: "openRelatedGlobal" })}
          />
          <RelatedFileCard
            label="Project MCP"
            current={mcp().scope === "project"}
            path={
              mcp().scope === "project" ? mcp().path : mcp().relatedProjectPath
            }
            onOpen={() => sendMcpEditorAction({ type: "openRelatedProject" })}
          />
        </div>
      </Section>

      <Show when={editingServer()}>
        {(server) => (
          <McpDrawer
            server={server()}
            onClose={() => setEditingServer(null)}
            onSave={(fields, transportType) => {
              sendMcpEditorAction({
                type: "saveServer",
                originalName: server().name || undefined,
                transportType,
                fields,
              });
              setServerDraftName("");
              setEditingServer(null);
            }}
          />
        )}
      </Show>
    </div>
  );
}

function SkillsModeView(props: {
  state: NonNullable<typeof state.skillsView>;
}) {
  const skills = () => props.state;
  const [query, setQuery] = createSignal(skills().query ?? "");
  const [source, setSource] = createSignal("");
  return (
    <div class="mx-auto flex max-w-6xl flex-col gap-5">
      <Section
        title="Search and install"
        icon={<Search size={15} class="text-accent" />}
      >
        <form
          class="flex flex-wrap items-stretch gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!skills().busy && query().trim().length >= 2)
              sendSkillsViewAction({ type: "search", query: query().trim() });
          }}
        >
          <input
            class={`${inputClass} min-w-0 flex-1 basis-44`}
            aria-label="Search skills catalog"
            placeholder="Search catalog (2+ characters)"
            value={query()}
            onInput={(event) => setQuery(event.currentTarget.value)}
          />
          <button
            type="submit"
            disabled={skills().busy || query().trim().length < 2}
            class={primaryButtonClass}
          >
            <Search size={14} /> Search
          </button>
        </form>
        <div class="mt-3 flex flex-wrap items-stretch gap-2">
          <input
            class={`${inputClass} min-w-0 flex-1 basis-44`}
            aria-label="Skill source"
            placeholder="owner/repo, GitHub URL, or local path"
            value={source()}
            onInput={(event) => setSource(event.currentTarget.value)}
          />
          <button
            type="button"
            class={`${primaryButtonClass} shrink-0`}
            disabled={skills().busy || !source().trim()}
            onClick={() =>
              sendSkillsViewAction({
                type: "installSource",
                source: source().trim(),
              })
            }
          >
            <Plus size={14} /> Install from source
          </button>
        </div>
        <Show when={skills().error}>
          <p
            role="alert"
            class="mt-3 whitespace-pre-wrap break-words text-sm text-error"
          >
            {skills().error}
          </p>
        </Show>
        <Show when={skills().notice}>
          <p role="status" class="mt-3 text-sm text-success">
            {skills().notice}
          </p>
        </Show>
        <Show when={skills().busy && skills().busyMessage}>
          <div class="mt-3 rounded-lg border border-border bg-panel/40 px-3 py-2 text-sm text-muted">
            {skills().busyMessage}
          </div>
        </Show>
        <Show
          when={skills().results.length > 0}
          fallback={
            <Show when={!skills().busy && !skills().error && skills().searched}>
              <div class="mt-4 rounded-lg border border-border bg-panel/25 px-4 py-3 text-sm text-muted">
                No skills found for “{skills().query}”.
              </div>
            </Show>
          }
        >
          <div class="mt-4 space-y-3">
            <For each={skills().results}>
              {(result) => (
                <SkillSearchCard
                  result={result}
                  busy={skills().busy}
                  local={skills().installed.find(
                    (item) => item.folder === result.slug.split("@").at(-1),
                  )}
                />
              )}
            </For>
          </div>
        </Show>
      </Section>

      <Section
        title={"Installed skills · " + skills().installed.length}
        icon={<Plug size={15} class="text-accent" />}
      >
        <Show
          when={skills().installed.length > 0}
          fallback={
            <div class="rounded-lg border border-border bg-panel/25 px-4 py-3 text-sm text-muted">
              No skills are installed yet.
            </div>
          }
        >
          <div class="space-y-3">
            <FilterList
              label="installed skills"
              alwaysFilter
              searchText={(item) =>
                item.folder + " " + (item.description ?? "")
              }
              items={skills().installed}
            >
              {(skill) => (
                <InstalledSkillCard
                  skill={skill}
                  busy={skills().busy}
                  onRemove={() =>
                    sendSkillsViewAction({
                      type: "remove",
                      folder: skill.folder,
                      displayName: skill.name,
                    })
                  }
                />
              )}
            </FilterList>
          </div>
        </Show>
      </Section>
    </div>
  );
}

function ProviderDrawer(props: {
  provider: ConfigProviderEntryState;
  onClose: () => void;
  onSave: (fields: Record<string, string>, providerKind: ProviderKind) => void;
}) {
  const [draft, setDraft] = createSignal<Record<string, string>>({
    ...props.provider.fields,
    name: props.provider.fields.name ?? props.provider.name,
  });
  const [kind, setKind] = createSignal<ProviderKind>(props.provider.provider);
  const fields = createMemo(() =>
    (PROVIDER_FIELD_DEFINITIONS[kind()] ?? []).flatMap((field) => [
      field,
      ...(field.children ?? []),
    ]),
  );
  const drafts = new Map<ProviderKind, Record<string, string>>();
  function changeKind(next: ProviderKind) {
    // Never carry credentials or endpoint URLs across provider types.
    drafts.set(kind(), draft());
    setDraft({ ...drafts.get(next), name: draft().name ?? "" });
    setKind(next);
    setErrors({});
  }
  const [errors, setErrors] = createSignal<Record<string, string>>({});

  const validate = () => {
    const next: Record<string, string> = {};
    if (!(draft().name ?? "").trim()) {
      next.name = "Name is required.";
    }
    if (kind() === "bedrock") {
      const id = draft().accessKeyId?.trim();
      const secret = draft().secretAccessKey?.trim();
      if (id && !secret)
        next.secretAccessKey = "Enter the secret access key for this ID.";
      if (secret && !id)
        next.accessKeyId = "Enter the access key ID for this secret.";
    }
    if (kind() === "google") {
      const adc = draft().auth?.trim() === "adc";
      const apiKey = draft().apiKey?.trim();
      if (adc && !draft().project?.trim())
        next.project = "Enter a Vertex AI project for ADC.";
      if (adc && apiKey) next.auth = "Clear the API key to use ADC.";
    }
    for (const field of fields()) {
      const value = (draft()[field.key] ?? "").trim();
      if (
        field.key === "apiKey" &&
        !value &&
        !(kind() === "openai" && draft().baseURL?.trim()) &&
        kind() !== "google" &&
        kind() !== "bedrock"
      ) {
        next[field.key] = `${field.label} is required.`;
      }
      if (field.kind === "optionalNumber" || field.kind === "optionalInteger") {
        if (value && Number.isNaN(Number(value))) {
          next[field.key] = `${field.label} must be a valid number.`;
        }
      }
      if (field.kind === "stringRecord" && value) {
        try {
          const parsed = JSON.parse(value) as unknown;
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
            throw new Error();
          for (const item of Object.values(parsed as Record<string, unknown>)) {
            if (typeof item !== "string") throw new Error();
          }
        } catch {
          next[field.key] =
            `${field.label} must be a JSON object with string values.`;
        }
      }
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  return (
    <Drawer
      title={`${props.provider.name ? "Edit" : "Add"} provider`}
      onClose={props.onClose}
    >
      <div class="grid gap-3 md:grid-cols-2">
        <Field label="Name" error={errors().name}>
          <input
            class={inputClassFor(errors().name)}
            value={draft().name ?? ""}
            onInput={(event) =>
              setDraft((current) => ({
                ...current,
                name: event.currentTarget.value,
              }))
            }
          />
        </Field>
        <Field label="Provider type">
          <select
            class={inputClass}
            value={kind()}
            onChange={(event) =>
              changeKind(event.currentTarget.value as ProviderKind)
            }
          >
            <For each={SETTINGS_PROVIDER_TYPES}>
              {(item) => (
                <option value={item} selected={item === kind()}>
                  {providerKindLabel(item)}
                </option>
              )}
            </For>
          </select>
        </Field>
        <For each={fields()}>
          {(field) => (
            <Field
              label={field.label}
              note={[
                field.note,
                (field.sensitive ||
                  field.key === "headers" ||
                  field.key === "accessKeyId") &&
                  credentialHint,
              ]
                .filter(Boolean)
                .join(" ")}
              error={errors()[field.key]}
            >
              <input
                class={inputClassFor(errors()[field.key])}
                type={field.sensitive ? "password" : "text"}
                value={draft()[field.key] ?? ""}
                placeholder={field.placeholder}
                onInput={(event) =>
                  setDraft((current) => ({
                    ...current,
                    [field.key]: event.currentTarget.value,
                  }))
                }
              />
            </Field>
          )}
        </For>
      </div>
      <DrawerActions
        onCancel={props.onClose}
        onSave={() => validate() && props.onSave(draft(), kind())}
      />
    </Drawer>
  );
}

function LlmDrawer(props: {
  llm: ConfigLlmEntryState;
  providers: ConfigProviderEntryState[];
  onClose: () => void;
  onSave: (fields: Record<string, string>) => void;
}) {
  const [draft, setDraft] = createSignal<Record<string, string>>({
    ...props.llm.fields,
    name: props.llm.fields.name ?? props.llm.name,
    provider: props.llm.fields.provider ?? props.llm.provider,
    model: props.llm.fields.model ?? props.llm.options.model,
  });
  const [errors, setErrors] = createSignal<Record<string, string>>({});

  const validate = () => {
    const next: Record<string, string> = {};
    if (!(draft().name ?? "").trim()) next.name = "Name is required.";
    if (!(draft().provider ?? "").trim())
      next.provider = "Provider is required.";
    if (!(draft().model ?? "").trim()) next.model = "Model is required.";
    for (const field of LLM_FIELD_DEFINITIONS) {
      const value = (draft()[field.key] ?? "").trim();
      if (value && Number.isNaN(Number(value))) {
        next[field.key] = `${field.label} must be a valid number.`;
      }
    }
    for (const field of LLM_METADATA_FIELD_DEFINITIONS) {
      const value = (draft()[field.key] ?? "").trim();
      if (field.kind === "string") {
        continue;
      }
      if (field.kind === "optionalBoolean") {
        if (
          value &&
          !["true", "false", "yes", "no", "1", "0", "on", "off"].includes(
            value.toLowerCase(),
          )
        ) {
          next[field.key] = `${field.label} must be a boolean.`;
        }
        continue;
      }
      if (value && Number.isNaN(Number(value))) {
        next[field.key] = `${field.label} must be a valid number.`;
      }
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  return (
    <Drawer
      title={`${props.llm.name ? "Edit" : "Add"} LLM`}
      onClose={props.onClose}
    >
      <div class="grid gap-3 md:grid-cols-2">
        <Field label="Name" error={errors().name}>
          <input
            class={inputClassFor(errors().name)}
            value={draft().name ?? ""}
            onInput={(event) =>
              setDraft((current) => ({
                ...current,
                name: event.currentTarget.value,
              }))
            }
          />
        </Field>
        <Field label="Provider" error={errors().provider}>
          <select
            class={inputClassFor(errors().provider)}
            value={draft().provider ?? ""}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                provider: event.currentTarget.value,
              }))
            }
          >
            <For each={props.providers}>
              {(provider) => (
                <option value={provider.name}>{provider.name}</option>
              )}
            </For>
          </select>
        </Field>
        <Field label="Model" error={errors().model}>
          <input
            class={inputClassFor(errors().model)}
            value={draft().model ?? ""}
            onInput={(event) =>
              setDraft((current) => ({
                ...current,
                model: event.currentTarget.value,
              }))
            }
          />
        </Field>
        <ToggleRow
          label="Use as goal judge"
          description="Review /goal conversations in place of the current judge."
          checked={draft().goal === "true"}
          onChange={(enabled) =>
            setDraft((current) => ({ ...current, goal: String(enabled) }))
          }
        />
      </div>
      <AdvancedOptions
        hint="Sampling, token limits and metadata overrides"
        hasError={[
          ...LLM_FIELD_DEFINITIONS,
          ...LLM_METADATA_FIELD_DEFINITIONS,
        ].some((f) => !!errors()[f.key])}
      >
        <For each={LLM_FIELD_DEFINITIONS}>
          {(field) => (
            <Field label={field.label} error={errors()[field.key]}>
              <input
                class={inputClassFor(errors()[field.key])}
                value={draft()[field.key] ?? ""}
                placeholder={field.placeholder}
                onInput={(event) =>
                  setDraft((current) => ({
                    ...current,
                    [field.key]: event.currentTarget.value,
                  }))
                }
              />
            </Field>
          )}
        </For>
        <div class="sm:col-span-2 mt-2 border-t border-border pt-3 text-xs font-semibold text-muted">
          Metadata overrides
        </div>
        <For each={LLM_METADATA_FIELD_DEFINITIONS}>
          {(field) => (
            <Field label={field.label} error={errors()[field.key]}>
              <input
                class={inputClassFor(errors()[field.key])}
                value={draft()[field.key] ?? ""}
                placeholder={field.placeholder}
                onInput={(event) =>
                  setDraft((current) => ({
                    ...current,
                    [field.key]: event.currentTarget.value,
                  }))
                }
              />
            </Field>
          )}
        </For>
      </AdvancedOptions>
      <DrawerActions
        onCancel={props.onClose}
        onSave={() => validate() && props.onSave(draft())}
      />
    </Drawer>
  );
}

function McpDrawer(props: {
  server: McpServerEntryState;
  onClose: () => void;
  onSave: (
    fields: Record<string, string>,
    transportType: McpServerEntryState["transportType"],
  ) => void;
}) {
  const [draft, setDraft] = createSignal<Record<string, string>>({
    ...props.server.fields,
    name: props.server.fields.name ?? props.server.name,
  });
  const [transportType, setTransportType] = createSignal(
    props.server.transportType,
  );
  const [errors, setErrors] = createSignal<Record<string, string>>({});

  const validate = () => {
    const next: Record<string, string> = {};
    if (!(draft().name ?? "").trim()) next.name = "Name is required.";
    if (transportType() === "stdio") {
      if (!(draft().command ?? "").trim())
        next.command = "Command is required.";
      const cwd = draft().cwd?.trim();
      if (cwd && !cwd.startsWith("./"))
        next.cwd = "Start the path with ./ or leave it blank.";
      if ((draft().args ?? "").trim()) {
        try {
          const parsed = JSON.parse(draft().args ?? "[]") as unknown;
          if (
            !Array.isArray(parsed) ||
            parsed.some((item) => typeof item !== "string")
          )
            throw new Error();
        } catch {
          next.args = "Arguments must be a JSON array of strings.";
        }
      }
      if ((draft().env ?? "").trim()) {
        try {
          const parsed = JSON.parse(draft().env ?? "{}") as unknown;
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
            throw new Error();
          for (const item of Object.values(parsed as Record<string, unknown>)) {
            if (typeof item !== "string") throw new Error();
          }
        } catch {
          next.env =
            "Environment variables must be a JSON object with string values.";
        }
      }
    } else {
      if (!(draft().url ?? "").trim()) next.url = "URL is required.";
      if ((draft().headers ?? "").trim()) {
        try {
          const parsed = JSON.parse(draft().headers ?? "{}") as unknown;
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
            throw new Error();
          for (const item of Object.values(parsed as Record<string, unknown>)) {
            if (typeof item !== "string") throw new Error();
          }
        } catch {
          next.headers = "Headers must be a JSON object with string values.";
        }
      }
      if (
        (draft().oauthEnabled ?? "no") !== "yes" &&
        (draft().oauthEnabled ?? "no") !== "no"
      ) {
        next.oauthEnabled = 'Enable OAuth must be "yes" or "no".';
      }
      if ((draft().oauthEnabled ?? "no") === "yes") {
        if ((draft().scopes ?? "").trim()) {
          try {
            const parsed = JSON.parse(draft().scopes ?? "[]") as unknown;
            if (
              !Array.isArray(parsed) ||
              parsed.some((item) => typeof item !== "string")
            )
              throw new Error();
          } catch {
            next.scopes = "Scopes must be a JSON array of strings.";
          }
        }
        if ((draft().audiences ?? "").trim()) {
          try {
            const parsed = JSON.parse(draft().audiences ?? "[]") as unknown;
            if (
              !Array.isArray(parsed) ||
              parsed.some((item) => typeof item !== "string")
            )
              throw new Error();
          } catch {
            next.audiences = "Audiences must be a JSON array of strings.";
          }
        }
      }
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  return (
    <Drawer
      title={`${props.server.name ? "Edit" : "Add"} MCP server`}
      onClose={props.onClose}
    >
      <div class="grid gap-3 md:grid-cols-2">
        <Field label="Name" error={errors().name}>
          <input
            class={inputClassFor(errors().name)}
            value={draft().name ?? ""}
            onInput={(event) =>
              setDraft((current) => ({
                ...current,
                name: event.currentTarget.value,
              }))
            }
          />
        </Field>
        <Field label="Transport type">
          <select
            class={inputClass}
            value={transportType()}
            onChange={(event) =>
              setTransportType(
                event.currentTarget
                  .value as McpServerEntryState["transportType"],
              )
            }
          >
            <option value="stdio">{transportTypeLabel("stdio")}</option>
            <option value="streamable-http">
              {transportTypeLabel("streamable-http")}
            </option>
            <option value="sse">{transportTypeLabel("sse")}</option>
          </select>
        </Field>
        <Show
          when={transportType() === "stdio"}
          fallback={
            <RemoteFields
              draft={draft()}
              setDraft={setDraft}
              errors={errors()}
            />
          }
        >
          <>
            <Field
              label="Command"
              error={errors().command}
              note="Executable to run, e.g. npx, node, uvx, or a local binary path."
            >
              <input
                class={inputClassFor(errors().command)}
                value={draft().command ?? ""}
                onInput={(event) =>
                  setDraft((current) => ({
                    ...current,
                    command: event.currentTarget.value,
                  }))
                }
              />
            </Field>
            <Field
              label="Arguments"
              error={errors().args}
              note='JSON array of strings, e.g. ["-y", "@modelcontextprotocol/server-filesystem", "/path"].'
            >
              <input
                class={inputClassFor(errors().args)}
                value={draft().args ?? "[]"}
                onInput={(event) =>
                  setDraft((current) => ({
                    ...current,
                    args: event.currentTarget.value,
                  }))
                }
              />
            </Field>
            <Field
              label="Environment variables"
              error={errors().env}
              note='JSON object with string values, e.g. {"API_KEY":"${secret:demo:token}","DEBUG":"1"}.'
            >
              <input
                class={inputClassFor(errors().env)}
                value={draft().env ?? ""}
                onInput={(event) =>
                  setDraft((current) => ({
                    ...current,
                    env: event.currentTarget.value,
                  }))
                }
              />
            </Field>
            <Field
              label="Working directory"
              error={errors().cwd}
              note="Optional path relative to Hooman’s working directory. Start with ./"
            >
              <input
                class={inputClassFor(errors().cwd)}
                placeholder="./path"
                aria-invalid={!!errors().cwd}
                value={draft().cwd ?? ""}
                onInput={(event) =>
                  setDraft((current) => ({
                    ...current,
                    cwd: event.currentTarget.value,
                  }))
                }
              />
            </Field>
          </>
        </Show>
      </div>
      <DrawerActions
        onCancel={props.onClose}
        onSave={() => validate() && props.onSave(draft(), transportType())}
      />
    </Drawer>
  );
}

function RemoteFields(props: {
  draft: Record<string, string>;
  setDraft: (
    updater: (current: Record<string, string>) => Record<string, string>,
  ) => void;
  errors: Record<string, string>;
}) {
  return (
    <div class="col-span-full space-y-4">
      <Subsection
        title="Endpoint settings"
        description="Connection details for the remote MCP server."
      >
        <div class="grid gap-3 md:grid-cols-2">
          <Field
            label="URL"
            error={props.errors.url}
            note="Full streamable-http or SSE endpoint URL."
          >
            <input
              class={inputClassFor(props.errors.url)}
              value={props.draft.url ?? ""}
              onInput={(event) =>
                props.setDraft((current) => ({
                  ...current,
                  url: event.currentTarget.value,
                }))
              }
            />
          </Field>
          <Field
            label="Headers"
            error={props.errors.headers}
            note='JSON object of request headers, e.g. {"Authorization":"Bearer ${secret:demo:token}"}'
          >
            <input
              class={inputClassFor(props.errors.headers)}
              value={props.draft.headers ?? ""}
              onInput={(event) =>
                props.setDraft((current) => ({
                  ...current,
                  headers: event.currentTarget.value,
                }))
              }
            />
          </Field>
        </div>
      </Subsection>

      <Subsection title="OAuth">
        <ToggleRow
          label="Enable OAuth"
          description="Use OAuth to sign in to this server."
          checked={props.draft.oauthEnabled === "yes"}
          onChange={(enabled) =>
            props.setDraft((current) => ({
              ...current,
              oauthEnabled: enabled ? "yes" : "no",
            }))
          }
        />
        <Show when={props.errors.oauthEnabled}>
          <p role="alert" class="text-[11px] text-error">
            {props.errors.oauthEnabled}
          </p>
        </Show>
        <Show when={props.draft.oauthEnabled === "yes"}>
          <div class="mt-3 space-y-4">
            <Subsection
              title="Client credentials"
              description="Used when the remote server requires explicit OAuth client details."
            >
              <div class="grid gap-3 md:grid-cols-2">
                <Field label="OAuth client ID" note={credentialHint}>
                  <input
                    class={inputClass}
                    value={props.draft.clientId ?? ""}
                    onInput={(event) =>
                      props.setDraft((current) => ({
                        ...current,
                        clientId: event.currentTarget.value,
                      }))
                    }
                  />
                </Field>
                <Field label="OAuth client secret" note={credentialHint}>
                  <input
                    type="password"
                    autocomplete="off"
                    class={inputClass}
                    value={props.draft.clientSecret ?? ""}
                    onInput={(event) =>
                      props.setDraft((current) => ({
                        ...current,
                        clientSecret: event.currentTarget.value,
                      }))
                    }
                  />
                </Field>
              </div>
            </Subsection>

            <Subsection
              title="Access configuration"
              description="Optional scopes and audiences as JSON string arrays."
            >
              <div class="grid gap-3 md:grid-cols-2">
                <Field
                  label="Scopes"
                  error={props.errors.scopes}
                  note='Example: ["read", "write"]'
                >
                  <input
                    class={inputClassFor(props.errors.scopes)}
                    value={props.draft.scopes ?? "[]"}
                    onInput={(event) =>
                      props.setDraft((current) => ({
                        ...current,
                        scopes: event.currentTarget.value,
                      }))
                    }
                  />
                </Field>
                <Field
                  label="Audiences"
                  error={props.errors.audiences}
                  note='Example: ["https://api.example.com"]'
                >
                  <input
                    class={inputClassFor(props.errors.audiences)}
                    value={props.draft.audiences ?? "[]"}
                    onInput={(event) =>
                      props.setDraft((current) => ({
                        ...current,
                        audiences: event.currentTarget.value,
                      }))
                    }
                  />
                </Field>
              </div>
            </Subsection>
          </div>
        </Show>
      </Subsection>
    </div>
  );
}

function SkillSearchCard(props: {
  result: SkillSearchResultInfo;
  local?: SkillInstalledEntryInfo;
  busy: boolean;
}) {
  return (
    <div class="rounded-md border border-border bg-panel/40 p-3">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0 flex-1 basis-40">
          <div class="truncate text-sm font-medium">{props.result.name}</div>
          <div class="truncate text-xs text-muted">
            {props.result.source || props.result.slug}
          </div>
          <Show
            when={props.result.description}
            fallback={
              <button
                type="button"
                class="text-xs text-accent hover:underline"
                disabled={props.busy}
                onClick={() =>
                  sendSkillsViewAction({
                    type: "describeSkill",
                    slug: props.result.slug,
                  })
                }
              >
                Show description
              </button>
            }
          >
            <p class="mt-1 break-words text-sm">{props.result.description}</p>
          </Show>
          <div class="mt-1 text-[11px] text-muted">
            {props.result.installs.toLocaleString()} installs
          </div>
        </div>
        <button
          type="button"
          class={`${primaryButtonClass} shrink-0`}
          disabled={props.busy}
          onClick={() =>
            props.local
              ? sendSkillsViewAction({
                  type: "openSkill",
                  path: props.local.path,
                })
              : sendSkillsViewAction({
                  type: "installSearchResult",
                  slug: props.result.slug,
                  name: props.result.name,
                })
          }
        >
          {props.local ? (
            "Open local match"
          ) : (
            <>
              <Plus size={14} /> Install
            </>
          )}
        </button>
      </div>
    </div>
  );
}

function InstalledSkillCard(props: {
  skill: SkillInstalledEntryInfo;
  busy: boolean;
  onRemove: () => void;
}) {
  return (
    <div class="rounded-md border border-border bg-panel/40 p-3">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0 flex-1 basis-40">
          <div class="truncate text-sm font-medium">{props.skill.name}</div>
          <div class="truncate text-xs text-muted">{props.skill.path}</div>
          <Show when={props.skill.description}>
            <div class="mt-1 break-words text-sm text-muted">
              {props.skill.description}
            </div>
          </Show>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            class={ghostButtonClass}
            onClick={() =>
              sendSkillsViewAction({
                type: "openSkill",
                path: props.skill.path,
              })
            }
          >
            Open
          </button>
          <button
            type="button"
            class={`${ghostButtonClass} text-error`}
            disabled={props.busy}
            onClick={props.onRemove}
          >
            <Trash2 size={13} /> Remove
          </button>
        </div>
      </div>
    </div>
  );
}

function RelatedFileCard(props: {
  label: string;
  current: boolean;
  path?: string;
  onOpen: () => void;
}) {
  return (
    <div class="rounded-md border border-border bg-panel/40 p-3">
      <div class="mb-1 flex items-center justify-between gap-2 text-xs font-medium">
        {props.label}
        <Show when={props.current}>
          <span class="text-[11px] text-secondary">Current file</span>
        </Show>
      </div>
      <div class="font-mono text-[11px] leading-4 text-muted [overflow-wrap:anywhere]">
        {props.path ?? "Open a project to edit its MCP servers."}
      </div>
      <Show when={!props.current && props.path}>
        <button
          type="button"
          class={`${ghostButtonClass} mt-3`}
          onClick={props.onOpen}
        >
          <ArrowUpRight size={13} /> Open related file
        </button>
      </Show>
    </div>
  );
}

function inputClassFor(error?: string): string {
  return error ? `${inputClass} border-error focus:border-error` : inputClass;
}

function transportTypeLabel(
  value: McpServerEntryState["transportType"],
): string {
  switch (value) {
    case "stdio":
      return "STDIO";
    case "streamable-http":
      return "Streamable HTTP";
    case "sse":
      return "SSE";
  }
}

function displayMcpAuthStatus(server: McpServerEntryState): string | undefined {
  switch (server.authStatus) {
    case "authenticated":
      return "Signed in";
    case "expired":
      return "Sign-in expired";
    case "unauthenticated":
      return "Sign-in required";
    default:
      return undefined;
  }
}
