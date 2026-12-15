# Desktop use with ComputerMate

ComputerMate sends real input to the current desktop. Before acting, identify the requested app and window. Use a window or region capture when the available tools support it; avoid collecting unrelated windows, notifications, or credentials. If permissions block observation, stop and report which operation failed rather than sending input blindly.

## Enter text in a native app

1. Inspect the target window and locate the labeled field. If focus is elsewhere, bring the intended window forward and observe it again.
2. Click the field and verify its caret or focus indicator before typing the requested text. Do not assume that clicking also cleared an existing value.
3. Read back the visible field value. A successful type call only means input was sent; it doesn't prove the intended field received it. Filling a field is not permission to send or publish it.

## Save a document through a native dialog

After invoking Save As, identify the dialog by its title, not by where it appeared last time. Verify the folder and filename before choosing Save. If an unexpected overwrite prompt appears, stop before replacing anything. On return to the document, check the title or saved file at the requested destination; a closed dialog alone can also mean Cancel.

## Recover after a missed click

Stop sending input. Take a fresh capture and check whether focus, display, scaling, or dialog position changed. A point in a cropped image is relative to the crop, not necessarily to the desktop: use the coordinate system specified by the active tool. If you can't map the target unambiguously, don't guess. After one corrected action, inspect the result before continuing.
