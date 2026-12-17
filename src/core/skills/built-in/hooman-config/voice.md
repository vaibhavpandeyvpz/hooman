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

## Voice behavior

`readback` reads short replies aloud. `foreground` shares the foreground app and window title. `screenshot` samples the focused window during voice and can send a screenshot with a request to a vision-capable model. Titles and images may enter chat history. All three default to `true` during voice chat. Preserve explicit `false` values unless the user requests a change.

There are no default spoken commands. In the global JSON, assign arrays of phrases to `cancel`, `off`, `scrollUp`, `scrollDown`, `window` or `changes`. Cancel interrupts the task and keeps listening. Off stops listening and leaves accepted work running.

```json
{
  "voice": {
    "shortcuts": { "cancel": ["cancel task"], "off": ["stop listening"] }
  }
}
```
