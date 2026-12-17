#!/usr/bin/env node

import { fileURLToPath } from "node:url";
import { runCli } from "./cli/index.js";

await runCli(process.argv, fileURLToPath(import.meta.url));
