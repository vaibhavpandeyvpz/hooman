import { CircleAlert } from "lucide-solid";
import { activeTab, newChatFromPanel, retrySession } from "../store";

export default function SessionLoadError(props: { message: string }) {
  return (
    <div
      role="alert"
      class="flex min-h-0 flex-1 flex-col items-start gap-3 p-4"
    >
      <div class="flex items-center gap-2 font-medium text-error">
        <CircleAlert size={16} />
        {activeTab()?.pending ? "Couldn’t start chat" : "Couldn’t restore chat"}
      </div>
      <div class="scroll-thin min-h-0 max-w-full select-text overflow-auto whitespace-pre-wrap break-words text-[12px] text-foreground [overflow-wrap:anywhere]">
        {props.message}
      </div>
      <div class="flex shrink-0 gap-2">
        <button class="btn btn-primary" onClick={retrySession}>
          Retry
        </button>
        <button class="btn btn-secondary" onClick={newChatFromPanel}>
          New chat
        </button>
      </div>
    </div>
  );
}
