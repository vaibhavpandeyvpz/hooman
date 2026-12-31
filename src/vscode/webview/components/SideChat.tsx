import { Show } from "solid-js";
import { activeTab, changeSide, closeSide, sessionState } from "../store";
import { sideMessages } from "../../../core/side/types";
import { TranscriptView } from "./SubagentTranscript";
import Composer from "./Composer";
import StatusStrip from "./StatusStrip";

export default function SideChat() {
  const side = () => sessionState().side;
  const mainStatus = () =>
    (activeTab()?.pendingPermissions ?? 0) > side().permissions.length
      ? "Main needs your input"
      : sessionState().busy
        ? "Main working"
        : "Main idle";
  return (
    <TranscriptView
      title="Side chat"
      permissions={side().permissions}
      subtitle={"Shared workspace · " + mainStatus()}
      messages={sideMessages(side().exchanges, side().pending)}
      empty={
        side().request
          ? "Opening side chat…"
          : "Messages stay here until you send them to main. Tools work in the same workspace."
      }
      onClose={closeSide}
      onHandoff={
        side().request || side().review !== undefined
          ? undefined
          : (text) => changeSide({ review: text })
      }
    >
      <div class="turn-status">
        <StatusStrip side />
        <Show when={side().error}>
          <div class="text-error text-xs break-words mx-2.5 mb-2" role="alert">
            {side().error}
          </div>
        </Show>
      </div>
      <div class="compose">
        <Composer side />
      </div>
    </TranscriptView>
  );
}
