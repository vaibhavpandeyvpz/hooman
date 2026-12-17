// Voice data may only leave the host over HTTPS. Local gateways can use HTTP.
export function supportsOpenAiVoice(p: { provider: string; options: object }) {
  if (p.provider !== "openai") return false;
  if (!("baseURL" in p.options) || !p.options.baseURL) return true;
  const u = URL.parse(String(p.options.baseURL));
  return (
    !!u &&
    !u.username &&
    !u.password &&
    !u.search &&
    !u.hash &&
    (u.protocol === "https:" ||
      (u.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)))
  );
}
