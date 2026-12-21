# Following a voice turn

Hooman uses the same Strands agent for speech and typing. A transcription
provider handles audio. The chat model handles reasoning and tools through
the usual skills, approval, steering and session plugins.

## Read in this order

1. [VoiceController](controller.ts) owns the microphone for one chat or ACP
   session. It reads the user config at startup so workspace settings cannot
   redirect audio. A mic test stops after the first confirmed transcript and
   skips the agent.
2. [VoiceSession](session.ts) runs in the [audio worker](audio/worker.ts).
   The [audio processor](audio/processing.ts) converts the 16 kHz microphone and
   24 kHz playback reference to 48 kHz. WebRTC AEC3 removes speaker echo, then
   RNNoise suppresses background noise. The result returns to 16 kHz for WebRTC
   VAD, the adaptive noise threshold and the [endpoint](audio/endpoint.ts).
   Only Hooman speaker writes supply the reference. Interrupting speech clears
   queued playback samples. No system loopback or second microphone is used.
   Speech onset holds the next action during a running turn. Partial text
   updates captions. Silence triggers one provider commit.
3. [VoiceInteraction](interaction.ts) interrupts playback on speech and
   delivers confirmed transcripts in order even when requests overlap. It routes them through the optional [Decisions API](../decisions/index.ts). Session controls and context answers finish locally. With `voice.controls` enabled, [control observations](../vision/controls.ts) supply bounded, original accessibility labels for that same request. Eligible [voice actions](../agent/voice-action.ts) become ordinary SDK `computer` tool calls. A normal final transcript carries optional window
   context until the next matching prompt consumes it. [Prompt construction](prompt.ts)
   checks frame freshness and adds the [voice instructions](../prompts/static/voice.md).
4. [Ink](../../chat/voice.ts) and [ACP](../../acp/acp-agent.ts) submit a new
   prompt or queue a correction through [turn steering](../agent/turn-steering.ts).
   Queue the correction before releasing the speech hold. The [speech coordinator](speech/coordinator.ts) accepts completed assistant text from `beforeToolsEvent` in progress mode and final replies from `agentResultEvent`. It skips deltas, reasoning, tool arguments and tool results. Progress uses a seven-second interval and at most one waiting update. Final replies replace waiting updates. Interruption invalidates callbacks and stops the [selected player](../tts/index.ts). Windows reuses one SAPI process until interrupted or stopped. Native speech also uses the PCM speaker while listening. SAPI renders in memory, eSpeak writes WAV to stdout and macOS say uses a temporary WAV removed after synthesis.

5. [TTS settings](../tts/settings.ts) supply the schema and fields for both editors. [Native playback](../tts/playback/native.ts) selects SAPI, say or eSpeak. The [transport selector](../tts/transport.ts) routes by configuration and endpoint responses. [Provider adapters](../tts/providers/) and [realtime sessions](../tts/realtime/) yield mono 24 kHz PCM16. [PCM playback](../tts/playback/player.ts) applies buffering and cancellation before a separate Picovoice speaker process drains the device.

## Changing a provider

The agent SDK requires OpenAI 6 and Google Gen AI 2. The npm aliases `openai-voice` and `google-genai-voice` install the official newer SDKs for Decisions and transcription intent without replacing those peer dependencies. LiteLLM live transcription uses `ws` because the gateway needs both model and intent. Revisit the aliases when Strands supports both SDK versions.

- [Settings](../transcription/settings.ts) defines defaults, fields and choices
  shared by both editors. [Config](../transcription/config.ts) resolves saved
  provider names and validates persisted options. [Credentials](../transcription/credentials.ts)
  adds runtime connection details.
- Implement [TranscriptionProvider](../transcription/types.ts) and register its
  lazy import in [the provider registry](../transcription/index.ts). Accept
  16 kHz mono PCM16 in `send`, emit status or partial text, and return confirmed
  text from `commit`. Implement `reset` only when a connection can safely be reused.

- Register a [SpeechProvider](../tts/index.ts) for spoken replies. PCM adapters return 24 kHz mono PCM16 through `Synthesize`. The shared player handles buffering, interruption, playback reference and cleanup. Providers can prepare resources before capture and release them on stop. Native speech can supply its own player.
- [audio.cpp](../audio-cpp/runtime.ts) resolves model files and the binding runtime on first use. [Local presets](../models/local-presets.ts) supply starter settings. The adapters accept local paths or exact Hub files and pass family, language and voice IDs to the binding. Hub models and optional companion files share a cached revision. [Transcription](../transcription/audio-cpp.ts) runs in the recorder process and [synthesis](../tts/providers/audio-cpp.ts) in a separate child to isolate native backends from each other and chat. Both report downloads through the shared progress feed.

## Focused tests

Run from the repository root with Node 24.

```sh
node --import tsx --test tests/tts.test.ts tests/decisions.test.ts tests/voice*.test.ts tests/transcription*.test.ts tests/observations.test.ts tests/google.test.ts
```

Start with [session and steering tests](../../../tests/voice.test.ts).
[Context and playback](../../../tests/voice-context.test.ts),
[model configuration](../../../tests/transcription-config.test.ts) and
[provider protocols](../../../tests/transcription.test.ts) have separate suites.

Set `HOOMAN_AUDIO_CPP_TEST=1` and run `node --import tsx --test tests/audio-cpp.test.ts` to check real Pocket TTS and Cohere Nano across two turns and a cached restart. This can download the models and runtime. Audio stays in memory and the test opens no microphone or speaker.

To run the opt-in live decision test, set `HOOMAN_DECISION_TEST_PROVIDER` to a saved global provider name and optionally `HOOMAN_DECISION_TEST_MODEL` to its deployment alias. Run `node --import tsx --test tests/decisions.test.ts`. This sends synthetic transcripts to that provider and exercises no desktop tools.

For a live speech check, set `HOOMAN_TTS_TEST_PROVIDER` to a cloud engine ID and `HOOMAN_TTS_TEST_CONNECTION` to its saved provider name. Omit the connection for ElevenLabs. Optionally set `HOOMAN_TTS_TEST_MODEL` and `HOOMAN_TTS_TEST_TRANSPORT` (`auto`, `speech` or `realtime` for OpenAI, LiteLLM and Gemini), or set `HOOMAN_TTS_TEST_STREAMING=false` to check buffering. Run `node --import tsx --test tests/tts.test.ts`. This sends “Hello.” to the provider, checks the returned audio without playing it and can incur a charge. See the [voice guide](../../../docs/src/content/docs/guides/voice.md) for examples.
