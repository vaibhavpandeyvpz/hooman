/** Strands appState key; matches ACP session option id {@link HOOMAN_YOLO_CONFIG_ID}. */
export const YOLO_STATE_KEY = "hooman.yolo";

type AppStateLike = {
  get(key: string): unknown;
  set(key: string, value: unknown): void;
};

type AgentLike = {
  appState: AppStateLike;
};

const parents = new WeakMap<AgentLike, AgentLike>();

/** Read the live session toggle at each approval, including mid-turn changes. */
export function inheritYolo(child: AgentLike, parent: AgentLike) {
  parents.set(child, parent);
}

export function isYoloEnabled(agent: AgentLike): boolean {
  return (parents.get(agent) ?? agent).appState.get(YOLO_STATE_KEY) === true;
}

export function setYoloEnabled(agent: AgentLike, enabled: boolean): void {
  agent.appState.set(YOLO_STATE_KEY, enabled);
}
