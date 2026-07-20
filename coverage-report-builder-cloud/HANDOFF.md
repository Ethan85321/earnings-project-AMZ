# HANDOFF — Cloud Sync for Coverage Report Builder

**For:** John
**What this adds:** hosted, shareable, live-editable reports. Push a report from
the extension, send someone a link, they review/reorder/edit/export in a normal
browser (no extension needed), and you can pull their edits back.

---

## What changed vs. your v2.1.0 (deliberately minimal)

**New files (all additive):**
- `cloud/` — a small Node/Express service (~120 lines) that stores pushed
  report bundles and serves the review page. No AWS SDK, no Bedrock calls —
  all AI processing stays in the extension exactly as you built it.
- `cloud/web/review.html` + `review.js` — the collaborator view: include
  toggles, drag reordering, summary editing, elements checkboxes, and Word
  export. Export calls **your** `generateDocx` from **your** `docx-export.js`
  (served from the same file), so output formatting is identical to the
  extension's.
- `cloud-sync.js` — adds a "Share to Cloud" / "Pull from Cloud" bar to the top
  of the dashboard. Reads/writes only the chrome.storage keys the dashboard
  already uses (`report_*`, `inclusions_*`, `order_*`, `syndication_*`,
  `summary_*`, `guidance_*`).

**Edited files (2 lines total):**
- `dashboard.html` — one `<script src="cloud-sync.js">` tag
- `manifest.json` — added `cloud-sync.js` to web_accessible_resources

**Everything else — background.js, ai-processor.js, dashboard.js,
docx-export.js, report-store.js — untouched.**

---

## How the workflow runs

1. Build a report in the extension as normal (Alt+C / Alt+A, AI cleaning, etc.)
2. Dashboard → **Share to Cloud** → first use asks for the server URL and
   password → the live link is copied to your clipboard
3. Send the link (+ password) to a reviewer. They can toggle stories in/out,
   drag to reorder, edit the topline summary, and export the .docx themselves.
   Their changes save automatically.
4. Back in the extension: **Pull from Cloud** brings their edits into your
   local copy (with a confirm prompt, since it overwrites local state).

Notes on scope: the review page covers Coverage Reports (the main earnings use
case). News Brief bundles sync and store fine, but section-based news-brief
editing stays extension-side for now. Two people editing the review page at
the same moment is last-write-wins — fine for sequential review, not built for
simultaneous co-editing.

---

## Running it locally (2 minutes, to verify before deploying)

```bash
cd cloud
npm install
ACCESS_PASSWORD=test npm start
```

Open http://localhost:8080/report/anything → password prompt → "not shared
yet" message. Then in the extension dashboard, Share to Cloud with URL
`http://localhost:8080` and password `test` → refresh the browser tab.

---

## Deploying on AWS (your account, your call on service)

The service is a plain Node 20 app — one container, no external dependencies,
no AWS SDK. Any container host works. The two obvious options:

**App Runner via ECR (all-Amazon path, recommended):**
```bash
docker build -f cloud/Dockerfile -t coverage-cloud .   # from repo ROOT
# push to ECR, then App Runner → Create service → Container registry → that image
```
- Port: 8080 (App Runner injects PORT; the app respects it)
- Health check path: `/health` (no auth required on that route)
- Env var: `ACCESS_PASSWORD` — set it; this is the only thing gating access

**App Runner from source repo:** also works (build `cd cloud && npm install`,
start `node cloud/server.js`, build context must include repo root because the
server serves `../docx-export.js` and `../lib/docx.umd.js`).

**Things that need your judgment (I deliberately didn't decide these):**
1. **Persistence** — reports live in a JSON file (`DATA_DIR`, default
   `cloud/data/`). On App Runner that's ephemeral: redeploys/restarts wipe
   shared reports. Fine for a pilot; for permanence point `DATA_DIR` at
   mounted storage or swap the ~15-line store for DynamoDB/S3.
2. **Auth** — a single shared password (HTTP Basic) is the whole security
   model. Right-sized for an internal pilot behind an unguessable URL; not
   right for anything sensitive long-term. Internal SSO/ALB auth would be the
   proper upgrade inside Amazon.
3. **The password is also in the extension** — anyone who has the extension
   can read it from local storage. Treat it as "keeps outsiders out," not as
   a secret.

After deploying, distribute the extension folder as you do now; teammates
enter the URL + password once (first click of Share/Pull) and never again.
The ⚙ button on the cloud bar resets those settings.

---

## Verification already done (in a sandbox, not on AWS)

- Push → store → fetch → reviewer PATCH (summary/inclusions/order) → pull: all pass
- Password gate: 401 without/wrong password, 200 with; `/health` open
- Your `generateDocx` produces a valid .docx from a synced bundle
  (verified programmatically — same call signature background.js uses)

Not yet verified (needs a real browser + your AWS account): the extension
buttons end-to-end against a deployed URL, and review-page export in-browser.
Both are thin layers over tested paths, but test them before wide rollout.
