// dashboard.js — Full-page coverage report dashboard (supports Coverage Report and News Brief)

const NEWS_BRIEF_SECTIONS = [
  { id: "us", label: "US", group: "Amazon Ads Coverage" },
  { id: "ix", label: "IX", group: "Amazon Ads Coverage" },
  { id: "google", label: "Google Ads", group: "Ads Industry Coverage" },
  { id: "meta", label: "Meta Ads", group: "Ads Industry Coverage" },
  { id: "openai", label: "Open AI", group: "Ads Industry Coverage" },
  { id: "tradedesk", label: "The Trade Desk", group: "Ads Industry Coverage" },
  { id: "other", label: "Other Industry News", group: "Ads Industry Coverage" },
];

let articles = [];
let filter = "all";
let draggedId = null;
let selectedId = null;
let currentReportId = null;
let currentReportType = "coverage"; // "coverage" or "newsBrief"
let savedSummary = "";
let savedGuidance = "";
let savedIntroParagraph = "";
let articleSections = {}; // articleId -> sectionId mapping for news brief
let sectionOrder = null; // custom section order (array of section ids)
let syndicationGroups = []; // Array of { primaryId, childIds: [] }
let currentSort = "custom"; // "custom", "publication-asc", "publication-desc", "headline-asc", "headline-desc"

const DEFAULT_INTRO_PARAGRAPH = `Hi all,

Sharing the biweekly roundup of top Amazon Ads press stories and select industry news from [start date]–[end date], including both US and IX news.

To be added to this distribution list, please visit https://list.email.amazon.dev/. Search ads-news-coverage@amazon.com and subscribe.`;

// --- Init ---
document.addEventListener("DOMContentLoaded", async () => {
  // Get report ID from URL
  const params = new URLSearchParams(window.location.search);
  currentReportId = params.get("report");

  // If no report ID in URL, try to use active report
  if (!currentReportId) {
    const { activeReportId, allReports } = await chrome.storage.local.get(["activeReportId", "allReports"]);
    currentReportId = activeReportId || (allReports && allReports[0]?.id) || null;
  }

  if (!currentReportId) {
    document.getElementById("emptyState").textContent = "No report selected. Use the extension popup to create or open a report.";
    return;
  }

  // Detect report type
  const { allReports } = await chrome.storage.local.get("allReports");
  const reportInfo = (allReports || []).find(r => r.id === currentReportId);
  if (reportInfo) {
    currentReportType = reportInfo.type || "coverage";
    const now = new Date();
    const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    document.getElementById("reportTitle").textContent = `${reportInfo.name} — ${months[now.getMonth()]} ${now.getDate()}`;
  }

  // Load section assignments for news brief
  if (currentReportType === "newsBrief") {
    const sectData = await chrome.storage.local.get(`sections_${currentReportId}`);
    articleSections = sectData[`sections_${currentReportId}`] || {};
    const introData = await chrome.storage.local.get(`intro_${currentReportId}`);
    const storedIntro = introData[`intro_${currentReportId}`];
    savedIntroParagraph = (storedIntro !== undefined && storedIntro !== "") ? storedIntro : DEFAULT_INTRO_PARAGRAPH;
    const orderData = await chrome.storage.local.get(`sectionOrder_${currentReportId}`);
    sectionOrder = orderData[`sectionOrder_${currentReportId}`] || null;
  }

  // Load syndication groups
  const syndData = await chrome.storage.local.get(`syndication_${currentReportId}`);
  syndicationGroups = syndData[`syndication_${currentReportId}`] || [];

  // Apply report type to UI
  applyReportTypeUI();

  await loadArticles();
  render();
  updatePreview();

  // Load saved summary and guidance
  const summaryData = await chrome.storage.local.get([`summary_${currentReportId}`, `guidance_${currentReportId}`]);
  savedSummary = summaryData[`summary_${currentReportId}`] || "";
  savedGuidance = summaryData[`guidance_${currentReportId}`] || "";
  updatePreview();

  const now = new Date();
  const months = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  document.getElementById("previewDate").textContent = `${months[now.getMonth()]} ${now.getDate()}, ${now.getFullYear()}`;
});

// --- Get sections in current order ---
function getOrderedSections() {
  if (sectionOrder && sectionOrder.length) {
    return sectionOrder.map(id => NEWS_BRIEF_SECTIONS.find(s => s.id === id)).filter(Boolean);
  }
  return NEWS_BRIEF_SECTIONS;
}

function saveSectionOrder() {
  const ordered = getOrderedSections().map(s => s.id);
  chrome.storage.local.set({ [`sectionOrder_${currentReportId}`]: ordered });
}

// --- Apply UI changes based on report type ---
function applyReportTypeUI() {
  const elementsBtn = document.getElementById("elementsBtn");
  if (currentReportType === "newsBrief") {
    // Hide elements button for news brief (it has fixed structure)
    elementsBtn.style.display = "none";
    document.body.classList.add("news-brief-mode");
  } else {
    elementsBtn.style.display = "";
    document.body.classList.remove("news-brief-mode");
  }
}

// --- Load articles from storage ---
async function loadArticles() {
  // Try report-specific storage first, fall back to legacy
  const storageKey = `report_${currentReportId}`;
  const data = await chrome.storage.local.get([storageKey, "report"]);
  let reportData = data[storageKey];

  // Fall back to legacy "report" key if no report-specific data
  if (!reportData && data.report) {
    reportData = data.report;
  }

  const stored = reportData?.articles || [];
  articles = stored.map(a => ({
    ...a,
    included: a.included !== false,
  }));

  // Apply saved inclusions and order
  const prefs = await chrome.storage.local.get([`inclusions_${currentReportId}`, `order_${currentReportId}`]);
  const inclusions = prefs[`inclusions_${currentReportId}`];
  const order = prefs[`order_${currentReportId}`];

  if (inclusions) {
    articles.forEach(a => {
      if (inclusions[a.id] !== undefined) a.included = inclusions[a.id];
    });
  }
  if (order && order.length) {
    const orderMap = {};
    order.forEach((id, idx) => { orderMap[id] = idx; });
    articles.sort((a, b) => {
      const ai = orderMap[a.id] !== undefined ? orderMap[a.id] : 9999;
      const bi = orderMap[b.id] !== undefined ? orderMap[b.id] : 9999;
      return ai - bi;
    });
  }
}

// --- Render article list ---
function render() {
  if (currentReportType === "newsBrief") {
    renderNewsBrief();
  } else {
    renderCoverageReport();
  }
  updateStats();
  updateDownloadBtn();
  updateFilterCounts();
}

// --- Coverage Report Render (original) ---
function renderCoverageReport() {
  const list = document.getElementById("articleList");
  const emptyState = document.getElementById("emptyState");
  list.innerHTML = "";

  const filtered = articles.filter(a => {
    if (filter === "included") return a.included;
    if (filter === "excluded") return !a.included;
    return true;
  });

  if (articles.length === 0) {
    emptyState.style.display = "block";
    list.style.display = "none";
  } else {
    emptyState.style.display = "none";
    list.style.display = "block";
  }

  // Render articles with syndication grouping
  const renderedIds = new Set();
  let originalIndex = 0;

  filtered.forEach((article) => {
    if (renderedIds.has(article.id)) return;

    // Skip child articles here — they'll be rendered under their primary
    if (isChildArticle(article.id)) return;

    renderedIds.add(article.id);
    originalIndex++;

    const group = getSyndicationGroup(article.id);
    const el = buildArticleRow(article, originalIndex - 1);

    // Override the number display
    el.querySelector(".article-num").textContent = originalIndex;

    // If this is a primary article with children, add syndication indicator
    if (group && group.primaryId === article.id && group.childIds.length > 0) {
      el.classList.add("syndication-parent");
      const badge = document.createElement("span");
      badge.className = "syndication-inline-badge";
      badge.textContent = `+${group.childIds.length} syndicated`;
      badge.title = "Click to manage syndication group";
      badge.addEventListener("click", (e) => { e.stopPropagation(); showSyndicationResults(syndicationGroups); });
      el.querySelector(".article-content").appendChild(badge);
    }

    list.appendChild(el);

    // Render child articles underneath with sub-numbering
    if (group && group.primaryId === article.id) {
      group.childIds.forEach((childId, childIdx) => {
        const child = articles.find(a => a.id === childId);
        if (!child) return;
        // Ensure syndicated children are always included
        if (!child.included) {
          child.included = true;
        }
        renderedIds.add(childId);
        const childEl = buildArticleRow(child, childIdx);
        childEl.classList.add("syndication-child");
        // Sub-numbering: 2a, 2b, 2c etc.
        childEl.querySelector(".article-num").textContent = `${originalIndex}${String.fromCharCode(97 + childIdx)}`;
        list.appendChild(childEl);
      });
    }
  });
}

