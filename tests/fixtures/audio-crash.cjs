// Exercise real IPC shutdown, including diagnostics split across writes.
const { writeSync } = require("node:fs");
const mode = process.argv[2];
let cpu = false;
const frames = [];
function crash() {
  if (mode !== "unknown") {
    writeSync(2, "CUDA error: out of memory\n");
    if (mode !== "oom") {
      writeSync(2, "cuMemAddress");
      writeSync(2, "Reserve(&pool_addr, CUDA_POOL_VMM_MAX_SIZE, 0, 0, 0)\n");
    }
  }
  process.exit(1);
}
process.on("message", ({ type, id = 0, device, samples }) => {
  if (type === "load") {
    cpu = device === "cpu";
    if (!cpu && mode === "load") crash();
    process.send({ id, result: cpu ? "cpu" : "cuda" });
  } else if (type === "speak") {
    if (!cpu && mode === "partial")
      return process.send({ id, data: new Uint8Array([1]) }, crash);
    if (!cpu) crash();
    process.send({ id, data: new Uint8Array([2]) });
    process.send({ id });
  } else if (type === "append") {
    frames.push(...samples);
    if (!cpu && mode === "append" && frames.length > 2) crash();
    process.send({ id });
  } else if (type === "commit") {
    if (!cpu && mode === "commit") crash();
    process.send({ id, result: frames.splice(0).join(",") });
  }
});
