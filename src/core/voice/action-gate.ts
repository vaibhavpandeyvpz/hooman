// The SDK checks steering once per tool. A browser or desktop tool may
// contain several actions, so recheck between native calls as well.
export interface SpeechGate {
  readonly listening: boolean;
  readonly hearing?: Promise<void>;
  readonly hasPending: boolean;
}
const gates = new WeakMap<object, SpeechGate>();
export function bindSpeechGate(agent: object, gate: SpeechGate) {
  gates.set(agent, gate);
}
export function actionGate(agent?: object) {
  const gate = agent && gates.get(agent);
  return gate?.listening ? gate : undefined;
}
// A native batch may contain at most one mutating action and its immediately
// following observations. Recheck speech before every subsequent action.
export function guardedBatches<T>(
  commands: readonly T[],
  observe: (command: T) => boolean,
) {
  const groups: T[][] = [];
  for (const cmd of commands) {
    const group = groups.at(-1);
    if (group && observe(cmd)) group.push(cmd);
    else groups.push([cmd]);
  }
  return groups;
}
export async function canDispatch(gate: SpeechGate, signal: AbortSignal) {
  while (gate.hearing) {
    signal.throwIfAborted();
    const hold = gate.hearing;
    await new Promise<void>((resolve, reject) => {
      const abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      void hold.then(() => {
        signal.removeEventListener("abort", abort);
        resolve();
      });
    });
  }
  signal.throwIfAborted();
  return !gate.hasPending;
}
