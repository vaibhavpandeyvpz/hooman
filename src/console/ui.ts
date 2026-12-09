export function renderConsoleHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Hooman Operator Console</title>
  <style>
    :root {
      --primary: #0091cd;
      --secondary: #56a0d3;
      --warning: #ecb731;
      --error: #ee4c58;
      --success: #8ec06c;
      --info: #c4dff6;
      --muted: #9ba5a8;
      --bg: #0f1419;
      --panel: #161d24;
      --border: #27323d;
      --fg: #eef3f7;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      background: var(--bg);
      color: var(--fg);
      line-height: 1.45;
    }
    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 14px 20px;
      border-bottom: 1px solid var(--border);
      background: var(--panel);
    }
    .brand { display: flex; align-items: center; gap: 10px; font-weight: 600; font-size: 15px; }
    .dot { width: 10px; height: 10px; border-radius: 9999px; background: var(--primary); }
    nav { display: flex; gap: 6px; }
    .tab {
      background: transparent;
      color: var(--muted);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 6px 11px;
      font-size: 12px;
      cursor: pointer;
    }
    .tab.active { background: var(--primary); color: #fff; border-color: var(--primary); }
    main { max-width: 1120px; margin: 20px auto; padding: 0 20px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin-bottom: 18px; }
    .card {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 14px;
    }
    .label { font-size: 11px; color: var(--muted); margin-bottom: 4px; }
    .value { font-size: 20px; font-weight: 600; }
    .toolbar { display: flex; gap: 8px; margin-bottom: 14px; }
    input, select {
      background: var(--panel);
      color: var(--fg);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 7px 10px;
      font-size: 12px;
      height: 32px;
    }
    input { flex: 1; }
    .btn {
      height: 32px;
      border-radius: 6px;
      padding: 0 12px;
      font-size: 12px;
      cursor: pointer;
      border: 1px solid var(--border);
    }
    .btn-primary { background: var(--primary); color: #fff; border-color: var(--primary); }
    .btn-secondary { background: transparent; color: var(--fg); }
    .btn-warn { background: transparent; color: var(--warning); border-color: var(--warning); }
    .pill {
      display: inline-block;
      padding: 2px 7px;
      border-radius: 6px;
      font-size: 11px;
      border: 1px solid var(--border);
      color: var(--info);
      margin-right: 4px;
    }
    .pill.confirmed { color: var(--success); border-color: var(--success); }
    .pill.candidate { color: var(--warning); border-color: var(--warning); }
    .pill.superseded { color: var(--muted); }
    .list { display: flex; flex-direction: column; gap: 10px; }
    pre {
      background: #0b0f13;
      padding: 10px;
      border-radius: 6px;
      overflow-x: auto;
      font-size: 12px;
      color: var(--info);
      margin: 8px 0 0;
    }
  </style>
</head>
<body>
  <header>
    <div class="brand"><span class="dot"></span>Hooman Operator Console</div>
    <nav>
      <button class="tab active" data-tab="overview">Overview</button>
      <button class="tab" data-tab="knowledge">Knowledge &amp; Entities</button>
      <button class="tab" data-tab="artifacts">Artifacts</button>
      <button class="tab" data-tab="governance">Governance &amp; Packs</button>
    </nav>
  </header>
  <main id="app">Loading...</main>
  <script>
    let currentTab = "overview";
    async function api(path, opts) {
      const res = await fetch(path, opts);
      return res.json();
    }
    async function render() {
      const root = document.getElementById("app");
      if (currentTab === "overview") {
        const data = await api("/api/overview");
        root.innerHTML = \`
          <div class="grid">
            <div class="card"><div class="label">Today spend</div><div class="value">$\${Number(data.todaySpend.costUsd || 0).toFixed(4)}</div></div>
            <div class="card"><div class="label">Knowledge records</div><div class="value">\${data.knowledgeCount}</div></div>
            <div class="card"><div class="label">Durable artifacts</div><div class="value">\${data.artifactCount}</div></div>
            <div class="card"><div class="label">Policy rules / hooks</div><div class="value">\${data.policyRules} / \${data.hookCount}</div></div>
          </div>
          <div class="card">
            <div class="label">Recent ledger events</div>
            <div class="list">\${(data.recentEvents || []).map(e => \`
              <div style="border-top:1px solid var(--border);padding-top:8px;font-size:12px;">
                <span class="pill">\${e.eventType}</span>
                <strong>\${e.profileId || "default"}</strong> · \${e.toolName || e.decision || ""} · <span style="color:var(--muted)">\${e.timestamp}</span>
              </div>
            \`).join("") || "<div style='color:var(--muted);font-size:12px;'>No ledger events yet.</div>"}</div>
          </div>\`;
      } else if (currentTab === "knowledge") {
        const q = document.getElementById("k-search")?.value || "";
        const data = await api("/api/knowledge" + (q ? "?q=" + encodeURIComponent(q) : ""));
        root.innerHTML = \`
          <div class="toolbar">
            <input id="k-search" placeholder="Search people, projects, companies, decisions..." value="\${q.replace(/"/g, "&quot;")}" />
            <button class="btn btn-primary" onclick="render()">Search</button>
          </div>
          <div class="list">\${(data.records || []).map(r => \`
            <div class="card">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <div>
                  <span class="pill">\${r.type}</span>
                  <span class="pill \${r.status}">\${r.status}</span>
                  <span class="pill">\${r.authority}</span>
                  <strong>\${r.title}</strong>
                </div>
                <div style="display:flex;gap:6px;">
                  <button class="btn btn-warn" onclick="flagWrong('\${r.id}')">Flag wrong</button>
                  <button class="btn btn-secondary" onclick="confirmFix('\${r.id}')">Confirm correction</button>
                </div>
              </div>
              <p style="font-size:13px;margin:8px 0 4px;">\${r.compiledTruth}</p>
              <div class="label">Source: \${r.source} · Updated: \${r.updatedAt}</div>
            </div>
          \`).join("") || "<div class='card'>No matching knowledge records.</div>"}</div>\`;
      } else if (currentTab === "artifacts") {
        const data = await api("/api/artifacts");
        root.innerHTML = \`
          <div class="list">\${(data.artifacts || []).map(a => \`
            <div class="card">
              <span class="pill">\${a.type}</span>
              <strong>\${a.title}</strong>
              <p style="font-size:12.5px;color:var(--muted);margin:6px 0;">\${a.preview}</p>
              <div class="label">\${a.filePath} · \${a.createdAt}</div>
            </div>
          \`).join("") || "<div class='card'>No durable artifacts saved yet.</div>"}</div>\`;
      } else if (currentTab === "governance") {
        const data = await api("/api/governance");
        root.innerHTML = \`
          <div class="grid">
            <div class="card"><div class="label">Secret scan</div><div class="value">\${data.policy.secretScan.enabled ? "Enabled" : "Disabled"}</div></div>
            <div class="card"><div class="label">Deny rules</div><div class="value">\${data.policy.deny.length}</div></div>
            <div class="card"><div class="label">Installed packs</div><div class="value">\${data.packs.length}</div></div>
            <div class="card"><div class="label">Loaded profiles</div><div class="value">\${data.profiles.length}</div></div>
          </div>
          <div class="card"><div class="label">Policy rules</div><pre>\${JSON.stringify(data.policy, null, 2)}</pre></div>\`;
      }
    }
    async function flagWrong(id) {
      const reason = prompt("What is wrong with this entry?");
      if (!reason) return;
      await api("/api/knowledge/flag", { method: "POST", headers: {"content-type":"application/json"}, body: JSON.stringify({ recordId: id, reason }) });
      render();
    }
    async function confirmFix(id) {
      const correctedTruth = prompt("Enter the verified replacement truth:");
      if (!correctedTruth) return;
      await api("/api/knowledge/correct", { method: "POST", headers: {"content-type":"application/json"}, body: JSON.stringify({ recordId: id, correctedTruth }) });
      render();
    }
    document.querySelectorAll(".tab").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".tab").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        currentTab = btn.dataset.tab;
        render();
      });
    });
    render();
  </script>
</body>
</html>`;
}