// --- News Brief Render (section-based) ---
function renderNewsBrief() {
  const list = document.getElementById("articleList");
  const emptyState = document.getElementById("emptyState");
  list.innerHTML = "";

  if (articles.length === 0) {
    emptyState.style.display = "block";
    list.style.display = "none";
    return;
  }

  emptyState.style.display = "none";
  list.style.display = "block";

  // Group articles by section
  const grouped = {};
  NEWS_BRIEF_SECTIONS.forEach(s => { grouped[s.id] = []; });
  grouped["unassigned"] = [];

  articles.forEach(a => {
    const section = articleSections[a.id] || "unassigned";
    if (grouped[section]) {
      grouped[section].push(a);
    } else {
      grouped["unassigned"].push(a);
    }
  });

  // Filter logic
  const shouldShow = (a) => {
    if (filter === "included") return a.included;
    if (filter === "excluded") return !a.included;
    return true;
  };

  // Render unassigned first if any exist
  if (grouped["unassigned"].length > 0) {
    const filtered = grouped["unassigned"].filter(shouldShow);
    if (filtered.length > 0) {
      const header = document.createElement("div");
      header.className = "section-header unassigned";
      header.innerHTML = `<span class="section-title">⚠ Unassigned</span><span class="section-count">${filtered.length}</span>`;
      list.appendChild(header);
      filtered.forEach((article, index) => {
        const el = buildArticleRow(article, index, true);
        list.appendChild(el);
      });
    }
  }

  // Render each section
  let globalIndex = grouped["unassigned"].length;
  let lastGroup = null;
  const orderedSections = getOrderedSections();

  orderedSections.forEach((section, sectionIdx) => {
    const sectionArticles = grouped[section.id].filter(shouldShow);

    // Render group banner if this is the first section in a new group
    if (section.group && section.group !== lastGroup) {
      lastGroup = section.group;
      const groupBanner = document.createElement("div");
      groupBanner.className = "section-group-banner";
      groupBanner.textContent = section.group;
      list.appendChild(groupBanner);
    }

    const header = document.createElement("div");
    header.className = "section-header";
    header.dataset.sectionId = section.id;
    header.draggable = true;

    // Left side: drag handle + title
    const leftGroup = document.createElement("span");
    leftGroup.className = "section-header-left";
    leftGroup.innerHTML = `<span class="section-drag-handle">⠿</span><span class="section-title">${esc(section.label)}</span>`;
    header.appendChild(leftGroup);

    // Right side: count badge (and translate button for IX)
    const rightGroup = document.createElement("span");
    rightGroup.className = "section-header-right";

    if (section.id === "ix") {
      const translateBtn = document.createElement("button");
      translateBtn.className = "section-translate-btn";
      translateBtn.textContent = "🌐 Translate";
      translateBtn.title = "Translate all headlines to English and add country codes";
      translateBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        translateIXArticles();
      });
      rightGroup.appendChild(translateBtn);
    }

    const countSpan = document.createElement("span");
    countSpan.className = "section-count";
    countSpan.textContent = sectionArticles.length;
    rightGroup.appendChild(countSpan);

    header.appendChild(rightGroup);

    // Section drag-and-drop for reordering
    header.addEventListener("dragstart", (e) => {
      e.dataTransfer.setData("text/section-id", section.id);
      e.dataTransfer.effectAllowed = "move";
      header.classList.add("section-dragging");
    });
    header.addEventListener("dragend", () => {
      header.classList.remove("section-dragging");
    });

    // Make section header a drop target (for articles AND sections)
    header.addEventListener("dragover", (e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; header.classList.add("drag-over"); });
    header.addEventListener("dragleave", () => { header.classList.remove("drag-over"); });
    header.addEventListener("drop", (e) => {
      e.preventDefault();
      header.classList.remove("drag-over");

      // Check if it's a section being dropped
      const droppedSectionId = e.dataTransfer.getData("text/section-id");
      if (droppedSectionId && droppedSectionId !== section.id) {
        // Reorder sections
        const currentOrder = getOrderedSections().map(s => s.id);
        const fromIdx = currentOrder.indexOf(droppedSectionId);
        const toIdx = currentOrder.indexOf(section.id);
        if (fromIdx >= 0 && toIdx >= 0) {
          currentOrder.splice(fromIdx, 1);
          currentOrder.splice(toIdx, 0, droppedSectionId);
          sectionOrder = currentOrder;
          saveSectionOrder();
          render();
          updatePreview();
        }
        return;
      }

      // Otherwise it's an article being dropped into this section
      if (draggedId) {
        articleSections[draggedId] = section.id;
        saveSections();
        render();
        updatePreview();
      }
    });

    list.appendChild(header);

    sectionArticles.forEach((article, index) => {
      const el = buildArticleRow(article, globalIndex + index, true);
      list.appendChild(el);
    });
    globalIndex += sectionArticles.length;
  });
}

// --- Build article row (shared between modes) ---
function buildArticleRow(article, index, showSectionSelect = false) {
    const data = article.cleaned || article.raw;
    const el = document.createElement("div");
    el.className = "article-item" + (article.included ? "" : " excluded") + (article.id === selectedId ? " selected" : "");
    el.dataset.id = article.id;
    el.draggable = true;

    // Row number
    const num = document.createElement("span");
    num.className = "article-num";
    num.textContent = index + 1;

    const handle = document.createElement("span");
    handle.className = "drag-handle";
    handle.textContent = "⠿";

    const toggle = document.createElement("div");
    toggle.className = "toggle-switch" + (article.included ? " on" : "");
    toggle.addEventListener("click", (e) => { e.stopPropagation(); toggleArticle(article.id); });

    const content = document.createElement("div");
    content.className = "article-content";
    const pub = document.createElement("a");
    pub.className = "article-pub";
    pub.textContent = data.publication || "Unknown";
    pub.href = article.url || "#";
    pub.target = "_blank";
    pub.addEventListener("click", (e) => e.stopPropagation());
    const headline = document.createElement("span");
    headline.className = "article-headline";
    // Use translated headline for IX articles if available
    let displayHeadline = data.headline || "Untitled";
    if (currentReportType === "newsBrief" && articleSections[article.id] === "ix") {
      if (data.translatedHeadline) {
        displayHeadline = data.translatedHeadline;
        if (data.countryCode && !displayHeadline.match(/\[[A-Z]{2}\]\s*$/)) {
          displayHeadline += ` [${data.countryCode}]`;
        }
      }
    }
    headline.textContent = displayHeadline;
    content.appendChild(pub);
    content.appendChild(headline);

    const status = document.createElement("span");
    status.className = "article-status";
    if (article.status === "processing") {
      status.innerHTML = '<span class="spinner"></span>';
    } else if (article.status === "processed") {
      status.className += " processed";
      status.textContent = "✓";
    } else {
      status.className += " failed";
      status.textContent = "⚠";
      status.style.cursor = "pointer";
      status.title = "Click to edit manually";
      status.addEventListener("click", (e) => { e.stopPropagation(); editArticleManually(article.id); });
    }

    const actions = document.createElement("span");
    actions.className = "article-actions";

    // Edit button
    const edit = document.createElement("button");
    edit.className = "btn-retry";
    edit.textContent = "✎";
    edit.title = "Edit";
    edit.addEventListener("click", (e) => { e.stopPropagation(); openManualEdit(article.id); });
    actions.appendChild(edit);

    // Generate summary button for news brief
    if (currentReportType === "newsBrief") {
      const genSummary = document.createElement("button");
      genSummary.className = "btn-retry";
      genSummary.textContent = "✦";
      genSummary.title = "Generate summary";
      genSummary.addEventListener("click", (e) => { e.stopPropagation(); generateArticleSummary(article.id); });
      actions.appendChild(genSummary);
    }

    if (article.status === "failed") {
      const retry = document.createElement("button");
      retry.className = "btn-retry"; retry.textContent = "↻"; retry.title = "Retry AI";
      retry.addEventListener("click", (e) => { e.stopPropagation(); retryArticle(article.id); });
      actions.appendChild(retry);
    }
    const remove = document.createElement("button");
    remove.className = "btn-remove"; remove.textContent = "✕"; remove.title = "Remove";
    remove.addEventListener("click", (e) => { e.stopPropagation(); removeArticle(article.id); });
    actions.appendChild(remove);

    el.appendChild(num);
    el.appendChild(handle);
    el.appendChild(toggle);
    // Section select goes next to the drag handle for news brief
    if (showSectionSelect && currentReportType === "newsBrief") {
      const sectionSelect = document.createElement("select");
      sectionSelect.className = "section-select";
      sectionSelect.title = "Assign section";
      const currentSection = articleSections[article.id] || "unassigned";
      const optUnassigned = document.createElement("option");
      optUnassigned.value = "unassigned";
      optUnassigned.textContent = "—";
      if (currentSection === "unassigned") optUnassigned.selected = true;
      sectionSelect.appendChild(optUnassigned);
      NEWS_BRIEF_SECTIONS.forEach(s => {
        const opt = document.createElement("option");
        opt.value = s.id;
        opt.textContent = s.label;
        if (currentSection === s.id) opt.selected = true;
        sectionSelect.appendChild(opt);
      });
      sectionSelect.addEventListener("click", (e) => e.stopPropagation());
      sectionSelect.addEventListener("change", (e) => {
        e.stopPropagation();
        articleSections[article.id] = sectionSelect.value;
        saveSections();
        render();
        updatePreview();
      });
      el.appendChild(sectionSelect);
    }
    el.appendChild(content);
    el.appendChild(status);
    el.appendChild(actions);

    // Click to select and scroll preview
    el.addEventListener("click", () => {
      selectedId = article.id;
      render();
      scrollPreviewTo(article.id);
    });

    // Drag events
    el.addEventListener("dragstart", onDragStart);
    el.addEventListener("dragover", onDragOver);
    el.addEventListener("dragend", onDragEnd);
    el.addEventListener("drop", onDrop);

    return el;
}

