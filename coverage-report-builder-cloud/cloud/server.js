/**
 * Coverage Report Builder — Cloud Sync backend
 * Adds hosted, shareable, live-editable reports to the extension.
 * The extension pushes a report bundle here; collaborators open
 * /report/<id> in any browser to review, edit, and export.
 *
 * Nothing in the extension's own logic changes — this only stores and
 * serves the same data the extension keeps in chrome.storage.local.
 *
 * Config via environment (all optional except credentials-free):
 *   PORT              — listen port (App Runner sets this; default 8080)
 *   ACCESS_PASSWORD   — if set, everything requires this password
 *   DATA_DIR          — where reports.json persists (default ./data)
 */
require("dotenv").config();
const express = require("express");
const cors = require("cors");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 8080;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "reports.json");

const app = express();
app.use(cors());
app.use(express.json({ limit: "50mb" })); // reports can hold up to 200 full articles

/* Health check — App Runner pings this. Must not require auth. */
app.get("/health", (_req, res) => res.json({ ok: true, uptime: process.uptime() }));

/* Optional password gate (HTTP Basic; any username). */
const ACCESS_PASSWORD = process.env.ACCESS_PASSWORD || "";
app.use((req, res, next) => {
  if (!ACCESS_PASSWORD) return next();
  const [scheme, encoded] = (req.headers.authorization || "").split(" ");
  if (scheme === "Basic" && encoded) {
    const pass = Buffer.from(encoded, "base64").toString("utf8").split(":").slice(1).join(":");
    if (pass === ACCESS_PASSWORD) return next();
  }
  res.setHeader("WWW-Authenticate", 'Basic realm="Coverage Reports"');
  res.status(401).send("Password required.");
});

/* ---------- persistence ---------- */
let store = {};
try { store = JSON.parse(fs.readFileSync(DATA_FILE, "utf8")); } catch (_) { store = {}; }
function save() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(store));
}

/* ---------- API ---------- */

/* Extension pushes a full bundle: { report:{articles}, inclusions, order,
   syndication, summary, guidance, meta:{name,type,pushedBy} } */
app.post("/api/report/:id", (req, res) => {
  const id = req.params.id;
  const bundle = req.body || {};
  bundle.meta = Object.assign({}, bundle.meta, { updatedAt: Date.now() });
  store[id] = bundle;
  save();
  res.json({ ok: true, id, url: "/report/" + encodeURIComponent(id) });
});

/* Review page and the extension's "Pull" both read the bundle. */
app.get("/api/report/:id", (req, res) => {
  const bundle = store[req.params.id];
  if (!bundle) return res.status(404).json({ error: "No report with that ID has been shared yet." });
  res.json(bundle);
});

/* Review-page edits: inclusions map, order array, summary text,
   per-article field edits. Merged into the stored bundle. */
app.patch("/api/report/:id", (req, res) => {
  const bundle = store[req.params.id];
  if (!bundle) return res.status(404).json({ error: "Report not found." });
  const b = req.body || {};
  if (b.inclusions && typeof b.inclusions === "object") bundle.inclusions = b.inclusions;
  if (Array.isArray(b.order)) bundle.order = b.order;
  if (typeof b.summary === "string") bundle.summary = b.summary;
  if (Array.isArray(b.articleEdits)) {
    const articles = (bundle.report && bundle.report.articles) || [];
    b.articleEdits.forEach((edit) => {
      const a = articles.find((x) => x.id === edit.id);
      if (!a) return;
      const target = a.cleaned || a.raw;
      ["headline", "publication", "author", "body"].forEach((f) => {
        if (typeof edit[f] === "string") target[f] = edit[f];
      });
    });
  }
  bundle.meta = Object.assign({}, bundle.meta, { updatedAt: Date.now() });
  save();
  res.json({ ok: true, updatedAt: bundle.meta.updatedAt });
});

app.get("/api/reports", (_req, res) => {
  res.json(Object.keys(store).map((id) => ({
    id,
    name: (store[id].meta && store[id].meta.name) || id,
    articles: ((store[id].report || {}).articles || []).length,
    updatedAt: (store[id].meta || {}).updatedAt || null,
  })));
});

/* ---------- static: review page + John's exact docx exporter ---------- */
app.use(express.static(path.join(__dirname, "web")));
/* Served from the extension source one level up — single source of truth,
   so the web export always matches the extension's export exactly. */
app.get("/docx-export.js", (_req, res) => res.sendFile(path.join(__dirname, "..", "docx-export.js")));
app.get("/lib/docx.umd.js", (_req, res) => res.sendFile(path.join(__dirname, "..", "lib", "docx.umd.js")));

app.get("/report/:id", (_req, res) => res.sendFile(path.join(__dirname, "web", "review.html")));
app.get("/", (_req, res) => res.sendFile(path.join(__dirname, "web", "review.html")));

app.listen(PORT, () => console.log(`Cloud sync running → http://localhost:${PORT}`));
