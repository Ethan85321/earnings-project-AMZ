# Coverage Report Builder — v2.1.0 Feature List

## Article Capture
- Alt+C adds the current tab's article to the active report
- Alt+A adds all highlighted/selected tabs at once
- AI-powered article cleaning (strips ads, signup prompts, social boilerplate, image captions)
- Extracts headline, publication, author, and full body text
- MSN shadow DOM support (pierces shadow roots to capture article content)
- MSN articles automatically labeled as "MSN" publication
- Internal aggregator support (GCA tech tools)
- Readability.js fallback for standard pages
- Duplicate URL detection (replaces existing article at same position)

## Report Types
- **Coverage Report** — full-text report with index, commentary, and AI summary
- **News Brief** — biweekly industry news digest with section-based organization and 60-80 word summaries

## Coverage Report Features
- Elements menu to toggle sections on/off:
  - Coverage Stats (total, originals, syndications, publications)
  - Topline Summary (AI-generated executive summary)
  - Coverage Index (bulleted list with hyperlinked publication names)
  - Key Commentary (auto-extracted notable quotes)
  - Article Full Text (cleaned body text per article)
- AI summary generation with custom guidance input
- Syndication detection and grouping
  - Two-pass AI analysis (headline scan → full body confirmation)
  - Client-side pre-pass catches identical headlines instantly
  - AI picks most established publication as primary (WSJ > trades > aggregators)
  - Manual "Make Primary" reassignment
  - Sub-bullet display in index (primary → syndicated copies)
  - Blue background for originals, white for syndicated children
  - Sub-numbering: 1, 2, 2a, 2b, 3...
- Sort articles A-Z by publication or headline (ignores leading punctuation)
- Custom drag-and-drop ordering
- Filter: All / Included / Excluded
- Manual edit modal (headline, publication, author, URL, body)
- Retry failed AI processing per article

## News Brief Features
- Sections: US, IX, Google Ads, Meta Ads, Open AI, The Trade Desk, Other Industry News
- Orange group banners: "Amazon Ads Coverage" and "Ads Industry Coverage"
- Drag-and-drop section reordering (persisted per report)
- Auto-Categorize button (AI assigns articles to sections)
- Generate All Summaries (sequential with 1.5s delay, progress bar)
- Per-article summary generation (✦ button)
- Summary rules: 60-80 words, factual, no editorializing, Amazon Ads focus when mentioned
- IX section translation:
  - 🌐 Translate button on IX section header
  - Translates non-English headlines to English
  - Adds 2-letter country code in brackets (e.g., [DE], [BR])
  - Summaries always generated in English
- Check Redundancies button (flags duplicate news cycles within the brief)
- Quality Check button (catches headline-summary mismatches, factual errors, wrong company focus)
- Insert Template button for intro paragraph
  - Pre-formatted with standard biweekly roundup text and date range placeholders
  - Last sentence exports as 8pt Calibri italic
- Editable intro paragraph (persisted per report)
- Section assignment dropdown on each article row

## Dashboard UI
- Left panel: article list with drag-and-drop reorder
- Right panel: live document preview
- Persistent progress bar in stats bar (for summary generation and syndication checks)
- Stats bar: total articles, originals, syndications, publications
- Reports sidebar (hamburger menu) with type indicators (📋 Coverage, 📰 News Brief)
- Editable report title
- Report type selector on creation (popup and sidebar)
- Settings button → options page

## DOCX Export
- Calibri 10pt, single-spaced, 0.5in margins (0.7in left)
- Line numbers (continuous) for Coverage Reports
- Hyperlinked publication names throughout
- Coverage Index with syndication sub-bullets (linked, italicized)
- News Brief: bold headline → linked italic publication → summary paragraph
- News Brief: orange shaded group banners
- News Brief: last intro sentence in 8pt italic
- Filename format:
  - Coverage Reports: `COVERAGE [Report Name] - MM-DD-YY.docx`
  - News Briefs: `REPORT [Report Name] - MM-DD-YY.docx`

## Backend
- Amazon Bedrock (Claude) for all AI features
- AWS Signature V4 authentication
- Configurable region and model ID
- Rate limit retry with backoff
- 15s timeout per AI call

## Storage
- chrome.storage.local for all data
- Per-report: articles, inclusions, order, sections, section order, syndication groups, intro paragraph, summary
- 200 article limit per report
- Unlimited storage permission
