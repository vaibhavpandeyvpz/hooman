# Voice and transcription

Edit the global `config.json` in `HOOMAN_HOME` (default `~/.hooman`). Project overlays reject both keys. In VS Code choose **Hooman: Open settings… → Open Hooman configuration → Voice**. Choose **Set default** to switch to a saved model. To change a model, choose **Edit** beside it. To add one, pick a provider under **Add a model**. After editing, choose **Save and use**, save the document and restart voice. In the CLI use `hooman config` → **Voice**. Use `/voice test` for one utterance when the user wants to test the microphone.

Saved providers can use references such as `${secret:openai:api-key}` in their API key or AWS credential fields. Direct transcription models use `apiKey` too. Keep `credentialsFile` as a file path.

## Defaults

This fragment shows the effective defaults. Merge only the requested fields into the existing config. Leave an explicit model selection intact unless asked to switch. Omitting `transcriptions` selects this model. No microphone starts automatically.

```json
{
  "voice": {
    "readback": true,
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

## Choosing a provider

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

Example entries for direct OpenAI and a saved proxy named `LiteLLM OpenAI`. Include only entries with a configured credential or provider.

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
      "name": "Proxy captions",
      "provider": "LiteLLM OpenAI",
      "options": { "model": "speech-deployment", "transport": "live" },
      "default": false
    }
  ]
}
```

## Text to speech

Choose **Voice → Text to speech** in the terminal or VS Code. Restart voice after saving. The global `voice.tts` setting is independent of transcription, decisions and the chat model. Omit it to use the system voice. Cloud synthesis sends the text read aloud, including progress updates and local spoken answers, to the selected provider. Each line can incur a charge. A failure leaves the reply on screen and never sends it to another provider.

Set `streaming` to `true` (default) to play cloud audio as it arrives. Set it to `false` to wait for the complete audio for each line. Both modes speak completed assistant text. Native engines play directly. Speaking interrupts playback in either mode.

| `provider`   | `connection`                     | Default model and voice                                                     | Other options                                                                                                                                   |
| ------------ | -------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `native`     | Omit                             | `system` and OS default                                                     | Optional installed SAPI description, macOS voice name or eSpeak voice code. Approximate speed 0.5–2.                                            |
| `openai`     | Saved OpenAI name                | `gpt-4o-mini-tts`, `alloy`                                                  | Speed 0.25–4. Use `instructions` on models that support them.                                                                                   |
| `litellm`    | Saved OpenAI gateway name        | Set `model` to the speech deployment alias and `voice` to a supported voice | Requires OpenAI-compatible PCM output. Speed and instructions depend on the deployment.                                                         |
| `google`     | Saved Google ADC name            | `Chirp3-HD`, `Kore`                                                         | Set `language` (default `en-US`) and speed 0.5–2. For `en-US-Neural2-F`, use model `Neural2` and voice `F`. Only Chirp3-HD streams here.        |
| `gemini`     | Saved Google API key or ADC name | `gemini-3.8-flash-tts`, `Kore`                                              | Describe pacing or tone in `instructions`.                                                                                                      |
| `elevenlabs` | Omit                             | `eleven_flash_v2_5`, voice ID `JBFqnCBsd6RMkjVDRZzb`                        | Speed 0.7–1.2. Optional `stability`, `similarityBoost` and `style` from 0 to 1. `secret` defaults to the Hooman reference `elevenlabs:api-key`. |

For example, merge this setting into the existing global voice configuration, replacing the connection name with your saved provider's name.

```json
{
  "voice": {
    "tts": {
      "provider": "openai",
      "connection": "OpenAI",
      "model": "gpt-4o-mini-tts",
      "voice": "coral",
      "speed": 1.1,
      "streaming": true
    }
  }
}
```

## Voice behavior

`readback` enables spoken replies. `speechMode` defaults to `"final"` for short final replies. Choose `"progress"` for occasional spoken updates and final replies during voice tasks. With `readback: false`, both modes stay silent. `foreground` shares the foreground app and window title. `screenshot` samples the focused window during voice and can send a screenshot with a request to a vision-capable model. Titles and images may enter chat history. All three default to `true` during voice chat. Preserve explicit `false` values unless the user requests a change.

## Voice decisions

In global voice settings choose a saved provider and enter its decision model. Restart voice to apply. Omit `voice.decision` to send requests straight to chat. Legacy `voice.shortcuts` phrase lists are ignored.

- Google Cloud ADC uses `gemini-decision-2` in global, us or eu. A saved Google API key uses the Gemini Developer API.
- Direct OpenAI uses `gpt-6-luna`.
- LiteLLM uses a saved OpenAI provider with a gateway base URL and the exact deployment alias. For example, if your provider is named LiteLLM OpenAI and exposes openai-gpt-6-luna, merge this into your global settings.

```json
{
  "voice": {
    "decision": { "provider": "LiteLLM OpenAI", "model": "openai-gpt-6-luna" }
  }
}
```

The decision provider receives confirmed transcripts, including those from local transcription. Audio, screenshots, window titles and conversation history stay out of the decision request. Microphone tests bypass decisions. A standalone request can cancel work, turn off listening, identify the active window or check for visible changes with the corresponding sharing setting enabled.

Voice decisions can cancel work, stop listening or request a single foreground action through the `computer` tool. Supported browsers accept navigation, scrolling, tab, zoom and Find shortcuts. The regular `browser` tool stays available to the agent. Tool visibility and approvals still apply.

Enable **Share control labels for named clicks** (`voice.controls`, off by default) together with foreground sharing and a decision provider. While idle in Agent mode, Hooman reads the focused app’s accessibility tree during speech. It sends up to 32 control labels and roles with the confirmed transcript in the same decision request. Labels may contain private text, even with screenshots off. Hooman skips duplicate labels, rechecks the window and selected control before clicking and uses no fuzzy text matching. Ambiguous or unavailable choices go to chat.

Use the mic button or `/voice off` to stop listening independently of the model.
