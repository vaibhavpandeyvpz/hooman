import { For, Show } from "solid-js";
import { Dynamic } from "solid-js/web";
import {
  BookOpen,
  Bug,
  FileDiff,
  FileText,
  FolderOpen,
  ListChecks,
  TestTubeDiagonal,
} from "lucide-solid";
import { activeTab, prefillComposer, sessionState } from "../store";
import HoomanLogo from "./HoomanLogo";

const starters = [
  [
    BookOpen,
    "Explore project",
    "Get a guided tour",
    "Walk me through the structure of this project and explain where to start.",
  ],
  [
    FileDiff,
    "Review changes",
    "Check the working tree",
    "Review my uncommitted changes for bugs and missing tests. Summarize the findings.",
  ],
  [
    ListChecks,
    "Plan a feature",
    "Outline the next steps",
    "Help me plan the implementation of ",
  ],
  [
    Bug,
    "Fix a bug",
    "Trace an issue",
    "Help me investigate and fix this issue: ",
  ],
  [
    TestTubeDiagonal,
    "Write tests",
    "Cover a file or feature",
    "Write tests for ",
  ],
  [FileText, "Create AGENTS.md", "Set project instructions", "/init"],
] as const;

export function Welcome() {
  const cwd = () => activeTab()?.cwd;
  return (
    <div class="welcome">
      <HoomanLogo class="mark" />
      <h1>What are we working on?</h1>
      <Show when={cwd()}>
        <div class="welcome-folder" title={cwd()}>
          <FolderOpen size={14} class="shrink-0" />
          <span class="truncate">
            {cwd()?.split(/[\\/]/).filter(Boolean).at(-1) ?? cwd()}
          </span>
        </div>
      </Show>
    </div>
  );
}

export function Starters() {
  return (
    <div class="starters" role="group" aria-label="Prompt suggestions">
      <For each={starters}>
        {([icon, label, hint, prompt]) => (
          <button title={prompt} onClick={() => prefillComposer(prompt)}>
            <Dynamic component={icon} size={16} />
            <span>
              {label}
              <small>{hint}</small>
            </span>
          </button>
        )}
      </For>
    </div>
  );
}

export default function EmptyState() {
  return (
    <div class="extension-welcome">
      <Welcome />
      <Show when={!sessionState().composerText}>
        <Starters />
      </Show>
    </div>
  );
}
