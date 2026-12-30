# Voice and transcription

Edit the global `config.json` in `HOOMAN_HOME` (default `~/.hooman`). Project overlays reject `voice` and `transcriptions`.

Open **Models → Providers** to save credentials, base URLs and connection settings once. Choose **LLMs**, **Decisions**, **Transcription** or **Voice** to manage models independently. Choose **Add model**, enter a name, select a compatible provider and save. Use **Set default** to switch models. In the CLI, open a saved model and choose **Save and set default**. To delete a default, select another first. Removing the last decision model turns routing off.

Use **Models → Decisions → Enable voice decisions** to route confirmed transcripts. Turning routing off preserves the saved models. The top-level **Voice** settings control when to speak and which window details to share. Choose **Manage voice models** there to open **Models → Voice**. Restart voice to apply changes.

Saved providers can use references such as `${secret:openai:api-key}` in their API key or AWS credential fields. Direct OpenAI and Deepgram transcription entries use `options.apiKey`. Saved providers supply their own credentials. Keep `credentialsFile` as a file path.

## Defaults

This fragment shows the effective defaults. Merge only the requested fields into the existing config. Leave an explicit model selection intact unless asked to switch. Omitting `transcriptions` selects this model. The microphone starts only on request. `/voice test` uses transcription alone and bypasses decisions and playback. For a playback check, use `/voice on` and ask for a short reply.

```json
{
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
  },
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
  ]
}
```

Setup selects `audio-cpp` for both directions. **Cohere Transcribe 2.0 Nano** recognizes English by default. **Pocket TTS** speaks English with **Alba**. Choose transcription and speech providers independently. No voice API key is required for audio.cpp. If your configuration still uses the retired `local` transcription provider, replace that entry with the `audio-cpp` example on this page.

