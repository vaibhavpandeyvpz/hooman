import { createEffect, createSignal, onCleanup, onMount } from "solid-js";
import { ChevronDown, ChevronUp, Search, X } from "lucide-solid";

// Highlight the rendered text without replacing nodes owned by the streaming transcript.
export default function Find(props: {
  root: () => HTMLElement | null;
  close: () => void;
}) {
  const [query, setQuery] = createSignal("");
  const [matches, setMatches] = createSignal<Range[]>([]);
  const [index, select] = createSignal(0);
  let input!: HTMLInputElement;
  function search() {
    const needle = query().toLowerCase();
    const root = props.root();
    const ranges: Range[] = [];
    if (root && needle) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const text = node.textContent?.toLowerCase() ?? "";
        if (
          !text.includes(needle) ||
          node.parentElement?.closest(".chat-action, .sr-only") ||
          !node.parentElement?.checkVisibility()
        )
          continue;
        for (
          let pos = text.indexOf(needle);
          pos >= 0;
          pos = text.indexOf(needle, pos + needle.length)
        ) {
          if (pos + needle.length > (node.textContent?.length ?? 0)) continue;
          const range = new Range();
          range.setStart(node, pos);
          range.setEnd(node, pos + needle.length);
          ranges.push(range);
        }
      }
    }
    setMatches(ranges);
    select((i) => Math.max(0, Math.min(i, ranges.length - 1)));
    const highlight = new Highlight();
    for (const range of ranges) highlight.add(range);
    CSS.highlights.set("matches", highlight);
  }
  onMount(() => {
    input.focus();
    let timer = 0;
    const observer = new MutationObserver(() => {
      clearTimeout(timer);
      timer = window.setTimeout(search, 200);
    });
    const root = props.root();
    if (root)
      observer.observe(root, {
        subtree: true,
        childList: true,
        characterData: true,
      });
    onCleanup(() => {
      observer.disconnect();
      clearTimeout(timer);
      CSS.highlights.delete("matches");
      CSS.highlights.delete("current");
    });
  });
  createEffect(search);
  createEffect(() => {
    const match = matches()[index()];
    CSS.highlights.delete("current");
    const root = props.root();
    if (!match || !root) return;
    CSS.highlights.set("current", new Highlight(match));
    const rect = match.getBoundingClientRect();
    const bounds = root.getBoundingClientRect();
    if (rect.top < bounds.top || rect.bottom > bounds.bottom)
      root.scrollTop += rect.top - bounds.top - bounds.height / 2;
  });
  const move = (by: number) => {
    const n = matches().length;
    if (n) select((i) => (i + by + n) % n);
  };
  return (
    <div
      class="find-bar"
      role="search"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          props.close();
        }
      }}
    >
      <Search size={15} />
      <input
        type="search"
        aria-label="Find in chat"
        placeholder="Find in chat…"
        ref={input}
        onInput={(e) => {
          select(0);
          setQuery(e.currentTarget.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            move(e.shiftKey ? -1 : 1);
          }
        }}
      />
      <span role="status">
        {query() &&
          (matches().length
            ? `${index() + 1} of ${matches().length}`
            : "No matches")}
      </span>
      <button
        class="chat-action"
        title="Previous match"
        disabled={!matches().length}
        onClick={() => move(-1)}
      >
        <ChevronUp size={16} />
      </button>
      <button
        class="chat-action"
        title="Next match"
        disabled={!matches().length}
        onClick={() => move(1)}
      >
        <ChevronDown size={16} />
      </button>
      <button class="chat-action" title="Close find" onClick={props.close}>
        <X size={16} />
      </button>
    </div>
  );
}
