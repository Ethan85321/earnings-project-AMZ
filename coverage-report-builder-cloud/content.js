(async () => {
  const normText = (t) =>
    (t || "")
      .replace(/\u00A0/g, " ")
      .replace(/[ \t]+\n/g, "\n")
      .trim();

  function toast(msg) {
    const el = document.createElement("div");
    el.textContent = msg;
    el.style.cssText = `
      position: fixed; z-index: 2147483647;
      right: 16px; bottom: 16px;
      padding: 10px 12px;
      background: rgba(20,20,20,.92);
      color: #fff; border-radius: 10px;
      font: 13px/1.3 system-ui, -apple-system, Segoe UI, Roboto;
      box-shadow: 0 6px 24px rgba(0,0,0,.25);
    `;
    document.documentElement.appendChild(el);
    setTimeout(() => el.remove(), 2000);
  }

  function getMeta(selectors) {
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const v = (el.content || el.getAttribute("content") || "").trim();
      if (v) return v;
    }
    return "";
  }

  function guessPublicationLabel() {
    return getMeta([
      'meta[property="og:site_name"]',
      'meta[name="application-name"]',
      'meta[name="publisher"]',
    ]) || new URL(location.href).hostname.replace(/^www\./, "");
  }

  function guessAuthor(articleByline) {
    const a = (articleByline || "").trim() ||
      getMeta(['meta[name="author"]', 'meta[property="article:author"]', 'meta[name="parsely-author"]']) || "";
    return a.replace(/^\s*by\s+/i, "").trim();
  }

  function extractBodyText(article) {
    if (!article.content) return "";
    const wrapper = document.createElement("div");
    wrapper.innerHTML = article.content;
    wrapper.querySelectorAll("figure, figcaption, img, video, audio, svg, nav, aside, form, button, noscript, iframe, script, style")
      .forEach((n) => n.remove());
    const blocks = wrapper.querySelectorAll("h1,h2,h3,h4,h5,h6,p,li,blockquote,pre");
    const paragraphs = [];
    blocks.forEach((el) => {
      const text = normText(el.innerText || el.textContent || "");
      if (text && text.length >= 3) paragraphs.push(text);
    });
    return paragraphs.join("\n\n").replace(/\n{3,}/g, "\n\n").trim();
  }

  function findLargestTextBlock() {
    let mainEl = null;
    // Try semantic selectors first
    const selectors = [
      'article', '[role="main"]', 'main',
      '.article-body', '.story-body', '.entry-content',
      '.post-content', '.article-content', '.story-content',
      '#article-body', '#story-body', '.content-body',
      '.col-md-8', '.col-lg-8', '.col-md-9', '.col-lg-9',
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && el.innerText && el.innerText.trim().length > 200) {
        return el;
      }
    }
    // Fallback: biggest text block
    const allBlocks = document.querySelectorAll("div, section");
    let maxLen = 0;
    allBlocks.forEach(el => {
      const txt = (el.innerText || "").trim();
      if (txt.length > maxLen && txt.length > 300 && el !== document.body && el.children.length < 100) {
        maxLen = txt.length;
        mainEl = el;
      }
    });
    return mainEl;
  }

  try {
    let headline, publication, author, url, body, ogTitle, ogSiteName, pageTitle;
    url = location.href;
    ogTitle = getMeta(['meta[property="og:title"]']);
    ogSiteName = getMeta(['meta[property="og:site_name"]']);
    pageTitle = document.title;

    const isAggregator = url.startsWith("https://home.gca-tech-tools.gca.amazon.dev");
    const isMSN = url.startsWith("https://www.msn.com/");

    if (isMSN) {
      // MSN uses shadow DOM extensively — pierce through to get article content
      headline = ogTitle || pageTitle || "";
      publication = "";
      author = "";

      // Try to find the article content by traversing shadow roots
      function getTextFromShadowDOM(root) {
        let text = "";
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
        let node = walker.nextNode();
        while (node) {
          if (node.shadowRoot) {
            text += getTextFromShadowDOM(node.shadowRoot);
          }
          node = walker.nextNode();
        }
        // Also get direct text from paragraphs in this root
        const paras = root.querySelectorAll("p, h1, h2, h3, h4, h5, h6, li, blockquote");
        paras.forEach(p => {
          const t = normText(p.textContent || "");
          if (t && t.length > 10) text += t + "\n\n";
        });
        return text;
      }

      // First try: look for msn-article or similar shadow host
      let articleText = "";
      const allElements = document.querySelectorAll("*");
      for (const el of allElements) {
        if (el.shadowRoot) {
          const shadowParas = el.shadowRoot.querySelectorAll("p, h2, h3, h4, li, blockquote");
          if (shadowParas.length > 3) {
            const texts = [];
            shadowParas.forEach(p => {
              const t = normText(p.textContent || "");
              if (t && t.length > 10) texts.push(t);
            });
            if (texts.join("").length > articleText.length) {
              articleText = texts.join("\n\n");
            }
          }
        }
      }

      // Fallback: try deep shadow traversal
      if (articleText.length < 200) {
        articleText = getTextFromShadowDOM(document);
      }

      // MSN articles are always labeled as MSN regardless of original source
      publication = "MSN";

      // Try to find author
      for (const el of allElements) {
        if (el.shadowRoot) {
          const authEl = el.shadowRoot.querySelector('[class*="author"], [data-testid*="author"]');
          if (authEl) {
            author = normText(authEl.textContent || "").replace(/^\s*by\s+/i, "");
            break;
          }
        }
      }

      body = articleText.replace(/\n{3,}/g, "\n\n").trim();

    } else if (isAggregator) {
      // Internal aggregator — use known data-testid attributes
      const h1 = document.querySelector("h1");
      headline = h1 ? h1.textContent.trim() : (pageTitle || "");

      // Author: data-testid="author-ViewMore"
      const authorLink = document.querySelector('[data-testid="author-ViewMore"]');
      author = authorLink ? authorLink.textContent.trim() : "";

      // Publication: data-testid="outlet-ViewMore"
      const pubLink = document.querySelector('[data-testid="outlet-ViewMore"]');
      publication = pubLink ? pubLink.textContent.trim() : "";

      // Article body: data-testid="marked-content-viewer"
      const contentDiv = document.querySelector('[data-testid="marked-content-viewer"]');
      if (contentDiv) {
        const paragraphs = contentDiv.querySelectorAll('[data-testid="marked-content-viewer-p"]');
        if (paragraphs.length > 0) {
          body = Array.from(paragraphs)
            .map(p => normText(p.textContent || ""))
            .filter(t => t.length > 0)
            .join("\n\n");
        } else {
          body = normText(contentDiv.innerText || "");
        }
      } else {
        // Fallback: grab largest text block
        const mainEl = findLargestTextBlock();
        body = mainEl ? normText(mainEl.innerText || "") : "";
      }

      // Original article URL: data-testid="view-article-link"
      const articleLink = document.querySelector('[data-testid="view-article-link"]');
      if (articleLink && articleLink.href) {
        url = articleLink.href;
      }

    } else {
      // Standard page — try Readability first
      const clonedDoc = document.cloneNode(true);
      const reader = new Readability(clonedDoc);
      const article = reader.parse();
      const readabilityWorked = article && (article.content || article.textContent);

      if (readabilityWorked) {
        if (!article.content && article.textContent) {
          article.content = normText(article.textContent)
            .split(/\n{2,}/)
            .map((p) => `<p>${p.trim()}</p>`)
            .join("");
        }
        body = extractBodyText(article);
        headline = (article.title || pageTitle || "").trim();
        publication = guessPublicationLabel();
        author = guessAuthor(article.byline);
      }

      // If Readability failed or got very little, grab main content area
      if (!readabilityWorked || !body || body.length < 200) {
        const mainEl = findLargestTextBlock();
        if (mainEl) {
          body = normText(mainEl.innerText || "");
          const h1 = document.querySelector("h1");
          headline = h1 ? h1.textContent.trim() : (ogTitle || pageTitle || "");
          publication = guessPublicationLabel();
          const authorEl = document.querySelector('[class*="author"], [data-author], .byline, [rel="author"]');
          author = authorEl ? authorEl.textContent.replace(/^\s*by\s+/i, "").trim() : "";
        }
      }
    }

    if (!body || body.length < 50) {
      toast("Couldn't extract article content.");
      return;
    }

    chrome.runtime.sendMessage(
      { type: "articleExtracted", headline: headline || "", publication: publication || "", author: author || "", url, body, ogTitle: ogTitle || "", ogSiteName: ogSiteName || "", pageTitle: pageTitle || "" },
      (response) => {
        if (response && response.ok) {
          toast("Added to report ✅");
        } else {
          toast(response?.error || "Failed to add article.");
        }
      }
    );
  } catch (err) {
    console.error(err);
    toast("Error extracting article.");
  }
})();