// --- Scroll preview to article ---
function scrollPreviewTo(id) {
  // Try both coverage report and news brief selectors
  const target = document.querySelector(`.preview-article[data-preview-id="${id}"]`) ||
                 document.querySelector(`.preview-brief-article[data-preview-id="${id}"]`);
  if (target) {
    target.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

// --- Drag & Drop ---
function onDragStart(e) {
  draggedId = e.currentTarget.dataset.id;
  e.currentTarget.classList.add("dragging");
  e.dataTransfer.effectAllowed = "move";
}
function onDragOver(e) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; }
function onDrop(e) {
  e.preventDefault();
  const targetId = e.currentTarget.dataset.id;
  if (!draggedId || draggedId === targetId) return;
  const fromIdx = articles.findIndex(a => a.id === draggedId);
  const toIdx = articles.findIndex(a => a.id === targetId);
  if (fromIdx < 0 || toIdx < 0) return;
  const [moved] = articles.splice(fromIdx, 1);
  articles.splice(toIdx, 0, moved);
  saveOrder();
  render();
  updatePreview();
}
function onDragEnd(e) {
  draggedId = null;
  document.querySelectorAll(".dragging").forEach(el => el.classList.remove("dragging"));
}

// --- Actions ---
function toggleArticle(id) {
  const article = articles.find(a => a.id === id);
  if (!article) return;
  article.included = !article.included;
  saveIncluded();
  render();
  updatePreview();
}

async function retryArticle(id) {
  await chrome.runtime.sendMessage({ type: "retryArticle", id });
  setTimeout(async () => { await loadArticles(); render(); updatePreview(); }, 2000);
}

async function removeArticle(id) {
  await chrome.runtime.sendMessage({ type: "removeArticle", id });
  articles = articles.filter(a => a.id !== id);
  render();
  updatePreview();
}

// --- Manual Edit Modal ---
function openManualEdit(id) {
  const article = articles.find(a => a.id === id);
  if (!article) return;
  const data = article.cleaned || article.raw || {};

  // Remove existing modal
  const existing = document.getElementById("editModal");
  if (existing) existing.remove();

  const modal = document.createElement("div");
  modal.id = "editModal";
  modal.className = "edit-modal-overlay";

  let summaryField = "";
  if (currentReportType === "newsBrief") {
    summaryField = `<label>Brief Summary<textarea id="editBriefSummary" rows="3" placeholder="60-80 word summary...">${esc(data.briefSummary || "")}</textarea></label>`;
  }

  modal.innerHTML = `
    <div class="edit-modal">
      <h3>Edit Article Manually</h3>
      <label>Headline<input type="text" id="editHeadline" value="${escAttr(data.headline)}"></label>
      <label>Publication<input type="text" id="editPub" value="${escAttr(data.publication)}"></label>
      <label>Author<input type="text" id="editAuthor" value="${escAttr(data.author)}"></label>
      <label>URL<input type="text" id="editUrl" value="${escAttr(article.url)}"></label>
      ${summaryField}
      <label>Full Text<textarea id="editBody" rows="10" placeholder="Paste article text here...">${esc(data.body)}</textarea></label>
      <div class="edit-modal-actions">
        <button class="btn btn-outline" id="editCancel">Cancel</button>
        <button class="btn btn-primary" id="editSave">Save to Report</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  document.getElementById("editCancel").addEventListener("click", () => modal.remove());
  modal.addEventListener("click", (e) => { if (e.target === modal) modal.remove(); });

  document.getElementById("editSave").addEventListener("click", async () => {
    const cleaned = {
      headline: document.getElementById("editHeadline").value.trim(),
      publication: document.getElementById("editPub").value.trim(),
      author: document.getElementById("editAuthor").value.trim(),
      body: document.getElementById("editBody").value.trim(),
    };

    // Include brief summary if in news brief mode
    if (currentReportType === "newsBrief") {
      const briefSummaryEl = document.getElementById("editBriefSummary");
      if (briefSummaryEl) {
        cleaned.briefSummary = briefSummaryEl.value.trim();
      }
    }

    // Update in storage via background
    await chrome.runtime.sendMessage({
      type: "manualUpdateArticle",
      id,
      cleaned,
      url: document.getElementById("editUrl").value.trim(),
    });

    // Update local state
    const local = articles.find(a => a.id === id);
    if (local) {
      local.cleaned = cleaned;
      local.status = "processed";
      local.url = document.getElementById("editUrl").value.trim();
    }

    modal.remove();
    render();
    updatePreview();
  });
}

function escAttr(s) {
  return (s || "").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// --- Manual edit for failed articles ---
function editArticleManually(id) {
  const article = articles.find(a => a.id === id);
  if (!article) return;
  const data = article.cleaned || article.raw;

  const overlay = document.createElement("div");
  overlay.className = "edit-modal-overlay";
  overlay.innerHTML = `
    <div class="edit-modal">
      <h3>Edit Article Manually</h3>
      <label>Headline</label>
      <input type="text" id="editHeadline" value="${escAttr(data.headline)}">
      <label>Publication</label>
      <input type="text" id="editPub" value="${escAttr(data.publication)}">
      <label>Author</label>
      <input type="text" id="editAuthor" value="${escAttr(data.author)}">
      <label>URL</label>
      <input type="text" id="editUrl" value="${escAttr(article.url)}">
      <label>Full Text (paste article body here)</label>
      <textarea id="editBody">${esc(data.body)}</textarea>
      <div class="edit-modal-actions">
        <button class="btn-cancel" id="editCancel">Cancel</button>
        <button class="btn-save" id="editSave">Save to Report</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  document.getElementById("editCancel").addEventListener("click", () => overlay.remove());
  overlay.addEventListener("click", (e) => { if (e.target === overlay) overlay.remove(); });

  document.getElementById("editSave").addEventListener("click", async () => {
    const cleaned = {
      headline: document.getElementById("editHeadline").value.trim(),
      publication: document.getElementById("editPub").value.trim(),
      author: document.getElementById("editAuthor").value.trim(),
      body: document.getElementById("editBody").value.trim(),
    };
    // Update in storage via background
    await chrome.runtime.sendMessage({
      type: "updateArticleManually",
      id,
      url: document.getElementById("editUrl").value.trim(),
      cleaned,
    });
    // Update local state
    const idx = articles.findIndex(a => a.id === id);
    if (idx >= 0) {
      articles[idx].cleaned = cleaned;
      articles[idx].status = "processed";
      articles[idx].error = null;
      articles[idx].url = document.getElementById("editUrl").value.trim();
    }
    overlay.remove();
    render();
    updatePreview();
  });
}

function escAttr(s) {
  return (s || "").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// --- Persistence ---
function saveIncluded() {
  const map = {};
  articles.forEach(a => { map[a.id] = a.included; });
  chrome.storage.local.set({ [`inclusions_${currentReportId}`]: map });
}
function saveOrder() {
  chrome.storage.local.set({ [`order_${currentReportId}`]: articles.map(a => a.id) });
}
function saveSections() {
  chrome.storage.local.set({ [`sections_${currentReportId}`]: articleSections });
}

// --- Generate article summary for News Brief ---
async function generateArticleSummary(id) {
  const article = articles.find(a => a.id === id);
  if (!article || article.status !== "processed") return;

  const data = article.cleaned || article.raw;

  // Show spinner in status
  const statusEl = document.querySelector(`.article-item[data-id="${id}"] .article-status`);
  if (statusEl) {
    statusEl.innerHTML = '<span class="spinner"></span>';
  }

  try {
    const response = await chrome.runtime.sendMessage({
      type: "generateNewsBriefSummary",
      articleId: id,
      headline: data.headline,
      publication: data.publication,
      body: data.body,
      url: article.url,
      reportId: currentReportId,
      section: articleSections[id] || "unassigned",
    });

    if (response && response.summary) {
      // Store the summary on the article
      const local = articles.find(a => a.id === id);
      if (local) {
        if (!local.cleaned) local.cleaned = { ...local.raw };
        local.cleaned.briefSummary = response.summary;
        // Store translated headline if provided
        if (response.translatedHeadline) {
          local.cleaned.translatedHeadline = response.translatedHeadline;
        }
        // Store country code if provided
        if (response.countryCode) {
          local.cleaned.countryCode = response.countryCode;
        }
      }
    }
  } catch (err) {
    console.error("Summary generation failed:", err);
  }

  render();
  updatePreview();
}

// --- Generate all summaries for news brief ---
async function generateAllSummaries() {
  const included = articles.filter(a => a.included && a.status === "processed");
  const needsSummary = included.filter(a => !(a.cleaned || a.raw).briefSummary);
  const btn = document.getElementById("generateAllSummariesBtn");
  const progressContainer = document.getElementById("summaryProgressContainer");
  const progressFill = document.getElementById("summaryProgressFill");
  const progressText = document.getElementById("summaryProgressText");

  if (needsSummary.length === 0) {
    if (btn) btn.textContent = "✓ All done";
    setTimeout(() => { if (btn) btn.textContent = "✦ Generate All Summaries"; }, 1500);
    return;
  }

  if (btn) { btn.textContent = "Generating..."; btn.disabled = true; }

  // Show progress bar
  if (progressContainer) progressContainer.style.display = "flex";
  if (progressFill) progressFill.style.width = "0%";
  if (progressText) progressText.textContent = `0 / ${needsSummary.length}`;

  let completed = 0;
  for (const article of needsSummary) {
    await generateArticleSummary(article.id);
    completed++;

    // Update progress bar (reference DOM directly since it's outside the preview)
    const fill = document.getElementById("summaryProgressFill");
    const text = document.getElementById("summaryProgressText");
    const pct = Math.round((completed / needsSummary.length) * 100);
    if (fill) fill.style.width = pct + "%";
    if (text) text.textContent = `${completed} / ${needsSummary.length}`;

    // Brief pause between requests to avoid rate limiting
    if (completed < needsSummary.length) {
      await new Promise(resolve => setTimeout(resolve, 1500));
    }
  }

  if (btn) { btn.textContent = "✦ Generate All Summaries"; btn.disabled = false; }

  // Hide progress bar after a brief delay
  const container = document.getElementById("summaryProgressContainer");
  if (container) {
    setTimeout(() => { container.style.display = "none"; }, 2000);
  }
}

// --- Auto-categorize articles for news brief ---
async function autoCategorizeArticles() {
  const uncategorized = articles.filter(a => !articleSections[a.id] || articleSections[a.id] === "unassigned");
  if (uncategorized.length === 0) return;

  const btn = document.getElementById("autoCategorizeBtn");
  if (btn) { btn.textContent = "Categorizing..."; btn.disabled = true; }

  try {
    const articleData = uncategorized.map(a => {
      const d = a.cleaned || a.raw;
      return { id: a.id, headline: d.headline, publication: d.publication, body: (d.body || "").slice(0, 300) };
    });

    const response = await chrome.runtime.sendMessage({
      type: "autoCategorizeArticles",
      articles: articleData,
    });

    if (response && response.assignments) {
      Object.entries(response.assignments).forEach(([id, section]) => {
        if (NEWS_BRIEF_SECTIONS.some(s => s.id === section)) {
          articleSections[id] = section;
        }
      });
      saveSections();
      render();
      updatePreview();
    }
  } catch (err) {
    console.error("Auto-categorize failed:", err);
  }

  if (btn) { btn.textContent = "⚡ Auto-Categorize"; btn.disabled = false; }
}

// --- Check redundancies in news brief ---
async function checkRedundancies() {
  const included = articles.filter(a => a.included && a.status === "processed");
  if (included.length < 2) return;

  const btn = document.getElementById("checkRedundanciesBtn");
  const resultsEl = document.getElementById("redundancyResults");
  if (btn) { btn.textContent = "Checking..."; btn.disabled = true; }
  if (resultsEl) resultsEl.innerHTML = "";

  try {
    const articleData = included.map(a => {
      const d = a.cleaned || a.raw;
      return {
        id: a.id,
        headline: d.headline,
        publication: d.publication,
        summary: d.briefSummary || (d.body || "").slice(0, 200),
        section: articleSections[a.id] || "unassigned",
      };
    });

    const response = await chrome.runtime.sendMessage({
      type: "checkRedundancies",
      articles: articleData,
    });

    if (response && response.groups && response.groups.length > 0) {
      let html = '<div class="redundancy-header">⚠ Potential redundancies found:</div>';
      response.groups.forEach((group, idx) => {
        html += `<div class="redundancy-group">`;
        html += `<div class="redundancy-topic"><strong>Topic ${idx + 1}:</strong> ${esc(group.topic)}</div>`;
        html += `<ul class="redundancy-articles">`;
        group.articleIds.forEach(id => {
          const a = articles.find(x => x.id === id);
          if (a) {
            const d = a.cleaned || a.raw;
            html += `<li>`;
            html += `<span class="redundancy-headline">${esc(d.headline)}</span>`;
            html += ` <span class="redundancy-pub">(${esc(d.publication)})</span>`;
            html += ` <button class="redundancy-exclude-btn" data-id="${id}">Exclude</button>`;
            html += `</li>`;
          }
        });
        html += `</ul></div>`;
      });
      if (resultsEl) {
        resultsEl.innerHTML = html;
        // Attach exclude button handlers
        resultsEl.querySelectorAll(".redundancy-exclude-btn").forEach(btn => {
          btn.addEventListener("click", (e) => {
            const id = e.target.dataset.id;
            const article = articles.find(a => a.id === id);
            if (article) {
              article.included = false;
              saveIncluded();
              render();
              updatePreview();
            }
          });
        });
      }
    } else {
      if (resultsEl) resultsEl.innerHTML = '<div class="redundancy-clear">✓ No redundancies detected. Each article covers a distinct news cycle.</div>';
    }
  } catch (err) {
    console.error("Redundancy check failed:", err);
    if (resultsEl) resultsEl.innerHTML = '<div class="redundancy-clear">Failed to check. Try again.</div>';
  }

  if (btn) { btn.textContent = "🔍 Check Redundancies"; btn.disabled = false; }
}

// --- Quality check for news brief ---
async function runQualityCheck() {
  const included = articles.filter(a => a.included && a.status === "processed");
  const withSummaries = included.filter(a => (a.cleaned || a.raw).briefSummary);
  if (withSummaries.length === 0) return;

  const btn = document.getElementById("qualityCheckBtn");
  const resultsEl = document.getElementById("redundancyResults");
  if (btn) { btn.textContent = "Checking..."; btn.disabled = true; }
  if (resultsEl) resultsEl.innerHTML = "";

  try {
    const articleData = withSummaries.map(a => {
      const d = a.cleaned || a.raw;
      return {
        id: a.id,
        headline: d.translatedHeadline || d.headline,
        publication: d.publication,
        summary: d.briefSummary,
        bodyExcerpt: (d.body || "").slice(0, 400),
      };
    });

    const response = await chrome.runtime.sendMessage({
      type: "qualityCheck",
      articles: articleData,
    });

    if (response && response.issues && response.issues.length > 0) {
      let html = '<div class="redundancy-header">⚠ Quality issues found:</div>';
      response.issues.forEach(issue => {
        const a = articles.find(x => x.id === issue.articleId);
        const d = a ? (a.cleaned || a.raw) : {};
        html += `<div class="redundancy-group">`;
        html += `<div class="redundancy-topic"><strong>${esc(d.headline || "")}</strong> <span class="redundancy-pub">(${esc(d.publication || "")})</span></div>`;
        html += `<div class="quality-issue-desc">${esc(issue.description)}</div>`;
        html += `<div class="quality-issue-actions">`;
        html += `<button class="redundancy-exclude-btn" data-id="${issue.articleId}" data-action="regen">↻ Regenerate Summary</button>`;
        html += `<button class="redundancy-exclude-btn" data-id="${issue.articleId}" data-action="edit">✎ Edit</button>`;
        html += `</div>`;
        html += `</div>`;
      });
      if (resultsEl) {
        resultsEl.innerHTML = html;
        resultsEl.querySelectorAll("[data-action='regen']").forEach(btn => {
          btn.addEventListener("click", (e) => {
            const id = e.target.dataset.id;
            // Clear existing summary and regenerate
            const local = articles.find(a => a.id === id);
            if (local && local.cleaned) local.cleaned.briefSummary = "";
            generateArticleSummary(id);
          });
        });
        resultsEl.querySelectorAll("[data-action='edit']").forEach(btn => {
          btn.addEventListener("click", (e) => {
            openManualEdit(e.target.dataset.id);
          });
        });
      }
    } else {
      if (resultsEl) resultsEl.innerHTML = '<div class="redundancy-clear">✓ No quality issues detected. Headlines and summaries look good.</div>';
    }
  } catch (err) {
    console.error("Quality check failed:", err);
    if (resultsEl) resultsEl.innerHTML = '<div class="redundancy-clear">Failed to check. Try again.</div>';
  }

  if (btn) { btn.textContent = "✅ Quality Check"; btn.disabled = false; }
}

// --- Translate IX articles ---
async function translateIXArticles() {
  const ixArticles = articles.filter(a => articleSections[a.id] === "ix" && a.included && a.status === "processed");
  if (ixArticles.length === 0) return;

  // Find the translate button and show progress
  const translateBtns = document.querySelectorAll(".section-translate-btn");
  translateBtns.forEach(btn => { btn.textContent = "Translating..."; btn.disabled = true; });

  try {
    const articleData = ixArticles.map(a => {
      const d = a.cleaned || a.raw;
      const rawD = a.raw || {};
      return { id: a.id, headline: d.headline || rawD.headline, publication: d.publication, body: (d.body || "").slice(0, 500), url: a.url };
    });

    const response = await chrome.runtime.sendMessage({
      type: "translateIXHeadlines",
      articles: articleData,
    });

    if (response && response.translations) {
      // Apply translations to local state
      Object.entries(response.translations).forEach(([id, data]) => {
        const local = articles.find(a => a.id === id);
        if (local) {
          if (!local.cleaned) local.cleaned = { ...local.raw };
          if (data.translatedHeadline) {
            local.cleaned.translatedHeadline = data.translatedHeadline;
          }
          if (data.countryCode) {
            local.cleaned.countryCode = data.countryCode;
          }
        }
      });

      render();
      updatePreview();
    }
  } catch (err) {
    console.error("IX translation failed:", err);
  }

  translateBtns.forEach(btn => { btn.textContent = "🌐 Translate"; btn.disabled = false; });
}

// --- Syndication ---
function saveSyndication() {
  chrome.storage.local.set({ [`syndication_${currentReportId}`]: syndicationGroups });
}

function getSyndicationGroup(articleId) {
  return syndicationGroups.find(g => g.primaryId === articleId || g.childIds.includes(articleId));
}

function isChildArticle(articleId) {
  return syndicationGroups.some(g => g.childIds.includes(articleId));
}

function isPrimaryArticle(articleId) {
  return syndicationGroups.some(g => g.primaryId === articleId);
}

async function checkSyndication() {
  const included = articles.filter(a => a.included && a.status === "processed");
  if (included.length < 2) return;

  const btn = document.getElementById("syndicationBtn");
  const progressContainer = document.getElementById("summaryProgressContainer");
  const progressFill = document.getElementById("summaryProgressFill");
  const progressText = document.getElementById("summaryProgressText");

  if (btn) { btn.textContent = "Scanning..."; btn.disabled = true; }
  if (progressContainer) progressContainer.style.display = "flex";
  if (progressFill) progressFill.style.width = "0%";
  if (progressText) progressText.textContent = "Finding matches...";

  try {
    const articleData = included.map(a => {
      const d = a.cleaned || a.raw;
      return {
        id: a.id,
        headline: d.headline,
        publication: d.publication,
        bodyExcerpt: (d.body || "").slice(0, 300),
        fullBody: (d.body || "").slice(0, 3000),
      };
    });

    // Pre-pass: client-side headline similarity check
    const headlineGroups = findSimilarHeadlines(articleData);

    if (progressFill) progressFill.style.width = "20%";
    if (progressText) progressText.textContent = `${headlineGroups.length} headline match(es) found, verifying...`;
    if (btn) btn.textContent = headlineGroups.length > 0 ? "Confirming..." : "AI scanning...";

    const response = await chrome.runtime.sendMessage({
      type: "checkSyndication",
      articles: articleData,
      preMatchedGroups: headlineGroups,
    });

    if (progressFill) progressFill.style.width = "100%";
    if (progressText) progressText.textContent = "Done";
    if (btn) btn.textContent = "🔗 Syndication";

    if (response && response.groups && response.groups.length > 0) {
      syndicationGroups = response.groups.map(g => ({
        primaryId: g.primaryId,
        childIds: g.childIds || [],
      }));
      // Keep child articles included (toggle stays on)
      // They're visually grouped under the primary, not hidden
      saveSyndication();

      render();
      updatePreview();
      showSyndicationResults(syndicationGroups);
    } else {
      showSyndicationResults([]);
    }
  } catch (err) {
    console.error("Syndication check failed:", err);
  }

  if (btn) { btn.textContent = "🔗 Syndication"; btn.disabled = false; }
  if (progressContainer) {
    setTimeout(() => { progressContainer.style.display = "none"; }, 2000);
  }
}

// Client-side headline similarity detection
function findSimilarHeadlines(articleData) {
  const groups = [];
  const used = new Set();

  for (let i = 0; i < articleData.length; i++) {
    if (used.has(articleData[i].id)) continue;
    const matches = [articleData[i].id];
    const h1 = normalizeHeadline(articleData[i].headline);

    for (let j = i + 1; j < articleData.length; j++) {
      if (used.has(articleData[j].id)) continue;
      const h2 = normalizeHeadline(articleData[j].headline);
      if (headlineSimilarity(h1, h2) > 0.85) {
        matches.push(articleData[j].id);
        used.add(articleData[j].id);
      }
    }

    if (matches.length > 1) {
      used.add(articleData[i].id);
      groups.push({ articleIds: matches, reason: "near-identical headlines" });
    }
  }
  return groups;
}

function normalizeHeadline(h) {
  return (h || "").toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();
}

function headlineSimilarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const wordsA = a.split(" ");
  const wordsB = b.split(" ");
  const setA = new Set(wordsA);
  const setB = new Set(wordsB);
  let overlap = 0;
  setA.forEach(w => { if (setB.has(w)) overlap++; });
  return overlap / Math.max(setA.size, setB.size);
}

function showSyndicationResults(groups) {
  // Show results in a modal
  const existing = document.getElementById("syndicationModal");
  if (existing) existing.remove();

  const modal = document.createElement("div");
  modal.id = "syndicationModal";
  modal.className = "edit-modal-overlay";

  let content = '<div class="edit-modal" style="width:600px;">';
  content += '<h3>Syndication Groups</h3>';

  if (groups.length === 0) {
    content += '<p style="color:#888;font-size:12px;">No syndicated articles detected. Each article appears to be unique.</p>';
  } else {
    content += `<p style="font-size:11px;color:#555;margin-bottom:12px;">${groups.length} syndication group(s) found. Primary articles are highlighted; syndicated copies are grouped underneath.</p>`;
    groups.forEach((group, idx) => {
      const primary = articles.find(a => a.id === group.primaryId);
      const primaryData = primary ? (primary.cleaned || primary.raw) : {};
      content += `<div class="syndication-group">`;
      content += `<div class="syndication-group-header">Group ${idx + 1}</div>`;
      content += `<div class="syndication-primary">`;
      content += `<span class="syndication-badge primary">PRIMARY</span>`;
      content += `<strong>${esc(primaryData.headline || "")}</strong> — <em>${esc(primaryData.publication || "")}</em>`;
      content += `</div>`;
      content += `<ul class="syndication-children">`;
      (group.childIds || []).forEach(childId => {
        const child = articles.find(a => a.id === childId);
        const childData = child ? (child.cleaned || child.raw) : {};
        content += `<li>`;
        content += `<span class="syndication-badge child">SYNDICATED</span>`;
        content += `${esc(childData.headline || "")} — <em>${esc(childData.publication || "")}</em>`;
        content += ` <button class="syndication-make-primary" data-group="${idx}" data-id="${childId}">Make Primary</button>`;
        content += `</li>`;
      });
      content += `</ul></div>`;
    });
  }

  content += '<div class="edit-modal-actions"><button class="btn btn-outline" id="syndicationClose">Close</button>';
  if (groups.length > 0) {
    content += '<button class="btn btn-outline" id="syndicationClear">Clear All Groups</button>';
  }
  content += '</div></div>';

  modal.innerHTML = content;
  document.body.appendChild(modal);

  document.getElementById("syndicationClose").addEventListener("click", () => modal.remove());
  modal.addEventListener("click", (e) => { if (e.target === modal) modal.remove(); });

  const clearBtn = document.getElementById("syndicationClear");
  if (clearBtn) {
    clearBtn.addEventListener("click", () => {
      syndicationGroups = [];
      saveSyndication();
      render();
      updatePreview();
      modal.remove();
    });
  }

  // Make Primary buttons
  modal.querySelectorAll(".syndication-make-primary").forEach(btn => {
    btn.addEventListener("click", (e) => {
      const groupIdx = parseInt(e.target.dataset.group);
      const newPrimaryId = e.target.dataset.id;
      const group = syndicationGroups[groupIdx];
      if (group) {
        // Swap primary and child
        const oldPrimaryId = group.primaryId;
        group.childIds = group.childIds.filter(id => id !== newPrimaryId);
        group.childIds.push(oldPrimaryId);
        group.primaryId = newPrimaryId;

        saveSyndication();
        render();
        updatePreview();
        modal.remove();
        showSyndicationResults(syndicationGroups);
      }
    });
  });
}

// --- Stats ---
function updateStats() {
  const total = articles.length;
  const syndicatedChildIds = new Set();
  syndicationGroups.forEach(g => g.childIds.forEach(id => syndicatedChildIds.add(id)));
  const syndications = syndicatedChildIds.size;
  const originals = total - syndications;
  const pubs = new Set(articles.map(a => (a.cleaned || a.raw).publication)).size;
  document.getElementById("statTotal").textContent = total;
  document.getElementById("statOriginals").textContent = originals;
  document.getElementById("statSyndications").textContent = syndications;
  document.getElementById("statPubs").textContent = pubs;
}
function updateDownloadBtn() {
  let hasContent;
  if (currentReportType === "newsBrief") {
    hasContent = articles.some(a => a.status === "processed" && a.included && articleSections[a.id] && articleSections[a.id] !== "unassigned");
  } else {
    hasContent = articles.some(a => a.status === "processed" && a.included);
  }
  document.getElementById("downloadBtn").disabled = !hasContent;
}
function updateFilterCounts() {
  const all = articles.length;
  const inc = articles.filter(a => a.included).length;
  const exc = articles.filter(a => !a.included).length;
  document.getElementById("filterAll").textContent = `All (${all})`;
  document.getElementById("filterIncluded").textContent = `Included (${inc})`;
  document.getElementById("filterExcluded").textContent = `Excluded (${exc})`;
}

// --- Preview ---
function updatePreview() {
  if (currentReportType === "newsBrief") {
    updateNewsBriefPreview();
  } else {
    updateCoveragePreview();
  }
}

// --- News Brief Preview ---
function updateNewsBriefPreview() {
  const body = document.getElementById("previewBody");
  const included = articles.filter(a => a.included && a.status === "processed");

  if (included.length === 0) {
    body.innerHTML = '<div class="preview-empty">Add and process articles to see a preview.</div>';
    updatePreviewLabel();
    return;
  }

  let html = "";

  // Intro paragraph (editable)
  html += '<div class="preview-section">';
  html += '<div class="intro-header"><span class="intro-label">Introduction</span><button class="btn-generate-summary" id="insertIntroBtn">📝 Insert Template</button></div>';
  html += `<div class="preview-intro-editable" contenteditable="true" id="introEditor">${esc(savedIntroParagraph)}</div>`;
  html += '</div>';

  // Action buttons
  html += '<div class="brief-action-bar">';
  html += '<button class="btn-generate-summary" id="autoCategorizeBtn">⚡ Auto-Categorize</button>';
  html += '<button class="btn-generate-summary" id="generateAllSummariesBtn">✦ Generate All Summaries</button>';
  html += '<button class="btn-generate-summary" id="checkRedundanciesBtn">🔍 Check Redundancies</button>';
  html += '<button class="btn-generate-summary" id="qualityCheckBtn">✅ Quality Check</button>';
  html += '</div>';
  html += '<div class="redundancy-results" id="redundancyResults"></div>';

  // Group by section
  const grouped = {};
  NEWS_BRIEF_SECTIONS.forEach(s => { grouped[s.id] = []; });
  included.forEach(a => {
    const section = articleSections[a.id];
    if (section && grouped[section]) {
      grouped[section].push(a);
    }
  });

  let lastGroup = null;
  const orderedSections = getOrderedSections();

  orderedSections.forEach(section => {
    const sectionArticles = grouped[section.id];
    if (sectionArticles.length === 0) return;

    // Render group banner if entering a new group
    if (section.group && section.group !== lastGroup) {
      lastGroup = section.group;
      html += `<div class="preview-group-banner">${esc(section.group)}</div>`;
    }

    html += '<div class="preview-section news-brief-section">';
    html += `<div class="preview-section-title news-brief-section-title">${esc(section.label)}</div>`;
    html += '<div class="preview-brief-spacer"></div>';

    sectionArticles.forEach(a => {
      const d = a.cleaned || a.raw;
      const summary = d.briefSummary || "";
      // Use translated headline for IX section if available, with country code
      let displayHeadline = (section.id === "ix" && d.translatedHeadline) ? d.translatedHeadline : (d.headline || "");
      if (section.id === "ix" && d.countryCode) {
        // Only append if not already present
        if (!displayHeadline.match(/\[[A-Z]{2}\]\s*$/)) {
          displayHeadline += ` [${d.countryCode}]`;
        }
      }
      html += `<div class="preview-brief-article" data-preview-id="${a.id}">`;
      html += `<div class="brief-headline">${esc(displayHeadline)}</div>`;
      html += `<div class="brief-publication">${esc(d.publication)}</div>`;
      if (summary) {
        html += `<div class="brief-summary">${esc(summary)}</div>`;
      } else {
        html += `<div class="brief-summary brief-summary-empty">Summary not yet generated. Click ✦ to generate.</div>`;
      }
      html += '</div>';
    });

    html += '</div>';
  });

  body.innerHTML = html;
  updatePreviewLabel();

  // Attach intro editor events
  const introEditor = document.getElementById("introEditor");
  if (introEditor) {
    introEditor.addEventListener("blur", () => {
      savedIntroParagraph = introEditor.innerText;
      chrome.storage.local.set({ [`intro_${currentReportId}`]: savedIntroParagraph });
    });
  }
  const insertIntroBtn = document.getElementById("insertIntroBtn");
  if (insertIntroBtn) {
    insertIntroBtn.addEventListener("click", () => {
      savedIntroParagraph = DEFAULT_INTRO_PARAGRAPH;
      const editor = document.getElementById("introEditor");
      if (editor) editor.innerText = savedIntroParagraph;
      chrome.storage.local.set({ [`intro_${currentReportId}`]: savedIntroParagraph });
    });
  }

  // Attach action button events
  const catBtn = document.getElementById("autoCategorizeBtn");
  if (catBtn) catBtn.addEventListener("click", autoCategorizeArticles);
  const genAllBtn = document.getElementById("generateAllSummariesBtn");
  if (genAllBtn) genAllBtn.addEventListener("click", generateAllSummaries);
  const redBtn = document.getElementById("checkRedundanciesBtn");
  if (redBtn) redBtn.addEventListener("click", checkRedundancies);
  const qcBtn = document.getElementById("qualityCheckBtn");
  if (qcBtn) qcBtn.addEventListener("click", runQualityCheck);
}

// --- Coverage Report Preview (original) ---
function updateCoveragePreview() {
  const body = document.getElementById("previewBody");
  const included = articles.filter(a => a.included && a.status === "processed");

  if (included.length === 0) {
    body.innerHTML = '<div class="preview-empty">Add and process articles to see a preview.</div>';
    updatePreviewLabel();
    return;
  }

  let html = "";
  const showStats = document.getElementById("elStats").checked;
  const showSummary = document.getElementById("elSummary").checked;
  const showIndex = document.getElementById("elIndex").checked;
  const showCommentary = document.getElementById("elCommentary").checked;
  const showFullText = document.getElementById("elFullText").checked;

  // Coverage Stats
  if (showStats) {
    const total = included.length;
    const syndicatedChildIds = new Set();
    syndicationGroups.forEach(g => g.childIds.forEach(id => syndicatedChildIds.add(id)));
    const syndCount = included.filter(a => syndicatedChildIds.has(a.id)).length;
    const origCount = total - syndCount;
    const pubCount = new Set(included.map(a => (a.cleaned || a.raw).publication)).size;
    html += '<div class="preview-section preview-stats-line">';
    html += `<strong>${total}</strong> total &nbsp;&nbsp; <strong>${origCount}</strong> originals &nbsp;&nbsp; <strong>${syndCount}</strong> syndications &nbsp;&nbsp; <strong>${pubCount}</strong> publications`;
    html += '</div>';
  }

  // Topline Summary
  if (showSummary) {
    html += '<div class="preview-section">';
    html += '<div class="preview-section-title">Topline Summary</div>';
    html += `<div class="preview-summary-editable" contenteditable="true" id="summaryEditor" placeholder="Click 'Generate' to create an AI summary, or type your own...">${esc(savedSummary)}</div>`;
    html += '<div class="summary-controls">';
    html += `<input type="text" class="summary-guidance-input" id="summaryGuidance" placeholder="Guide the AI: e.g. 'focus on competitive positioning' or 'sentiment from Amazon's perspective'..." value="${escAttr(savedGuidance)}">`;
    html += '<button class="btn-generate-summary" id="generateSummaryBtn">✦ Generate</button>';
    html += '</div>';
    html += '</div>';
  }

  // Coverage Index — bullets with syndication sub-bullets
  if (showIndex) {
    html += '<div class="preview-section">';
    html += '<div class="preview-section-title">Coverage Index</div>';
    html += '<ul class="preview-index-list">';
    included.forEach(a => {
      const d = a.cleaned || a.raw;
      const pubHtml = a.url
        ? `<a href="${esc(a.url)}" target="_blank" class="pub-italic">${esc(d.publication)}</a>`
        : `<span class="pub-italic">${esc(d.publication)}</span>`;
      html += `<li data-preview-id="${a.id}">${esc(d.headline)}, ${pubHtml}`;
      // Show syndication sub-bullets
      const group = getSyndicationGroup(a.id);
      if (group && group.primaryId === a.id && group.childIds.length > 0) {
        html += '<ul class="sub-bullets">';
        group.childIds.forEach(childId => {
          const child = articles.find(x => x.id === childId);
          if (child) {
            const cd = child.cleaned || child.raw;
            if (child.url) {
              html += `<li><a href="${esc(child.url)}" target="_blank" class="pub-italic">${esc(cd.publication)}</a></li>`;
            } else {
              html += `<li><span class="pub-italic">${esc(cd.publication)}</span></li>`;
            }
          }
        });
        html += '</ul>';
      }
      html += '</li>';
    });
    html += '</ul></div>';
  }

  // Key Commentary — pull notable quotes
  if (showCommentary) {
    html += '<div class="preview-section">';
    html += '<div class="preview-section-title">Key Commentary</div>';
    html += '<div class="preview-commentary">';
    // Extract quotes from body text (lines starting with " or containing direct quotes)
    const quotes = extractQuotes(included);
    if (quotes.length > 0) {
      quotes.slice(0, 3).forEach(q => {
        html += `<p class="quote">"${esc(q.text)}" <span class="quote-source">— ${esc(q.publication)}</span></p>`;
      });
    } else {
      html += '<p style="color:#999;font-style:italic;">Quotes will be extracted when the report is downloaded.</p>';
    }
    html += '</div></div>';
  }

  // Full Text — no syndications, just main articles
  if (showFullText) {
    html += '<div class="preview-section">';
    html += '<div class="preview-section-title">Full Text</div>';
    included.forEach(a => {
      const d = a.cleaned || a.raw;
      html += `<div class="preview-article" data-preview-id="${a.id}">`;
      html += `<h3>${esc(d.headline)}</h3>`;
      html += `<span class="pub-link">${esc(d.publication)}</span>`;
      if (d.author) html += `<div class="author">${esc(d.author)}</div>`;
      html += `<div class="body-spacer"></div>`;
      const paras = (d.body || "").split(/\n\n+/).filter(Boolean);
      paras.forEach(p => { html += `<p>${esc(p)}</p>`; });
      html += '</div>';
    });
    html += '</div>';
  }

  body.innerHTML = html;
  updatePreviewLabel();

  // Attach summary event listeners after render
  const genBtn = document.getElementById("generateSummaryBtn");
  if (genBtn) {
    genBtn.addEventListener("click", generateSummary);
  }
  const editor = document.getElementById("summaryEditor");
  if (editor) {
    editor.addEventListener("blur", () => {
      savedSummary = editor.innerText;
      chrome.storage.local.set({ [`summary_${currentReportId}`]: savedSummary });
    });
  }
  const guidanceInput = document.getElementById("summaryGuidance");
  if (guidanceInput) {
    guidanceInput.addEventListener("blur", () => {
      savedGuidance = guidanceInput.value;
      chrome.storage.local.set({ [`guidance_${currentReportId}`]: savedGuidance });
    });
    guidanceInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        savedGuidance = guidanceInput.value;
        chrome.storage.local.set({ [`guidance_${currentReportId}`]: savedGuidance });
        generateSummary();
      }
    });
  }
}

