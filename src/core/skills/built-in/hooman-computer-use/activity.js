// Runs at document creation in Hooman's visible browser. Never read field
// values, send page data out, intercept input, or delay an action.
(() => {
  function mount() {
    if (!document.body || document.getElementById("hooman-activity")) return;
    const host = document.createElement("div");
    host.id = "hooman-activity";
    host.setAttribute("aria-hidden", "true");
    host.style.cssText =
      "position:fixed!important;inset:0!important;pointer-events:none!important;z-index:2147483647!important";
    const root = host.attachShadow({ mode: "closed" });
    const create = (tag, style) => {
      const node = document.createElement(tag);
      node.style.cssText = style;
      root.append(node);
      return node;
    };
    const blue = "#0091cd";
    if (window === window.top) {
      create(
        "div",
        `position:absolute;inset:0;box-shadow:inset 0 0 0 3px ${blue},inset 0 0 14px #0091cd55`,
      );
      const badge = create(
        "span",
        `position:absolute;right:24px;top:0;padding:3px 10px 5px;background:${blue};color:white;font:600 12px system-ui;border-radius:0 0 9px 9px`,
      );
      badge.textContent = "Hooman";
    }
    const ring = create(
      "div",
      `position:absolute;border-radius:5px;outline:3px solid ${blue};box-shadow:0 0 0 5px #fff9;opacity:0;transition:opacity .2s`,
    );
    const cursor = create(
      "div",
      `position:absolute;left:-12px;top:-12px;width:24px;height:24px;border-radius:50%;background:#0091cd44;box-shadow:0 0 0 2px white,inset 0 0 0 2px ${blue};opacity:0;transition:opacity .2s`,
    );
    const arrow = document.createElement("div");
    arrow.style.cssText = `margin:12px;width:16px;height:21px;background:${blue};clip-path:polygon(0 0,100% 64%,60% 64%,81% 94%,57% 100%,36% 70%,0 100%)`;
    cursor.append(arrow);
    document.body.append(host);
    let timer;
    function show(event) {
      if (!event.isTrusted || !(event.target instanceof Element)) return;
      const moving = event.type === "pointermove";
      const pointer = event.type.startsWith("pointer");
      const box = moving ? null : event.target.getBoundingClientRect();
      if (box && box.width && box.height && event.target !== document.body) {
        Object.assign(ring.style, {
          left: box.left + "px",
          top: box.top + "px",
          width: box.width + "px",
          height: box.height + "px",
          opacity: "1",
        });
      } else ring.style.opacity = "0";
      if (pointer || (box && event.type === "input")) {
        const x = pointer ? event.clientX : box.right - 8;
        const y = pointer ? event.clientY : box.bottom - 4;
        cursor.style.transform = `translate(${x}px,${y}px)`;
        cursor.style.opacity = "1";
        if (!moving && !matchMedia("(prefers-reduced-motion: reduce)").matches)
          cursor.animate([{ scale: 1.8 }, { scale: 1 }], { duration: 320 });
      }
      clearTimeout(timer);
      timer = setTimeout(() => {
        ring.style.opacity = cursor.style.opacity = "0";
      }, 1300);
    }
    for (const name of [
      "pointermove",
      "pointerdown",
      "focusin",
      "input",
      "keydown",
    ])
      window.addEventListener(name, show, { capture: true, passive: true });
    window.addEventListener(
      "scroll",
      () => {
        ring.style.opacity = "0";
      },
      true,
    );
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", mount, { once: true });
  else mount();
})();
