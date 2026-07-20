// ai-processor.js — Amazon Bedrock integration for article cleaning
// Loaded via importScripts in background.js

class AuthError extends Error {
  constructor(msg) { super(msg); this.name = "AuthError"; }
}
class RateLimitError extends Error {
  constructor(msg) { super(msg); this.name = "RateLimitError"; }
}
class TimeoutError extends Error {
  constructor(msg) { super(msg); this.name = "TimeoutError"; }
}
class NetworkError extends Error {
  constructor(msg) { super(msg); this.name = "NetworkError"; }
}
class ParseError extends Error {
  constructor(msg) { super(msg); this.name = "ParseError"; }
}

const SYSTEM_PROMPT = `You are an article cleaning assistant for a PR coverage report tool.

Given an article's extracted data, return a JSON object with cleaned fields:

1. HEADLINE: Choose the most accurate title for this article. Evaluate the provided og:title, page title, and article content. Remove any site-wide branding, navigation text, or pipe/dash-separated site names appended to titles (e.g., remove "| The New York Times" from the end). Pick the signal that most closely matches the article's actual subject matter.

2. PUBLICATION: Return the proper, full publication name. Use og:site_name if available and correct. Otherwise derive from the domain (e.g., "wsj.com" → "The Wall Street Journal", "nytimes.com" → "The New York Times", "adexchanger.com" → "AdExchanger"). Use title case.

3. AUTHOR: Return the author name as-is. Remove "By " prefix if present. Return empty string if no author is identifiable.

4. BODY: Clean the article body text:
   - REMOVE: newsletter signup prompts, mid-article advertisements, "related articles" sections, social media sharing boilerplate, embedded ad text, subscription CTAs, author bios that appear at the end and are not part of the article narrative, image captions, photo credits
   - PRESERVE: all direct quotes, attributed statements, factual reporting, narrative structure, paragraph breaks
   - DO NOT alter wording, meaning, or factual content
   - Separate paragraphs with \\n\\n

Return ONLY valid JSON in this exact format:
{
  "headline": "...",
  "publication": "...",
  "author": "...",
  "body": "..."
}`;

function buildUserPrompt(payload) {
  // Truncate body to ~12000 chars (~3000 tokens) to stay within limits
  let body = payload.body || "(no body text extracted)";
  if (body.length > 12000) {
    body = body.slice(0, 12000) + "\n\n[... article truncated for processing ...]";
  }

  return `Article URL: ${payload.url}
og:title: ${payload.ogTitle || "(not available)"}
Page title: ${payload.pageTitle || "(not available)"}
og:site_name: ${payload.ogSiteName || "(not available)"}
Extracted headline: ${payload.headline || "(not available)"}
Extracted publication: ${payload.publication || "(not available)"}
Extracted author: ${payload.author || "(not available)"}

--- BODY ---
${body}`;
}

// --- AWS Signature V4 ---

async function hmacSha256(key, message) {
  const keyData = typeof key === "string" ? new TextEncoder().encode(key) : key;
  const msgData = new TextEncoder().encode(message);
  const cryptoKey = await crypto.subtle.importKey(
    "raw", keyData, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, msgData));
}

async function sha256Hex(message) {
  const data = new TextEncoder().encode(message);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, "0")).join("");
}

function toHex(buf) {
  return Array.from(buf).map(b => b.toString(16).padStart(2, "0")).join("");
}

function getAmzDate() {
  const now = new Date();
  const y = now.getUTCFullYear();
  const mo = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const h = String(now.getUTCHours()).padStart(2, "0");
  const mi = String(now.getUTCMinutes()).padStart(2, "0");
  const s = String(now.getUTCSeconds()).padStart(2, "0");
  return `${y}${mo}${d}T${h}${mi}${s}Z`;
}

