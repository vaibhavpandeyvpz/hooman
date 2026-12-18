import { getModeState } from "../core/state/session-mode.js";
import type { VoiceEvent } from "../core/voice/types.js";
import { parseVoiceCommand } from "../core/voice/commands.js";
import { randomUUID } from "node:crypto";
import { useCallback, useState, useRef, useEffect } from "react";
import { ImageBlock, TextBlock, type Agent } from "@strands-agents/sdk";
import type { VoiceController } from "../core/voice/controller.js";
import type { ChatTurnSteeringController } from "./steering.js";
import type { ChatLine } from "./types.js";

export function chatVoiceContent(
  voice: VoiceController,
  agent: Agent,
  text: string,
  images: boolean,
) {
  const result = voice.session("chat")?.prompt(text, agent, images);
  return [
    new TextBlock(result?.text ?? text),
    ...(result?.image
      ? [
          new ImageBlock({
            format: "jpeg",
            source: { bytes: result.image },
          }),
        ]
      : []),
  ];
}

interface ChatVoiceOptions {
  voice: VoiceController;
  agent: Agent;
  steering: ChatTurnSteeringController;
  runningRef: { current: boolean };
  queueRef: { current: { pause(): void } | null };
  review: boolean;
  images: boolean;
  voiceContent(text: string): ReturnType<typeof chatVoiceContent>;
  appendLine(line: ChatLine): void;
  pushPrompt(text: string): void;
}

export function useChatVoice({
  voice,
  agent,
  steering,
  runningRef,
  queueRef,
  review,
  images,
  voiceContent,
  appendLine,
  pushPrompt,
}: ChatVoiceOptions) {
  const [sharing, setSharing] = useState(false);
  const [caption, setCaption] = useState("");
  const reviewing = useRef(false);
  reviewing.current = review;
  const stopVoice = useCallback(() => {
    voice.stop();
    setCaption("");
  }, [voice]);
  useEffect(
    () => () => {
      voice.dispose();
    },
    [voice],
  );

  const onVoice = useCallback(
    ({ type, text, screen, command }: VoiceEvent, test: boolean) => {
      if (test) {
        if (type === "final") {
          setCaption("");
          appendLine({
            id: randomUUID(),
            role: "system",
            title: "Mic test · not submitted",
            content: text,
            done: true,
          });
        } else setCaption("Test · " + text);
        return;
      }
      if (type !== "final") {
        setSharing(!!screen);
        setCaption(text);
        return;
      }

      if (command === "off") {
        setCaption("");
        return;
      }
      if (command === "cancel") {
        queueRef.current?.pause();
        appendLine({
          id: randomUUID(),
          role: "system",
          title: "voice",
          content: "Stopped. Submit a prompt to resume queued work.",
          done: true,
        });
        return;
      }
      if (reviewing.current) {
        stopVoice();
        setCaption(
          "Mic off for review. Use the chat controls, then restart voice.",
        );
        return;
      }
      if (runningRef.current) {
        steering.queueContent(voiceContent(text));
        appendLine({
          id: randomUUID(),
          role: "user",
          content: text,
          done: true,
        });
      } else pushPrompt(text);
      steering.finishSpeech();
    },
    [
      appendLine,
      pushPrompt,
      queueRef,
      runningRef,
      steering,
      stopVoice,
      voiceContent,
    ],
  );

  const voiceCommand = useCallback(
    (args: string) => {
      const action = parseVoiceCommand("/voice " + args);
      if (!action) {
        setCaption("Use /voice, /voice on, /voice off or /voice test");
        return;
      }
      if (action === "test" && (voice.active || runningRef.current)) {
        setCaption("Stop voice and finish the current turn before testing.");
        return;
      }
      if (action === "off" || (action === "toggle" && voice.active)) {
        stopVoice();
        return;
      }
      if (voice.active) return;
      try {
        voice.start({
          owner: "chat",
          test: action === "test",
          images,
          steering,
          canObserveControls: () =>
            getModeState(agent).mode === "agent" &&
            !!agent.toolRegistry.get("computer"),
          running: () => runningRef.current,
          cancel: () => {
            if (runningRef.current) agent.cancel();
          },
          notify: (event) => onVoice(event, action === "test"),
        });
      } catch (e) {
        setCaption((e as Error).message);
      }
    },
    [agent, images, onVoice, runningRef, steering, stopVoice, voice],
  );

  return { sharing, caption, stopVoice, voiceCommand };
}
