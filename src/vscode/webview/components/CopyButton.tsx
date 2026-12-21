import { createSignal, onCleanup, Show } from "solid-js";
import { Check, Copy, CircleAlert } from "lucide-solid";

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Clipboard access may be disabled in a VS Code webview.
    const area = document.createElement("textarea");
    const previous = document.activeElement;
    try {
      area.value = text;
      area.readOnly = true;
      area.style.cssText = "position:fixed;opacity:0";
      document.body.append(area);
      area.select();
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      area.remove();
      if (previous instanceof HTMLElement)
        previous.focus({ preventScroll: true });
    }
  }
}

export default function CopyButton(props: {
  text: string;
  label: string;
  visibleLabel?: boolean;
}) {
  const [feedback, setFeedback] = createSignal("");
  let timer: number | undefined;
  onCleanup(() => clearTimeout(timer));
  const copy = async () => {
    const ok = await copyText(props.text);
    setFeedback(ok ? "Copied" : "Copy failed");
    clearTimeout(timer);
    timer = window.setTimeout(() => setFeedback(""), 1500);
  };
  return (
    <button
      type="button"
      class="chat-action"
      title={feedback() || props.label}
      aria-label={feedback() || props.label}
      onClick={copy}
    >
      <Show when={feedback()} fallback={<Copy size={14} />}>
        {feedback() === "Copied" ? (
          <Check size={14} class="text-success" />
        ) : (
          <CircleAlert size={14} class="text-error" />
        )}
      </Show>
      <span aria-live="polite" classList={{ "sr-only": !props.visibleLabel }}>
        {feedback() || (props.visibleLabel ? "Copy" : "")}
      </span>
    </button>
  );
}
