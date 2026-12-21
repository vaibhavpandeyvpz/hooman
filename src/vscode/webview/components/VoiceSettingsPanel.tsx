import {
  modelHint,
  modelName,
  starterInput,
} from "../../../core/audio-cpp/settings";
import {
  supportsStreaming,
  supportsTransport,
  speechTransports,
  speechTransport,
  changeSpeechProvider,
  setSpeechTransport,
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
import {
  voiceSections,
  sharingOptions,
  decisionHint,
  speechHint,
  speechFieldHint,
  streamingHint,
  transcriptionTransportHint,
  connectionHint,
  transcriptionLabel,
} from "../../../core/voice/presentation";
import { Mic, Monitor, Volume2, Workflow } from "lucide-solid";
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
import { createMemo, createSignal, For, Index, Show } from "solid-js";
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
  const fields = createMemo(() => ttsFields(tts()));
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
      <p class="text-xs leading-5 text-muted">
        Save the global configuration and restart voice after changes. Use{" "}
        <code>/voice test</code> to check transcription only.
      </p>
      <Section
        title={voiceSections.transcription}
        icon={<Mic size={15} class="text-accent" />}
      >
        <div class="grid gap-2">
          <Field
            label="Add a model"
            note="audio.cpp downloads missing models on first use and runs locally. Saved Google, Bedrock and OpenAI connections reuse their credentials. Direct OpenAI and Deepgram models need an API key or secret reference."
          >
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
                {(p) => (
                  <option value={"saved:" + p.name}>
                    {presets[forProvider(p).kind].label} · {p.name} · Saved
                  </option>
                )}
              </For>
              <For each={builtins}>
                {(k) => <option value={k}>{presets[k].label}</option>}
              </For>
            </select>
          </Field>

          <p class="text-[11px] leading-4 text-muted">
            Cloud services receive microphone audio. New models become the
            default. Editing a saved model keeps the current default.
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
                    transcriptionLabel(model),
                    model.kind === "audio-cpp"
                      ? modelName(model.options.model ?? "")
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
        title={voiceSections.decisions}
        icon={<Workflow size={15} class="text-accent" />}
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
                {(p) => (
                  <option
                    value={p.name}
                    selected={p.name === props.value.decision?.provider}
                  >
                    {p.name}
                  </option>
                )}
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
            {decisionHint} {connectionHint}
          </p>
        </div>
      </Section>

      <Section
        title={voiceSections.playback}
        icon={<Volume2 size={15} class="text-accent" />}
      >
        <div class="grid gap-2">
          <Field label="When to speak">
            <select
              class={inputClass}
              aria-label="When to speak"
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
                {([id, label]) => (
                  <option
                    value={id}
                    selected={id === playbackMode(props.value)}
                  >
                    {label}
                  </option>
                )}
              </For>
            </select>
          </Field>
          <p class="mt-1 text-[11px] leading-4 text-muted">
            Speak to interrupt playback. Progress mode also reads brief updates
            during tasks.
          </p>
          <Show
            when={playbackMode(props.value) !== "off"}
            fallback={
              <p class="text-xs text-muted">
                Your text to speech settings are retained while spoken replies
                are off.
              </p>
            }
          >
            <Field label="Speech provider" note={speechHint(tts())}>
              <select
                class={inputClass}
                aria-label="Speech provider"
                value={String(choices().findIndex((c) => matchesTts(tts(), c)))}
                onChange={(e) => {
                  const choice = choices()[Number(e.currentTarget.value)];
                  if (choice) saveTts(changeSpeechProvider(tts(), choice));
                }}
              >
                <For each={choices()}>
                  {(choice, i) => (
                    <option value={i()} selected={matchesTts(tts(), choice)}>
                      {choice.label}
                    </option>
                  )}
                </For>
              </select>
            </Field>
            <p class="text-[11px] leading-4 text-muted">
              Cloud providers receive the text read aloud. Changing provider
              resets the model, voice and transport. Google Cloud requires
              Google ADC. {connectionHint}
            </p>
            <Show when={supportsTransport(tts())}>
              <Field
                label="Speech transport"
                note={speechTransport(tts()).detail}
              >
                <select
                  class={inputClass}
                  aria-label="Speech transport"
                  value={speechTransport(tts()).value}
                  onChange={(event) => {
                    const choice = speechTransports.find(
                      (t) => t.value === event.currentTarget.value,
                    );
                    if (choice)
                      saveTts(setSpeechTransport(tts(), choice.value));
                  }}
                >
                  <For each={speechTransports}>
                    {(choice) => (
                      <option
                        value={choice.value}
                        selected={choice.value === speechTransport(tts()).value}
                      >
                        {choice.label}
                      </option>
                    )}
                  </For>
                </select>
              </Field>
            </Show>
            <Show when={supportsStreaming(tts())}>
              <ToggleRow
                label="Stream speech audio"
                checked={tts().streaming}
                description={streamingHint}
                onChange={(streaming) => saveTts({ ...tts(), streaming })}
              />
            </Show>
            <For each={fields().map((f) => f.key)}>
              {(key) => (
                <Show when={fields().find((f) => f.key === key)}>
                  {(field) => (
                    <Field
                      label={field().label}
                      note={speechFieldHint(tts(), key)}
                    >
                      <Show
                        when={field().choices}
                        fallback={
                          <input
                            aria-label={field().label}
                            class={inputClass}
                            value={field().value}
                            placeholder="Default"
                            type={field().numeric ? "number" : "text"}
                            min={field().min}
                            max={field().max}
                            step={field().numeric ? "any" : undefined}
                            onChange={(e) => {
                              try {
                                if (e.currentTarget.validity.badInput)
                                  throw Error("Invalid number");
                                const next = editTts(
                                  tts(),
                                  field(),
                                  e.currentTarget.value,
                                );
                                e.currentTarget.value =
                                  ttsFields(next).find(
                                    (f) => f.key === field().key,
                                  )?.value ?? "";
                                saveTts(next);
                              } catch {
                                setTtsError(
                                  "Check " +
                                    field().label +
                                    ". Clear to restore the default.",
                                );
                                e.currentTarget.value = field().value;
                              }
                            }}
                          />
                        }
                      >
                        {(choices) => (
                          <select
                            class={inputClass}
                            aria-label={field().label}
                            value={field().value}
                            onChange={(e) =>
                              saveTts(
                                editTts(tts(), field(), e.currentTarget.value),
                              )
                            }
                          >
                            <For each={choices()}>
                              {([id, label]) => (
                                <option
                                  value={id}
                                  selected={field().value === id}
                                >
                                  {label}
                                </option>
                              )}
                            </For>
                          </select>
                        )}
                      </Show>
                    </Field>
                  )}
                </Show>
              )}
            </For>
            <Show when={ttsError()}>
              <p role="alert" class="text-xs text-error">
                {ttsError()}
              </p>
            </Show>
          </Show>
        </div>
      </Section>
      <Section
        title={voiceSections.context}
        icon={<Monitor size={15} class="text-accent" />}
      >
        <div class="divide-y divide-border">
          <Index each={sharingOptions(props.value)}>
            {(option) => (
              <ToggleRow
                label={option().label}
                description={option().description}
                checked={option().active}
                disabled={option().disabled}
                onChange={(value) =>
                  sendConfigEditorAction({
                    type: "saveVoice",
                    voice: { ...props.value, [option().key]: value },
                  })
                }
              />
            )}
          </Index>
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
              Provider · {transcriptionLabel(d())}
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
                      d().kind === "audio-cpp" && key === "model"
                        ? modelHint
                        : key === "apiKey"
                          ? "Use ${secret:service:name} or a literal API key."
                          : key === "transport"
                            ? transcriptionTransportHint(d().options.transport)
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
                          aria-label={
                            (
                              presets[d().kind].fields as Record<string, string>
                            )[key]
                          }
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
                        aria-label={
                          (presets[d().kind].fields as Record<string, string>)[
                            key
                          ]
                        }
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
                        ? starterInput.displayName + " will be restored."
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
              saveLabel={original() ? "Save changes" : "Save and use"}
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
