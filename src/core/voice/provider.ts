// Voice data may only leave the host over HTTPS. Local gateways can use HTTP.
export function supportsOpenAiVoice(provider: {
  provider: string;
  options: object;
}) {
  if (provider.provider !== "openai") return false;
  if (!("baseURL" in provider.options) || !provider.options.baseURL)
    return true;
  const u = URL.parse(String(provider.options.baseURL));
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
