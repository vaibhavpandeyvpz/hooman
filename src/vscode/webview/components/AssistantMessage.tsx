import { GitFork } from "lucide-solid";
import { forkChatFromPanel } from "../store";
import { Markdown } from "../lib/markdown";
import CopyButton from "./CopyButton";

export default function AssistantMessage(props: {
  text: string;
  showActions?: boolean;
}) {
  return (
    <div class="group self-stretch min-w-0">
      <Markdown class="self-stretch break-words px-0.5 text-[13px] leading-relaxed">
        {props.text}
      </Markdown>
      {props.showActions ? (
        <div class="mt-1 flex items-center justify-start gap-0.5">
          <CopyButton label="Copy message markdown" text={props.text} />
          <button
            type="button"
            class="chat-action"
            title="Fork chat"
            aria-label="Fork chat"
            onClick={() => forkChatFromPanel()}
          >
            <GitFork size={14} />
          </button>
        </div>
      ) : null}
    </div>
  );
}
