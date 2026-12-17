import {
  ttsChoices,
  ttsFields,
  matchesTts,
  editTts,
  TtsSchema,
  type Tts,
} from "../../../core/tts/settings";
import {
  supportsDecisions,
  decisionModel,
} from "../../../core/decisions/settings";
import { Mic, AudioLines } from "lucide-solid";
import {
  playbackModes,
  playbackMode,
  setPlaybackMode,
  type VoiceSettings,
} from "../../../core/voice/types";
import {
  forProvider,
  modelFields,
  supportsTranscription,
  saveTranscription,
  removeTranscription,
  resolveTranscription,
  type Transcription,
  defaultTranscription,
} from "../../../core/transcription/config";
import {
  newTranscription,
  selectOption,
  optionChoices,
  builtins,
  presets,
  type ResolvedTranscription,
  type Kind,
} from "../../../core/transcription/settings";
import { createSignal, For, Show } from "solid-js";
import type { ConfigProviderEntryState } from "../../src/shared/settings";
import { sendConfigEditorAction } from "../store";
import {
  Section,
  Field,
  ToggleRow,
  inputClass,
  SummaryCard,
  Drawer,
  DrawerActions,
} from "./SettingsControls";

export function VoiceSettingsPanel(props: {
  value: VoiceSettings;
  models: Transcription[];
  providers: ConfigProviderEntryState[];
}) {
  const tts = () => props.value.tts ?? TtsSchema.parse({});
  const choices = () => ttsChoices(props.providers);
  const [ttsError, setTtsError] = createSignal("");
  function saveTts(next: Tts) {
    setTtsError("");
    sendConfigEditorAction({
      type: "saveVoice",
      voice: { ...props.value, tts: next },
    });
  }
  const [removing, setRemoving] = createSignal(false);
  const [draft, setDraft] = createSignal<ResolvedTranscription>();
  const [original, setOriginal] = createSignal<string>();
  const [error, setError] = createSignal("");
  function edit(p: ResolvedTranscription, original?: string) {
    setRemoving(false);
    setOriginal(original);
    setDraft(p);
    setError("");
  }
  function save(transcriptions: Transcription[]) {
    sendConfigEditorAction({ type: "saveTranscriptions", transcriptions });
    setDraft(undefined);
    setError("");
  }

  function close() {
    setDraft(undefined);
  }
  return (
    <>
      <Section
        title="Transcription models"
        icon={<AudioLines size={15} class="text-accent" />}
      >
        <div class="grid gap-2">
          <Field label="Add a model">
            <select
              aria-label="Add a model"
              class={inputClass}
              onChange={(e) => {
                const el = e.currentTarget;
                if (el.value.startsWith("saved:")) {
                  const saved = props.providers.find(
                    (p) => p.name === el.value.slice(6),
                  );
                  if (saved) edit(forProvider(saved));
                } else if (el.value) edit(newTranscription(el.value as Kind));
                el.value = "";
              }}
            >
              <option value="">Choose a transcription provider…</option>
              <For each={props.providers.filter(supportsTranscription)}>
                {(p) => <option value={"saved:" + p.name}>{p.name}</option>}
              </For>
              <For each={builtins}>
                {(k) => <option value={k}>{presets[k].label}</option>}
              </For>
            </select>
          </Field>

          <p class="text-[11px] leading-4 text-muted">
            Cloud providers receive your speech. Save the configuration and
            restart voice to apply changes.
          </p>
        </div>
        <div class="mt-2">
          <For
            each={props.models.map((m) =>
              resolveTranscription(m, props.providers),
            )}
          >
            {(model) => {
              const active = () =>
                defaultTranscription(props.models).name === model.name;
              return (
                <SummaryCard
                  title={model.name}
                  subtitle={[
                    model.provider === model.kind
                      ? presets[model.kind].label
                      : model.provider,
                    model.kind === "local"
                      ? optionChoices(model, "model").find(
                          ([id]) => id === model.options.model,
                        )?.[1]
                      : model.options.model,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  accent={active() ? "Default" : undefined}
                  onEdit={() => edit(model, model.name)}
                  extraAction={
                    active()
                      ? undefined
                      : {
                          label: "Set default",
                          onClick: () =>
                            save(
                              props.models.map((entry) => ({
                                ...entry,
                                default: entry.name === model.name,
                              })),
                            ),
                        }
                  }
                />
              );
            }}
          </For>
        </div>
      </Section>
      <Section
        title="Voice decisions"
        icon={<AudioLines size={15} class="text-accent" />}
      >
        <div class="grid gap-2">
          <Field label="Decision provider">
            <select
              aria-label="Decision provider"
              class={inputClass}
              value={props.value.decision?.provider ?? ""}
              onChange={(e) => {
                const provider = props.providers.find(
                  (p) => p.name === e.currentTarget.value,
                );
                sendConfigEditorAction({
                  type: "saveVoice",
                  voice: {
                    ...props.value,
                    decision: provider
                      ? {
                          provider: provider.name,
                          model: decisionModel(provider),
                        }
                      : undefined,
                  },
                });
              }}
            >
              <option value="">Off · send requests to chat</option>
              <For each={props.providers.filter(supportsDecisions)}>
                {(p) => <option value={p.name}>{p.name}</option>}
              </For>
            </select>
          </Field>
          <Show when={props.value.decision}>
            {(decision) => (
              <Field label="Decision model or LiteLLM alias">
                <input
                  class={inputClass}
                  aria-label="Decision model or LiteLLM alias"
                  value={decision().model}
                  onChange={(e) => {
                    const model = e.currentTarget.value.trim();
                    if (!model) {
                      e.currentTarget.value = decision().model;
                      return;
                    }
                    sendConfigEditorAction({
                      type: "saveVoice",
                      voice: {
                        ...props.value,
                        decision: { ...decision(), model },
                      },
                    });
                  }}
                />
              </Field>
            )}
          </Show>
          <p class="text-[11px] leading-4 text-muted">
            Send confirmed transcripts to a saved Google or OpenAI provider for
            quick actions. For LiteLLM, choose its OpenAI connection and enter
            the deployment alias. Restart voice after saving.
          </p>
        </div>
      </Section>

      <Section
        title="Text to speech"
        icon={<AudioLines size={15} class="text-accent" />}
      >
        <div class="grid gap-2">
          <Field label="Speech provider">
            <select
              class={inputClass}
              aria-label="Speech provider"
              value={String(choices().findIndex((c) => matchesTts(tts(), c)))}
              onChange={(e) => {
                const choice = choices()[Number(e.currentTarget.value)];
                if (choice)
                  saveTts({
                    provider: choice.provider,
                    connection: choice.connection,
                    streaming: tts().streaming,
                  });
              }}
            >
              <For each={choices()}>
                {(choice, i) => <option value={i()}>{choice.label}</option>}
              </For>
            </select>
          </Field>
          <p class="text-[11px] leading-4 text-muted">
            Cloud providers receive the text read aloud. Changing provider
            resets model and voice options. Restart voice to apply.
          </p>
          <ToggleRow
            label="Stream speech audio"
            checked={tts().streaming}
            description="Play cloud audio as it arrives when supported. Native speech plays directly."
            onChange={(streaming) => saveTts({ ...tts(), streaming })}
          />
          <For each={ttsFields(tts())}>
            {(field) => (
              <Field label={field.label}>
                <input
                  aria-label={field.label}
                  class={inputClass}
                  value={field.value}
                  placeholder="Default"
                  type={field.numeric ? "number" : "text"}
                  step={field.numeric ? "any" : undefined}
                  onChange={(e) => {
                    try {
                      saveTts(editTts(tts(), field, e.currentTarget.value));
                    } catch {
                      setTtsError(
                        "Check " +
                          field.label +
                          ". Clear to restore the default.",
                      );
                      e.currentTarget.value = field.value;
                    }
                  }}
                />
              </Field>
            )}
          </For>
          <Show when={ttsError()}>
            <p class="text-warning">{ttsError()}</p>
          </Show>
        </div>
      </Section>
      <Section title="Voice" icon={<Mic size={15} class="text-accent" />}>
        <Field label="Spoken replies">
          <select
            class={inputClass}
            aria-label="Spoken replies"
            value={playbackMode(props.value)}
            onChange={(e) => {
              const mode = playbackModes.find(
                ([id]) => id === e.currentTarget.value,
              );
              if (mode)
                sendConfigEditorAction({
                  type: "saveVoice",
                  voice: setPlaybackMode(props.value, mode[0]),
                });
            }}
          >
            <For each={playbackModes}>
              {([id, label]) => <option value={id}>{label}</option>}
            </For>
          </select>
        </Field>
        <p class="mt-1 text-[11px] leading-4 text-muted">
          Use the selected speech provider for short replies and optional
          updates during tasks. Speak to interrupt. Restart voice after saving.
        </p>
        <div class="divide-y divide-border">
          <For
            each={
              [
                {
                  key: "foreground",
                  label: "Share foreground window details",
                  description:
                    "Send the active app and window title to the chat model. Titles can appear in chat history.",
                },
                {
                  key: "controls",
                  label: "Share control labels for named clicks",
                  description:
                    "Send up to 32 button, tab, link or menu labels to the decision provider. Labels may contain private text. Requires foreground sharing.",
                },
                {
                  key: "screenshot",
                  label: "Share screenshots",
                  description:
                    "Continuously sample the focused window while listening. Each spoken request can send one screenshot to an image-capable model and save it in chat history.",
                },
              ] as const
            }
          >
            {({ key, label, description }) => (
              <ToggleRow
                label={label}
                description={description}
                checked={!!props.value[key]}
                onChange={(value) =>
                  sendConfigEditorAction({
                    type: "saveVoice",
                    voice: { ...props.value, [key]: value },
                  })
                }
              />
            )}
          </For>
        </div>
        <Show when={props.value.foreground || props.value.screenshot}>
          <p class="mt-2 rounded-md border border-warning/30 bg-warning-bg px-2 py-1.5 text-[11px] text-warning">
            Stop voice before opening private content.
          </p>
        </Show>
      </Section>
      <Show when={draft()}>
        {(d) => (
          <Drawer
            title={
              original()
                ? "Edit transcription model"
                : "Add transcription model"
            }
            onClose={close}
          >
            <p class="mb-3 text-xs text-muted">
              Provider ·{" "}
              {d().provider === d().kind
                ? presets[d().kind].label
                : d().provider}
            </p>
            <div class="grid gap-3">
              <Field label="Transcription model name">
                <input
                  class={inputClass}
                  value={d().name}
                  onInput={(e) =>
                    setDraft({ ...d(), name: e.currentTarget.value })
                  }
                />
              </Field>
              <For each={modelFields(d()).map(([key]) => key)}>
                {(key) => (
                  <Field
                    note={
                      key === "apiKey"
                        ? "Use ${secret:service:name} or a literal API key."
                        : undefined
                    }
                    label={
                      (presets[d().kind].fields as Record<string, string>)[key]
                    }
                  >
                    <Show
                      when={optionChoices(d(), key).length > 0}
                      fallback={
                        <input
                          class={inputClass}
                          type={key === "apiKey" ? "password" : "text"}
                          value={d().options[key] ?? ""}
                          onInput={(e) =>
                            setDraft(
                              selectOption(
                                d(),
                                key,
                                e.currentTarget.value.trim(),
                              ),
                            )
                          }
                        />
                      }
                    >
                      <select
                        class={inputClass}
                        value={d().options[key]}
                        onChange={(e) =>
                          setDraft(
                            selectOption(d(), key, e.currentTarget.value),
                          )
                        }
                      >
                        <For each={optionChoices(d(), key)}>
                          {([value, title]) => (
                            <option
                              value={value}
                              selected={value === d().options[key]}
                            >
                              {title}
                            </option>
                          )}
                        </For>
                      </select>
                    </Show>
                  </Field>
                )}
              </For>

              <Show when={error()}>
                <span role="alert" class="text-xs text-error">
                  {error()}
                </span>
              </Show>
              <Show when={original()}>
                <Show
                  when={removing()}
                  fallback={
                    <button
                      type="button"
                      class="btn btn-ghost justify-self-start text-error"
                      onClick={() => setRemoving(true)}
                    >
                      Remove model…
                    </button>
                  }
                >
                  <div class="flex flex-wrap items-center gap-2 text-xs">
                    <span class="w-full [overflow-wrap:anywhere]">
                      Remove “{original()}”?{" "}
                      {props.models.length === 1
                        ? "The default local model will be restored."
                        : ""}
                    </span>
                    <button
                      type="button"
                      class="btn btn-secondary"
                      onClick={() => setRemoving(false)}
                    >
                      Keep model
                    </button>
                    <button
                      type="button"
                      class="btn btn-ghost text-error"
                      onClick={() =>
                        save(removeTranscription(props.models, original()!))
                      }
                    >
                      Remove
                    </button>
                  </div>
                </Show>
              </Show>
            </div>
            <DrawerActions
              onCancel={close}
              saveLabel="Save and use"
              onSave={() => {
                try {
                  save(
                    saveTranscription(
                      props.models,
                      { ...d(), name: d().name.trim() },
                      original(),
                    ),
                  );
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            />
          </Drawer>
        )}
      </Show>
    </>
  );
}
