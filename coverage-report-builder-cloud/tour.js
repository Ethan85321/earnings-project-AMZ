(function () {
  "use strict";

  function openTutorial() {
    chrome.tabs.create({ url: chrome.runtime.getURL("tutorial.html"), active: false });
  }

  function showWelcome() {
    var overlay = document.createElement("div");
    overlay.style.cssText = "position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.45);z-index:99998;";

    var modal = document.createElement("div");
    modal.style.cssText = "position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);background:white;border-radius:10px;padding:18px;width:270px;box-shadow:0 8px 32px rgba(0,0,0,0.25);z-index:99999;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;";
    modal.innerHTML = '<h2 style="font-size:14px;font-weight:700;margin-bottom:8px;">Welcome to Copy Clean Article!</h2>' +
      '<p style="font-size:12px;color:#444;line-height:1.5;margin-bottom:12px;">Extract and queue clean article text from multiple tabs, then copy them all at once for your reports.</p>' +
      '<p style="font-size:12px;color:#444;line-height:1.5;margin-bottom:12px;">Click <strong style="display:inline-block;width:18px;height:18px;border-radius:50%;border:1px solid #ccc;text-align:center;font-size:10px;line-height:18px;">?</strong> anytime for a refresher.</p>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end;align-items:center;">' +
      '<a href="#" id="welcomeTutorialLink" style="font-size:11px;color:#2a7ae2;text-decoration:none;">View full guide</a>' +
      '<button id="welcomeNext" style="padding:6px 14px;background:#2a7ae2;color:white;border:none;border-radius:6px;font-size:12px;font-weight:500;cursor:pointer;">Next</button>' +
      '</div>';

    document.body.appendChild(overlay);
    document.body.appendChild(modal);

    modal.querySelector("#welcomeNext").addEventListener("click", function () {
      overlay.remove();
      modal.remove();
      showLoginsPopup();
    });

    modal.querySelector("#welcomeTutorialLink").addEventListener("click", function (e) {
      e.preventDefault();
      openTutorial();
      overlay.remove();
      modal.remove();
      showLoginsPopup();
    });

    overlay.addEventListener("click", function () {
      overlay.remove();
      modal.remove();
      showLoginsPopup();
    });
  }

  function showLoginsPopup() {
    var overlay = document.createElement("div");
    overlay.style.cssText = "position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.45);z-index:99998;";

    var modal = document.createElement("div");
    modal.style.cssText = "position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);background:white;border-radius:10px;padding:18px;width:270px;box-shadow:0 8px 32px rgba(0,0,0,0.25);z-index:99999;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;";
    modal.innerHTML = '<h2 style="font-size:14px;font-weight:700;margin-bottom:8px;">Publication Logins</h2>' +
      '<p style="font-size:12px;color:#444;line-height:1.5;margin-bottom:12px;">For full article text from paywalled publications, you\'ll need to be logged in. Find the shared team logins here:</p>' +
      '<p style="margin-bottom:12px;"><a href="#" id="openLoginsLink" style="font-size:12px;color:#2a7ae2;text-decoration:none;font-weight:500;">\ud83d\udcc4 Open Publication Logins</a></p>' +
      '<p style="font-size:11px;color:#888;line-height:1.4;margin-bottom:12px;">You can always find this link in the top-right corner of the popup.</p>' +
      '<div style="display:flex;justify-content:flex-end;">' +
      '<button id="loginsClose" style="padding:6px 14px;background:#2a7ae2;color:white;border:none;border-radius:6px;font-size:12px;font-weight:500;cursor:pointer;">Got it</button>' +
      '</div>';

    document.body.appendChild(overlay);
    document.body.appendChild(modal);

    modal.querySelector("#loginsClose").addEventListener("click", function () {
      overlay.remove();
      modal.remove();
    });

    modal.querySelector("#openLoginsLink").addEventListener("click", function (e) {
      e.preventDefault();
      chrome.tabs.create({ url: "https://amazon.sharepoint.com/:w:/r/sites/adscomms/Shared%20Documents/Team%20Resources/Publication%20Logins/Publication%20Logins.docx?d=wb70c3f1503b14cab904e5fd9545c3755&csf=1&web=1&e=4oujHl", active: false });
    });

    overlay.addEventListener("click", function () {
      overlay.remove();
      modal.remove();
    });
  }

  // Auto-show welcome on first install
  chrome.storage.local.get("tourCompleted", function (data) {
    if (!data.tourCompleted) {
      chrome.storage.local.set({ tourCompleted: true });
      setTimeout(showWelcome, 200);
    }
  });

  // Help button opens tutorial page
  document.getElementById("helpBtn").addEventListener("click", openTutorial);
})();
