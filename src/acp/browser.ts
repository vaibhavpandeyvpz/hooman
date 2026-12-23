import type { AgentContext } from "@agentclientprotocol/sdk";
import type { BrowserPreviewBackend } from "../core/utils/browser.js";

export const OPEN_IN_BROWSER = "open_in_browser";

export type OpenInBrowserParams = {
  sessionId: string;
  url: string;
};

/** The client owns the browser. The preview server handles live reload. */
export function createAcpBrowserPreviewBackend(
  client: Pick<AgentContext, "request">,
  sessionId: string,
): BrowserPreviewBackend {
  return {
    async open(url: string) {
      await client.request(OPEN_IN_BROWSER, {
        sessionId,
        url,
      } satisfies OpenInBrowserParams);
    },
  };
}
