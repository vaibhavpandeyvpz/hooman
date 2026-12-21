import { render } from "solid-js/web";
import App from "./App";
import { run, start } from "./controller";
import "./styles.css";

render(() => <App />, document.getElementById("root")!);
run(start());
