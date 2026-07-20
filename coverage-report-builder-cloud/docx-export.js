// docx-export.js — Generates formatted .docx files
// Formatting: Calibri 10pt, 0.5in margins (top/bottom/right), 0.7in left
// Line numbers continuous, no built-in paragraph spacing

async function generateDocx(articles, options) {
  const {
    Document, Paragraph, TextRun, ExternalHyperlink,
    BorderStyle, AlignmentType, Packer, LineNumberRestartFormat,
    convertInchesToTwip,
  } = self.docx;

  const dateStr = formatDate(new Date());
  const children = [];
  const summary = (options && options.summary) || "";
  const elements = (options && options.elements) || { summary: true, index: true, commentary: true, fullText: true };

  // Date header
  children.push(new Paragraph({
    children: [new TextRun({ text: dateStr, font: "Calibri", size: 20 })],
    spacing: { before: 0, after: 0, line: 240 },
  }));
  children.push(emptyLine());

  // --- COVERAGE STATS ---
  if (elements.stats) {
    const syndicationGrps = (options && options.syndicationGroups) || [];
    const synChildIds = new Set();
    syndicationGrps.forEach(g => (g.childIds || []).forEach(id => synChildIds.add(id)));
    const totalCount = articles.length;
    const syndCount = articles.filter(a => synChildIds.has(a.id)).length;
    const origCount = totalCount - syndCount;
    const pubCount = new Set(articles.map(a => (a.cleaned || a.raw).publication)).size;
    children.push(new Paragraph({
      children: [
        new TextRun({ text: `${totalCount}`, font: "Calibri", size: 20, bold: true }),
        new TextRun({ text: " total   ", font: "Calibri", size: 20 }),
        new TextRun({ text: `${origCount}`, font: "Calibri", size: 20, bold: true }),
        new TextRun({ text: " originals   ", font: "Calibri", size: 20 }),
        new TextRun({ text: `${syndCount}`, font: "Calibri", size: 20, bold: true }),
        new TextRun({ text: " syndications   ", font: "Calibri", size: 20 }),
        new TextRun({ text: `${pubCount}`, font: "Calibri", size: 20, bold: true }),
        new TextRun({ text: " publications", font: "Calibri", size: 20 }),
      ],
      spacing: { before: 0, after: 0, line: 240 },
    }));
    children.push(emptyLine());
  }

  // --- TOPLINE SUMMARY ---
  if (elements.summary && summary) {
    children.push(new Paragraph({
      children: [new TextRun({ text: "Topline Summary", font: "Calibri", size: 20, bold: true, underline: {} })],
      spacing: { before: 0, after: 0, line: 240 },
    }));
    children.push(new Paragraph({
      children: [new TextRun({ text: summary, font: "Calibri", size: 20 })],
      spacing: { before: 0, after: 0, line: 240 },
    }));
    children.push(emptyLine());
  }

  // --- COVERAGE INDEX ---
  if (elements.index) {
    children.push(new Paragraph({
      children: [new TextRun({ text: "Coverage Index", font: "Calibri", size: 20, bold: true, underline: {} })],
      spacing: { before: 0, after: 0, line: 240 },
    }));
    const syndicationGroups = (options && options.syndicationGroups) || [];
    articles.forEach((article) => {
      const data = article.cleaned || article.raw;
      children.push(new Paragraph({
        children: [
          new TextRun({ text: data.headline + ", ", font: "Calibri", size: 20 }),
          article.url
            ? new ExternalHyperlink({
                children: [new TextRun({ text: data.publication, font: "Calibri", size: 20, italics: true, color: "2A7AE2", underline: {} })],
                link: article.url,
              })
            : new TextRun({ text: data.publication, font: "Calibri", size: 20, italics: true }),
        ],
        bullet: { level: 0 },
        spacing: { before: 0, after: 0, line: 240 },
      }));
      // Add syndication sub-bullets
      const group = syndicationGroups.find(g => g.primaryId === article.id);
      if (group && group.childIds && group.childIds.length > 0) {
        group.childIds.forEach(childId => {
          const child = (options.allArticles || []).find(a => a.id === childId);
          if (child) {
            const cd = child.cleaned || child.raw;
            children.push(new Paragraph({
              children: [
                child.url
                  ? new ExternalHyperlink({
                      children: [new TextRun({ text: cd.publication, font: "Calibri", size: 20, italics: true, color: "2A7AE2", underline: {} })],
                      link: child.url,
                    })
                  : new TextRun({ text: cd.publication, font: "Calibri", size: 20, italics: true }),
              ],
              bullet: { level: 1 },
              spacing: { before: 0, after: 0, line: 240 },
            }));
          }
        });
      }
    });
    children.push(emptyLine());
  }

  // --- KEY COMMENTARY ---
  if (elements.commentary) {
    const quotes = extractDocQuotes(articles);
    if (quotes.length > 0) {
      children.push(new Paragraph({
        children: [new TextRun({ text: "Key Commentary", font: "Calibri", size: 20, bold: true, underline: {} })],
        spacing: { before: 0, after: 0, line: 240 },
      }));
      quotes.slice(0, 3).forEach(q => {
        children.push(new Paragraph({
          children: [
            new TextRun({ text: `"${q.text}"`, font: "Calibri", size: 20, italics: true }),
            new TextRun({ text: ` — ${q.publication}`, font: "Calibri", size: 20 }),
          ],
          spacing: { before: 0, after: 0, line: 240 },
        }));
      });
      children.push(emptyLine());
    }
  }

  // --- FULL TEXT ---
  if (elements.fullText) {
    children.push(new Paragraph({
      children: [new TextRun({ text: "Full Text", font: "Calibri", size: 20, bold: true, underline: {} })],
      spacing: { before: 0, after: 0, line: 240 },
    }));

    articles.forEach((article, index) => {
      const data = article.cleaned || article.raw;

      // Headline
      children.push(new Paragraph({
        children: [new TextRun({ text: data.headline || "Untitled", font: "Calibri", size: 20, bold: true })],
        spacing: { before: 0, after: 0, line: 240 },
      }));

      // Publication — italicized with link
      if (data.publication) {
        if (article.url) {
          children.push(new Paragraph({
            children: [
              new ExternalHyperlink({
                children: [new TextRun({ text: data.publication, font: "Calibri", size: 20, italics: true, color: "2A7AE2", underline: {} })],
                link: article.url,
              }),
            ],
            spacing: { before: 0, after: 0, line: 240 },
          }));
        } else {
          children.push(new Paragraph({
            children: [new TextRun({ text: data.publication, font: "Calibri", size: 20, italics: true })],
            spacing: { before: 0, after: 0, line: 240 },
          }));
        }
      }

      // Author
      if (data.author) {
        children.push(new Paragraph({
          children: [new TextRun({ text: data.author, font: "Calibri", size: 20 })],
          spacing: { before: 0, after: 0, line: 240 },
        }));
      }

      // Blank line before body
      children.push(emptyLine());

      // Body paragraphs with blank lines between them
      const paragraphs = (data.body || "").split(/\n\n+/).filter(Boolean);
      paragraphs.forEach((para, pIdx) => {
        children.push(new Paragraph({
          children: [new TextRun({ text: para.trim(), font: "Calibri", size: 20 })],
          spacing: { before: 0, after: 0, line: 240 },
        }));
        if (pIdx < paragraphs.length - 1) {
          children.push(emptyLine());
        }
      });

      // Separator between articles
      if (index < articles.length - 1) {
        children.push(emptyLine());
        children.push(new Paragraph({
          spacing: { before: 0, after: 0, line: 240 },
          border: { bottom: { color: "CCCCCC", space: 1, style: BorderStyle.SINGLE, size: 6 } },
        }));
        children.push(emptyLine());
      }
    });
  }

  const doc = new Document({
    sections: [{
      properties: {
        page: {
          margin: {
            top: convertInchesToTwip(0.5),
            bottom: convertInchesToTwip(0.5),
            right: convertInchesToTwip(0.5),
            left: convertInchesToTwip(0.7),
          },
        },
        lineNumbers: {
          countBy: 1,
          restart: LineNumberRestartFormat.CONTINUOUS,
        },
      },
      children,
    }],
  });

  return await Packer.toBlob(doc);
}

