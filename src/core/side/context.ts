import { AsyncLocalStorage } from "node:async_hooks";

// Tools and nested delegations share session backends, but their prompts must
// be routed to the turn that asked for them, even while main is running.
export const sideTurn = new AsyncLocalStorage<string>();
