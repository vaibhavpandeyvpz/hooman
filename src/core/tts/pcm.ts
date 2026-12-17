import { PvSpeaker } from "@picovoice/pvspeaker-node";
import { setTimeout as delay } from "node:timers/promises";

// flush blocks until playback finishes. Isolate it so barge-in can kill
// the device immediately without waiting on the main event loop.
const speaker = new PvSpeaker(24000, 16, { bufferSizeSecs: 1 });
try {
  speaker.start();
  let carry: Buffer | undefined;
  for await (const chunk of process.stdin) {
    const data = carry ? Buffer.concat([carry, chunk]) : (chunk as Buffer);
    const end = data.length & ~1;
    carry = data.length === end ? undefined : data.subarray(end);
    let offset = 0;
    while (offset < end) {
      const frame = data.subarray(offset, Math.min(offset + 12000, end));
      const samples = speaker.write(Uint8Array.from(frame).buffer);
      offset += 2 * samples;
      if (samples * 2 < frame.length) await delay(10);
    }
  }
  if (carry) throw Error("Truncated PCM");
  speaker.flush();
} finally {
  if (speaker.isStarted) speaker.stop();
  speaker.release();
}
