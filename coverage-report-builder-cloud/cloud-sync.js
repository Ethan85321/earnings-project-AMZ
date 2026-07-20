/* cloud-sync.js — adds "Share to Cloud" / "Pull from Cloud" to the dashboard.
   Self-contained: injects its own buttons, stores its own settings, and only
   reads/writes the same chrome.storage keys the dashboard already uses.
   No other extension file changes (besides the script tag in dashboard.html). */

(function () {
  const SETTINGS_KEYS = ["cloudSyncUrl", "cloudSyncPassword"];

  async function getSettings() {
    const s = await chrome.storage.local.get(SETTINGS_KEYS);
    return { url: (s.cloudSyncUrl || "").replace(/\/$/, ""), password: s.cloudSyncPassword || "" };
  }

  async function ensureSettings() {
    let { url, password } = await getSettings();
    if (!url) {
      url = (prompt("Cloud sync server URL (from your AWS deployment):", "https://") || "").trim().replace(/\/$/, "");
      if (!url || url === "https:/" || url === "https://") return null;
      await chrome.storage.local.set({ cloudSyncUrl: url });
    }
    if (!password) {
      password = prompt("Access password (leave blank if none was set):") || "";
      await chrome.storage.local.set({ cloudSyncPassword: password });
    }
    return { url, password };
  }

  function authHeaders(password) {
    const h = { "Content-Type": "application/json" };
    if (password) h["Authorization"] = "Basic " + btoa("team:" + password);
    return h;
  }

  async function getActiveReportId() {
    const { activeReportId } = await chrome.storage.local.get("activeReportId");
    return activeReportId || "default";
  }

  function storageKey(id) { return id === "default" ? "report" : "report_" + id; }

  async function collectBundle(reportId) {
    const rKey = storageKey(reportId);
    const keys = [rKey, "allReports",
      "inclusions_" + reportId, "order_" + reportId, "syndication_" + reportId,
      "summary_" + reportId, "guidance_" + reportId,
      "sections_" + reportId, "intro_" + reportId, "sectionOrder_" + reportId];
    const data = await chrome.storage.local.get(keys);
    const meta = ((data.allReports || {})[reportId]) || {};
    return {
      report: data[rKey] || { articles: [] },
      inclusions: data["inclusions_" + reportId] || {},
      order: data["order_" + reportId] || [],
      syndication: data["syndication_" + reportId] || [],
      summary: data["summary_" + reportId] || "",
      guidance: data["guidance_" + reportId] || "",
      sections: data["sections_" + reportId] || {},
      intro: data["intro_" + reportId] || "",
      sectionOrder: data["sectionOrder_" + reportId] || null,
      meta: { name: meta.name || reportId, type: meta.type || "coverage" },
    };
  }

  async function applyBundle(reportId, bundle) {
    const updates = {};
    updates[storageKey(reportId)] = bundle.report || { articles: [] };
    updates["inclusions_" + reportId] = bundle.inclusions || {};
    updates["order_" + reportId] = bundle.order || [];
    updates["syndication_" + reportId] = bundle.syndication || [];
    updates["summary_" + reportId] = bundle.summary || "";
    updates["guidance_" + reportId] = bundle.guidance || "";
    await chrome.storage.local.set(updates);
  }

  async function push() {
    const settings = await ensureSettings();
    if (!settings) return;
    const reportId = await getActiveReportId();
    setStatus("Pushing report…");
    try {
      const bundle = await collectBundle(reportId);
      const res = await fetch(settings.url + "/api/report/" + encodeURIComponent(reportId), {
        method: "POST", headers: authHeaders(settings.password), body: JSON.stringify(bundle),
      });
      if (res.status === 401) { await chrome.storage.local.remove("cloudSyncPassword"); throw new Error("Wrong password — try again."); }
      if (!res.ok) throw new Error("Server responded " + res.status);
      const shareUrl = settings.url + "/report/" + encodeURIComponent(reportId);
      try { await navigator.clipboard.writeText(shareUrl); } catch (_) {}
      setStatus("Shared — link copied to clipboard");
      alert("Report shared.\n\nLive link (copied to clipboard):\n" + shareUrl + "\n\nAnyone with this link" + (settings.password ? " and the password" : "") + " can review, edit, and export it.");
    } catch (e) { setStatus(""); alert("Share failed: " + e.message); }
  }

  async function pull() {
    const settings = await ensureSettings();
    if (!settings) return;
    const reportId = await getActiveReportId();
    if (!confirm("Pull the cloud version of this report?\n\nThis will overwrite your local copy of \"" + reportId + "\" with the shared version (including any edits reviewers made).")) return;
    setStatus("Pulling report…");
    try {
      const res = await fetch(settings.url + "/api/report/" + encodeURIComponent(reportId), {
        headers: authHeaders(settings.password),
      });
      if (res.status === 401) { await chrome.storage.local.remove("cloudSyncPassword"); throw new Error("Wrong password — try again."); }
      if (res.status === 404) throw new Error("This report hasn't been shared yet — push it first.");
      if (!res.ok) throw new Error("Server responded " + res.status);
      await applyBundle(reportId, await res.json());
      setStatus("Pulled — reloading");
      location.reload();
    } catch (e) { setStatus(""); alert("Pull failed: " + e.message); }
  }

  function setStatus(text) {
    const el = document.getElementById("cloudSyncStatus");
    if (el) el.textContent = text;
  }

  function inject() {
    const container = document.createElement("div");
    container.style.cssText = "display:flex;gap:8px;align-items:center;padding:8px 12px;background:#f0f6fb;border-bottom:1px solid #d5e3ef;font-size:12px";
    container.innerHTML =
      '<strong style="font-size:12px">Cloud:</strong>' +
      '<button id="cloudPushBtn" style="cursor:pointer;padding:4px 12px;border-radius:5px;border:none;background:#0073bb;color:#fff;font-size:12px;font-weight:600">Share to Cloud</button>' +
      '<button id="cloudPullBtn" style="cursor:pointer;padding:4px 12px;border-radius:5px;border:1px solid #0073bb;background:#fff;color:#0073bb;font-size:12px;font-weight:600">Pull from Cloud</button>' +
      '<button id="cloudSettingsBtn" title="Change server URL / password" style="cursor:pointer;padding:4px 8px;border-radius:5px;border:1px solid #ccc;background:none;color:#666;font-size:12px">⚙</button>' +
      '<span id="cloudSyncStatus" style="color:#666"></span>';
    document.body.insertBefore(container, document.body.firstChild);
    document.getElementById("cloudPushBtn").addEventListener("click", push);
    document.getElementById("cloudPullBtn").addEventListener("click", pull);
    document.getElementById("cloudSettingsBtn").addEventListener("click", async () => {
      await chrome.storage.local.remove(SETTINGS_KEYS);
      await ensureSettings();
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", inject);
  else inject();
})();
