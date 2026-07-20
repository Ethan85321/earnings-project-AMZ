const winBtn = document.getElementById("osWindows");
const macBtn = document.getElementById("osMac");
const osConfirm = document.getElementById("osConfirm");

winBtn.addEventListener("click", () => {
  document.body.className = "os-windows";
  winBtn.classList.add("active");
  macBtn.classList.remove("active");
  osConfirm.textContent = "\u2713 Showing Windows shortcuts (Alt + key)";
});

macBtn.addEventListener("click", () => {
  document.body.className = "os-mac";
  macBtn.classList.add("active");
  winBtn.classList.remove("active");
  osConfirm.textContent = "\u2713 Showing Mac shortcuts (\u2325 Option + key)";
});

// Auto-detect OS
if (navigator.platform.toLowerCase().includes("mac")) {
  macBtn.click();
}
