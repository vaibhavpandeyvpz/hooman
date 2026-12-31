import SideChat from "./components/SideChat";
import VaultView from "./components/VaultView";
import { createEffect, createSignal, Match, Show, Switch } from "solid-js";
import { Search, Sparkles } from "lucide-solid";
import PromptOutline from "./components/PromptOutline";
import TabStrip from "./components/TabStrip";
import SubagentTranscript from "./components/SubagentTranscript";
import Transcript from "./components/Transcript";
import PlanPanel from "./components/PlanPanel";
import EditsPanel from "./components/EditsPanel";
import QueuePanel from "./components/QueuePanel";
import SessionsPanel from "./components/SessionsPanel";
import LoadingOverlay from "./components/LoadingOverlay";
import DownloadStrip from "./components/DownloadStrip";
import StatusStrip from "./components/StatusStrip";
import UsageFooter from "./components/UsageFooter";
import SubagentsBar from "./components/Subagents";
import BackgroundJobsBar from "./components/BackgroundJobsBar";
import Composer, { type HostCommand } from "./components/Composer";
import PlanEditorView from "./components/PlanEditorView";
import SettingsEditorView from "./components/SettingsEditorView";
import OnboardingView from "./components/OnboardingView";
import SessionLoadError from "./components/SessionLoadError";
import { activeTab, selectedSubagent, sessionState, state } from "./store";

export default function App(props: { commands?: readonly HostCommand[] }) {
  const [searching, setSearching] = createSignal(false);
  let searchButton: HTMLButtonElement | undefined;
  createEffect(() => {
    void state.activeSessionId;
    void state.route;
    void sessionState().viewingSubagent;
    void sessionState().side.open;
    setSearching(false);
  });
  return (
    <Switch>
      <Match when={state.route === "/"}>
        <OnboardingView />
      </Match>
      <Match when={state.route === "/chat"}>
        <div class="extension-chat relative flex h-full min-h-0 flex-col">
          <div class="extension-tabs flex items-center">
            <TabStrip />
            <Show
              when={
                !selectedSubagent() &&
                !sessionState().side.open &&
                sessionState().items.length > 0 &&
                !activeTab()?.loadError
              }
            >
              <PromptOutline />
              <button
                ref={searchButton}
                title="Find in chat"
                aria-expanded={searching()}
                class="chat-action"
                onClick={() => setSearching(!searching())}
              >
                <Search size={15} />
              </button>
            </Show>
          </div>
          <Show
            when={activeTab()?.loadError}
            fallback={
              <div class="relative flex min-h-0 flex-1 flex-col">
                <div
                  class="contents"
                  classList={{
                    invisible: !!selectedSubagent() || sessionState().side.open,
                  }}
                  inert={!!selectedSubagent() || sessionState().side.open}
                >
                  <div class="relative flex flex-col flex-1 min-h-0">
                    <Transcript
                      searching={searching()}
                      closeSearch={() => {
                        setSearching(false);
                        searchButton?.focus();
                      }}
                    />
                  </div>
                  <div class="scroll-thin max-h-[38vh] shrink-0 overflow-y-auto">
                    <PlanPanel />
                    <EditsPanel />
                    <QueuePanel />
                    <DownloadStrip />
                    <StatusStrip />
                    <UsageFooter />
                    <BackgroundJobsBar />
                    <SubagentsBar />
                  </div>
                  <Composer commands={props.commands} />
                  <LoadingOverlay />
                </div>
                <Show when={sessionState().side.open && !selectedSubagent()}>
                  <SideChat />
                </Show>
                <Show when={selectedSubagent()?.id} keyed>
                  {(_id) => <SubagentTranscript run={selectedSubagent()!} />}
                </Show>
              </div>
            }
          >
            {(error) => <SessionLoadError message={error()} />}
          </Show>
          <SessionsPanel />
        </div>
      </Match>
      <Match when={state.route.startsWith("/plans/")}>
        <PlanEditorView />
      </Match>
      <Match when={state.route.startsWith("/config/")}>
        <SettingsEditorView mode="config" />
      </Match>
      <Match when={state.route.startsWith("/mcp/")}>
        <SettingsEditorView mode="mcp" />
      </Match>
      <Match when={state.route === "/vault"}>
        <VaultView />
      </Match>
      <Match when={state.route === "/skills"}>
        <SettingsEditorView mode="skills" />
      </Match>
      <Match when={true}>
        <div class="flex h-full items-center justify-center bg-[var(--vscode-editor-background)] p-6">
          <div class="flex max-w-sm flex-col items-center rounded-lg border border-border bg-panel px-6 py-5 text-center shadow-sm">
            <div class="mb-3 flex h-10 w-10 items-center justify-center rounded-md border border-border bg-[var(--vscode-sideBar-background)] text-accent">
              <Sparkles size={18} />
            </div>
            <div class="text-sm font-medium text-foreground">Hooman</div>
            <p class="mt-1 text-xs leading-5 text-muted">
              Open a chat session, a plan file, or a Hooman config file to get
              started.
            </p>
          </div>
        </div>
      </Match>
    </Switch>
  );
}
