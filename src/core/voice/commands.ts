export function parseVoiceCommand(text: string) {
  const match = text.trim().match(/^\/voice(?:\s+(on|off|test))?$/i);
  return match ? (match[1]?.toLowerCase() ?? "toggle") : undefined;
}

type Shortcuts = NonNullable<import("./types.js").VoiceSettings["shortcuts"]>;
const normalize = (value: string) =>
  value
    .normalize("NFKC")
    .trim()
    .replace(/\p{P}+$/u, "")
    .trim()
    .replace(/\s+/gu, " ")
    .toLowerCase();

export function shortcut(text: string, shortcuts: Shortcuts = {}) {
  const heard = normalize(text);
  if (!heard) return;
  for (const action of Object.keys(shortcuts) as (keyof Shortcuts)[]) {
    if (shortcuts[action]?.some((phrase) => normalize(phrase) === heard))
      return action;
  }
}
