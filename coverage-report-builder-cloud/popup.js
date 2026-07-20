// popup.js — Multi-report manager popup

const reportSelect = document.getElementById("reportSelect");
const reportsList = document.getElementById("reportsList");
const statusBar = document.getElementById("statusBar");

let reports = [];

// --- Init ---
loadReports();

async function loadReports() {
  const { allReports } = await chrome.storage.local.get("allReports");
  reports = allReports || [];

  // If no reports exist, create a default one
  if (reports.length === 0) {
    const now = new Date();
    const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    reports.push({
      id: crypto.randomUUID(),
      name: `Coverage Report — ${months[now.getMonth()]} ${now.getDate()}`,
      createdAt: Date.now(),
    });
    await chrome.storage.local.set({ allReports: reports });
    // Migrate existing articles to this report
    const { report } = await chrome.storage.local.get("report");
    if (report && report.articles && report.articles.length) {
      await chrome.storage.local.set({ [`report_${reports[0].id}`]: report });
    }
  }

  renderReports();
}

function renderReports() {
  // Populate dropdown
  reportSelect.innerHTML = "";
  reports.forEach(r => {
    const opt = document.createElement("option");
    opt.value = r.id;
    opt.textContent = r.name;
    reportSelect.appendChild(opt);
  });

  // Select the active report (most recent)
  const { activeReportId } = chrome.storage.local.get("activeReportId");

  // Populate list
  reportsList.innerHTML = "";
  reports.forEach(r => {
    const li = document.createElement("li");
    const typeLabel = r.type === "newsBrief" ? "📰" : "📋";
    li.innerHTML = `
      <span class="report-name">${typeLabel} ${escapeHtml(r.name)}</span>
      <span class="report-open">Open →</span>
    `;
    li.addEventListener("click", () => {
      chrome.storage.local.set({ activeReportId: r.id });
      chrome.tabs.create({ url: chrome.runtime.getURL(`dashboard.html?report=${r.id}`) });
      window.close();
    });
    reportsList.appendChild(li);
  });
}

// --- Add article to selected report ---
document.getElementById("addBtn").addEventListener("click", () => {
  const reportId = reportSelect.value;
  chrome.storage.local.set({ activeReportId: reportId });
  statusBar.textContent = "Adding...";
  chrome.runtime.sendMessage({ type: "addArticleToReport", reportId }, () => {
    setTimeout(() => { statusBar.textContent = "Added ✓"; setTimeout(() => { statusBar.textContent = ""; }, 1500); }, 500);
  });
});

document.getElementById("addAllBtn").addEventListener("click", () => {
  const reportId = reportSelect.value;
  chrome.storage.local.set({ activeReportId: reportId });
  statusBar.textContent = "Adding tabs...";
  chrome.runtime.sendMessage({ type: "addHighlightedToReport", reportId }, (response) => {
    setTimeout(() => {
      statusBar.textContent = `Added ${response?.count || ""} tabs ✓`;
      setTimeout(() => { statusBar.textContent = ""; }, 1500);
    }, 800);
  });
});

// --- Create new report ---
document.getElementById("createBtn").addEventListener("click", async () => {
  const name = document.getElementById("newReportName").value.trim();
  if (!name) return;

  const reportType = document.getElementById("newReportType").value;
  const newReport = {
    id: crypto.randomUUID(),
    name,
    type: reportType, // "coverage" or "newsBrief"
    createdAt: Date.now(),
  };
  reports.push(newReport);
  await chrome.storage.local.set({ allReports: reports });
  document.getElementById("newReportName").value = "";
  renderReports();

  // Select the new report in dropdown
  reportSelect.value = newReport.id;
});

// --- Copy page metadata to clipboard (no AI) ---
document.getElementById("copyMetaBtn").addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) return;

  // Inject a script that grabs metadata and copies to clipboard
  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      function getMeta(selectors) {
        for (const sel of selectors) {
          const el = document.querySelector(sel);
          if (!el) continue;
          const v = (el.content || el.getAttribute("content") || "").trim();
          if (v) return v;
        }
        return "";
      }
      const headline = getMeta(['meta[property="og:title"]']) || document.title || "";
      const publication = getMeta(['meta[property="og:site_name"]', 'meta[name="publisher"]']) || new URL(location.href).hostname.replace(/^www\./, "");
      const author = (getMeta(['meta[name="author"]', 'meta[property="article:author"]']) || "").replace(/^\s*by\s+/i, "");
      const url = location.href;
      return { headline, publication, author, url };
    },
  });

  if (results && results[0] && results[0].result) {
    const m = results[0].result;
    const text = `Headline: ${m.headline}\nPublication: ${m.publication}\nAuthor: ${m.author}\nURL: ${m.url}`;
    await navigator.clipboard.writeText(text);
    statusBar.textContent = "Metadata copied ✓";
    setTimeout(() => { statusBar.textContent = ""; }, 1500);
  }
});

// --- Helpers ---
function escapeHtml(s) {
  const div = document.createElement("div");
  div.textContent = s || "";
  return div.innerHTML;
}
