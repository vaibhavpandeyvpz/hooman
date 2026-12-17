import { parentPort, workerData } from "node:worker_threads";
import { local } from "./recognizer.js";

// Native ONNX initialization and decode must never stall capture or barge-in.
const port = parentPort!;
const engine = await local(
  workerData.options,
  (type, text) => port.postMessage({ type, text }),
  new AbortController().signal,
);
port.on("message", async (frame: Int16Array | "reset" | "finish") => {
  if (frame === "reset") {
    engine.reset();
    port.postMessage({ type: "reset" });
  } else if (frame === "finish")
    port.postMessage({ type: "final", text: await engine.commit() });
  else engine.send(frame);
});
port.postMessage({ type: "ready", text: engine.device });
