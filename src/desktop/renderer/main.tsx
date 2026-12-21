import { render } from "solid-js/web";
import App from "./App";
import { run, start } from "./controller";
import "./styles.css";

const theme = window.matchMedia("(prefers-color-scheme: light)");
function applyTheme() {
  document.body.className = theme.matches ? "vscode-light" : "vscode-dark";
}
theme.addEventListener("change", applyTheme);
applyTheme();
render(() => <App />, document.getElementById("root")!);
run(start());
