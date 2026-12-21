import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import {
  EMPTY_TRANSCRIPT,
  selectPendingEdits,
  type PromptContentBlock,
} from "../shared/session-reducer.js";
import type { HoomanPermissionRequestPayload } from "./global";
import type { SetupStatus } from "../shared/ipc-contract.js";
import { Setup } from "./components/Setup.js";
import { Button } from "./components/Button.js";
import { Transcript } from "./components/Transcript.js";
import { Composer } from "./components/Composer.js";
import { FolderSwitcher } from "./components/FolderSwitcher.js";
import { PermissionModal } from "./components/PermissionModal.js";
import { RightPanel } from "./components/RightPanel.js";
import { Sidebar } from "./components/Sidebar.js";
import { SettingsPanel } from "./components/settings/SettingsPanel.js";
import { Toaster } from "./components/ui/sonner.js";
import { appReducer, INITIAL_APP_STATE } from "./store.js";

export function App() {
  const [setup, setSetup] = useState<SetupStatus | null>(null);
  const configured = setup?.configured;
  const [state, dispatch] = useReducer(appReducer, INITIAL_APP_STATE);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [turns, setTurns] = useState<Record<string, number[]>>({});
  const promptStartedAt = turns[state.activeSessionId ?? ""]?.[0] ?? null;
  const [showSettings, setShowSettings] = useState(false);
  // Bumped on every prompt submit so Transcript force-scrolls to the bottom
  // even if the user had scrolled up (session switches force-scroll off the
  // sessionId change itself, so they don't need a bump here).
  const [scrollToken, setScrollToken] = useState(0);
  const [permissions, setPermissions] = useState<
    HoomanPermissionRequestPayload[]
  >([]);
  const permissionRequest = permissions[0];
  const activatedSessions = useRef(new Set<string>());
  const bootstrapped = useRef(false);

  const checkSetup = useCallback(() => {
    setError(null);
    void window.hooman
      .getSetupStatus()
      .then(setSetup)
      .catch((cause) => setError(String(cause)));
  }, []);
  useEffect(checkSetup, [checkSetup]);

  useEffect(() => {
    return window.hooman.onNotification((payload) => {
      const { sessionId, update } = payload.params;
      dispatch({ type: "session-update", sessionId, update });
    });
  }, []);

  useEffect(() => {
    return window.hooman.onPermissionRequest((payload) =>
      setPermissions((pending) => [...pending, payload]),
    );
  }, []);

  useEffect(
    () =>
      window.hooman.onPermissionCancel((id) =>
        setPermissions((pending) =>
          pending.filter((item) => item.requestId !== id),
        ),
      ),
    [],
  );

  const activeSession =
    state.sessions.find((s) => s.sessionId === state.activeSessionId) ?? null;
  const activeProject = activeSession
    ? state.projects.find((p) => p.projectId === activeSession.projectId)
    : null;
  const transcript = state.activeSessionId
    ? (state.transcripts[state.activeSessionId] ?? EMPTY_TRANSCRIPT)
    : EMPTY_TRANSCRIPT;

  const startNewSession = useCallback(async (projectId: string) => {
    setShowSettings(false);
    setError(null);
    const { sessionId, configOptions } =
      await window.hooman.newSession(projectId);
    activatedSessions.current.add(sessionId);
    dispatch({
      type: "session-added",
      session: {
        sessionId,
        projectId,
        title: "New chat",
        updatedAt: new Date().toISOString(),
      },
    });
    if (configOptions.length > 0) {
      dispatch({
        type: "session-update",
        sessionId,
        update: { sessionUpdate: "config_option_update", configOptions },
      });
    }
  }, []);

  const selectSession = useCallback((projectId: string, sessionId: string) => {
    setShowSettings(false);
    setError(null);
    if (!activatedSessions.current.has(sessionId)) {
      activatedSessions.current.add(sessionId);
      window.hooman
        .openSession(projectId, sessionId)
        .then(({ configOptions }) => {
          if (configOptions.length > 0) {
            dispatch({
              type: "session-update",
              sessionId,
              update: {
                sessionUpdate: "config_option_update",
                configOptions,
              },
            });
          }
        })
        .catch((e) => {
          activatedSessions.current.delete(sessionId);
          setError(e instanceof Error ? e.message : String(e));
        });
    }
    dispatch({ type: "session-selected", sessionId });
  }, []);

  // Closing a tab can activate an older session which has not been loaded yet.
  useEffect(() => {
    if (
      activeSession &&
      !activatedSessions.current.has(activeSession.sessionId)
    )
      selectSession(activeSession.projectId, activeSession.sessionId);
  }, [activeSession, selectSession]);

  const openFolder = useCallback(
    async (cwd: string) => {
      setStarting(true);
      setError(null);
      try {
        const project = await window.hooman.openProject(cwd);
        dispatch({ type: "project-opened", project });
        const { sessions } = await window.hooman.listSessions(
          project.projectId,
        );
        if (sessions.length > 0) {
          dispatch({
            type: "sessions-loaded",
            projectId: project.projectId,
            sessions,
          });
          selectSession(project.projectId, sessions[0]!.sessionId);
        } else {
          await startNewSession(project.projectId);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setStarting(false);
      }
    },
    [startNewSession, selectSession],
  );

  const chooseFolder = useCallback(async () => {
    const cwd = await window.hooman.chooseProject();
    if (!cwd) return;
    await openFolder(cwd);
  }, [openFolder]);

  // Default to the last folder used in a previous run (else the user's home
  // directory) so a chat is ready immediately — no "open a folder first"
  // gate. The ref guard keeps this a single bootstrap even though
  // `StrictMode` double-invokes effects in development.
  useEffect(() => {
    if (configured !== true || bootstrapped.current) return;
    bootstrapped.current = true;
    void window.hooman
      .getDefaultCwd()
      .then(({ cwd }) => openFolder(cwd))
      .catch((err) => setError(String(err)));
  }, [configured, openFolder]);

  const closeSession = useCallback(
    async (sessionId: string) => {
      const session = state.sessions.find((s) => s.sessionId === sessionId);
      if (!session) return;
      const loaded = activatedSessions.current.delete(sessionId);
      dispatch({ type: "session-removed", sessionId });
      if (!loaded) return;
      try {
        await window.hooman.closeSession(session.projectId, sessionId);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    },
    [state.sessions],
  );

  /**
   * Removes a folder from the sidebar for this run: stops its ACP process
   * on the main side and drops its projects/sessions from local state.
   * Non-destructive — session history stays on disk under that folder, so
   * reopening it later lists the same sessions again.
   */
  const closeProject = useCallback(
    async (projectId: string) => {
      for (const session of state.sessions)
        if (session.projectId === projectId)
          activatedSessions.current.delete(session.sessionId);
      dispatch({ type: "project-closed", projectId });
      try {
        await window.hooman.closeProject(projectId);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    },
    [state.sessions],
  );

  const send = useCallback(
    async (prompt: PromptContentBlock[]) => {
      if (!activeSession) return;
      // No optimistic local echo here: the ACP agent itself streams an
      // authoritative `user_message_chunk` for every prompt turn (see
      // `src/acp/prompt-invoke.ts` in the root package), so rendering our
      // own copy first would just create a duplicate bubble once the real
      // one arrives — this is a local child process, not a network call,
      // so the round trip is effectively instant.
      const { sessionId } = activeSession;
      const started = Date.now();
      setError(null);
      setTurns((prev) => ({
        ...prev,
        [sessionId]: [...(prev[sessionId] ?? []), started],
      }));
      setScrollToken((n) => n + 1);
      try {
        await window.hooman.prompt(
          activeSession.projectId,
          activeSession.sessionId,
          prompt,
        );
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setTurns((prev) => ({
          ...prev,
          [sessionId]: (prev[sessionId] ?? []).slice(1),
        }));
      }
    },
    [activeSession],
  );

  const cancel = useCallback(() => {
    if (!activeSession) return;
    void window.hooman.cancel(activeSession.projectId, activeSession.sessionId);
  }, [activeSession]);

  const stopShellJob = useCallback(
    (jobId: string) => {
      if (!activeSession) return;
      dispatch({
        type: "shell-job-stopping",
        sessionId: activeSession.sessionId,
        jobId,
      });
      void window.hooman.stopShellJob(
        activeSession.projectId,
        activeSession.sessionId,
        jobId,
      );
    },
    [activeSession],
  );

  const resolveEdits = async (action: "keep" | "undo", target?: string) => {
    if (!activeSession) return;
    const { projectId, sessionId } = activeSession;
    const files = selectPendingEdits(transcript).filter(
      (edit) => !target || edit.path === target,
    );
    setError(null);
    await Promise.all(
      files.map(async ({ path }) => {
        try {
          await window.hooman.resolveEdit(projectId, sessionId, path, action);
          dispatch({ type: "edit-resolved", sessionId, path });
        } catch (cause) {
          setError(String(cause));
        }
      }),
    );
  };

  const setConfigOption = useCallback(
    async (configId: string, value: string | boolean) => {
      if (!activeSession) return;
      try {
        const { configOptions } = await window.hooman.setConfigOption(
          activeSession.projectId,
          activeSession.sessionId,
          configId,
          value,
        );
        dispatch({
          type: "session-update",
          sessionId: activeSession.sessionId,
          update: { sessionUpdate: "config_option_update", configOptions },
        });
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    },
    [activeSession],
  );

  if (!setup) {
    return (
      <main className="flex h-screen flex-col items-center justify-center gap-3 text-[13px] text-hooman-muted">
        {error ? (
          <>
            <p role="alert" className="max-w-lg break-words text-hooman-error">
              {error}
            </p>
            <Button onClick={checkSetup}>Retry</Button>
            <Button
              variant="secondary"
              onClick={() => void window.hooman.openConfigFile()}
            >
              Open config file
            </Button>
          </>
        ) : (
          "Loading…"
        )}
      </main>
    );
  }
  if (!configured)
    return <Setup providers={setup.providers} onReady={checkSetup} />;

  return (
    <div className="relative flex h-screen">
      <Sidebar
        projects={state.projects}
        sessions={state.sessions}
        activeSessionId={state.activeSessionId}
        onChooseProject={chooseFolder}
        onNewSession={(id) =>
          void startNewSession(id).catch((err) => setError(String(err)))
        }
        onSelectSession={selectSession}
        onCloseSession={closeSession}
        onCloseProject={closeProject}
        onOpenSettings={() => setShowSettings(true)}
        starting={starting}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {showSettings ? (
          <SettingsPanel onClose={() => setShowSettings(false)} />
        ) : (
          <>
            <header className="flex items-center gap-3 border-b border-slate-800 px-4 py-2.5">
              <FolderSwitcher
                cwd={activeProject?.cwd ?? null}
                onChoose={chooseFolder}
                loading={starting && !activeProject}
              />
            </header>

            {error && (
              <div className="border-b border-hooman-error/30 bg-hooman-error/10 px-4 py-2 text-[13px] text-hooman-error">
                {error}
              </div>
            )}

            <Transcript
              state={transcript}
              sessionId={activeSession?.sessionId ?? null}
              scrollToken={scrollToken}
            />

            <Composer
              key={activeSession?.sessionId}
              state={transcript}
              disabled={!activeSession || !transcript.configOptions.length}
              sending={promptStartedAt !== null}
              promptStartedAt={promptStartedAt}
              onSend={send}
              onCancel={cancel}
              onSetConfigOption={setConfigOption}
            />
          </>
        )}
      </div>

      {!showSettings && (
        <RightPanel
          state={transcript}
          onStopShellJob={stopShellJob}
          onKeepEdit={(path) => void resolveEdits("keep", path)}
          onUndoEdit={(path) => void resolveEdits("undo", path)}
          onKeepAllEdits={() => void resolveEdits("keep")}
          onUndoAllEdits={() => void resolveEdits("undo")}
        />
      )}

      {permissionRequest && (
        <PermissionModal
          project={
            state.projects.find(
              (project) => project.projectId === permissionRequest.projectId,
            )?.cwd
          }
          request={permissionRequest}
          onRespond={(optionId) => {
            window.hooman.respondToPermission(
              permissionRequest.requestId,
              optionId,
            );
            setPermissions((pending) =>
              pending.filter(
                (item) => item.requestId !== permissionRequest.requestId,
              ),
            );
          }}
        />
      )}

      <Toaster />
    </div>
  );
}