// --- Generate AI Summary ---
async function generateSummary() {
  const btn = document.getElementById("generateSummaryBtn");
  const editor = document.getElementById("summaryEditor");
  if (!btn || !editor) return;

  btn.textContent = "Generating...";
  btn.disabled = true;

  const included = articles.filter(a => a.included && a.status === "processed");
  if (included.length === 0) {
    editor.textContent = "No processed articles to summarize.";
    btn.textContent = "✦ Generate Summary";
    btn.disabled = false;
    return;
  }

  // Build article snippets for the summary prompt
  const articleSnippets = included.map(a => {
    const d = a.cleaned || a.raw;
    const bodyPreview = (d.body || "").slice(0, 500);
    return `Headline: ${d.headline}\nPublication: ${d.publication}\nBody excerpt: ${bodyPreview}`;
  }).join("\n---\n");

  try {
    const guidance = document.getElementById("summaryGuidance")?.value || "";
    const { summary } = await chrome.runtime.sendMessage({
      type: "generateSummary",
      articleSnippets,
      articleCount: included.length,
      guidance,
    });
    savedSummary = summary;
    editor.textContent = summary;
    chrome.storage.local.set({ [`summary_${currentReportId}`]: savedSummary });
  } catch (err) {
    editor.textContent = "Failed to generate summary. Try again.";
  }

  btn.textContent = "✦ Regenerate";
  btn.disabled = false;
}

