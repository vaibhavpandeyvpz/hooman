# Voice and transcription

Edit the global `config.json` in `HOOMAN_HOME` (default `~/.hooman`). Project overlays reject `voice` and `transcriptions`. In VS Code choose **Hooman: Open settings… → Open Hooman configuration → Voice**. Choose **Set default** to switch to a saved model. To change a model, choose **Edit** beside it. To add one, pick a provider under **Add a model**. Use **Save and use** for new models. **Save changes** preserves the default when editing. Save the document and restart voice. In the CLI use `hooman config` → **Voice → Transcription models**. Choose **Save and use** to activate an inactive model. Use `/voice test` for one utterance when the user wants to test the microphone.

Saved providers can use references such as `${secret:openai:api-key}` in their API key or AWS credential fields. Direct OpenAI and Deepgram transcription entries use `options.apiKey`. Saved providers supply their own credentials. Keep `credentialsFile` as a file path.

## Defaults

This fragment shows the effective defaults. Merge only the requested fields into the existing config. Leave an explicit model selection intact unless asked to switch. Omitting `transcriptions` selects this model. The microphone starts only on request. `/voice test` uses transcription alone and bypasses decisions and playback. For a playback check, use `/voice on` and ask for a short reply.

```json
{
  "voice": {
    "readback": true,
    "speechMode": "final",
    "tts": { "provider": "native", "model": "system", "streaming": true },
    "controls": false,
    "foreground": true,
    "screenshot": true
  },
  "transcriptions": [
    {
      "name": "Zipformer Multilingual",
      "provider": "local",
      "options": {
        "model": "sherpa-onnx-streaming-zipformer-ar_en_id_ja_ru_th_vi_zh-2025-02-10",
        "language": "multi",
        "device": "cpu",
        "threads": 2
      },
      "default": true
    }
  ]
}
```

Sherpa-ONNX downloads the verified archive (about 259 MB) on first use. It recognizes Arabic, English, Indonesian, Japanese, Russian, Thai, Vietnamese and Chinese. For English only, set `language` to `en` and omit `model` or pick a matching English model. For a custom streaming transducer use `model: "custom"` and an absolute `modelDir` with encoder.onnx, decoder.onnx, joiner.onnx and tokens.txt. Omit `language` for custom models. Devices are `cpu`, `auto` (installed CUDA or CPU) and `cuda` (supported Windows/Linux x64 machines, about 2 GB on first use). Set `threads` to an integer from 1 to 64.

### How provider names work

| Setting                     | What to enter                                                                                       | Default when omitted                                            |
| --------------------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `transcriptions[].provider` | A built-in recognizer or the exact saved provider name. Put the model in `options.model`.           | Omitting the entire array selects local Zipformer Multilingual. |
| `voice.decision.provider`   | A saved Google or OpenAI provider name. Set `voice.decision.model` alongside it.                    | Omitting `decision` sends requests to chat.                     |
| `voice.tts.provider`        | The engine ID, such as `gemini`. For saved providers, put the exact name in `voice.tts.connection`. | Native system voice, final replies only.                        |

These settings are independent. A single saved provider can serve several roles. For LiteLLM, use a saved OpenAI provider with an HTTPS or loopback HTTP URL. Choose a deployment for each endpoint separately. A working chat or decision alias does not establish that the endpoint serves transcription or speech synthesis.

## Choosing a transcription provider

Keep `transcriptions` nonempty with unique names and at most one `default: true`. The first entry wins if none is marked. Preserve other models and clear the previous default when switching. Each entry needs `name`, `provider` and `options`. Changing the speech model leaves `llms` unchanged.

Cloud transcription sends speech to the selected service. Use a saved provider name or a vault reference. Never put raw keys in transcription options. See [providers.md](providers.md) for shared authentication.

| Provider               | Options and defaults                                                                                                                                                                                           |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `google-cloud`         | Supply `project`. Defaults are `location: "global"`, `model: "long"`, `language: "en-US"`. Leave `credentialsFile` blank for ADC.                                                                              |
| `deepgram`             | `model: "nova-3"`, `language: "multi"`, `apiKey: "${secret:deepgram:api-key}"`                                                                                                                                 |
| `openai`               | For direct access include `apiKey: "${secret:openai:api-key}"`. Default model is `gpt-live-transcribe`. Without `apiKey`, this name refers to a saved provider.                                                |
| Saved Google provider  | Gemini Live defaults to `gemini-3.5-transcribe-live` with optional `language`.                                                                                                                                 |
| Saved Bedrock provider | Nova Sonic defaults to `amazon.nova-2-5-sonic`.                                                                                                                                                                |
| Saved OpenAI provider  | Without a custom URL, use `gpt-live-transcribe` and optional `language`. With a custom URL, specify the LiteLLM deployment alias and `transport` (`live` or `file`). Use a file-capable deployment for `file`. |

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

## Text to speech

Choose **Voice → Spoken replies** in the terminal or VS Code. Restart voice after saving. The global `voice.tts` setting is independent of transcription, decisions and the chat model. Omit it to use the system voice. Changing providers resets the model, voice and transport while preserving the streaming flag. In JSON, replace `tts` when switching engines and preserve other `voice` fields. Cloud synthesis sends the text read aloud, including progress updates and local spoken answers, to the selected provider. Each line can incur a charge. A failure leaves the reply on screen and never sends it to another provider.

Set `streaming` to `true` (default) to play cloud audio as it arrives. Set it to `false` to wait for the complete audio for each line. Both modes speak completed assistant text. Native engines play directly. For Google Cloud voices that reject streaming, Hooman can request a complete line before playback. Omit `voice.tts.voice` for the operating system default. A speed of `1` means normal pace. Omit unsupported options, including `instructions` for `tts-1` and `tts-1-hd`. Speaking interrupts playback in either mode.

| `provider`   | `connection`                     | Default model and voice                                                     | Other options                                                                                                                                       |
| ------------ | -------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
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

In **Voice → Spoken replies**, choose OpenAI, LiteLLM or Gemini. These engines default to `auto` when `transport` is omitted. Omit `transport` for native, ElevenLabs and Google Cloud Text-to-Speech. Both the CLI and VS Code offer **Speech transport**. Enter the exact model or deployment alias. Names do not determine which API handles the request.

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

## Voice behavior

`readback` enables spoken replies. `speechMode` defaults to `"final"` for short final replies. Choose `"progress"` for occasional spoken updates and final replies during voice tasks. With `readback: false`, both modes stay silent. `foreground` shares the foreground app and window title. `screenshot` samples the focused window during voice and can send a screenshot with a request to a vision-capable model. Titles and images may enter chat history. All three default to `true` during voice chat. Preserve explicit `false` values unless the user requests a change.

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
