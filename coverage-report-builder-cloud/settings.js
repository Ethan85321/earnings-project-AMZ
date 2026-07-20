const accessKeyInput = document.getElementById("accessKeyId");
const secretKeyInput = document.getElementById("secretKey");
const regionSelect = document.getElementById("region");
const modelSelect = document.getElementById("modelId");
const keyDisplay = document.getElementById("keyDisplay");
const saveBtn = document.getElementById("saveBtn");
const messageEl = document.getElementById("message");

// Load existing settings
chrome.storage.local.get(
  ["awsAccessKeyId", "awsSecretAccessKey", "awsRegion", "bedrockModelId"],
  (data) => {
    if (data.awsAccessKeyId) {
      accessKeyInput.value = data.awsAccessKeyId;
      showMaskedSecret(data.awsSecretAccessKey);
    }
    if (data.awsRegion) {
      regionSelect.value = data.awsRegion;
    }
    if (data.bedrockModelId) {
      modelSelect.value = data.bedrockModelId;
    }
  }
);

function showMaskedSecret(secret) {
  if (!secret) {
    keyDisplay.textContent = "";
    return;
  }
  const last4 = secret.slice(-4);
  keyDisplay.textContent = `Secret key saved: ${"•".repeat(12)}${last4}`;
}

function showMessage(text, type) {
  messageEl.textContent = text;
  messageEl.className = `message ${type}`;
  if (type === "success") {
    setTimeout(() => {
      messageEl.className = "message";
    }, 3000);
  }
}

saveBtn.addEventListener("click", () => {
  const accessKey = accessKeyInput.value.trim();
  const secretKey = secretKeyInput.value.trim();
  const region = regionSelect.value;
  const modelId = modelSelect.value;

  if (!accessKey) {
    showMessage("Access Key ID is required.", "error");
    return;
  }

  // If no new secret key entered, keep existing one
  if (!secretKey) {
    chrome.storage.local.get("awsSecretAccessKey", (data) => {
      if (!data.awsSecretAccessKey) {
        showMessage("Secret Access Key is required.", "error");
        return;
      }
      // Update everything except secret key
      chrome.storage.local.set(
        { awsAccessKeyId: accessKey, awsRegion: region, bedrockModelId: modelId },
        () => {
          showMessage("Settings saved.", "success");
        }
      );
    });
    return;
  }

  // Save all
  chrome.storage.local.set(
    {
      awsAccessKeyId: accessKey,
      awsSecretAccessKey: secretKey,
      awsRegion: region,
      bedrockModelId: modelId,
    },
    () => {
      secretKeyInput.value = "";
      showMaskedSecret(secretKey);
      showMessage("AWS credentials saved.", "success");
    }
  );
});

// Close tab
document.getElementById("backLink").addEventListener("click", (e) => {
  e.preventDefault();
  window.close();
});
