import { readBundledPrompt } from "./bundled.js";
import { displayGoal } from "./goal.js";

const init = readBundledPrompt("static", "init.md");
export function initPrompt(args: string) {
  return args ? `${init}\n\n${args}` : init;
}

export function skillCommandPrompt(name: string, args: string): string {
  const run = `Run the "${name}" skill: activate it with the \`skills\` tool (skill_name: "${name}") and follow its instructions.`;
  const input = args.trim();
  return input ? `${run}\n\nInput:\n${input}` : run;
}

// Only reverse the exact expansions generated above. Sessions may have moved
// between systems with different checkout line endings.
export function commandText(text: string) {
  if (text.startsWith('Run the "')) {
    const name = /^Run the "([a-z0-9][a-z0-9_-]*)" skill:/.exec(text)?.[1];
    if (name) {
      const run = skillCommandPrompt(name, "");
      if (text === run) return "/" + name;
      const prefix = run + "\n\nInput:\n";
      if (text.startsWith(prefix))
        return "/" + name + " " + text.slice(prefix.length);
    }
  }
  if (text.startsWith(init.slice(0, 40))) {
    const prompt = init.replaceAll("\r\n", "\n");
    const input = text.replaceAll("\r\n", "\n");
    if (input === prompt) return "/init";
    if (input.startsWith(prompt + "\n\n"))
      return "/init " + input.slice(prompt.length + 2);
  }
  return displayGoal(text) ?? text;
}
