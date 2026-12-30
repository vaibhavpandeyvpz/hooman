# Browser and terminal in Hooman Desktop

Desktop uses Electron and a sandboxed SolidJS renderer on macOS, Windows and Linux. Each project owns its terminals, and each chat has its own browser. A terminal that the user opens stays separate from agent jobs and their approval flow.

## Terminal

The main process owns the pseudoterminal through [node-pty](https://github.com/microsoft/node-pty). It starts the shell in the selected project and manages its lifetime. The renderer uses [xterm.js](https://github.com/xtermjs/xterm.js) for keyboard input, scrollback, resizing and search.

Large builds can produce output faster than the renderer can display it. The renderer acknowledges output in the xterm write callback. High and low watermarks let the main process pause and resume the producer as the queue fills and drains. See [xterm flow control](https://xtermjs.org/docs/guides/flowcontrol/).

## Browser

[WebContentsView](https://www.electronjs.org/docs/latest/api/web-contents-view) gives the browser its own navigation history and lifecycle. The privileged preload belongs only to the host. The native browser view sits above the renderer, so Desktop must keep it aligned with the pane and hide it when an overlay opens. See Electron’s [embedding](https://www.electronjs.org/docs/latest/tutorial/web-embeds) and [security](https://www.electronjs.org/docs/latest/tutorial/security) guides.

## Release checks

Run the [desktop checks](README.md#verify) on each target OS and repeat the smoke test against the packaged executable.

- Verify that a command writes to the selected project, output survives hiding the shell and closing a project releases its terminals.
- Check that node-pty loads outside the ASAR and macOS can execute spawn-helper. Test a large build, Ctrl+C, an interactive editor, Unicode input and resizing.
- Check browser live updates, blocked off-origin preview navigation, chat switching, open dialogs and window resizing.
