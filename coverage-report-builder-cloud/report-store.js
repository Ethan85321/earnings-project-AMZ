// report-store.js — Manages Coverage_Report in chrome.storage.local
// Loaded via importScripts in background.js — exposes to global scope

class ReportStore {
  constructor() {
    this._reportId = null;
  }

  async _getActiveReportId() {
    if (this._reportId) return this._reportId;
    const { activeReportId } = await chrome.storage.local.get("activeReportId");
    return activeReportId || "default";
  }

  _storageKey(reportId) {
    return reportId === "default" ? "report" : `report_${reportId}`;
  }

  async _read() {
    const reportId = await this._getActiveReportId();
    const key = this._storageKey(reportId);
    const data = await chrome.storage.local.get(key);
    return data[key] || { articles: [] };
  }

  async _write(report) {
    const reportId = await this._getActiveReportId();
    const key = this._storageKey(reportId);
    try {
      await chrome.storage.local.set({ [key]: report });
    } catch (err) {
      throw new QuotaError("Report is at capacity. Remove some articles to continue.");
    }
  }

  setReportId(id) {
    this._reportId = id;
  }

  async getReport() {
    return await this._read();
  }

  async getArticles() {
    const report = await this._read();
    return report.articles;
  }

  async getArticleCount() {
    const report = await this._read();
    return report.articles.length;
  }

  async getArticle(id) {
    const report = await this._read();
    return report.articles.find((a) => a.id === id) || null;
  }

  async getArticleByUrl(url) {
    const report = await this._read();
    return report.articles.find((a) => a.url === url) || null;
  }

  async addArticle(rawPayload) {
    const report = await this._read();

    if (report.articles.length >= 200) {
      throw new QuotaError("Report is at capacity (200 articles). Remove some to continue.");
    }

    // Check for duplicate URL — replace if exists
    const existingIndex = report.articles.findIndex((a) => a.url === rawPayload.url);

    const article = {
      id: crypto.randomUUID(),
      url: rawPayload.url,
      status: "processing",
      error: null,
      raw: {
        headline: rawPayload.headline || "",
        publication: rawPayload.publication || "",
        author: rawPayload.author || "",
        body: rawPayload.body || "",
        ogTitle: rawPayload.ogTitle || "",
        ogSiteName: rawPayload.ogSiteName || "",
        pageTitle: rawPayload.pageTitle || "",
      },
      cleaned: null,
      addedAt: Date.now(),
    };

    if (existingIndex >= 0) {
      // Replace at same position
      article.addedAt = report.articles[existingIndex].addedAt;
      report.articles[existingIndex] = article;
    } else {
      report.articles.push(article);
    }

    await this._write(report);
    return article;
  }

  async updateArticle(id, updates) {
    const report = await this._read();
    const index = report.articles.findIndex((a) => a.id === id);
    if (index < 0) return null;

    report.articles[index] = { ...report.articles[index], ...updates };
    await this._write(report);
    return report.articles[index];
  }

  async removeArticle(id) {
    const report = await this._read();
    report.articles = report.articles.filter((a) => a.id !== id);
    await this._write(report);
  }

  async clearReport() {
    await this._write({ articles: [] });
  }
}

class QuotaError extends Error {
  constructor(message) {
    super(message);
    this.name = "QuotaError";
  }
}
