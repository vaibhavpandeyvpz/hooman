import {
  voiceSections,
  sharingOptions,
  speechHint,
  connectionHint,
} from "../../../core/voice/presentation";
import {
  playbackMode,
  playbackModes,
  setPlaybackMode,
  type VoiceSettings,
} from "../../../core/voice/types";
import {
  changeModel,
  draftFields,
  modelChoices,
  modelGroups,
  modelNotes,
  modelRows,
  modelSource,
  saveModel,
  toggleDecisions,
  type ModelData,
  type ModelDraft,
  type ModelGroup,
  type ModelUpdate,
} from "../../../core/voice/models";
import {
  ArrowRight,
  Mic,
  Monitor,
  Volume2,
  Workflow,
  Plus,
} from "lucide-solid";
import { createMemo, createSignal, For, Index, Show } from "solid-js";
import { sendConfigEditorAction } from "../store";
import {
  Section,
  AdvancedOptions,
  Field,
  ToggleRow,
  inputClass,
  SummaryCard,
  Drawer,
  DrawerActions,
  primaryButtonClass,
} from "./SettingsControls";

export function VoiceSettingsPanel(props: {
  value: VoiceSettings;
  openSpeech: () => void;
}) {
  return (
    <>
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

          <button
            type="button"
            class="inline-flex items-center gap-1 justify-self-start text-xs text-accent hover:underline"
            onClick={props.openSpeech}
          >
            Manage speech models <ArrowRight size={13} aria-hidden="true" />
          </button>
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
    </>
  );
}
export function VoiceModels(props: {
  group: ModelGroup;
  data: ModelData;
  openProviders: () => void;
}) {
  const rows = createMemo(() => modelRows(props.group, props.data));
  const choices = createMemo(() => modelChoices(props.group, props.data));
  const [draft, setDraft] = createSignal<ModelDraft>();
  const [name, setName] = createSignal("");
  const [original, setOriginal] = createSignal<string>();
  const [remove, setRemove] = createSignal<string>();
  const [query, setQuery] = createSignal("");
  const [error, setError] = createSignal("");
  const [invalid, setInvalid] = createSignal<Record<string, string>>({});
  const fields = createMemo(() => (draft() ? draftFields(draft()!) : []));
  function open(model: ModelDraft, original?: string) {
    setOriginal(original);
    setDraft(model);
    setInvalid({});
    setError("");
  }
  function close() {
    setDraft(undefined);
    setRemove(undefined);
    setError("");
  }
  function apply(build: () => ModelUpdate) {
    try {
      const update = build();
      if ("voice" in update)
        sendConfigEditorAction({ type: "saveVoice", ...update });
      else
        sendConfigEditorAction({
          type: "saveTranscriptions",
          originalName: draft() ? original() : undefined,
          ...update,
        });
      if (draft() && !original()) setName("");
      close();
    } catch (e) {
      setError(message(e));
    }
  }
  function message(e: unknown) {
    if (e instanceof Error && "issues" in e && Array.isArray(e.issues))
      return String(e.issues[0]?.message);
    return (e as Error).message;
  }
  const filtered = () =>
    rows().filter((r) =>
      (r.draft.name + " " + r.subtitle)
        .toLowerCase()
        .includes(query().trim().toLowerCase()),
    );
  const icon = () =>
    props.group === "decisions"
      ? Workflow
      : props.group === "speech"
        ? Volume2
        : Mic;
  const Icon = icon();
  return (
    <Section
      title={modelGroups[props.group]}
      icon={<Icon size={15} class="text-accent" />}
    >
      <Show
        when={props.group === "decisions"}
        fallback={
          <p class="mb-3 text-xs leading-5 text-muted">
            {modelNotes[props.group]}
          </p>
        }
      >
        <div class="mb-3">
          <ToggleRow
            label="Enable voice decisions"
            checked={!!props.data.voice.decision}
            disabled={!rows().length}
            description={modelNotes.decisions}
            onChange={(v) => apply(() => toggleDecisions(props.data, v))}
          />
        </div>
      </Show>
      <Show
        when={choices().length}
        fallback={
          <button
            type="button"
            class={primaryButtonClass}
            onClick={props.openProviders}
          >
            <Plus size={14} /> Add provider
          </button>
        }
      >
        <div class="mb-3 flex flex-wrap items-stretch gap-2">
          <input
            class={inputClass + " min-w-0 flex-1 basis-36"}
            aria-label="New model name"
            placeholder="New model name"
            value={name()}
            onInput={(e) => setName(e.currentTarget.value)}
          />
          <button
            type="button"
            class={primaryButtonClass}
            onClick={() =>
              open({ ...choices()[0]!.draft, name: name().trim() })
            }
          >
            <Plus size={14} /> Add model
          </button>
        </div>
      </Show>
      <Show when={!rows().length}>
        <p class="py-2 text-xs text-muted">
          {choices().length
            ? "Add your first decision model, then enable voice decisions."
            : "Save a TypeSafe, Google or OpenAI provider to add decision models."}
        </p>
      </Show>
      <Show when={rows().length > 5 || query()}>
        <input
          type="search"
          aria-label="Filter models"
          placeholder="Filter models"
          class={inputClass}
          value={query()}
          onInput={(e) => setQuery(e.currentTarget.value)}
        />
        <Show when={!filtered().length}>
          <p class="py-2 text-xs text-muted">No matching models.</p>
        </Show>
      </Show>
      <For each={filtered()}>
        {(row) => (
          <SummaryCard
            title={row.draft.name}
            subtitle={row.subtitle}
            isDefault={row.active}
            onEdit={() => open(row.draft, row.draft.name)}
            onDelete={
              !row.active ||
              (props.group === "decisions" && rows().length === 1)
                ? () => setRemove(row.draft.name)
                : undefined
            }
            extraAction={
              row.active
                ? undefined
                : {
                    label: "Set default",
                    onClick: () =>
                      apply(() =>
                        changeModel(
                          props.data,
                          props.group,
                          row.draft.name,
                          "default",
                        ),
                      ),
                  }
            }
          />
        )}
      </For>
      <p class="mt-3 text-[11px] leading-4 text-muted">
        Save the global configuration and restart voice to apply changes.
      </p>
      <Show when={remove()}>
        {(target) => (
          <Drawer title="Remove model?" onClose={close}>
            <p class="break-words text-xs">
              Remove “{target()}” from {modelGroups[props.group]}?{" "}
              {props.group === "decisions" && rows().length === 1
                ? "This also turns off voice decisions."
                : ""}
            </p>
            <DrawerActions
              saveLabel="Remove model"
              onCancel={close}
              onSave={() =>
                apply(() =>
                  changeModel(props.data, props.group, target(), "remove"),
                )
              }
            />
          </Drawer>
        )}
      </Show>
      <Show when={draft()}>
        {(model) => {
          const advanced = () => fields().filter((f) => f.advanced);
          const renderField = (key: string) => {
            const field = () => fields().find((f) => f.key === key)!;
            function update(value: string) {
              const errors = { ...invalid() };
              try {
                setDraft(field().apply(value));
                delete errors[key];
                if (key === "transport" && value === "realtime")
                  delete errors.speed;
                setError("");
              } catch (e) {
                errors[key] = message(e);
              }
              setInvalid(errors);
            }
            if (key === "streaming")
              return (
                <div class="sm:col-span-2">
                  <ToggleRow
                    label={field().label}
                    description={field().note}
                    checked={field().value === "true"}
                    onChange={(v) => update(String(v))}
                  />
                </div>
              );
            return (
              <Field
                label={field().label}
                note={field().note}
                error={invalid()[key]}
              >
                <Show
                  when={field().choices?.length}
                  fallback={
                    <input
                      class={inputClass}
                      aria-label={field().label}
                      type={field().sensitive ? "password" : "text"}
                      value={field().value}
                      onChange={(e) => update(e.currentTarget.value)}
                    />
                  }
                >
                  <select
                    class={inputClass}
                    aria-label={field().label}
                    value={field().value}
                    onChange={(e) => update(e.currentTarget.value)}
                  >
                    <For each={field().choices}>
                      {([id, label]) => (
                        <option value={id} selected={id === field().value}>
                          {label}
                        </option>
                      )}
                    </For>
                  </select>
                </Show>
              </Field>
            );
          };
          const current = () =>
            choices().findIndex(
              (c) => modelSource(c.draft) === modelSource(model()),
            );
          return (
            <Drawer
              title={
                (original() ? "Edit " : "Add ") +
                (props.group === "decisions" ? "decision" : props.group) +
                " model"
              }
              onClose={close}
            >
              <div class="grid gap-3 sm:grid-cols-2">
                <Field label="Name">
                  <input
                    class={inputClass}
                    aria-label="Name"
                    value={model().name}
                    onInput={(e) =>
                      setDraft({ ...model(), name: e.currentTarget.value })
                    }
                  />
                </Field>
                <Field label="Provider">
                  <select
                    class={inputClass}
                    aria-label="Provider"
                    value={String(current())}
                    onChange={(e) => {
                      const choice = choices()[Number(e.currentTarget.value)];
                      if (choice)
                        open(
                          { ...choice.draft, name: model().name },
                          original(),
                        );
                    }}
                  >
                    <Show when={current() === -1}>
                      <option value="-1" selected disabled>
                        Direct connection
                      </option>
                    </Show>
                    <For each={choices()}>
                      {(choice, index) => (
                        <option
                          value={index()}
                          selected={index() === current()}
                        >
                          {choice.label}
                        </option>
                      )}
                    </For>
                  </select>
                </Field>
                <p class="text-[11px] leading-4 text-muted sm:col-span-2">
                  {(() => {
                    const m = model();
                    return m.group === "speech"
                      ? speechHint(m.settings)
                      : connectionHint;
                  })()}
                </p>
                <For
                  each={fields()
                    .filter((f) => !f.advanced)
                    .map((f) => f.key)}
                >
                  {renderField}
                </For>
              </div>
              <Show when={advanced().length}>
                <AdvancedOptions
                  hint={advanced()
                    .map((f) => f.label.replace(/ \(.*\)$/, ""))
                    .join(" · ")}
                  hasError={advanced().some((f) => !!invalid()[f.key])}
                >
                  <For each={advanced().map((f) => f.key)}>{renderField}</For>
                </AdvancedOptions>
              </Show>
              <Show when={error()}>
                <p class="mt-3 text-xs text-warning" role="alert">
                  {error()}
                </p>
              </Show>
              <DrawerActions
                onCancel={close}
                saveLabel={original() ? "Save changes" : "Add model"}
                onSave={() => {
                  if (!fields().some((f) => invalid()[f.key]))
                    apply(() => saveModel(props.data, model(), original()));
                }}
              />
            </Drawer>
          );
        }}
      </Show>
      <Show when={error() && !draft()}>
        <p class="text-xs text-warning" role="alert">
          {error()}
        </p>
      </Show>
    </Section>
  );
}
