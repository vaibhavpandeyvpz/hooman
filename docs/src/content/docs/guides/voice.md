---
title: Voice chat
description: Test your microphone, steer a running task, and configure local or cloud transcription in Hooman CLI and VS Code.
---

Speak a request in an interactive CLI chat or a local VS Code window. Hooman starts with the microphone off. The default speech model runs locally and works independently of your [chat model](/hooman/guides/configuration/models/).

:::caution[Before starting voice chat]
By default, Hooman reads short replies aloud and can send the foreground app, window title and focused-window screenshots to your chat model. To turn these off, set `readback`, `foreground` and `screenshot` to `false` in [global configuration](#global-configuration). The microphone stays off until you start it.
:::

Saved providers can use references such as `${secret:openai:api-key}` in their API key or AWS credential fields. Direct transcription models use `apiKey` too. Keep `credentialsFile` as a file path.

## Try it first

1. Open `hooman chat` or the Hooman chat panel in VS Code. Type **`/voice test`** to transcribe one utterance without submitting a task. The first local test downloads about 259 MB. If you selected a cloud provider, the test sends audio to that service.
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

## Choose a transcription model

- **CLI** — Run `hooman config` or enter `/config` in chat, then select **Voice**.
- **VS Code** — Run **Hooman: Open settings…** and select **Open Hooman configuration → Voice**. Choose **Set default** to switch to a saved model. To change a model, choose **Edit** beside it. To add one, pick a provider under **Add a model**. After editing, choose **Save and use** and save the document. From a project config, click **Open global configuration** first.

Stop and restart voice after changing settings. The chat model can stay the same.

### Local recognition

The default Sherpa-ONNX **Zipformer Multilingual** model recognizes Arabic, English, Indonesian, Japanese, Russian, Thai, Vietnamese and Chinese. It runs on CPU with two threads. Hooman downloads and verifies the model on first use. You can also select English, compact English 20M or a compatible custom streaming transducer.

For a custom model, select **Custom folder** and set `modelDir` to an absolute directory containing `encoder.onnx`, `decoder.onnx`, `joiner.onnx` and `tokens.txt`. Set `model` to `custom` and omit `language`. For bundled models, choose a matching language. CPU thread counts range from 1 to 64.

| Device | Behavior                                                                                                                                                   |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cpu`  | Default on Windows, macOS and Linux.                                                                                                                       |
| `auto` | Use an installed CUDA runtime when detected, otherwise CPU. No GPU download.                                                                               |
| `cuda` | On Windows or Linux x64 with a compatible NVIDIA driver, download the verified runtime on first use. Allow about 2 GB of downloads and 6 GB of free space. |

### Cloud recognition

Cloud providers receive microphone audio, including during `/voice test`. Use [saved credentials](/hooman/guides/credentials/) for keys. For example, run `hooman secret create deepgram:api-key` and enter the key at the prompt. Set `options.apiKey` to `${secret:deepgram:api-key}`.

| Provider                       | How to configure it                                                                                                                                                                                                                                           |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Google Cloud Speech-to-Text V2 | Choose `google-cloud` and enter a project. Defaults are `global`, `long` and `en-US`. Leave `credentialsFile` blank for Application Default Credentials or supply a service account JSON path.                                                                |
| Gemini Live                    | Select a saved [Google provider](/hooman/guides/configuration/models/google/) using Vertex AI or the Gemini Developer API. The default is `gemini-3.5-transcribe-live`.                                                                                       |
| OpenAI                         | Choose a saved direct OpenAI provider or use `openai` with `apiKey` set to `${secret:openai:api-key}`. The default is `gpt-live-transcribe`.                                                                                                                            |
| Deepgram                       | Choose `deepgram` with `apiKey` set to `${secret:deepgram:api-key}`. Defaults are `nova-3` and `multi`.                                                                                                                                                                 |
| Amazon Nova Sonic              | Select a saved [Bedrock provider](/hooman/guides/configuration/models/bedrock/) with a region and signing credentials. The default is `amazon.nova-2-5-sonic`. Hooman uses the user transcript and discards generated replies, which can still incur charges. |
| LiteLLM                        | Select a saved OpenAI-compatible provider with a proxy URL. Enter the deployment alias as `model`. Set `transport` to `live` for streaming captions or `file` for a WAV upload after each utterance.                                                          |

## Global configuration

Merge the following fields into your [global config](/hooman/guides/configuration/) at `~/.hooman/config.json` or `$HOOMAN_HOME/config.json`. Project overlays reject `transcriptions` and `voice`. The example makes the local defaults explicit and adds two optional spoken shortcuts.

```json
{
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
  ],
  "voice": {
    "readback": true,
    "foreground": true,
    "screenshot": true,
    "shortcuts": {
      "cancel": ["cancel task"],
      "off": ["stop listening"]
    }
  }
}
```

Omit `transcriptions` to use the local default. If present, the array must contain at least one entry with a unique name. Mark at most one entry as default. Otherwise Hooman uses the first. To use a saved provider, put its exact name in `provider` and its speech model or deployment in `options.model`.

## Spoken shortcuts

No spoken phrases are reserved by default. Assign a list of phrases in your language to each shortcut you want. Matching ignores case, repeated whitespace and trailing punctuation.

- `cancel` interrupts the current task and keeps listening. `off` stops listening and lets accepted work continue.
- `window` reports the foreground app and title locally when window context is enabled. `changes` compares the focused window with its recent reference image when screen context is active.
- `scrollUp` and `scrollDown` can scroll a single recent [managed browser session](/hooman/guides/browser/) directly, subject to normal approvals. The managed tab may differ from the foreground window.

## Privacy and playback

Local recognition keeps microphone audio on your device. Submitted transcripts enter chat history and go to the configured chat model, which may be remote. All three options below are enabled by default during voice chat. Set any option to `false` to disable it.

- **Read replies aloud** (`readback`) uses Windows SAPI, macOS `say` or Linux `/usr/bin/espeak`. Speak to interrupt playback. Use headphones to reduce echo.
- **Share foreground window details** (`foreground`) lets the chat model receive app names and window titles. This option alone captures no images.
- **Share screenshots** (`screenshot`) continuously samples the focused window and can send a recent image to an image-capable chat model. When a usable image is unavailable, the request continues as text.

Window titles and images can enter chat history. Stop listening before opening sensitive content.

## Troubleshooting

- **No microphone input** — Check the default input device and microphone permission for the local CLI process. Try `/voice test` again.
- **Voice unavailable in VS Code** — Use a local desktop window. Remote and web windows cannot start capture. If you configured a custom ACP CLI, check that it supports voice. Switching chat tabs or hiding the chat view stops listening.
- **Model installation fails** — Check free space and access to the download. Local archives need `tar` with bzip2 support. On Linux, CUDA installation also needs `unzip`.
- **Listening stopped** — Hooman stops after five minutes of inactivity. After 30 seconds of continuous sound it stops capture and discards the unfinished utterance. Restart voice and try a shorter request.
