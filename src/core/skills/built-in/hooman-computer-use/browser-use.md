# Browser use with Playwright

Start with the intended tab and URL, then take an accessibility snapshot. Choose controls by their role and label; when a tool requires a reference, use the one from the latest snapshot. After navigation or a re-render, take another snapshot rather than retrying an old reference. In extension mode, leave unrelated tabs alone.

## Check a form without submitting real data

In a local test page, Playwright's snapshot exposed a textbox named **Name**, a **Preview** button, and a status region. Previewing with the textbox empty showed **Name required**; filling it with **Example** and previewing again showed **Ready**. The changed status, not the successful click, established the result.

For a similar check, use a preview or test form, exercise one input state at a time, and read the validation message after each action. Don't use a live purchase or message submission just to test validation.

## Verify a link or tab transition

1. Snapshot the starting page and identify the requested link by its label and surrounding section.
2. Follow it once. If the old page hasn't changed, inspect open tabs before clicking again.
3. Check the destination URL and a distinguishing heading. Report both, or report the redirect or error that appeared instead.

## Check a visual defect

Recreate the reported viewport and UI state. Use a snapshot to establish what content is present, then a screenshot to check the actual layout. A button can exist in the accessibility tree and still be clipped. State the viewport and what was visibly clipped or overlapping; don't infer appearance from the snapshot alone.