// --- Extract notable quotes from articles ---
function extractQuotes(articles) {
  const quotes = [];
  articles.forEach(a => {
    const d = a.cleaned || a.raw;
    const body = d.body || "";
    // Find sentences that look like direct quotes
    const matches = body.match(/"[^"]{30,200}"/g) || [];
    matches.forEach(m => {
      quotes.push({ text: m.replace(/^"|"$/g, ""), publication: d.publication });
    });
  });
  // Prefer longer, more substantive quotes
  quotes.sort((a, b) => b.text.length - a.text.length);
  return quotes;
}

function updatePreviewLabel() {
  if (currentReportType === "newsBrief") {
    const assigned = articles.filter(a => a.included && articleSections[a.id] && articleSections[a.id] !== "unassigned").length;
    const withSummary = articles.filter(a => a.included && (a.cleaned || a.raw).briefSummary).length;
    document.getElementById("previewLabel").textContent = `${assigned} assigned, ${withSummary} with summaries`;
    return;
  }
  const parts = [];
  if (document.getElementById("elSummary").checked) parts.push("Summary");
  if (document.getElementById("elIndex").checked) parts.push("Index");
  if (document.getElementById("elCommentary").checked) parts.push("Commentary");
  if (document.getElementById("elFullText").checked) parts.push("Full Text");
  document.getElementById("previewLabel").textContent = parts.length ? "Showing: " + parts.join(", ") : "No elements selected";
}

