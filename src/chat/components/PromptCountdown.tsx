import { useEffect, useState } from "react";
import { Text } from "ink";
import { theme } from "../../core/theme.js";

export function PromptCountdown({
  expiresAt,
  action,
}: {
  expiresAt: number;
  action: string;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  return (
    <Text color={theme.muted}>
      {action} in {Math.max(0, Math.ceil((expiresAt - now) / 1000))}s
    </Text>
  );
}
