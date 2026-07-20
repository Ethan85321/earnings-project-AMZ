// background.js — Service worker orchestrator for Coverage Report Builder
// Loads dependencies via importScripts (non-module service worker)

importScripts("lib/docx.umd.js");
importScripts("report-store.js");
importScripts("ai-processor.js");
importScripts("docx-export.js");

const store = new ReportStore();

// --- Core functions ---

async function getConfig() {
  const { awsAccessKeyId, awsSecretAccessKey, awsRegion, bedrockModelId } =
    await chrome.storage.local.get(["awsAccessKeyId", "awsSecretAccessKey", "awsRegion", "bedrockModelId"]);
  return {
    accessKeyId: awsAccessKeyId || "",
    secretAccessKey: awsSecretAccessKey || "",
    region: awsRegion || "us-east-1",
    modelId: bedrockModelId || "us.anthropic.claude-haiku-4-5-20251001-v1:0",
  };
}

async function runOnTab(tabId) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ["readability.js"] });
  await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
}

async function addActiveTabToReport() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) return;
  await runOnTab(tab.id);
}

async function addHighlightedTabsToReport() {
  const tabs = await chrome.tabs.query({ highlighted: true, currentWindow: true });
  for (const tab of tabs) {
    await runOnTab(tab.id).catch(console.error);
  }
  return tabs.length;
}

async function processArticleWithAI(articleId, rawPayload) {
  const config = await getConfig();

  if (!config.accessKeyId) {
    await store.updateArticle(articleId, {
      status: "failed",
      error: "No AWS credentials configured. Set them in Settings.",
    });
    updateBadge();
    return;
  }

  try {
    const cleaned = await processArticle(rawPayload, config);
    await store.updateArticle(articleId, {
      status: "processed",
      error: null,
      cleaned,
    });
  } catch (err) {
    await store.updateArticle(articleId, {
      status: "failed",
      error: err.message || "Processing failed.",
    });
  }

  updateBadge();
}

async function updateBadge() {
  const count = await store.getArticleCount();
  chrome.action.setBadgeText({ text: count ? String(count) : "" });
  chrome.action.setBadgeBackgroundColor({ color: "#2a7ae2" });
}

// Helper: Call Bedrock and parse JSON response
async function callBedrockJSON(config, systemPrompt, userPrompt) {
  const { region, modelId } = config;
  const host = "bedrock-runtime." + region + ".amazonaws.com";
  const rawPath = "/model/" + modelId + "/invoke";
  const signedPath = "/model/" + modelId.replace(/:/g, "%3A") + "/invoke";
  const url = "https://" + host + rawPath;

  const requestBody = JSON.stringify({
    anthropic_version: "bedrock-2023-05-31",
    max_tokens: 4096,
    temperature: 0,
    system: systemPrompt,
    messages: [{ role: "user", content: userPrompt }],
  });

  const headers = await signBedrockRequest(host, signedPath, requestBody, config);
  const response = await fetch(url, { method: "POST", headers, body: requestBody });

  if (!response.ok) return null;

  const data = await response.json();
  let text = data.content[0].text.trim();
  if (text.startsWith("```")) {
    text = text.replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
  }
  try {
    return JSON.parse(text);
  } catch {
    console.error("[callBedrockJSON] Failed to parse:", text.slice(0, 200));
    return null;
  }
}

async function downloadReport() {
  const report = await store.getReport();
  const articles = report.articles.filter((a) => a.status === "processed");
  console.log("[Download] Total articles:", report.articles.length, "Processed:", articles.length);

  if (articles.length === 0) return false;

  try {
    const blob = await generateDocx(articles);

    // Convert blob to base64 data URL (service workers can't use URL.createObjectURL)
    const arrayBuffer = await blob.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    let binary = "";
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const base64 = btoa(binary);
    const dataUrl = "data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64," + base64;
    const filename = getReportFilename();

    await chrome.downloads.download({
      url: dataUrl,
      filename,
      saveAs: true,
    });

    return true;
  } catch (err) {
    console.error("[Download] DOCX generation or download failed:", err);
    return false;
  }
}

