import test from "node:test";
import assert from "node:assert/strict";
import {
  MicProcessor,
  PlaybackReference,
} from "../src/core/voice/audio/processing.js";
import { NativePlayer, waveToPcm } from "../src/core/tts/playback/native.js";
import {
  SpeechDetector,
  coherentFrame,
} from "../src/core/voice/audio/input.js";
import buildVad, { VADMode, VADEvent } from "@ozymandiasthegreat/vad";

test("speaker reference handles fragmented writes, underruns and interruption", () => {
  const fifo = new PlaybackReference();
  const frame = new Float32Array(960);
  fifo.push(Buffer.from([0]));
  fifo.push(Buffer.from([32, 0, 224]));
  fifo.read(frame);
  assert.deepEqual([...frame.slice(0, 5)], [0.5, 0, -0.5, 0, 0]);
  fifo.push(Buffer.alloc(960, 127));
  fifo.push(null);
  fifo.read(frame);
  assert.ok(frame.every((x) => x === 0));
});

test("speaker history survives a buffered burst and lets independent speech through", () => {
  const playback = new PlaybackReference();
  let seed = 11;
  const pcm = Buffer.alloc(960 * 24);
  for (let i = 0; i < pcm.length; i += 2)
    pcm.writeInt16LE(
      Math.round(
        ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 12000,
      ),
      i,
    );
  playback.push(pcm.subarray(0, 107));
  playback.push(pcm.subarray(107));
  const echo = Int16Array.from(
    { length: 320 },
    (_, i) => pcm.readInt16LE(2 * Math.floor(i * 1.5)) * 0.37,
  );
  const mixed = echo.map((sample, i) => sample + 4000 * Math.sin(i * 0.12));
  assert.equal(playback.guard.matches(echo), true);
  assert.equal(playback.guard.matches(mixed), false);
  playback.push(Buffer.alloc(960 * 55));
  assert.equal(playback.guard.matches(echo), true);
  for (let i = 0; i < 101; i++) playback.guard.matches(new Int16Array(320));
  assert.equal(playback.guard.matches(echo), false);
});

test("broadband clicks and hum cannot qualify as sustained voiced audio", () => {
  let seed = 17;
  const frames = Array.from({ length: 200 }, (_, k) =>
    Int16Array.from({ length: 320 }, (_, j) => {
      const i = 320 * k + j;
      return (
        ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) *
          (i % 6000 < 180 ? 8500 : 900) +
        315 * Math.sin((i * 2 * Math.PI * 90) / 16000)
      );
    }),
  );
  let consecutive = 0;
  for (const frame of frames) {
    consecutive = coherentFrame(frame) ? consecutive + 1 : 0;
    assert.ok(consecutive < 5);
    assert.ok(
      coherentFrame(frame.map((x, i) => x + 5000 * Math.sin(i * 0.16))),
    );
  }
});

test("RNNoise attenuates sustained noise without changing the 16 kHz frame size", async () => {
  const p = await MicProcessor.open();
  try {
    let seed = 17,
      input = 0,
      output = 0;
    for (let k = 0; k < 100; k++) {
      const mic = Int16Array.from(
        { length: 320 },
        () => 1000 * ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5),
      );
      const filtered = p.process(mic);
      assert.equal(filtered.length, 320);
      if (k > 50)
        for (let i = 0; i < 320; i++) {
          input += mic[i]! ** 2;
          output += filtered[i]! ** 2;
        }
    }
    assert.ok(output < input / 10);
  } finally {
    p.close();
  }
});

test("WAV synthesis handles a streaming WAV with an unknown length", () => {
  const wav = Buffer.alloc(44 + 4410);
  wav.write("fmt ", 12);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(22050, 24);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(0x7fffffff, 40);
  wav.writeInt16LE(1234, 44);
  const pcm = waveToPcm(wav);
  assert.equal(pcm.length, 4800);
  assert.equal(pcm.readInt16LE(), 1234);
});

test(
  "AEC3 suppresses delayed SAPI playback while identical unreferenced speech opens the mic",
  { skip: process.platform !== "win32" },
  async () => {
    // Render in memory. No speaker, microphone or network access.
    let data: Buffer | undefined;
    const player = new NativePlayer(
      {},
      "win32",
      undefined,
      undefined,
      (pcm) => {
        data = pcm;
      },
    );
    try {
      const ok = await new Promise<boolean>((resolve) =>
        player.play(
          "Calculator is open. What would you like me to do next?",
          resolve,
        ),
      );
      assert.ok(ok && data);
    } finally {
      player.stop();
    }
    const VAD = await buildVad();
    async function measure(pcm: Buffer, echo: boolean) {
      const p = await MicProcessor.open();
      const vad = new VAD(VADMode.AGGRESSIVE, 16000);
      const detector = new SpeechDetector();
      let energy = 0,
        run = 0,
        longest = 0;
      try {
        for (let k = 0; k < Math.floor(pcm.length / 960) + 15; k++) {
          if (echo) p.playback.push(pcm.subarray(k * 960, k * 960 + 960));
          const mic = Int16Array.from({ length: 320 }, (_, i) => {
            const pos = (k - 5) * 960 + 2 * Math.floor(1.5 * i);
            return pos >= 0 && pos + 2 <= pcm.length
              ? 0.5 * pcm.readInt16LE(pos)
              : 0;
          });
          const clean = p.process(mic);
          const voice = detector.frame(
            clean,
            vad.processFrame(clean) === VADEvent.VOICE,
          );
          run = voice ? run + 1 : 0;
          longest = Math.max(run, longest);
          if (k > 35) for (const x of clean) energy += x * x;
        }
        return { energy, longest };
      } finally {
        vad.destroy();
        p.close();
      }
    }
    const speech = await measure(data, false);
    const echo = await measure(data, true);
    assert.ok(speech.longest >= 3);
    assert.ok(echo.energy < speech.energy / 10);
    assert.ok(echo.longest < 3);
  },
);
