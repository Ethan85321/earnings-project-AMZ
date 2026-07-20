(async () => {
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

  const { plain, html, count } = await chrome.runtime.sendMessage({ type: "getCombinedClips" });

  if (!count) {
    toast("No articles queued.");
    return;
  }

  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/plain": new Blob([plain], { type: "text/plain" }),
        "text/html": new Blob([html], { type: "text/html" }),
      }),
    ]);
  } catch (e) {
    try {
      await navigator.clipboard.writeText(plain);
    } catch (_) {
      const ta = document.createElement("textarea");
      ta.value = plain;
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
  }

  toast(`Copied ${count} article${count > 1 ? "s" : ""} ✅`);
})();