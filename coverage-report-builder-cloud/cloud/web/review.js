/* review.js — collaborator view of a shared coverage report.
   Reads/writes the bundle via the cloud API; export uses the extension's
   own generateDocx (served from the same source file) for identical output. */

const reportId = decodeURIComponent((location.pathname.split("/report/")[1] || "").split("?")[0]) || "";
let bundle = null;
let articles = []; // ordered working copy with .included applied
let dragId = null;

const $ = (id) => document.getElementById(id);

function fail(msg) {
  $("errBox").textContent = msg;
  $("errBox").classList.remove("hidden");
  $("app").classList.add("hidden");
}

async function load() {
  if (!reportId) return fail("No report ID in the URL. Open a link like /report/your-report-id (the extension's Share button generates this for you).");
  let res;
  try { res = await fetch("/api/report/" + encodeURIComponent(reportId)); }
  catch (e) { return fail("Could not reach the server: " + e.message); }
  if (res.status === 404) return fail('No report named "' + reportId + '" has been shared yet. Push it from the extension dashboard first (Share to Cloud).');
  if (!res.ok) return fail("Server error " + res.status);
  bundle = await res.json();

  const meta = bundle.meta || {};
  $("title").textContent = (meta.name || reportId) + " — Review";
  $("metaLine").textContent = "Report ID: " + reportId + (meta.updatedAt ? " · last updated " + new Date(meta.updatedAt).toLocaleString() : "");
  $("summaryBox").value = bundle.summary || "";

  rebuildWorkingCopy();
  render();
  $("app").classList.remove("hidden");
  $("errBox").classList.add("hidden");
}

function rebuildWorkingCopy() {
  const all = ((bundle.report || {}).articles || []).slice();
  const inclusions = bundle.inclusions || {};
  // Same rules as the extension dashboard: default included, inclusion map overrides
  all.forEach((a) => { a.included = inclusions[a.id] !== undefined ? !!inclusions[a.id] : a.included !== false; });
  // Apply stored order, unknown ids keep natural order at the end
  const order = bundle.order || [];
  all.sort((a, b) => {
    const ia = order.indexOf(a.id), ib = order.indexOf(b.id);
    return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib);
  });
  articles = all;
}

function d(a) { return a.cleaned || a.raw || {}; }
function esc(s) { return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

function render() {
  const wrap = $("cards");
  wrap.innerHTML = "";
  const inc = articles.filter((a) => a.included).length;
  $("count").textContent = articles.length + " articles · " + inc + " included · drag to reorder";
  articles.forEach((a) => {
    const dd = d(a);
    const el = document.createElement("div");
    el.className = "card" + (a.included ? "" : " excluded");
    el.draggable = true;
    el.innerHTML =
      '<div class="hl"><a href="' + esc(a.url) + '" target="_blank" rel="noopener">' + esc(dd.headline || "Untitled") + "</a></div>" +
      '<div class="pub">' + esc(dd.publication || "") + (dd.author ? " — " + esc(dd.author) : "") + "</div>" +
      '<div class="row">' +
      '<label><input type="checkbox" class="inc"' + (a.included ? " checked" : "") + "> Include</label>" +
      '<button class="small toggleBody">' + (a._open ? "Hide text" : "Show text") + "</button>" +
      "</div>" +
      (a._open ? '<div class="body">' + esc(dd.body || "(no body text)") + "</div>" : "");
    el.querySelector(".inc").addEventListener("change", (e) => { a.included = e.target.checked; persist(); render(); });
    el.querySelector(".toggleBody").addEventListener("click", () => { a._open = !a._open; render(); });
    el.addEventListener("dragstart", () => { dragId = a.id; el.classList.add("dragging"); });
    el.addEventListener("dragend", () => { dragId = null; el.classList.remove("dragging"); persist(); });
    el.addEventListener("dragover", (e) => {
      e.preventDefault();
      if (!dragId || dragId === a.id) return;
      const from = articles.findIndex((x) => x.id === dragId);
      const to = articles.findIndex((x) => x.id === a.id);
      articles.splice(to, 0, articles.splice(from, 1)[0]);
      render();
    });
    wrap.appendChild(el);
  });
}

let t;
function persist() {
  clearTimeout(t);
  t = setTimeout(async () => {
    const inclusions = {};
    articles.forEach((a) => { inclusions[a.id] = !!a.included; });
    const body = { inclusions, order: articles.map((a) => a.id), summary: $("summaryBox").value };
    try {
      const res = await fetch("/api/report/" + encodeURIComponent(reportId), {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      $("status").textContent = res.ok ? "Saved " + new Date().toLocaleTimeString() : "Save failed (" + res.status + ")";
    } catch (e) { $("status").textContent = "Save failed: " + e.message; }
  }, 500);
}
$("summaryBox").addEventListener("input", persist);
$("refreshBtn").addEventListener("click", load);

$("exportBtn").addEventListener("click", async () => {
  const btn = $("exportBtn");
  btn.disabled = true;
  $("status").textContent = "Building document…";
  try {
    const elements = {};
    document.querySelectorAll("#elements input").forEach((cb) => { elements[cb.dataset.el] = cb.checked; });
    const included = articles.filter((a) => a.included);
    /* Exact same call the extension's service worker makes (background.js) */
    const blob = await generateDocx(included, {
      summary: $("summaryBox").value,
      elements,
      syndicationGroups: bundle.syndication || [],
      allArticles: ((bundle.report || {}).articles) || [],
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    const name = ((bundle.meta && bundle.meta.name) || reportId || "Coverage Report").replace(/[^\w\s-]/g, "").trim();
    a.download = name + ".docx";
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(a.href);
    $("status").textContent = "Exported.";
  } catch (e) {
    $("status").textContent = "Export failed: " + e.message;
  }
  btn.disabled = false;
});

load();
setInterval(() => { if (document.visibilityState === "visible") load(); }, 30000);