// --- Event Listeners ---

// Filter tabs
document.querySelectorAll(".filter-tab").forEach(tab => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".filter-tab").forEach(t => t.classList.remove("active"));
    tab.classList.add("active");
    filter = tab.dataset.filter;
    render();
  });
});

// Sort buttons
document.getElementById("sortPublication").addEventListener("click", () => {
  if (currentSort === "publication-asc") currentSort = "publication-desc";
  else currentSort = "publication-asc";
  applySortAndRender();
});
document.getElementById("sortHeadline").addEventListener("click", () => {
  if (currentSort === "headline-asc") currentSort = "headline-desc";
  else currentSort = "headline-asc";
  applySortAndRender();
});
document.getElementById("sortCustom").addEventListener("click", () => {
  currentSort = "custom";
  applySortAndRender();
});

function applySortAndRender() {
  // Update button active states
  document.querySelectorAll(".sort-btn").forEach(b => b.classList.remove("active"));
  if (currentSort === "custom") {
    document.getElementById("sortCustom").classList.add("active");
  } else if (currentSort.startsWith("publication")) {
    document.getElementById("sortPublication").classList.add("active");
    document.getElementById("sortPublication").textContent = currentSort === "publication-asc" ? "Publication ↑" : "Publication ↓";
  } else if (currentSort.startsWith("headline")) {
    document.getElementById("sortHeadline").classList.add("active");
    document.getElementById("sortHeadline").textContent = currentSort === "headline-asc" ? "Headline ↑" : "Headline ↓";
  }
  // Reset labels for non-active
  if (!currentSort.startsWith("publication")) document.getElementById("sortPublication").textContent = "Publication ↕";
  if (!currentSort.startsWith("headline")) document.getElementById("sortHeadline").textContent = "Headline ↕";

  // Apply sort to articles array (for coverage mode; news brief uses sections)
  if (currentSort !== "custom") {
    articles.sort((a, b) => {
      const da = a.cleaned || a.raw;
      const db = b.cleaned || b.raw;
      let valA, valB;
      if (currentSort.startsWith("publication")) {
        valA = (da.publication || "").toLowerCase();
        valB = (db.publication || "").toLowerCase();
      } else {
        valA = (da.headline || "").toLowerCase().replace(/^[^a-z0-9]+/, "");
        valB = (db.headline || "").toLowerCase().replace(/^[^a-z0-9]+/, "");
      }
      const cmp = valA.localeCompare(valB);
      return currentSort.endsWith("-desc") ? -cmp : cmp;
    });
  } else {
    // Reload original order from storage
    loadArticles().then(() => render());
    return;
  }
  render();
}