// --- Helper: empty line paragraph ---
function emptyLine() {
  const { Paragraph, TextRun } = self.docx;
  return new Paragraph({
    children: [new TextRun({ text: "", font: "Calibri", size: 20 })],
    spacing: { before: 0, after: 0, line: 240 },
  });
}

// --- Extract quotes for Key Commentary ---
function extractDocQuotes(articles) {
  const quotes = [];
  articles.forEach(a => {
    const d = a.cleaned || a.raw;
    const body = d.body || "";
    const matches = body.match(/"[^"]{30,200}"/g) || [];
    matches.forEach(m => {
      quotes.push({ text: m.replace(/^"|"$/g, ""), publication: d.publication });
    });
  });
  quotes.sort((a, b) => b.text.length - a.text.length);
  return quotes;
}

// --- Helpers ---
function formatDate(date) {
  const months = [
    "January","February","March","April","May","June",
    "July","August","September","October","November","December",
  ];
  return `${months[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
}

function getReportFilename() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `Coverage_Report_${y}-${m}-${d}.docx`;
}


// --- NEWS BRIEF DOCX GENERATION ---

const NEWS_BRIEF_SECTIONS_DEF = [
  { id: "us", label: "US", group: "Amazon Ads Coverage" },
  { id: "ix", label: "IX", group: "Amazon Ads Coverage" },
  { id: "google", label: "Google Ads", group: "Ads Industry Coverage" },
  { id: "meta", label: "Meta Ads", group: "Ads Industry Coverage" },
  { id: "openai", label: "Open AI", group: "Ads Industry Coverage" },
  { id: "tradedesk", label: "The Trade Desk", group: "Ads Industry Coverage" },
  { id: "other", label: "Other Industry News", group: "Ads Industry Coverage" },
];

async function generateNewsBriefDocx(articles, options) {
  const {
    Document, Paragraph, TextRun, ExternalHyperlink,
    BorderStyle, AlignmentType, Packer, LineNumberRestartFormat,
    convertInchesToTwip, HeadingLevel, ShadingType,
  } = self.docx;

  const sections = options.sections || {};
  const introParagraph = options.introParagraph || "";
  const sectionOrderArr = options.sectionOrder || null;
  const children = [];

  // Determine section order
  let orderedSections = NEWS_BRIEF_SECTIONS_DEF;
  if (sectionOrderArr && sectionOrderArr.length) {
    orderedSections = sectionOrderArr.map(id => NEWS_BRIEF_SECTIONS_DEF.find(s => s.id === id)).filter(Boolean);
  }

  // Title
  children.push(new Paragraph({
    children: [new TextRun({ text: "Ads Comms – Biweekly News Brief", font: "Calibri", size: 20, bold: true })],
    spacing: { before: 0, after: 0, line: 240 },
  }));
  children.push(emptyLine());

  // Intro paragraph
  if (introParagraph) {
    const introParts = introParagraph.split(/\n\n+/).filter(Boolean);
    introParts.forEach((part, idx) => {
      const isLastPart = idx === introParts.length - 1;
      // Last paragraph (the "To be added..." line) is 8pt italic
      if (isLastPart && part.toLowerCase().startsWith("to be added")) {
        children.push(new Paragraph({
          children: [new TextRun({ text: part.trim(), font: "Calibri", size: 16, italics: true })],
          spacing: { before: 0, after: 0, line: 240 },
        }));
      } else {
        children.push(new Paragraph({
          children: [new TextRun({ text: part.trim(), font: "Calibri", size: 20 })],
          spacing: { before: 0, after: 0, line: 240 },
        }));
      }
      children.push(emptyLine());
    });
  }

  children.push(emptyLine());

  // Group articles by section
  const grouped = {};
  NEWS_BRIEF_SECTIONS_DEF.forEach(s => { grouped[s.id] = []; });
  articles.forEach(a => {
    const section = sections[a.id];
    if (section && grouped[section]) {
      grouped[section].push(a);
    }
  });

  // Render each section with group banners
  let lastGroup = null;

  orderedSections.forEach(section => {
    const sectionArticles = grouped[section.id];
    if (sectionArticles.length === 0) return;

    // Group banner (orange background)
    if (section.group && section.group !== lastGroup) {
      lastGroup = section.group;
      children.push(emptyLine());
      children.push(new Paragraph({
        children: [new TextRun({ text: section.group, font: "Calibri", size: 20, bold: true, color: "FFFFFF" })],
        spacing: { before: 0, after: 0, line: 240 },
        shading: { type: ShadingType.CLEAR, color: "auto", fill: "F5A623" },
      }));
    }

    // Section header
    children.push(emptyLine());
    children.push(new Paragraph({
      children: [new TextRun({ text: section.label, font: "Calibri", size: 20, bold: true })],
      spacing: { before: 0, after: 0, line: 240 },
    }));
    children.push(emptyLine());

    // Each article: bold headline, publication with link, summary
    sectionArticles.forEach((article, idx) => {
      const data = article.cleaned || article.raw;
      const summary = data.briefSummary || "";
      // Use translated headline for IX section if available
      let displayHeadline = (section.id === "ix" && data.translatedHeadline) ? data.translatedHeadline : (data.headline || "Untitled");
      // Append country code for IX articles
      if (section.id === "ix" && data.countryCode) {
        if (!displayHeadline.match(/\[[A-Z]{2}\]\s*$/)) {
          displayHeadline += ` [${data.countryCode}]`;
        }
      }

      // Headline (bold)
      children.push(new Paragraph({
        children: [new TextRun({ text: displayHeadline, font: "Calibri", size: 20, bold: true })],
        spacing: { before: 0, after: 0, line: 240 },
      }));

      // Publication (italic, linked to article URL)
      if (data.publication) {
        if (article.url) {
          children.push(new Paragraph({
            children: [
              new ExternalHyperlink({
                children: [new TextRun({ text: data.publication, font: "Calibri", size: 20, italics: true, color: "2A7AE2", underline: {} })],
                link: article.url,
              }),
            ],
            spacing: { before: 0, after: 0, line: 240 },
          }));
        } else {
          children.push(new Paragraph({
            children: [new TextRun({ text: data.publication, font: "Calibri", size: 20, italics: true })],
            spacing: { before: 0, after: 0, line: 240 },
          }));
        }
      }

      // Summary paragraph
      if (summary) {
        children.push(new Paragraph({
          children: [new TextRun({ text: summary, font: "Calibri", size: 20 })],
          spacing: { before: 0, after: 0, line: 240 },
        }));
      }

      // Blank line between articles
      children.push(emptyLine());
    });
  });

  const doc = new Document({
    sections: [{
      properties: {
        page: {
          margin: {
            top: convertInchesToTwip(0.5),
            bottom: convertInchesToTwip(0.5),
            right: convertInchesToTwip(0.5),
            left: convertInchesToTwip(0.7),
          },
        },
      },
      children,
    }],
  });

  return await Packer.toBlob(doc);
}