async function signBedrockRequest(host, path, body, config) {
  const { accessKeyId, secretAccessKey, region } = config;
  const service = "bedrock";
  const method = "POST";

  const amzDate = getAmzDate();
  const dateStamp = amzDate.slice(0, 8);

  // Hash the payload
  const payloadHash = await sha256Hex(body);

  // Step 1: Canonical request
  // Note: signed headers must be alphabetically sorted
  const signedHeaders = "content-type;host;x-amz-content-sha256;x-amz-date";
  const canonicalHeaders =
    "content-type:application/json\n" +
    "host:" + host + "\n" +
    "x-amz-content-sha256:" + payloadHash + "\n" +
    "x-amz-date:" + amzDate + "\n";

  const canonicalRequest =
    method + "\n" +
    path + "\n" +
    "\n" +  // empty query string
    canonicalHeaders + "\n" +
    signedHeaders + "\n" +
    payloadHash;

  // Step 2: String to sign
  const credentialScope = dateStamp + "/" + region + "/" + service + "/aws4_request";
  const canonicalRequestHash = await sha256Hex(canonicalRequest);
  const stringToSign =
    "AWS4-HMAC-SHA256\n" +
    amzDate + "\n" +
    credentialScope + "\n" +
    canonicalRequestHash;

  // Step 3: Signing key
  const kDate = await hmacSha256("AWS4" + secretAccessKey, dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, service);
  const kSigning = await hmacSha256(kService, "aws4_request");

  // Step 4: Signature
  const signature = toHex(await hmacSha256(kSigning, stringToSign));

  // Step 5: Authorization header
  const authorization =
    "AWS4-HMAC-SHA256 Credential=" + accessKeyId + "/" + credentialScope +
    ", SignedHeaders=" + signedHeaders +
    ", Signature=" + signature;

  return {
    "Content-Type": "application/json",
    "X-Amz-Date": amzDate,
    "X-Amz-Content-Sha256": payloadHash,
    "Authorization": authorization,
  };
}

// --- Bedrock API Call ---

async function callBedrock(systemPrompt, userPrompt, config, signal) {
  const { region, modelId } = config;
  const host = "bedrock-runtime." + region + ".amazonaws.com";
  // Use raw model ID with colon. Browser will encode colon to %3A when sending.
  // For signature, we must use the encoded form (%3A) to match what's actually sent.
  const rawPath = "/model/" + modelId + "/invoke";
  const signedPath = "/model/" + modelId.replace(/:/g, "%3A") + "/invoke";
  const url = "https://" + host + rawPath;

  const requestBody = JSON.stringify({
    anthropic_version: "bedrock-2023-05-31",
    max_tokens: 8192,
    temperature: 0,
    system: systemPrompt,
    messages: [
      { role: "user", content: userPrompt },
    ],
  });

  const headers = await signBedrockRequest(host, signedPath, requestBody, config);

  const response = await fetch(url, {
    method: "POST",
    headers,
    body: requestBody,
    signal,
  });

  if (!response.ok) {
    const status = response.status;
    const errText = await response.text().catch(() => "");
    console.error("[Bedrock] HTTP " + status + ":", errText);
    if (status === 401 || status === 403) {
      throw new AuthError("Bedrock auth failed (" + status + "): " + errText.slice(0, 150));
    }
    if (status === 429) {
      throw new RateLimitError("Rate limited by Bedrock.");
    }
    throw new NetworkError("Bedrock HTTP " + status + ": " + errText.slice(0, 200));
  }

  const data = await response.json();
  return data.content[0].text;
}

function parseResponse(rawText, fallbackPayload) {
  try {
    let cleaned = rawText.trim();
    if (cleaned.startsWith("```")) {
      cleaned = cleaned.replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
    }
    const parsed = JSON.parse(cleaned);
    return {
      headline: parsed.headline || fallbackPayload.headline || "",
      publication: parsed.publication || fallbackPayload.publication || "",
      author: parsed.author || fallbackPayload.author || "",
      body: parsed.body || fallbackPayload.body || "",
    };
  } catch {
    throw new ParseError("AI returned an unexpected response. Click Retry.");
  }
}

async function fetchWithRetry(config, systemPrompt, userPrompt, signal) {
  try {
    return await callBedrock(systemPrompt, userPrompt, config, signal);
  } catch (err) {
    if (err instanceof RateLimitError) {
      await new Promise((resolve) => setTimeout(resolve, 5000));
      try {
        return await callBedrock(systemPrompt, userPrompt, config, signal);
      } catch (retryErr) {
        if (retryErr instanceof RateLimitError) {
          throw new RateLimitError("Rate limited by Bedrock. Try again in a moment.");
        }
        throw retryErr;
      }
    }
    throw err;
  }
}

/**
 * Process an article through Amazon Bedrock (Claude).
 */
async function processArticle(payload, config) {
  if (!config.accessKeyId || !config.secretAccessKey) {
    throw new AuthError("No AWS credentials configured. Set them in Settings.");
  }

  const userPrompt = buildUserPrompt(payload);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const rawText = await fetchWithRetry(config, SYSTEM_PROMPT, userPrompt, controller.signal);
    clearTimeout(timeout);
    return parseResponse(rawText, payload);
  } catch (err) {
    clearTimeout(timeout);
    if (err.name === "AbortError") {
      throw new TimeoutError("AI processing timed out. Click Retry.");
    }
    if (err instanceof AuthError || err instanceof RateLimitError ||
        err instanceof TimeoutError || err instanceof NetworkError ||
        err instanceof ParseError) {
      throw err;
    }
    throw new NetworkError("Network error. Check your connection.");
  }
}