// --- Message handler ---

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "addArticleToReport") {
    // Store which report to add to
    if (msg.reportId) {
      chrome.storage.local.set({ activeReportId: msg.reportId });
    }
    addActiveTabToReport()
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (msg.type === "addHighlightedToReport") {
    if (msg.reportId) {
      chrome.storage.local.set({ activeReportId: msg.reportId });
    }
    addHighlightedTabsToReport()
      .then((count) => sendResponse({ ok: true, count }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (msg.type === "articleExtracted") {
    (async () => {
      const config = await getConfig();
      if (!config.accessKeyId) {
        sendResponse({ ok: false, error: "No AWS credentials configured. Set them in Settings." });
        return;
      }

      // Ensure store uses the active report
      const { activeReportId } = await chrome.storage.local.get("activeReportId");
      if (activeReportId) store.setReportId(activeReportId);

      const rawPayload = {
        headline: msg.headline || "",
        publication: msg.publication || "",
        author: msg.author || "",
        url: msg.url || "",
        body: msg.body || "",
        ogTitle: msg.ogTitle || "",
        ogSiteName: msg.ogSiteName || "",
        pageTitle: msg.pageTitle || "",
      };

      try {
        const article = await store.addArticle(rawPayload);
        updateBadge();
        sendResponse({ ok: true, id: article.id });

        // Process in background (don't block response)
        processArticleWithAI(article.id, rawPayload);
      } catch (err) {
        sendResponse({ ok: false, error: err.message });
      }
    })();
    return true;
  }

  if (msg.type === "retryArticle") {
    (async () => {
      const article = await store.getArticle(msg.id);
      if (!article) {
        sendResponse({ ok: false });
        return;
      }

      await store.updateArticle(msg.id, { status: "processing", error: null });
      sendResponse({ ok: true });

      // Re-process with raw payload including all metadata
      processArticleWithAI(msg.id, {
        headline: article.raw.headline || "",
        publication: article.raw.publication || "",
        author: article.raw.author || "",
        url: article.url,
        body: article.raw.body || "",
        ogTitle: article.raw.ogTitle || "",
        ogSiteName: article.raw.ogSiteName || "",
        pageTitle: article.raw.pageTitle || "",
      });
    })();
    return true;
  }

  if (msg.type === "updateArticleManually") {
    (async () => {
      await store.updateArticle(msg.id, {
        status: "processed",
        error: null,
        url: msg.url,
        cleaned: msg.cleaned,
      });
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (msg.type === "removeArticle") {
    store.removeArticle(msg.id).then(() => {
      updateBadge();
      sendResponse({ ok: true });
    });
    return true;
  }

  if (msg.type === "manualUpdateArticle") {
    (async () => {
      await store.updateArticle(msg.id, {
        status: "processed",
        error: null,
        cleaned: msg.cleaned,
        url: msg.url || undefined,
      });
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (msg.type === "downloadReport") {
    (async () => {
      try {
        // Use the ordered IDs from the dashboard if provided
        const report = await store.getReport();
        let articles;

        if (msg.orderedIds && msg.orderedIds.length) {
          // Build articles list in the exact order the dashboard specified
          const idToArticle = {};
          report.articles.forEach(a => { idToArticle[a.id] = a; });
          articles = msg.orderedIds
            .map(id => idToArticle[id])
            .filter(a => a && a.status === "processed");
        } else {
          articles = report.articles.filter(a => a.status === "processed");
        }

        if (articles.length === 0) {
          sendResponse({ ok: false });
          return;
        }

        // Get saved summary for this report
        const reportId = msg.reportId || "default";
        const summaryData = await chrome.storage.local.get(`summary_${reportId}`);
        const summary = summaryData[`summary_${reportId}`] || "";

        const elements = msg.elements || { summary: true, index: true, commentary: true, fullText: true };
        const syndicationGroups = msg.syndicationGroups || [];
        const blob = await generateDocx(articles, { summary, elements, syndicationGroups, allArticles: report.articles });
        const arrayBuffer = await blob.arrayBuffer();
        const bytes = new Uint8Array(arrayBuffer);
        let binary = "";
        for (let i = 0; i < bytes.length; i++) {
          binary += String.fromCharCode(bytes[i]);
        }
        const base64 = btoa(binary);
        const dataUrl = "data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64," + base64;

        // Filename: COVERAGE Report Name - MM/DD/YY.docx
        const now = new Date();
        const dd = String(now.getDate()).padStart(2, "0");
        const mm = String(now.getMonth() + 1).padStart(2, "0");
        const yy = String(now.getFullYear()).slice(-2);
        const reportName = (msg.reportName || "Coverage Report").replace(/[<>:"/\\|?*]/g, "");
        const filename = `COVERAGE ${reportName} - ${mm}-${dd}-${yy}.docx`;

        await chrome.downloads.download({ url: dataUrl, filename, saveAs: true });
        sendResponse({ ok: true });
      } catch (err) {
        console.error("[Download] Failed:", err);
        sendResponse({ ok: false });
      }
    })();
    return true;
  }

  if (msg.type === "clearReport") {
    store.clearReport().then(() => {
      updateBadge();
      sendResponse({ ok: true });
    });
    return true;
  }

  // --- News Brief: Generate article summary ---
  if (msg.type === "generateNewsBriefSummary") {
    (async () => {
      try {
        const config = await getConfig();
        if (!config.accessKeyId) {
          sendResponse({ summary: "" });
          return;
        }

        const body = (msg.body || "").slice(0, 6000);
        const isIX = msg.section === "ix";

        let systemPrompt = `You are a Report Generation Specialist for an advertising industry news brief. Generate a concise summary of the provided article.

CRITICAL RULES:
- The summary MUST be 60-80 words. Never exceed 80 words.
- Just summarize the facts. Don't editorialize or speculate.
- If the article has multiple unrelated sections, focus summaries only on sections where Amazon Ads is mentioned. If Amazon Ads is not mentioned, conduct a regular summary of the article.
- Never discuss implications for Amazon Ads if it's not mentioned in the article.
- Write in third person, present tense, journalistic style.
- Start with the subject/company taking action — never start with the publication name.
- Include key metrics, numbers, or quotes when present.
- Do not include the headline or publication name in the summary.`;

        if (isIX) {
          systemPrompt += `

TRANSLATION REQUIREMENT:
- The article may be in a non-English language. You MUST write the summary entirely in English regardless of the source language.
- You MUST also provide an English translation of the headline. If the headline is already in English, return it unchanged.
- You MUST determine the country this article is about or originates from, and provide the ISO 3166-1 alpha-2 country code (e.g., AU, DE, FR, BR, IN, ES, CN, JP, IT, UK). Use "UK" for United Kingdom (not "GB"). If the headline already contains a country code in brackets like [AU], extract it and do not duplicate it in translatedHeadline.
- Return your response as JSON: { "summary": "...", "translatedHeadline": "...", "countryCode": "XX" }
- The translatedHeadline should NOT include the country code bracket — that will be appended separately.`;
        } else {
          systemPrompt += `

Return ONLY the summary paragraph text, nothing else.`;
        }

        const userPrompt = `Article headline: ${msg.headline}
Publication: ${msg.publication}
URL: ${msg.url}

Article body:
${body}`;

        const { region, modelId } = config;
        const host = "bedrock-runtime." + region + ".amazonaws.com";
        const rawPath = "/model/" + modelId + "/invoke";
        const signedPath = "/model/" + modelId.replace(/:/g, "%3A") + "/invoke";
        const url = "https://" + host + rawPath;

        const requestBody = JSON.stringify({
          anthropic_version: "bedrock-2023-05-31",
          max_tokens: 512,
          temperature: 0,
          system: systemPrompt,
          messages: [{ role: "user", content: userPrompt }],
        });

        const headers = await signBedrockRequest(host, signedPath, requestBody, config);
        const response = await fetch(url, { method: "POST", headers, body: requestBody });

        if (!response.ok) {
          sendResponse({ summary: "" });
          return;
        }

        const data = await response.json();
        let rawText = data.content[0].text.trim();

        let summary = "";
        let translatedHeadline = "";
        let countryCode = "";

        if (isIX) {
          // Parse JSON response for IX articles
          try {
            if (rawText.startsWith("```")) {
              rawText = rawText.replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
            }
            const parsed = JSON.parse(rawText);
            summary = parsed.summary || "";
            translatedHeadline = parsed.translatedHeadline || "";
            countryCode = parsed.countryCode || "";
            // Strip any existing bracket country code from translated headline
            translatedHeadline = translatedHeadline.replace(/\s*\[[A-Z]{2}\]\s*$/, "").trim();
          } catch {
            // If JSON parse fails, treat entire response as summary
            summary = rawText;
          }
        } else {
          summary = rawText;
        }

        // Save the summary to storage
        const reportId = msg.reportId;
        const storageKey = reportId === "default" ? "report" : `report_${reportId}`;
        const stored = await chrome.storage.local.get(storageKey);
        const reportData = stored[storageKey] || { articles: [] };
        const articleIdx = reportData.articles.findIndex(a => a.id === msg.articleId);
        if (articleIdx >= 0) {
          if (!reportData.articles[articleIdx].cleaned) {
            reportData.articles[articleIdx].cleaned = { ...reportData.articles[articleIdx].raw };
          }
          reportData.articles[articleIdx].cleaned.briefSummary = summary;
          if (translatedHeadline) {
            reportData.articles[articleIdx].cleaned.translatedHeadline = translatedHeadline;
          }
          if (countryCode) {
            reportData.articles[articleIdx].cleaned.countryCode = countryCode;
          }
          await chrome.storage.local.set({ [storageKey]: reportData });
        }

        sendResponse({ summary, translatedHeadline, countryCode });
      } catch (err) {
        console.error("[NewsBriefSummary] Error:", err);
        sendResponse({ summary: "" });
      }
    })();
    return true;
  }

  // --- News Brief: Auto-categorize articles ---
  if (msg.type === "autoCategorizeArticles") {
    (async () => {
      try {
        const config = await getConfig();
        if (!config.accessKeyId) {
          sendResponse({ assignments: {} });
          return;
        }

        const articleList = msg.articles.map(a =>
          `ID: ${a.id}\nHeadline: ${a.headline}\nPublication: ${a.publication}\nExcerpt: ${a.body}`
        ).join("\n---\n");

        const systemPrompt = `You categorize advertising industry news articles into sections for a biweekly news brief. The sections are:

- "us" = Amazon Ads news from U.S. publications (articles specifically about Amazon Ads products, features, partnerships, or Amazon-specific advertising news)
- "ix" = Amazon Ads international news (same as US but from non-US markets or about international expansion)
- "meta" = Meta/Facebook/Instagram advertising news
- "google" = Google Ads/YouTube advertising news
- "openai" = OpenAI/ChatGPT advertising news
- "tradedesk" = The Trade Desk advertising news
- "other" = Other industry news (any ad tech/advertising article not primarily about the above companies)

RULES:
- If an article is PRIMARILY about Amazon Ads (product launches, partnerships, features, Amazon-specific strategies), assign to "us" or "ix"
- If Amazon Ads is only briefly mentioned in an article primarily about another topic, categorize by the primary subject
- Articles about Amazon Autos, Amazon Prime Video ads, Amazon DSP, Amazon Publisher Services = "us" or "ix"
- Articles about upfronts where Amazon is the primary subject = "us"
- Articles about upfronts focused on other companies (Netflix, Disney, NBCU, Fox, WBD) = "other"
- If the publication is non-English or the headline contains [XX] country code brackets, lean toward "ix"

Return ONLY valid JSON: { "assignments": { "article_id": "section_id", ... } }`;

        const userPrompt = `Categorize these articles:\n\n${articleList}`;

        const { region, modelId } = config;
        const host = "bedrock-runtime." + region + ".amazonaws.com";
        const rawPath = "/model/" + modelId + "/invoke";
        const signedPath = "/model/" + modelId.replace(/:/g, "%3A") + "/invoke";
        const url = "https://" + host + rawPath;

        const requestBody = JSON.stringify({
          anthropic_version: "bedrock-2023-05-31",
          max_tokens: 2048,
          temperature: 0,
          system: systemPrompt,
          messages: [{ role: "user", content: userPrompt }],
        });

        const headers = await signBedrockRequest(host, signedPath, requestBody, config);
        const response = await fetch(url, { method: "POST", headers, body: requestBody });

        if (!response.ok) {
          sendResponse({ assignments: {} });
          return;
        }

        const data = await response.json();
        let text = data.content[0].text.trim();
        if (text.startsWith("```")) {
          text = text.replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
        }
        const parsed = JSON.parse(text);
        sendResponse({ assignments: parsed.assignments || {} });
      } catch (err) {
        console.error("[AutoCategorize] Error:", err);
        sendResponse({ assignments: {} });
      }
    })();
    return true;
  }

  // --- News Brief: Translate IX headlines ---
  if (msg.type === "translateIXHeadlines") {
    (async () => {
      try {
        const config = await getConfig();
        if (!config.accessKeyId) {
          sendResponse({ translations: {} });
          return;
        }

        const articleList = msg.articles.map(a =>
          `ID: ${a.id}\nHeadline: ${a.headline}\nPublication: ${a.publication}\nURL: ${a.url}\nExcerpt: ${a.body}`
        ).join("\n---\n");

        const systemPrompt = `You translate international advertising news article headlines into English and identify their country of origin.

For each article provided:
1. If the headline is NOT in English, translate it into natural, professional English.
2. If the headline IS already in English, return it unchanged.
3. Determine the 2-letter country code (ISO 3166-1 alpha-2) for where the article originates or is about. Use "UK" for United Kingdom (not "GB").
4. If the headline already ends with a bracketed country code like [AU] or [DE], strip it from the translated headline and return it as the countryCode.

Return ONLY valid JSON:
{
  "translations": {
    "article_id": { "translatedHeadline": "English headline without country bracket", "countryCode": "XX" },
    ...
  }
}`;

        const userPrompt = `Translate these headlines:\n\n${articleList}`;

        const { region, modelId } = config;
        const host = "bedrock-runtime." + region + ".amazonaws.com";
        const rawPath = "/model/" + modelId + "/invoke";
        const signedPath = "/model/" + modelId.replace(/:/g, "%3A") + "/invoke";
        const url = "https://" + host + rawPath;

        const requestBody = JSON.stringify({
          anthropic_version: "bedrock-2023-05-31",
          max_tokens: 4096,
          temperature: 0,
          system: systemPrompt,
          messages: [{ role: "user", content: userPrompt }],
        });

        const headers = await signBedrockRequest(host, signedPath, requestBody, config);
        const response = await fetch(url, { method: "POST", headers, body: requestBody });

        if (!response.ok) {
          sendResponse({ translations: {} });
          return;
        }

        const data = await response.json();
        let text = data.content[0].text.trim();
        if (text.startsWith("```")) {
          text = text.replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
        }
        const parsed = JSON.parse(text);
        const translations = parsed.translations || {};

        // Save translations to storage
        const { activeReportId } = await chrome.storage.local.get("activeReportId");
        const reportId = activeReportId || "default";
        const storageKey = reportId === "default" ? "report" : `report_${reportId}`;
        const stored = await chrome.storage.local.get(storageKey);
        const reportData = stored[storageKey] || { articles: [] };

        Object.entries(translations).forEach(([id, t]) => {
          const idx = reportData.articles.findIndex(a => a.id === id);
          if (idx >= 0) {
            if (!reportData.articles[idx].cleaned) {
              reportData.articles[idx].cleaned = { ...reportData.articles[idx].raw };
            }
            if (t.translatedHeadline) {
              reportData.articles[idx].cleaned.translatedHeadline = t.translatedHeadline;
            }
            if (t.countryCode) {
              reportData.articles[idx].cleaned.countryCode = t.countryCode;
            }
          }
        });

        await chrome.storage.local.set({ [storageKey]: reportData });
        sendResponse({ translations });
      } catch (err) {
        console.error("[TranslateIX] Error:", err);
        sendResponse({ translations: {} });
      }
    })();
    return true;
  }

  // --- Check Syndication (two-pass) ---
  if (msg.type === "checkSyndication") {
    (async () => {
      try {
        const config = await getConfig();
        if (!config.accessKeyId) {
          sendResponse({ groups: [], status: "no_credentials" });
          return;
        }

        const allArticles = msg.articles;
        const preMatchedGroups = msg.preMatchedGroups || [];
        const BATCH_SIZE = 50;

        // --- PRE-MATCHED: Groups with near-identical headlines are auto-confirmed ---
        // Just need to determine primary based on publication hierarchy
        const autoConfirmedGroups = [];
        const preMatchedIds = new Set();

        if (preMatchedGroups.length > 0) {
          const hierarchyPrompt = `For each group of syndicated articles (same article republished across outlets), determine which publication should be the PRIMARY based on this hierarchy (most to least established):

WSJ, NYT, Bloomberg, Reuters, AP, CNBC, Financial Times > Variety, AdExchanger, Digiday, Adweek, Ad Age, Marketing Dive, Marketing Brew > Other trade/regional outlets > MSN, Yahoo News, Yahoo Finance, AOL, aggregators.

The primary should be the most authoritative/established publication in the group.

Return ONLY valid JSON:
{
  "groups": [
    { "primaryId": "id", "childIds": ["id1", "id2"] }
  ]
}`;

          const groupsList = preMatchedGroups.map((g, idx) => {
            const arts = g.articleIds.map(id => {
              const a = allArticles.find(x => x.id === id);
              return a ? `ID: ${a.id} | Publication: ${a.publication} | Headline: ${a.headline}` : "";
            }).filter(Boolean).join("\n");
            return `Group ${idx + 1}:\n${arts}`;
          }).join("\n\n");

          const result = await callBedrockJSON(config, hierarchyPrompt, `Assign primaries for these syndication groups:\n\n${groupsList}`);
          if (result && result.groups) {
            autoConfirmedGroups.push(...result.groups);
            preMatchedGroups.forEach(g => g.articleIds.forEach(id => preMatchedIds.add(id)));
          }
        }

        // --- PASS 1: Check remaining articles for candidates ---
        const remainingArticles = allArticles.filter(a => !preMatchedIds.has(a.id));
        const candidateGroups = [];

        if (remainingArticles.length >= 2) {
          const batches = [];
          for (let i = 0; i < remainingArticles.length; i += BATCH_SIZE) {
            batches.push(remainingArticles.slice(i, i + BATCH_SIZE));
          }

          const pass1System = `You identify CANDIDATE syndication groups in a media coverage set based on headlines and brief excerpts. Syndication means the SAME article republished across multiple outlets — NOT different articles about the same topic.

Look for:
- Nearly identical or very similar headlines across different publications
- Same lead paragraph/opening text
- Wire service indicators (AP, Reuters bylines)
- Aggregator republishing (MSN, Yahoo News/Finance reprinting from another source)
- Same quotes or data points in the opening

DO NOT flag articles that merely cover the same news event with different reporting.

Return ONLY valid JSON:
{
  "candidates": [
    { "articleIds": ["id1", "id2", "id3"], "reason": "brief explanation" }
  ]
}

If no candidates: { "candidates": [] }`;

          for (const batch of batches) {
            const batchList = batch.map(a =>
              `ID: ${a.id}\nHeadline: ${a.headline}\nPublication: ${a.publication}\nExcerpt: ${a.bodyExcerpt}`
            ).join("\n---\n");

            const otherHeadlines = remainingArticles
              .filter(a => !batch.some(b => b.id === a.id))
              .map(a => `ID: ${a.id} | ${a.headline} | ${a.publication}`)
              .join("\n");

            let userPrompt = `Identify candidate syndication groups.\n\n--- FULL DETAILS (this batch) ---\n${batchList}`;
            if (otherHeadlines) {
              userPrompt += `\n\n--- HEADLINES FROM OTHER BATCHES (cross-reference) ---\n${otherHeadlines}`;
            }

            const result = await callBedrockJSON(config, pass1System, userPrompt);
            if (result && result.candidates) {
              candidateGroups.push(...result.candidates);
            }

            if (batches.length > 1) {
              await new Promise(r => setTimeout(r, 1000));
            }
          }
        }

        // --- PASS 2: Confirm candidates with full body text ---
        const confirmedGroups = [...autoConfirmedGroups];

        if (candidateGroups.length > 0) {
          const pass2System = `You confirm whether candidate articles are truly syndicated (the SAME article republished) or just covering the same topic independently.

Compare the full body texts provided. Syndicated articles will have:
- 80%+ identical text
- Same quotes, same paragraph structure, same data points in same order
- Only minor editorial tweaks (headline changes, publication-specific additions)

Articles covering the same topic independently will have:
- Different sentence structure and wording
- Different quotes or sources cited
- Different analysis or framing

For confirmed syndication groups, choose the PRIMARY article from the most established publication:
Hierarchy: WSJ, NYT, Bloomberg, Reuters, AP, CNBC, Financial Times > Variety, AdExchanger, Digiday, Adweek, Ad Age, Marketing Dive, Marketing Brew > Regional/trade outlets > MSN, Yahoo News, Yahoo Finance, AOL, aggregators.

Return ONLY valid JSON:
{
  "confirmedGroups": [
    { "primaryId": "id_of_most_established", "childIds": ["syndicated_copy_id1", "syndicated_copy_id2"] }
  ]
}

If none confirmed: { "confirmedGroups": [] }`;

          for (const candidate of candidateGroups) {
            const groupArticles = candidate.articleIds
              .map(id => allArticles.find(a => a.id === id))
              .filter(Boolean);

            if (groupArticles.length < 2) continue;

            const detailList = groupArticles.map(a =>
              `ID: ${a.id}\nHeadline: ${a.headline}\nPublication: ${a.publication}\nFull body:\n${a.fullBody || a.bodyExcerpt}`
            ).join("\n\n===\n\n");

            const userPrompt = `Confirm whether these articles are syndicated copies:\n\n${detailList}`;

            const result = await callBedrockJSON(config, pass2System, userPrompt);
            if (result && result.confirmedGroups) {
              confirmedGroups.push(...result.confirmedGroups);
            }

            await new Promise(r => setTimeout(r, 1000));
          }
        }

        sendResponse({ groups: confirmedGroups, status: "complete" });
      } catch (err) {
        console.error("[CheckSyndication] Error:", err);
        sendResponse({ groups: [], status: "error", error: err.message });
      }
    })();
    return true;
  }

  // --- News Brief: Quality check ---
  if (msg.type === "qualityCheck") {
    (async () => {
      try {
        const config = await getConfig();
        if (!config.accessKeyId) {
          sendResponse({ issues: [] });
          return;
        }

        const articleList = msg.articles.map(a =>
          `ID: ${a.id}\nHeadline: ${a.headline}\nPublication: ${a.publication}\nSummary: ${a.summary}\nBody excerpt: ${a.bodyExcerpt}`
        ).join("\n---\n");

        const systemPrompt = `You are a quality assurance editor for an advertising industry news brief. Review each article's headline, summary, and body excerpt for errors.

Flag issues in these categories:
1. HEADLINE-SUMMARY MISMATCH: The summary describes a different story, product, company, or event than what the headline indicates. This is the most critical error.
2. FACTUAL INCONSISTENCY: The summary contains facts (numbers, names, dates) that contradict the body excerpt.
3. WRONG COMPANY FOCUS: The summary focuses on a different company than the headline suggests (e.g., headline is about Amazon but summary talks about Google).
4. SUMMARY TOO VAGUE: The summary is generic filler that could apply to any article and doesn't capture the specific news.
5. WORD COUNT VIOLATION: The summary is clearly too short (under 40 words) or too long (over 100 words).

RULES:
- Only flag genuine problems. Minor style differences are NOT issues.
- Be specific in your description — explain exactly what's wrong.
- If everything looks fine, return empty issues array.

Return ONLY valid JSON:
{
  "issues": [
    { "articleId": "id", "type": "HEADLINE-SUMMARY MISMATCH", "description": "Specific explanation of what's wrong" }
  ]
}

If no issues found: { "issues": [] }`;

        const userPrompt = `Review these articles for quality issues:\n\n${articleList}`;

        const { region, modelId } = config;
        const host = "bedrock-runtime." + region + ".amazonaws.com";
        const rawPath = "/model/" + modelId + "/invoke";
        const signedPath = "/model/" + modelId.replace(/:/g, "%3A") + "/invoke";
        const url = "https://" + host + rawPath;

        const requestBody = JSON.stringify({
          anthropic_version: "bedrock-2023-05-31",
          max_tokens: 4096,
          temperature: 0,
          system: systemPrompt,
          messages: [{ role: "user", content: userPrompt }],
        });

        const headers = await signBedrockRequest(host, signedPath, requestBody, config);
        const response = await fetch(url, { method: "POST", headers, body: requestBody });

        if (!response.ok) {
          sendResponse({ issues: [] });
          return;
        }

        const data = await response.json();
        let text = data.content[0].text.trim();
        if (text.startsWith("```")) {
          text = text.replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
        }
        const parsed = JSON.parse(text);
        sendResponse({ issues: parsed.issues || [] });
      } catch (err) {
        console.error("[QualityCheck] Error:", err);
        sendResponse({ issues: [] });
      }
    })();
    return true;
  }

  // --- News Brief: Check redundancies ---
  if (msg.type === "checkRedundancies") {
    (async () => {
      try {
        const config = await getConfig();
        if (!config.accessKeyId) {
          sendResponse({ groups: [] });
          return;
        }

        const articleList = msg.articles.map(a =>
          `ID: ${a.id} | Section: ${a.section} | Headline: ${a.headline} | Publication: ${a.publication} | Summary: ${a.summary}`
        ).join("\n");

        const systemPrompt = `You analyze a list of news articles for a biweekly industry news brief and identify redundancies — articles that cover the SAME announcement, news event, or news cycle.

RULES:
- Two articles are redundant if they report on the SAME specific event, announcement, product launch, partnership, or data point.
- Articles that cover the same COMPANY but about DIFFERENT news are NOT redundant.
- Articles in different sections (e.g., one in "us" and one in "other") CAN still be redundant if they're covering the same story.
- Only flag groups of 2+ articles that are clearly about the same news cycle.
- For each group, provide a short topic label describing what the shared news cycle is.
- If no redundancies exist, return an empty groups array.

Return ONLY valid JSON:
{
  "groups": [
    { "topic": "Short description of the shared news cycle", "articleIds": ["id1", "id2"] }
  ]
}

If no redundancies are found, return: { "groups": [] }`;

        const userPrompt = `Check these articles for redundancies:\n\n${articleList}`;

        const { region, modelId } = config;
        const host = "bedrock-runtime." + region + ".amazonaws.com";
        const rawPath = "/model/" + modelId + "/invoke";
        const signedPath = "/model/" + modelId.replace(/:/g, "%3A") + "/invoke";
        const url = "https://" + host + rawPath;

        const requestBody = JSON.stringify({
          anthropic_version: "bedrock-2023-05-31",
          max_tokens: 2048,
          temperature: 0,
          system: systemPrompt,
          messages: [{ role: "user", content: userPrompt }],
        });

        const headers = await signBedrockRequest(host, signedPath, requestBody, config);
        const response = await fetch(url, { method: "POST", headers, body: requestBody });

        if (!response.ok) {
          sendResponse({ groups: [] });
          return;
        }

        const data = await response.json();
        let text = data.content[0].text.trim();
        if (text.startsWith("```")) {
          text = text.replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
        }
        const parsed = JSON.parse(text);
        sendResponse({ groups: parsed.groups || [] });
      } catch (err) {
        console.error("[CheckRedundancies] Error:", err);
        sendResponse({ groups: [] });
      }
    })();
    return true;
  }

  // --- News Brief: Download DOCX ---
  if (msg.type === "downloadNewsBrief") {
    (async () => {
      try {
        const report = await store.getReport();
        let articlesList;

        if (msg.orderedIds && msg.orderedIds.length) {
          const idToArticle = {};
          report.articles.forEach(a => { idToArticle[a.id] = a; });
          articlesList = msg.orderedIds
            .map(id => idToArticle[id])
            .filter(a => a && a.status === "processed");
        } else {
          articlesList = report.articles.filter(a => a.status === "processed");
        }

        if (articlesList.length === 0) {
          sendResponse({ ok: false });
          return;
        }

        const blob = await generateNewsBriefDocx(articlesList, {
          sections: msg.sections || {},
          introParagraph: msg.introParagraph || "",
          sectionOrder: msg.sectionOrder || null,
        });

        const arrayBuffer = await blob.arrayBuffer();
        const bytes = new Uint8Array(arrayBuffer);
        let binary = "";
        for (let i = 0; i < bytes.length; i++) {
          binary += String.fromCharCode(bytes[i]);
        }
        const base64 = btoa(binary);
        const dataUrl = "data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64," + base64;

        const now = new Date();
        const dd = String(now.getDate()).padStart(2, "0");
        const mm = String(now.getMonth() + 1).padStart(2, "0");
        const yy = String(now.getFullYear()).slice(-2);
        const reportName = (msg.reportName || "News Brief").replace(/[<>:"/\\|?*]/g, "");
        const filename = `REPORT ${reportName} - ${mm}-${dd}-${yy}.docx`;

        await chrome.downloads.download({ url: dataUrl, filename, saveAs: true });
        sendResponse({ ok: true });
      } catch (err) {
        console.error("[DownloadNewsBrief] Failed:", err);
        sendResponse({ ok: false });
      }
    })();
    return true;
  }

  if (msg.type === "generateSummary") {
    (async () => {
      try {
        const config = await getConfig();
        if (!config.accessKeyId) {
          sendResponse({ summary: "No AWS credentials configured." });
          return;
        }

        const summaryPrompt = `You are a media monitoring analyst writing a brief internal coverage summary for a communications team. Produce a concise summary (3-5 sentences max) following these rules:

STYLE: Match this example exactly in tone, length, and structure:
"We're tracking 15 stories covering Etsy's "Shop Other Jeffs" campaign. Coverage is broadly neutral to neutral-negative for Amazon. The core reporting from Ad Age, Retail Dive, MediaPost, and Retail TouchPoints is straightforward, describing the campaign and its mechanics. A few outlets (Inc, PR Daily) go further, calling the strategy "smart" and praising Etsy's positioning, which tilts the framing slightly against Amazon. The main claims we've seen in coverage: Etsy's CMO told outlets that Amazon represents "anonymous, monolithic, mass-produced commerce," and the campaign's own tagline, "One Jeff should not rule commerce," is being quoted widely."

RULES:
1. Open with "We're tracking X stories covering [subject]."
2. State overall sentiment using this scale: Positive, Neutral-positive, Neutral, Neutral-negative, Negative.
3. Name 3-4 specific notable outlets and characterize their reporting posture.
4. If some outlets editorialize or lean a direction, note which ones and what language causes it.
5. End with 1-2 direct quotes or claims being amplified across coverage.
6. FOCUS ONLY on ad trades (Ad Age, AdExchanger, Digiday, MediaPost), retail trades (Retail Dive, Retail TouchPoints, Retail Gazette), and national publications (WSJ, NYT, Bloomberg, Reuters, CNBC). Omit small blogs, financial stock analysis sites, and unnotable outlets from the summary (they can still be in the report, just don't mention them in the summary).
7. Keep it to ONE short paragraph, 3-5 sentences. No headers, no bullets, no filler.
8. Declarative, judgment-light prose. You're briefing a colleague.

Return ONLY the summary paragraph.`;

        const userMsg = `There are ${msg.articleCount} articles in this coverage set:\n\n${msg.articleSnippets}${msg.guidance ? "\n\nADDITIONAL GUIDANCE FROM ANALYST: " + msg.guidance : ""}`;

        const { region, modelId } = config;
        const host = "bedrock-runtime." + region + ".amazonaws.com";
        const encodedModelId = modelId.replace(/:/g, "%3A");
        const path = "/model/" + encodedModelId + "/invoke";

        const requestBody = JSON.stringify({
          anthropic_version: "bedrock-2023-05-31",
          max_tokens: 1024,
          temperature: 0,
          system: summaryPrompt,
          messages: [{ role: "user", content: userMsg }],
        });

        const headers = await signBedrockRequest(host, path, requestBody, config);
        const url = "https://" + host + "/model/" + modelId + "/invoke";

        const response = await fetch(url, { method: "POST", headers, body: requestBody });
        if (!response.ok) {
          const errText = await response.text().catch(() => "");
          sendResponse({ summary: "Error generating summary: " + errText.slice(0, 100) });
          return;
        }
        const data = await response.json();
        sendResponse({ summary: data.content[0].text });
      } catch (err) {
        sendResponse({ summary: "Error: " + (err.message || "Unknown error") });
      }
    })();
    return true;
  }

  if (msg.type === "getReportState") {
    store.getReport().then((report) => {
      console.log("[getReportState] articles:", report.articles.length, "statuses:", report.articles.map(a => a.status));
      sendResponse({ articles: report.articles });
    });
    return true;
  }

  // --- Legacy support for existing clipboard workflow ---
  if (msg.type === "clip") {
    (async () => {
      const { clips = [] } = await chrome.storage.session.get("clips");
      if (!msg.skip) {
        clips.push({
          plain: msg.plain,
          html: msg.html,
          title: msg.title || "",
          publication: msg.publication || "",
        });
        await chrome.storage.session.set({ clips });
      }
      sendResponse({ count: clips.length });
    })();
    return true;
  }

  if (msg.type === "getCombinedClips") {
    (async () => {
      const { clips = [] } = await chrome.storage.session.get("clips");
      const count = clips.length;
      const plain = clips.map((c) => c.plain).join("\n");
      const html = clips.map((c) => c.html).join("");
      sendResponse({ plain, html, count });
    })();
    return true;
  }
});

// --- Keyboard shortcuts ---
chrome.commands.onCommand.addListener((command) => {
  if (command === "copy-clean-article") {
    addActiveTabToReport().catch(console.error);
  }
  if (command === "copy-all-articles") {
    addHighlightedTabsToReport().catch(console.error);
  }
});

// --- On install/update: update badge ---
chrome.runtime.onInstalled.addListener(() => {
  updateBadge();
});