// Elements panel toggle
document.getElementById("elementsBtn").addEventListener("click", (e) => {
  e.stopPropagation();
  const panel = document.getElementById("elementsPanel");
  panel.style.display = panel.style.display === "none" ? "block" : "none";
});
document.addEventListener("click", (e) => {
  const panel = document.getElementById("elementsPanel");
  if (panel.style.display !== "none" && !panel.contains(e.target)) {
    panel.style.display = "none";
  }
});

// Element checkboxes
document.querySelectorAll(".element-option input").forEach(cb => {
  cb.addEventListener("change", () => {
    updatePreview();
    chrome.storage.local.set({
      reportElements: {
        stats: document.getElementById("elStats").checked,
        summary: document.getElementById("elSummary").checked,
        index: document.getElementById("elIndex").checked,
        commentary: document.getElementById("elCommentary").checked,
        fullText: document.getElementById("elFullText").checked,
      }
    });
  });
});

// Settings
document.getElementById("settingsBtn").addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

// Syndication check
document.getElementById("syndicationBtn").addEventListener("click", () => {
  checkSyndication();
});

// Hamburger — open reports sidebar
document.getElementById("hamburgerBtn").addEventListener("click", openSidebar);

// Report title — editable, saves on blur or Enter
const reportTitleEl = document.getElementById("reportTitle");
reportTitleEl.addEventListener("blur", saveReportName);
reportTitleEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    reportTitleEl.blur();
  }
});

