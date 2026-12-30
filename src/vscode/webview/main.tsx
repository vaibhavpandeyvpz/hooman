import { render } from "solid-js/web";
import App from "./App";
import { post } from "./lib/vscode-api";
import "./index.css";

const root = document.getElementById("root");
if (root) {
  render(
    () => (
      <App
        commands={[
          {
            name: "trust",
            description: "Manage Workspace Trust in VS Code",
            run: () => post({ type: "manageWorkspaceTrust" }),
          },
        ]}
      />
    ),
    root,
  );
}
