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
| OpenAI                         | Choose a saved direct OpenAI provider or use `openai` with `apiKey` set to `${secret:openai:api-key}`. The default is `gpt-live-transcribe`.                                                                                                                  |
| Deepgram                       | Choose `deepgram` with `apiKey` set to `${secret:deepgram:api-key}`. Defaults are `nova-3` and `multi`.                                                                                                                                                       |
| Amazon Nova Sonic              | Select a saved [Bedrock provider](/hooman/guides/configuration/models/bedrock/) with a region and signing credentials. The default is `amazon.nova-2-5-sonic`. Hooman uses the user transcript and discards generated replies, which can still incur charges. |
| LiteLLM                        | Select a saved OpenAI-compatible provider with a proxy URL. Enter the deployment alias as `model`. Set `transport` to `live` for streaming captions or `file` for a WAV upload after each utterance.                                                          |

## Global configuration

Merge the following fields into your [global config](/hooman/guides/configuration/) at `~/.hooman/config.json` or `$HOOMAN_HOME/config.json`. Project overlays reject `transcriptions` and `voice`. The example makes the local defaults explicit.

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
    "screenshot": true
  }
}
```

Omit `transcriptions` to use the local default. If present, the array must contain at least one entry with a unique name. Mark at most one entry as default. Otherwise Hooman uses the first. To use a saved provider, put its exact name in `provider` and its speech model or deployment in `options.model`.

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

## Privacy and playback

Local recognition keeps microphone audio on your device. Submitted transcripts enter chat history and go to the configured chat model, which may be remote. All three options below are enabled by default during voice chat. Set any option to `false` to disable it.

- **Spoken replies** defaults to native playback through Windows SAPI, macOS `say`, or Linux `espeak-ng` or `espeak`. Select **Text to speech** to configure voice, speed and streaming (on by default) or choose OpenAI, LiteLLM, Google Cloud, Gemini or ElevenLabs. Cloud providers receive the spoken text. Choose **Off**, **Final replies only** (default), or **Progress and final replies**. Set `voice.readback` to `false` for silence. With readback on, set `voice.speechMode` to `"progress"` for brief updates during voice tasks or `"final"` for final replies only. Restart voice after saving. Speak to interrupt playback. Headphones help reduce echo and keep replies private.
- **Share foreground window details** (`foreground`) lets the chat model receive app names and window titles. This option alone captures no images.
- **Share screenshots** (`screenshot`) continuously samples the focused window and can send a recent image to an image-capable chat model. When a usable image is unavailable, the request continues as text.

In progress mode, Hooman speaks short assistant updates when the model provides them before tool calls, at most once every seven seconds. A final reply replaces any waiting update. Quick desktop actions stay quiet. Native playback requires no extra API calls. Typed requests stay silent.

Window titles and images can enter chat history. Stop listening before opening sensitive content.

## Troubleshooting

- **No microphone input** — Check the default input device and microphone permission for the local CLI process. Try `/voice test` again.
- **Voice unavailable in VS Code** — Use a local desktop window. Remote and web windows cannot start capture. If you configured a custom ACP CLI, check that it supports voice. Switching chat tabs or hiding the chat view stops listening.
- **Model installation fails** — Check free space and access to the download. Local archives need `tar` with bzip2 support. On Linux, CUDA installation also needs `unzip`.
- **Listening stopped** — Hooman stops after five minutes of inactivity. After 30 seconds of continuous sound it stops capture and discards the unfinished utterance. Restart voice and try a shorter request.