async function saveReportName() {
  const newName = reportTitleEl.textContent.trim();
  if (!newName || !currentReportId) return;
  const { allReports } = await chrome.storage.local.get("allReports");
  const reports = allReports || [];
  const report = reports.find(r => r.id === currentReportId);
  if (report && report.name !== newName) {
    report.name = newName;
    await chrome.storage.local.set({ allReports: reports });
  }
}
document.getElementById("sidebarClose").addEventListener("click", closeSidebar);
document.getElementById("sidebarOverlay").addEventListener("click", closeSidebar);

function openSidebar() {
  document.getElementById("reportsSidebar").style.display = "flex";
  document.getElementById("sidebarOverlay").style.display = "block";
  loadSidebarReports();
}

function closeSidebar() {
  document.getElementById("reportsSidebar").style.display = "none";
  document.getElementById("sidebarOverlay").style.display = "none";
}

async function loadSidebarReports() {
  const { allReports } = await chrome.storage.local.get("allReports");
  const list = document.getElementById("sidebarReportsList");
  list.innerHTML = "";
  (allReports || []).forEach(r => {
    const li = document.createElement("li");
    li.className = r.id === currentReportId ? "active" : "";
    const created = new Date(r.createdAt);
    const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    const dateStr = `${months[created.getMonth()]} ${created.getDate()}`;
    const typeIcon = r.type === "newsBrief" ? "📰" : "📋";
    li.innerHTML = `<span>${typeIcon} ${esc(r.name)}</span><span class="report-date">${dateStr}</span>`;
    li.addEventListener("click", () => {
      if (r.id !== currentReportId) {
        window.location.href = `dashboard.html?report=${r.id}`;
      } else {
        closeSidebar();
      }
    });
    list.appendChild(li);
  });
}

// Sidebar: create new report
document.getElementById("sidebarCreateBtn").addEventListener("click", async () => {
  const name = document.getElementById("sidebarNewName").value.trim();
  if (!name) return;
  const reportType = document.getElementById("sidebarNewType").value;
  const { allReports } = await chrome.storage.local.get("allReports");
  const reports = allReports || [];
  const newReport = { id: crypto.randomUUID(), name, type: reportType, createdAt: Date.now() };
  reports.push(newReport);
  await chrome.storage.local.set({ allReports: reports });
  document.getElementById("sidebarNewName").value = "";
  window.location.href = `dashboard.html?report=${newReport.id}`;
});

// Download
document.getElementById("downloadBtn").addEventListener("click", async () => {
  const btn = document.getElementById("downloadBtn");
  btn.textContent = "Generating...";
  btn.disabled = true;

  // Send the ordered, included articles to background for download
  const included = articles.filter(a => a.included && a.status === "processed");
  const orderedIds = included.map(a => a.id);

  // Get report name for filename
  const { allReports } = await chrome.storage.local.get("allReports");
  const reportInfo = (allReports || []).find(r => r.id === currentReportId);
  const reportName = reportInfo?.name || "Coverage Report";

  if (currentReportType === "newsBrief") {
    // News Brief download
    const { ok } = await chrome.runtime.sendMessage({
      type: "downloadNewsBrief",
      orderedIds,
      reportId: currentReportId,
      reportName,
      sections: articleSections,
      introParagraph: savedIntroParagraph,
      sectionOrder: getOrderedSections().map(s => s.id),
    });
    btn.textContent = ok ? "✓ Downloaded" : "✕ Failed";
  } else {
    // Coverage Report download (original)
    const elements = {
      stats: document.getElementById("elStats").checked,
      summary: document.getElementById("elSummary").checked,
      index: document.getElementById("elIndex").checked,
      commentary: document.getElementById("elCommentary").checked,
      fullText: document.getElementById("elFullText").checked,
    };

    const { ok } = await chrome.runtime.sendMessage({ type: "downloadReport", orderedIds, reportId: currentReportId, reportName, elements, syndicationGroups });
    btn.textContent = ok ? "✓ Downloaded" : "✕ Failed";
  }

  setTimeout(() => { btn.textContent = "↓ Download DOCX"; updateDownloadBtn(); }, 2000);
});

// Storage changes — refresh when articles are processed
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local") {
    const reportKey = `report_${currentReportId}`;
    if (changes[reportKey] || changes.report) {
      loadArticles().then(() => { render(); updatePreview(); });
    }
  }
});

// Load saved element preferences
chrome.storage.local.get("reportElements", (data) => {
  if (data.reportElements) {
    document.getElementById("elStats").checked = data.reportElements.stats !== false;
    document.getElementById("elSummary").checked = data.reportElements.summary !== false;
    document.getElementById("elIndex").checked = data.reportElements.index !== false;
    document.getElementById("elCommentary").checked = !!data.reportElements.commentary;
    document.getElementById("elFullText").checked = data.reportElements.fullText !== false;
  }
});

// --- Helpers ---
function esc(s) {
  const div = document.createElement("div");
  div.textContent = s || "";
  return div.innerHTML;
}
