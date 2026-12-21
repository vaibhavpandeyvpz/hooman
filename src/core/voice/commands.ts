export function parseVoiceCommand(text: string) {
  const match = text.trim().match(/^\/voice(?:\s+(on|off|test))?$/i);
  return match ? (match[1]?.toLowerCase() ?? "toggle") : undefined;
}
