import type { VoiceSettings } from "../../../core/voice/types";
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
  modelLabel,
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
  primaryButtonClass,
  ghostButtonClass,
} from "./SettingsControls";

export function VoiceSettingsPanel(props: {
  value: VoiceSettings;
  models: Transcription[];
  providers: ConfigProviderEntryState[];
}) {
  const [draft, setDraft] = createSignal<ResolvedTranscription>();
  const [original, setOriginal] = createSignal<string>();
  const [error, setError] = createSignal("");
  function edit(p: ResolvedTranscription, original?: string) {
    setOriginal(original);
    setDraft(p);
    setError("");
  }
  function save(transcriptions: Transcription[]) {
    sendConfigEditorAction({ type: "saveTranscriptions", transcriptions });
    setDraft(undefined);
    setError("");
  }
  return (
    <Section title="Voice & transcription">
      <div class="flex flex-col gap-3">
        <p class="text-xs text-muted">
          Select a model to edit it or choose a provider to add one. Cloud
          models send speech to the selected service. Save settings and restart
          voice to switch.
        </p>
        <div class="flex flex-wrap gap-2">
          <span class="w-full text-xs font-medium">
            Transcription models · ✓ active
          </span>
          <For
            each={props.models.map((m) =>
              resolveTranscription(m, props.providers),
            )}
          >
            {(p) => (
              <button class={ghostButtonClass} onClick={() => edit(p, p.name)}>
                {defaultTranscription(props.models).name === p.name ? "✓ " : ""}
                {modelLabel(p)}
              </button>
            )}
          </For>
          <Field label="Transcription provider">
            <select
              aria-label="Transcription provider"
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
              <option value="">Choose a provider to add a model…</option>
              <For each={props.providers.filter(supportsTranscription)}>
                {(p) => <option value={"saved:" + p.name}>{p.name}</option>}
              </For>
              <For each={builtins}>
                {(k) => <option value={k}>{presets[k].label}</option>}
              </For>
            </select>
          </Field>
        </div>
        <Show when={draft()}>
          {(d) => (
            <div class="grid gap-2">
              <p class="text-xs text-muted">
                Provider ·{" "}
                {d().provider === d().kind
                  ? presets[d().kind].label
                  : d().provider}
              </p>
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
                    label={
                      (presets[d().kind].fields as Record<string, string>)[key]
                    }
                  >
                    <Show
                      when={optionChoices(d(), key).length > 0}
                      fallback={
                        <input
                          class={inputClass}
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
                <span role="alert">{error()}</span>
              </Show>
              <div class="flex gap-2 flex-wrap">
                <button
                  class={primaryButtonClass}
                  onClick={() => {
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
                >
                  Save and use
                </button>
                <button
                  class={ghostButtonClass}
                  onClick={() => setDraft(undefined)}
                >
                  Cancel
                </button>
                <Show when={original()}>
                  <button
                    class={ghostButtonClass}
                    onClick={() =>
                      save(removeTranscription(props.models, original()!))
                    }
                  >
                    Remove
                  </button>
                </Show>
              </div>
            </div>
          )}
        </Show>
        <ToggleRow
          label="Readback · Read short replies aloud (use headphones)"
          checked={!!props.value.readback}
          onChange={(readback) =>
            sendConfigEditorAction({
              type: "saveVoice",
              voice: { ...props.value, readback },
            })
          }
        />
        <ToggleRow
          label="Foreground · Share the active app and window title with the chat model"
          checked={!!props.value.foreground}
          onChange={(foreground) =>
            sendConfigEditorAction({
              type: "saveVoice",
              voice: { ...props.value, foreground },
            })
          }
        />
        <p class="text-xs text-muted">
          Window titles may contain private information. When enabled, they can
          appear in chat history. No screenshots are captured by this setting.
        </p>
        <ToggleRow
          label="Screenshot · Continuously sample the focused window during voice"
          checked={!!props.value.screenshot}
          onChange={(screenshot) =>
            sendConfigEditorAction({
              type: "saveVoice",
              voice: { ...props.value, screenshot },
            })
          }
        />
        <p class="text-xs text-muted">
          One recent screenshot per spoken request can go to your image-capable
          chat model and enter chat history. Stop voice before opening private
          content.
        </p>
      </div>
    </Section>
  );
}
