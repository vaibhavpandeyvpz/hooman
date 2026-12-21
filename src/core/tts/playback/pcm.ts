import { PvSpeaker } from "@picovoice/pvspeaker-node";
import { setTimeout as delay } from "node:timers/promises";

// flush blocks until playback finishes. Isolate it so barge-in can kill
// the device immediately without waiting on the main event loop.
const speaker = new PvSpeaker(24000, 16, { bufferSizeSecs: 1 });
try {
  speaker.start();
  let writtenUntil = 0;
  let carry: Buffer | undefined;
  for await (const chunk of process.stdin) {
    const data = carry ? Buffer.concat([carry, chunk]) : (chunk as Buffer);
    const end = data.length & ~1;
    carry = data.length === end ? undefined : data.subarray(end);
    let offset = 0;
    while (offset < end) {
      // Pace the reference against playback, never the synthesis/network rate.
      const lead = writtenUntil - performance.now();
      if (lead > 40) await delay(lead - 40);
      const frame = data.subarray(offset, Math.min(offset + 960, end));
      const samples = speaker.write(Uint8Array.from(frame).buffer);
      if (samples) {
        writtenUntil = Math.max(performance.now(), writtenUntil) + samples / 24;
        process.stdout.write(frame.subarray(0, samples * 2));
      }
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
