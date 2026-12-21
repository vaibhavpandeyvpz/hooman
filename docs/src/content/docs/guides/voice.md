---
title: Voice chat
description: Test your microphone, steer a running task, and configure transcription, voice decisions and text to speech in Hooman CLI and VS Code.
---

Speak a request in an interactive CLI chat or a local VS Code window. Hooman starts with the microphone off. The default speech model runs locally and works independently of your [chat model](/hooman/guides/configuration/models/).

:::caution[Before starting voice chat]
By default, Hooman reads short replies aloud and can send the foreground app, window title and focused-window screenshots to your chat model. To turn these off, set `readback`, `foreground` and `screenshot` to `false` in [global configuration](#global-configuration). The microphone stays off until you start it.
:::

Saved providers can use references such as `${secret:openai:api-key}` in their API key or AWS credential fields. Direct OpenAI and Deepgram transcription entries use `options.apiKey`. Saved providers supply their own credentials. Keep `credentialsFile` as a file path.

Typed chat needs no voice configuration. Starting voice without a transcription entry uses the local recognizer, which downloads its model on first use. You can use cloud transcription with decisions off, or local transcription with cloud playback. Only the services you enable receive voice data.

## Try it first

1. Open `hooman chat` or the Hooman chat panel in VS Code. Type **`/voice test`** to transcribe one utterance without submitting a task. The first local test downloads Cohere Transcribe 2.0 Nano (about 544 MB) and the runtime. If you selected a cloud provider, the test sends audio to that service.
2. Wait for **Listening**, say “Testing my microphone,” and check the transcript.
3. Enter **`/voice on`** or click the microphone between Attach and Send in VS Code. Wait for **Listening** again. Say “Summarize the changes in this project” and pause. Hooman submits the completed utterance automatically.
4. While Hooman is working, say “Focus on the tests.” This updates the running task. Partial captions do not submit instructions.
5. Enter **`/voice off`** or click the mic again to stop listening. Work already accepted can continue.

| Control                        | Effect                                           |
| ------------------------------ | ------------------------------------------------ |
| `/voice`                       | Toggle listening.                                |
| `/voice on`                    | Start listening for requests and corrections.    |
| `/voice off`                   | Stop the microphone without cancelling the task. |
| `/voice test`                  | Transcribe one utterance, then stop.             |
| Escape in the focused composer | Stop voice and cancel the current turn.          |

Speech can delay the next tool call or browser or desktop action. An action already sent to an app can still finish. Use the usual approval controls for permission requests.

## Voice settings

Both editors group the global settings into four sections. Each service can use a different provider.

| Section              | What it controls                                                                           | When it applies                                                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| Transcription models | `transcriptions` selects the recognizer that receives microphone audio.                    | Voice chat and `/voice test`. Defaults to local recognition.                                                                     |
| Voice decisions      | `voice.decision` routes confirmed transcripts for quick actions.                           | Off until you choose a saved provider and model.                                                                                 |
| Spoken replies       | `voice.readback`, `voice.speechMode` and `voice.tts` control which text is spoken and how. | Final replies use Pocket TTS with Alba by default. Turning speech off retains the provider settings.                             |
| Window sharing       | `voice.foreground`, `voice.controls` and `voice.screenshot` control context sharing.       | Window details and screenshots start enabled. Control labels are opt-in and require both foreground sharing and voice decisions. |

In **Models**, each provider lists the features that use it. To delete a provider, first switch or remove all references, including saved speech settings when playback is off.

Turning off foreground sharing or decisions pauses a saved control-label preference. It resumes when both are enabled. Screenshot sharing is independent and requires an image-capable chat model.

## Choose a transcription model

- **CLI** — Run `hooman config` or enter `/config` in chat. Open **Voice → Transcription models**. Choose an existing model to edit it or an **Add** row to create one. **Save changes** keeps the current default. Use **Save and use** to activate a new or inactive model.
- **VS Code** — Run **Hooman: Open settings…** and select **Open Hooman configuration → Voice**. From a project config, choose **Open global configuration** first. Under **Transcription models**, use **Add a model → Save and use** for a new default. **Edit → Save changes** preserves the current default. Choose **Set default** to switch models, then save the document.

Stop and restart voice after changing settings. The chat model can stay the same.

### Local recognition

Setup selects `audio-cpp` for both directions. **Cohere Transcribe 2.0 Nano** recognizes English by default. **Pocket TTS** speaks English with **Alba**. Choose transcription and speech providers independently. No voice API key is required for audio.cpp. If your configuration still uses the retired `local` transcription provider, replace that entry with the `audio-cpp` example on this page.

Browse [audio.cpp models on Hugging Face](https://huggingface.co/audio-cpp/audio.cpp-gguf). The starter models are examples. You can use any compatible file from that collection, another repository or your own disk. Check model and voice licenses before use.

- **Model** — In either editor, paste a Hugging Face file URL or enter `owner/repo/path/to/file.gguf`. Use `owner/repo@commit/path/to/file.gguf` with a full commit hash to pin a revision. Hooman remembers the first downloaded revision for offline reuse. For local files enter an absolute path or `~/models/file.gguf`. Use a trusted checkpoint that supports the requested task.
- **Transcription** — Set `transcriptions[].options.model` and, if needed, `language` and `family`. For example, use `audio-cpp/audio.cpp-gguf/Nemotron-3.5-ASR-Streaming-0.6B-GGUF/nemotron-3.5-asr-streaming-0.6b-q8_0.gguf` with `en-US`. The Nano preset uses `chunkSeconds: 5` for earlier captions. Omit this option for models that do their own streaming.
- **Spoken replies** — Set `voice.tts.model` and enter any voice ID the model supports. Set `language`, `family` or `speed` only when appropriate. The optional `voiceFile` is relative to the model file. For Pocket TTS, `embeddings/{voice}.safetensors` downloads the selected embedding, such as `embeddings/alba.safetensors`. For a local checkpoint, place that file beside the model in the same relative location.
- **Changing models** — Clear settings specific to the previous model. For example, `audio-cpp/audio.cpp-gguf/Kokoro-82M-GGUF/kokoro-82m-q8_0.gguf` uses built-in voices. Omit `voiceFile` and use `zf_xiaobei` with `zh` or `af_heart` with `en-us`. English Kokoro requires eSpeak NG. Set `AUDIOCPP_ESPEAK_LIBRARY` and `AUDIOCPP_ESPEAK_DATA` if discovery fails.
- **Device** — Set `device` and `threads` separately under transcription `options` and `voice.tts`. Threads default to 4 (1–64). The default `best` prefers an installed CUDA build and otherwise lets audio.cpp select CPU or Metal. Choose `cpu`, `metal` on Apple Silicon, or `cuda` on supported Windows/Linux x64 machines with an NVIDIA driver. Choosing CUDA installs the matching runtime on first use. If CUDA cannot reserve virtual address space, Hooman retries once in a fresh process. With `best`, a CUDA allocation failure can then switch the affected model to CPU for the session. Explicit `cuda` stays on GPU. Hooman retries only the unconfirmed transcription segment or a reply that has not started playing.
- **First use** — Hooman prepares the [audio-cpp-node](https://www.npmjs.com/package/audio-cpp-node) runtime under `~/.cache/audio-cpp-node` and downloads missing [model files](https://huggingface.co/audio-cpp/audio.cpp-gguf) to `~/.hooman/cache/huggingface` (or `$HOOMAN_HOME/cache/huggingface`). The CLI and VS Code show file progress. Allow about 544 MB for Nano, 128 MB for Pocket TTS and 6 MB for Alba, plus the runtime. `/voice test` and muted playback skip speech output downloads. Cached files work offline. Setup and typed chat do not download voice models.

![Spoken replies in VS Code with audio.cpp, Pocket TTS, Alba and automatic device selection](/hooman/screenshots/audio-cpp-settings.png)

For the system voice, select **Native** or use this global configuration fragment.

```json
{
  "voice": {
    "tts": { "provider": "native", "model": "system", "streaming": true }
  }
}
```

### Cloud recognition

Cloud providers receive microphone audio, including during `/voice test`. Use [saved credentials](/hooman/guides/credentials/) for keys. For example, run `hooman secret create deepgram:api-key` and enter the key at the prompt. Set `options.apiKey` to `${secret:deepgram:api-key}`.

| Provider                       | How to configure it                                                                                                                                                                                                                                           |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Google Cloud Speech-to-Text V2 | Choose `google-cloud` and enter a project. Defaults are `global`, `long` and `en-US`. Leave `credentialsFile` blank for Application Default Credentials or supply a service account JSON path.                                                                |
| Gemini Live                    | Select a saved [Google provider](/hooman/guides/configuration/models/google/) using Vertex AI or the Gemini Developer API. The default is `gemini-3.5-transcribe-live`.                                                                                       |
| OpenAI                         | Choose a saved direct OpenAI provider or use `openai` with `apiKey` set to `${secret:openai:api-key}`. The default is `gpt-live-transcribe`.                                                                                                                  |
| Deepgram                       | Choose `deepgram` with `apiKey` set to `${secret:deepgram:api-key}`. Defaults are `nova-3` and `multi`.                                                                                                                                                       |
| Amazon Nova Sonic              | Select a saved [Bedrock provider](/hooman/guides/configuration/models/bedrock/) with a region and signing credentials. The default is `amazon.nova-2-5-sonic`. Hooman uses the user transcript and discards generated replies, which can still incur charges. |
| LiteLLM                        | Select a saved OpenAI provider with a custom base URL. Enter the deployment alias as `model`. Set `transport` to `live` for streaming captions or `file` for a WAV upload after each utterance.                                                               |

## Global configuration

Merge the following fields into your [global config](/hooman/guides/configuration/) at `~/.hooman/config.json` or `$HOOMAN_HOME/config.json`. Project overlays reject `transcriptions` and `voice`. The example makes the local defaults explicit.

```json
{
  "transcriptions": [
    {
      "name": "Cohere Transcribe 2.0 Nano",
      "provider": "audio-cpp",
      "options": {
        "model": "audio-cpp/audio.cpp-gguf/Cohere-Transcribe-2-GGUF/cohere-transcribe-2.0-nano-q8_0.gguf",
        "chunkSeconds": 5,
        "language": "en",
        "device": "best",
        "threads": 4
      },
      "default": true
    }
  ],
  "voice": {
    "readback": true,
    "speechMode": "final",
    "tts": {
      "provider": "audio-cpp",
      "model": "audio-cpp/audio.cpp-gguf/PocketTTS-GGUF/english/pocket-tts-english-q8_0.gguf",
      "voice": "alba",
      "voiceFile": "embeddings/{voice}.safetensors",
      "device": "best",
      "threads": 4,
      "streaming": true
    },
    "controls": false,
    "foreground": true,
    "screenshot": true
  }
}
```

Omit `transcriptions` to use the local default. If present, the array must contain at least one entry and all names must be unique. Mark at most one entry as default. Otherwise Hooman uses the first. To use a saved provider, put its exact name in `provider` and its speech model or deployment in `options.model`.

### How provider names work

| Setting                     | What to enter                                                                                       | Default when omitted                                                |
| --------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `transcriptions[].provider` | A built-in recognizer or the exact saved provider name. Put the model in `options.model`.           | Omitting the entire array selects local Cohere Transcribe 2.0 Nano. |
| `voice.decision.provider`   | A saved Google or OpenAI provider name. Set `voice.decision.model` alongside it.                    | Omitting `decision` sends requests to chat.                         |
| `voice.tts.provider`        | The engine ID, such as `gemini`. For saved providers, put the exact name in `voice.tts.connection`. | Pocket TTS with Alba, final replies only.                           |

These settings are independent. A single saved provider can serve several roles. For LiteLLM, use a saved OpenAI provider with an HTTPS or loopback HTTP URL. Choose a deployment for each endpoint separately. A working chat or decision alias does not establish that the endpoint serves transcription or speech synthesis.

### Transcription examples

Example entries for direct OpenAI and a saved connection named `Example endpoint`. Replace the example alias with one available on your endpoint. To upload one WAV per utterance, use `transport: "file"` with a file transcription deployment. Both `transport` and `model` are required for LiteLLM. Keep other saved entries when merging the array.

```json
{
  "transcriptions": [
    {
      "name": "Live captions",
      "provider": "openai",
      "options": {
        "model": "gpt-live-transcribe",
        "apiKey": "${secret:openai:api-key}"
      },
      "default": true
    },
    {
      "name": "Hosted captions",
      "provider": "Example endpoint",
      "options": { "model": "caption-deployment", "transport": "live" },
      "default": false
    }
  ]
}
```

## Voice decisions

Decisions are off by default. To enable them, select a saved provider in **Voice decisions** and enter a model. Both fields are required in JSON. The editors suggest a model based on the provider. Restart voice to apply. Omit `voice.decision` to send requests straight to chat. Remove legacy `voice.shortcuts` phrase lists when migrating. Hooman ignores them. A timeout, provider error or uncertain decision falls back to the normal chat path.

- Google suggests `gemini-decision-2`. Use ADC in `global`, `us` or `eu`, or a saved API key for the Gemini Developer API.
- Direct OpenAI suggests `gpt-6-luna`.
- LiteLLM uses a saved OpenAI provider with a custom base URL and the exact deployment alias. For example, if your provider is named Example endpoint and exposes decision-deployment, merge this into your global settings.

```json
{
  "voice": {
    "decision": {
      "provider": "Example endpoint",
      "model": "decision-deployment"
    }
  }
}
```

The decision provider receives confirmed transcripts, including those from local transcription. Audio, screenshots, window titles and conversation history stay out of the decision request. Microphone tests bypass decisions. A standalone request can cancel work, turn off listening, identify the active window or check for visible changes with the corresponding sharing setting enabled.

Voice decisions can cancel work, stop listening or request a single foreground action through the `computer` tool. Supported browsers accept navigation, scrolling, tab, zoom and Find shortcuts. The regular `browser` tool stays available to the agent. Tool visibility and approvals still apply.

Enable **Share control labels for named clicks** (`voice.controls`, off by default) together with foreground sharing and a decision provider. While idle in Agent mode, Hooman reads the focused app’s accessibility tree during speech. It sends up to 32 control labels and roles with the confirmed transcript in the same decision request. Labels may contain private text, even with screenshots off. Hooman skips duplicate labels, rechecks the window and selected control before clicking and uses no fuzzy text matching. Ambiguous or unavailable choices go to chat.

Use the mic button or `/voice off` to stop listening independently of the model.

## Text to speech

Choose **Voice → Spoken replies** in the terminal or VS Code. Restart voice after saving. The global `voice.tts` setting is independent of transcription, decisions and the chat model. Omit it to use Pocket TTS with Alba. Changing providers resets the model, voice and transport while preserving the streaming flag. In JSON, replace `tts` when switching engines and preserve other `voice` fields. Cloud synthesis sends the text read aloud, including progress updates and local spoken answers, to the selected provider. Each line can incur a charge. A failure leaves the reply on screen and never sends it to another provider.

Set `streaming` to `true` (default) to play audio as it arrives. Set it to `false` to wait for the complete audio for each line. Both modes speak completed assistant text. Native engines play directly. For Google Cloud voices that reject streaming, Hooman can request a complete line before playback. With `native`, omit `voice.tts.voice` for the operating system default. A speed of `1` means normal pace. Omit unsupported options, including `instructions` for `tts-1` and `tts-1-hd`. Speaking interrupts playback in either mode.

| `provider`   | `connection`                     | Default model and voice                                                     | Other options                                                                                                                                       |
| ------------ | -------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `audio-cpp`  | Omit                             | Pocket TTS, `alba`                                                          | Use a compatible speech model file and its voice ID.                                                                                                |
| `native`     | Omit                             | `system` and OS default                                                     | Optional installed SAPI description, macOS voice name or eSpeak voice code. Approximate speed 0.5–2.                                                |
| `openai`     | Saved OpenAI name                | `gpt-4o-mini-tts`, `alloy`                                                  | Speed 0.25–4. Use `instructions` on models that support them.                                                                                       |
| `litellm`    | Saved custom endpoint name       | Set `model` to the speech deployment alias and `voice` to a supported voice | Requires OpenAI-compatible PCM output. Speed and instructions depend on the deployment.                                                             |
| `google`     | Saved Google ADC name            | `Chirp3-HD`, `Kore`                                                         | Set `language` (default `en-US`) and speed 0.5–2. For `en-US-Neural2-F`, use model `Neural2` and voice `F`. Streaming support depends on the voice. |
| `gemini`     | Saved Google API key or ADC name | `gemini-3.8-flash-tts`, `Kore`                                              | Describe pacing or tone in `instructions`.                                                                                                          |
| `elevenlabs` | Omit                             | `eleven_flash_v2_5`, voice ID `JBFqnCBsd6RMkjVDRZzb`                        | Speed 0.7–1.2. Optional `stability`, `similarityBoost` and `style` from 0 to 1. `secret` defaults to the Hooman reference `elevenlabs:api-key`.     |

### OpenAI speech

For example, merge this setting into the existing global voice configuration, replacing the connection name with your saved provider's name.

```json
{
  "voice": {
    "tts": {
      "provider": "openai",
      "connection": "OpenAI",
      "transport": "auto",
      "model": "gpt-4o-mini-tts",
      "voice": "coral",
      "speed": 1.1,
      "streaming": true
    }
  }
}
```

### Progress updates with ElevenLabs

Store the key with `hooman secret create elevenlabs:api-key` if the entry is missing. Use a plain `service:name` reference for `tts.secret`. Hooman looks it up directly. Replace the voice ID with one available to your account. This example leaves transcription and decision routing unchanged when merged into `voice`.

```json
{
  "voice": {
    "readback": true,
    "speechMode": "progress",
    "tts": {
      "provider": "elevenlabs",
      "model": "eleven_flash_v2_5",
      "voice": "JBFqnCBsd6RMkjVDRZzb",
      "secret": "elevenlabs:api-key",
      "speed": 1.1,
      "stability": 0.5,
      "similarityBoost": 0.75,
      "style": 0,
      "streaming": true
    }
  }
}
```

### Google Cloud and Gemini

With a saved Google ADC provider named `Google Cloud`, use this fragment for Google Cloud Text-to-Speech. The language and voice together select `en-US-Chirp3-HD-Kore`. Google Cloud Speech-to-Text V2 uses the separate `google-cloud` transcription entry.

```json
{
  "voice": {
    "tts": {
      "provider": "google",
      "connection": "Google Cloud",
      "model": "Chirp3-HD",
      "language": "en-US",
      "voice": "Kore",
      "speed": 1,
      "streaming": true
    }
  }
}
```

To use Gemini instead, replace the entire `tts` object. Either a saved Google ADC provider or a saved Google API key provider can supply the connection. Use speaking instructions for pace. This example waits for a whole line of audio before playback.

```json
{
  "voice": {
    "tts": {
      "provider": "gemini",
      "connection": "Google Cloud",
      "transport": "speech",
      "model": "gemini-3.8-flash-tts",
      "voice": "Kore",
      "instructions": "Speak slowly and clearly.",
      "streaming": false
    }
  }
}
```

### Speech transport

![Spoken replies in the VS Code settings editor with LiteLLM, Auto transport and streaming enabled](/hooman/screenshots/voice-settings.png)

In **Voice → Spoken replies**, choose OpenAI, LiteLLM or Gemini. These engines default to `auto` when `transport` is omitted. Omit `transport` for audio.cpp, native, ElevenLabs and Google Cloud Text-to-Speech. Both the CLI and VS Code offer **Speech transport**. Enter the exact model or deployment alias. Names do not determine which API handles the request.

| Selection      | `voice.tts.transport` | Behavior                                                                                                                                                             |
| -------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auto (default) | `auto`                | Try HTTP first. On an unsupported endpoint response before any audio, try Realtime on the same connection. Remember the successful route for this listening session. |
| Speech API     | `speech`              | Use OpenAI-compatible `/v1/audio/speech` or Gemini audio generation over HTTP.                                                                                       |
| Realtime       | `realtime`            | Use OpenAI-compatible `/v1/realtime` or the Gemini Live API over WebSockets.                                                                                         |

Choose Realtime for a known live deployment to avoid the initial HTTP request. Each spoken line opens a new live session. The independent `streaming` switch controls when playback begins. Set tone and pace with `instructions` for Realtime. Numeric `speed` applies to the Speech API. Realtime models can paraphrase text.

- For direct OpenAI, use `openai` with a saved OpenAI connection and the model ID available to your account.
- For an OpenAI-compatible deployment, use `litellm` with the saved OpenAI-compatible connection and its exact alias. Leave the voice blank to use the realtime service default.
- For direct Gemini Live, select `gemini` with a saved Google API key or Vertex AI (ADC) connection. Choose a Vertex AI location that serves the model. Save separate connections if your speech and live models need different regions. The separate `google` engine uses Google Cloud Text-to-Speech.

Replace `Google Cloud` with your saved Google connection and `live-audio-model` with a supported Live model ID.

```json
{
  "voice": {
    "tts": {
      "provider": "gemini",
      "connection": "Google Cloud",
      "model": "live-audio-model",
      "transport": "realtime",
      "voice": "Kore",
      "streaming": true
    }
  }
}
```

### LiteLLM speech

For Speech API, use a deployment that returns 24 kHz mono PCM16 from `/v1/audio/speech`. Replace `speech-deployment` with its actual alias. Hooman suggests `gpt-4o-mini-tts` if you omit the model. The endpoint must expose that name for the suggestion to work.

```json
{
  "voice": {
    "tts": {
      "provider": "litellm",
      "connection": "Example endpoint",
      "transport": "speech",
      "model": "speech-deployment",
      "voice": "alloy",
      "streaming": true
    }
  }
}
```

## Privacy and playback

Local recognition keeps microphone audio on your device. Submitted transcripts enter chat history and go to the configured chat model, which may be remote. All three options below are enabled by default during voice chat. Set any option to `false` to disable it.

- **Spoken replies** uses Pocket TTS with Alba by default. Native uses Windows SAPI, macOS `say`, or Linux `espeak-ng` or `espeak`. Under **Spoken replies**, enable playback to configure the voice, speed and supported streaming options or choose OpenAI, LiteLLM, Google Cloud, Gemini or ElevenLabs. Cloud providers receive the spoken text. Choose **Off**, **Final replies only** (default), or **Progress and final replies**. Set `voice.readback` to `false` for silence. With readback on, set `voice.speechMode` to `"progress"` for brief updates during voice tasks or `"final"` for final replies only. Restart voice after saving. Speak to interrupt playback. Headphones help reduce echo and keep replies private.
- **Share foreground window details** (`foreground`) lets the chat model receive app names and window titles. This option alone captures no images.
- **Share screenshots** (`screenshot`) continuously samples the focused window and can send a recent image to an image-capable chat model. When a usable image is unavailable, the request continues as text.

In progress mode, Hooman speaks short assistant updates when the model provides them before tool calls, at most once every seven seconds. A final reply replaces any waiting update. Quick desktop actions stay quiet. Native playback requires no extra API calls. Typed requests stay silent.

Window titles and full screenshots can enter saved chat history and travel with later requests. The transcription service receives no images. Typed messages, voice controls and `/voice test` do not attach a fresh screenshot. Stop listening before opening sensitive content.

Hooman skips stale frames and detected window changes. It can reuse a full image with up to two cropped updates for small changes. A local comparison can detect a visible change but cannot confirm that an action succeeded.

Stopping voice closes the microphone. The local recognizer can stay loaded for up to 90 seconds to speed up restarts.

## Troubleshooting

- **No spoken reply** — `/voice test` checks transcription alone. Restart voice with `/voice on`, enable spoken replies and ask for a short answer. Check the system output device, installed voice or cloud model access. Linux native playback needs `espeak-ng` or `espeak`.
- **Decisions unavailable** — Check the saved provider name, model and endpoint. `/voice off` stops listening even when the provider is unavailable.

- **No microphone input** — Check the default input device and microphone permission for the local CLI process. Try `/voice test` again.
- **Voice unavailable in VS Code** — Use a local desktop window. Remote and web windows cannot start capture. If you configured a custom ACP CLI, check that it supports voice. Switching chat tabs or hiding the chat view stops listening.
- **Model installation fails** — Check free space and access to the download. Allow GitHub release and Hugging Face downloads. The verified runtime installer needs system `tar`. Prebuilt engines support Windows x64, Apple Silicon and Linux x64 with glibc 2.38+, libstdc++ and libgomp.
- **Listening stopped** — Hooman stops after five minutes of inactivity. Long speech is transcribed in segments while you keep talking. Hooman joins them into one request and submits it after you pause for about 680 ms. If a segment remains unconfirmed after a retry, Hooman reports the failure and withholds the incomplete request.