Browse [audio.cpp models on Hugging Face](https://huggingface.co/audio-cpp/audio.cpp-gguf). The starter models are examples. You can use any compatible file from that collection, another repository or your own disk. Check model and voice licenses before use.

- **Model** — In either editor, paste a Hugging Face file URL or enter `owner/repo/path/to/file.gguf`. Use `owner/repo@commit/path/to/file.gguf` with a full commit hash to pin a revision. The model cache retains the first downloaded revision for offline reuse. For local files enter an absolute path or `~/models/file.gguf`. Use a trusted checkpoint that supports the requested task.
- **Transcription** — Set `transcriptions[].options.model` and, if needed, `language` and `family`. For example, use `audio-cpp/audio.cpp-gguf/Nemotron-3.5-ASR-Streaming-0.6B-GGUF/nemotron-3.5-asr-streaming-0.6b-q8_0.gguf` with `en-US`. The Nano preset uses `chunkSeconds: 5` for earlier captions. Omit this option for models that do their own streaming.
- **Spoken replies** — Set `voice.tts.model` and enter any voice ID the model supports. Set `language`, `family` or `speed` only when appropriate. The optional `voiceFile` is relative to the model file. For Pocket TTS, `embeddings/{voice}.safetensors` downloads the selected embedding, such as `embeddings/alba.safetensors`. For a local checkpoint, place that file beside the model in the same relative location.
- **Changing models** — Clear settings specific to the previous model. For example, `audio-cpp/audio.cpp-gguf/Kokoro-82M-GGUF/kokoro-82m-q8_0.gguf` uses built-in voices. Omit `voiceFile` and use `zf_xiaobei` with `zh` or `af_heart` with `en-us`. English Kokoro requires eSpeak NG. Set `AUDIOCPP_ESPEAK_LIBRARY` and `AUDIOCPP_ESPEAK_DATA` if discovery fails.
- **Device** — Set `device` and `threads` separately under transcription `options` and `voice.tts`. Threads default to 4 (1–64). The default `best` prefers an installed CUDA build and otherwise lets audio.cpp select CPU or Metal. Choose `cpu`, `metal` on Apple Silicon, or `cuda` on supported Windows/Linux x64 machines with an NVIDIA driver. Choosing CUDA installs the matching runtime on first use. If CUDA cannot reserve virtual address space, The runtime retries once in a fresh process. With `best`, a CUDA allocation failure can then switch the affected model to CPU for the session. Explicit `cuda` stays on GPU. The runtime retries only the unconfirmed transcription segment or a reply that has not started playing.
- **First use** — The application prepares the [audio-cpp-node](https://www.npmjs.com/package/audio-cpp-node) runtime under `~/.cache/audio-cpp-node` and downloads missing [model files](https://huggingface.co/audio-cpp/audio.cpp-gguf) to `~/.hooman/cache/huggingface` (or `$HOOMAN_HOME/cache/huggingface`). The CLI and VS Code show file progress. Allow about 544 MB for Nano, 128 MB for Pocket TTS and 6 MB for Alba, plus the runtime. `/voice test` and muted playback skip speech output downloads. Cached files work offline. Setup and typed chat do not download voice models.

For the system voice, select **Native** or use this global configuration fragment.

```json
{
  "voice": {
    "tts": { "provider": "native", "model": "system", "streaming": true }
  }
}
```

### How provider names work

The editors store named models in `voice.decisions` and `voice.speech`. Each entry has a unique `name`, a `default` flag and a `settings` object. Use the contents of the single-model `decision` and `tts` examples below as the corresponding `settings`. The lists take precedence over those single-model fields. Set `voice.decisionsEnabled` to `true` to enable routing with a named model. Set it to `false` to pause routing. Keep voice settings in the global file.

For saved Deepgram or Google Cloud Speech connections, set `transcriptions[].provider` to the saved name and `engine` to `deepgram` or `google-cloud`. Google Cloud Speech uses the Google provider’s ADC project and location. For ElevenLabs speech, set `provider` to `elevenlabs` and `connection` to the saved name. Store API keys on providers.

| Setting                     | What to enter                                                                                       | Default when omitted                                                |
| --------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `transcriptions[].provider` | A built-in recognizer or the exact saved provider name. Put the model in `options.model`.           | Omitting the entire array selects local Cohere Transcribe 2.0 Nano. |
| `voice.decision.provider`   | A saved TypeSafe, Google or OpenAI provider name. Set `voice.decision.model` alongside it.          | Omitting `decision` sends requests to chat.                         |
| `voice.tts.provider`        | The engine ID, such as `gemini`. For saved providers, put the exact name in `voice.tts.connection`. | Pocket TTS with Alba, final replies only.                           |

These settings are independent. A single saved provider can serve several roles. For custom endpoints, use a saved OpenAI provider with an HTTPS or loopback HTTP URL. Choose a deployment for each endpoint separately. A working chat or decision alias does not establish that the endpoint serves transcription or speech synthesis.

## Choosing a transcription provider

Keep `transcriptions` nonempty with unique names and at most one `default: true`. The first entry wins if none is marked. Preserve other models and clear the previous default when switching. Each entry needs `name`, `provider` and `options`. Changing the speech model leaves `llms` unchanged.

Cloud transcription sends speech to the selected service. Use a saved provider name or a vault reference. Never put raw keys in transcription options. See [providers.md](providers.md) for shared authentication.

| Provider               | Options and defaults                                                                                                                                                                                                              |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `google-cloud`         | Supply `project`. Defaults are `location: "global"`, `model: "long"`, `language: "en-US"`. Leave `credentialsFile` blank for ADC.                                                                                                 |
| `deepgram`             | `model: "nova-3"`, `language: "multi"`, `apiKey: "${secret:deepgram:api-key}"`                                                                                                                                                    |
| `openai`               | For direct access include `apiKey: "${secret:openai:api-key}"`. Default model is `gpt-live-transcribe`. Without `apiKey`, this name refers to a saved provider.                                                                   |
| Saved Google provider  | Gemini Live defaults to `gemini-3.5-transcribe-live` with optional `language`.                                                                                                                                                    |
| Saved Bedrock provider | Nova Sonic defaults to `amazon.nova-2-5-sonic`.                                                                                                                                                                                   |
| Saved OpenAI provider  | Without a custom URL, use `gpt-live-transcribe` and optional `language`. With a custom URL, specify the OpenAI-compatible endpoint deployment alias and `transport` (`live` or `file`). Use a file-capable deployment for `file`. |

Example entries for direct OpenAI and a saved connection named `Example endpoint`. Replace the example alias with one available on your endpoint. To upload one WAV per utterance, use `transport: "file"` with a file transcription deployment. OpenAI defaults to live transcription. Set the exact model or deployment alias for your endpoint. Keep other saved entries when merging the array.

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

## Text to speech

Choose **Models → Voice** in the terminal or VS Code. Restart voice after saving. The global `voice.tts` setting is independent of transcription, decisions and the chat model. Omit it to use Pocket TTS with Alba. Changing providers resets the model, voice and transport. In JSON, replace `tts` when switching engines and preserve other `voice` fields. Cloud synthesis sends the text read aloud, including progress updates and local spoken answers, to the selected provider. Each line can incur a charge. A failure leaves the reply on screen and never sends it to another provider.

Set `streaming` to `true` (default) to play audio as it arrives. Set it to `false` to wait for the complete audio for each line. Both modes speak completed assistant text. Native engines play directly. For Google Cloud voices that reject streaming, the speech client can request a complete line before playback. With `native`, omit `voice.tts.voice` for the operating system default. A speed of `1` means normal pace. Omit unsupported options, including `instructions` for `tts-1` and `tts-1-hd`. Speaking interrupts playback in either mode.

| `provider`   | `connection`                     | Default model and voice                              | Other options                                                                                                                                       |
| ------------ | -------------------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `audio-cpp`  | Omit                             | Pocket TTS, `alba`                                   | Use a compatible speech model file and its voice ID.                                                                                                |
| `native`     | Omit                             | `system` and OS default                              | Optional installed SAPI description, macOS voice name or eSpeak voice code. Approximate speed 0.5–2.                                                |
| `openai`     | Saved OpenAI name                | `gpt-4o-mini-tts`, `alloy`                           | Speed 0.25–4. Use `instructions` on models that support them.                                                                                       |
| `google`     | Saved Google ADC name            | `Chirp3-HD`, `Kore`                                  | Set `language` (default `en-US`) and speed 0.5–2. For `en-US-Neural2-F`, use model `Neural2` and voice `F`. Streaming support depends on the voice. |
| `gemini`     | Saved Google API key or ADC name | `gemini-3.8-flash-tts`, `Kore`                       | Describe pacing or tone in `instructions`.                                                                                                          |
| `elevenlabs` | Omit                             | `eleven_flash_v2_5`, voice ID `JBFqnCBsd6RMkjVDRZzb` | Speed 0.7–1.2. Optional `stability`, `similarityBoost` and `style` from 0 to 1. `secret` defaults to the secret reference `elevenlabs:api-key`.     |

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

Store the key with `hooman secret create elevenlabs:api-key` if the entry is missing. Use a plain `service:name` reference for `tts.secret`. The speech client resolves it directly. Replace the voice ID with one available to your account. This example leaves transcription and decision routing unchanged when merged into `voice`.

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

In **Models → Voice**, choose OpenAI or Gemini. These engines default to `auto` when `transport` is omitted. Omit `transport` for audio.cpp, native, ElevenLabs and Google Cloud Text-to-Speech. Both the CLI and VS Code offer **Speech transport**. Enter the exact model or deployment alias. Names do not determine which API handles the request.

| Selection      | `voice.tts.transport` | Behavior                                                                                                                                                             |
| -------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auto (default) | `auto`                | Try HTTP first. On an unsupported endpoint response before any audio, try Realtime on the same connection. Remember the successful route for this listening session. |
| Speech API     | `speech`              | Use OpenAI-compatible `/v1/audio/speech` or Gemini audio generation over HTTP.                                                                                       |
| Realtime       | `realtime`            | Use OpenAI-compatible `/v1/realtime` or the Gemini Live API over WebSockets.                                                                                         |

Choose Realtime for a known live deployment to avoid the initial HTTP request. Each spoken line opens a new live session. The independent `streaming` switch controls when playback begins. Set tone and pace with `instructions` for Realtime. Numeric `speed` applies to the Speech API. Realtime models can paraphrase text.

- For direct OpenAI, use `openai` with a saved OpenAI connection and the model ID available to your account.
- For an OpenAI-compatible deployment, use `openai` with the saved OpenAI-compatible connection and its exact alias. Leave the voice blank to use the realtime service default.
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

### Speech through an OpenAI-compatible endpoint

For Speech API, use a deployment that returns 24 kHz mono PCM16 from `/v1/audio/speech`. Replace `speech-deployment` with its actual alias. The editor suggests `gpt-4o-mini-tts` if you omit the model. The endpoint must expose that name for the suggestion to work.

```json
{
  "voice": {
    "tts": {
      "provider": "openai",
      "connection": "Example endpoint",
      "transport": "speech",
      "model": "speech-deployment",
      "voice": "alloy",
      "streaming": true
    }
  }
}
```

## Voice behavior

`readback` enables spoken replies. `speechMode` defaults to `"final"` for short final replies. Choose `"progress"` for occasional spoken updates and final replies during voice tasks. With `readback: false`, both modes stay silent. `foreground` shares the foreground app and window title. `screenshot` samples the focused window during voice and can send a screenshot with a request to a vision-capable model. Titles and images may enter chat history. All three default to `true` during voice chat. Preserve explicit `false` values unless the user requests a change.

## Voice decisions

Decisions are off by default. Save a model in **Models → Decisions**, then enable voice decisions. A timeout, provider error or uncertain decision sends the transcript to chat.

- TypeSafe uses the System One API. Save a `typesafe` provider with an API key and select `jev-latest`.

- Google suggests `gemini-decision-2`. Use ADC in `global`, `us` or `eu`, or a saved API key for the Gemini Developer API.
- Direct OpenAI suggests `gpt-6-luna`.
- A custom endpoint uses a saved OpenAI provider with a custom base URL and the exact deployment alias. For example, if your provider is named Example endpoint and exposes decision-deployment, merge this into your global settings.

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

Enable **Share control labels for named clicks** (`voice.controls`, off by default) together with foreground sharing and a decision provider. While idle in Agent mode, the agent reads the focused app’s accessibility tree during speech. It sends up to 32 control labels and roles with the confirmed transcript in the same decision request. Labels may contain private text, even with screenshots off. The agent skips duplicate labels, rechecks the window and selected control before clicking and uses no fuzzy text matching. Ambiguous or unavailable choices go to chat.

Use the mic button or `/voice off` to stop listening independently of the model.
