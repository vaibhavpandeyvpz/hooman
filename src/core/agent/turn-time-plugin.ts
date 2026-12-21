import { ContextInjector } from "@strands-agents/sdk/vended-plugins/context-injector";

const localTime = new Intl.DateTimeFormat("en-US", {
  dateStyle: "full",
  timeStyle: "short",
});

/** Strands records one value per user message and reuses it on retries. */
export function createTurnTimePlugin(): ContextInjector {
  return new ContextInjector({
    name: "hooman:turn-time",
    trigger: "userTurn",
    renderContent: async () =>
      `Current local date and time at the start of this turn: ${localTime.format(new Date())}`,
  });
}
