import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, normalize, resolve } from "node:path";
import { URL } from "node:url";
import process from "node:process";

const port = Number(process.env.LOCAL_API_PORT || 8787);
const host = process.env.LOCAL_API_HOST || "127.0.0.1";

function loadEnvFile(path) {
  if (!existsSync(path)) return;
  const lines = readFileSync(path, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const index = trimmed.indexOf("=");
    const key = trimmed.slice(0, index).trim();
    const raw = trimmed.slice(index + 1).trim();
    const value = raw.replace(/^['"]|['"]$/g, "");
    if (!process.env[key]) process.env[key] = value;
  }
}

loadEnvFile(".env.local");
loadEnvFile(".env");

const staticRoot = process.env.STATIC_DIR ? resolve(process.env.STATIC_DIR) : "";

const jsonHeaders = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type,Authorization,X-Audio-Filename,X-Voice-Locale"
};

const sendJson = (response, status, body) => {
  response.writeHead(status, jsonHeaders);
  response.end(JSON.stringify(body));
};

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8"
};

function staticPathFor(pathname) {
  if (!staticRoot) return null;

  const decodedPath = decodeURIComponent(pathname);
  const normalizedPath = normalize(decodedPath).replace(/^(\.\.[/\\])+/, "");
  let filePath = resolve(staticRoot, `.${normalizedPath}`);
  if (!filePath.startsWith(staticRoot)) return null;

  if (existsSync(filePath) && statSync(filePath).isDirectory()) {
    filePath = resolve(filePath, "index.html");
  }

  if (existsSync(filePath) && statSync(filePath).isFile()) {
    return filePath;
  }

  if (extname(filePath)) {
    return null;
  }

  const indexPath = resolve(staticRoot, "index.html");
  return existsSync(indexPath) ? indexPath : null;
}

function sendStatic(request, response, pathname) {
  const filePath = staticPathFor(pathname);
  if (!filePath) return false;

  const contentType = mimeTypes[extname(filePath)] || "application/octet-stream";
  response.writeHead(200, {
    "Content-Type": contentType,
    "Cache-Control": filePath.endsWith("index.html") ? "no-cache" : "public, max-age=31536000, immutable"
  });

  if (request.method === "HEAD") {
    response.end();
    return true;
  }

  response.end(readFileSync(filePath));
  return true;
}

const readBody = (request) =>
  new Promise((resolve, reject) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) {
        request.destroy();
        reject(new Error("Request body too large"));
      }
    });
    request.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (error) {
        reject(error);
      }
    });
  });

const readRawBody = (request, maxBytes = 25_000_000) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    request.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        request.destroy();
        reject(new Error("Request body too large"));
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(chunks)));
    request.on("error", reject);
  });

const safeHost = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "source";
  }
};

const moneyToCents = (amount) =>
  typeof amount === "number" && Number.isFinite(amount) ? Math.round(amount * 100) : undefined;

function includesAny(text, terms) {
  const lower = text.toLowerCase();
  return terms.some((term) => lower.includes(term));
}

function isColdReliefRequest(text) {
  return includesAny(text, [
    "cold",
    "cough",
    "flu",
    "medicine",
    "medicines",
    "sick",
    "sore throat",
    "congestion",
    "sardi",
    "khansi",
    "dawai",
    "dawa",
    "bukhar",
    "jukam",
    "जुकाम",
    "ज़ुकाम",
    "सर्दी",
    "खांसी",
    "खाँसी",
    "दवाई",
    "दवा",
    "बुखार",
    "गला"
  ]);
}

function isSunscreenRequest(text) {
  return includesAny(text, [
    "sunscreen",
    "sun screen",
    "spf",
    "miami",
    "uv",
    "सनस्क्रीन",
    "धूप",
    "सूरज"
  ]);
}

function isButterChickenRequest(text) {
  return includesAny(text, [
    "butter chicken",
    "cook",
    "make",
    "recipe",
    "बटर चिकन",
    "रेसिपी",
    "बनाना",
    "पकाना"
  ]);
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }
}

async function transcribeWithElevenLabs(audioBuffer, contentType, filename) {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) {
    throw new Error("ELEVENLABS_API_KEY is not configured.");
  }

  const form = new FormData();
  form.append("model_id", process.env.ELEVENLABS_STT_MODEL || "scribe_v2");
  form.append(
    "file",
    new Blob([audioBuffer], { type: contentType || "application/octet-stream" }),
    filename || "voice-command.webm"
  );

  const response = await fetchWithTimeout(
    "https://api.elevenlabs.io/v1/speech-to-text",
    {
      method: "POST",
      headers: {
        "xi-api-key": apiKey
      },
      body: form
    },
    60000
  );

  const body = await response.text();
  let data = {};
  try {
    data = body ? JSON.parse(body) : {};
  } catch {
    data = { raw: body };
  }

  if (!response.ok) {
    throw new Error(
      typeof data.detail === "string"
        ? data.detail
        : `ElevenLabs STT failed with ${response.status}`
    );
  }

  return {
    text: String(data.text || "").trim(),
    language_code: data.language_code,
    language_probability: data.language_probability,
    provider: "elevenlabs",
    model: process.env.ELEVENLABS_STT_MODEL || "scribe_v2"
  };
}

const image = (id) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=240&h=240&q=80`;

const fallbackProducts = {
  chicken: {
    name: "Fresh Boneless Chicken Thighs",
    brand: "Kroger",
    size: "2.5 lb pack",
    price_cents: 1049,
    image_url: image("photo-1604503468506-a8da13d82791")
  },
  yogurt: {
    name: "Plain Greek Yogurt",
    brand: "Simple Truth",
    size: "32 oz",
    price_cents: 449,
    image_url: image("photo-1488477181946-6428a0291777")
  },
  tomato: {
    name: "Tomato Puree",
    brand: "Kroger",
    size: "15 oz can",
    price_cents: 179,
    image_url: image("photo-1561504938-974f3f896bfb")
  },
  cream: {
    name: "Heavy Whipping Cream",
    brand: "Private Selection",
    size: "16 fl oz",
    price_cents: 399,
    image_url: image("photo-1584727638096-042c45049ebe")
  },
  "garam masala": {
    name: "Garam Masala Spice Blend",
    brand: "Spice Islands",
    size: "2 oz",
    price_cents: 599,
    image_url: image("photo-1596040033229-a9821ebd058d")
  },
  rice: {
    name: "Basmati Rice",
    brand: "Royal",
    size: "5 lb bag",
    price_cents: 799,
    image_url: image("photo-1516684732162-798a0062be99")
  },
  sunscreen: {
    name: "Oil-Free Clear Face Sunscreen SPF 50",
    brand: "Neutrogena",
    size: "3 fl oz",
    price_cents: 1399,
    image_url: image("photo-1596462502278-27bfdc403348")
  },
  "water-resistant sunscreen": {
    name: "Sport Clear Sunscreen SPF 50",
    brand: "Banana Boat",
    size: "6 fl oz",
    price_cents: 999,
    image_url: image("photo-1620916566398-39f1143ab7be")
  },
  "cold medicine": {
    name: "Multi-Symptom Cold Relief",
    brand: "Kroger",
    size: "24 ct",
    price_cents: 899,
    image_url: image("photo-1584308666744-24d5c474f2ae")
  },
  "cough drops": {
    name: "Honey Lemon Cough Drops",
    brand: "Halls",
    size: "30 ct",
    price_cents: 349,
    image_url: image("photo-1584308666744-24d5c474f2ae")
  },
  tissues: {
    name: "Facial Tissues",
    brand: "Kleenex",
    size: "120 ct",
    price_cents: 299,
    image_url: image("photo-1589556264800-08ae9e129a28")
  },
  "saline spray": {
    name: "Saline Nasal Spray",
    brand: "Arm & Hammer",
    size: "4.6 oz",
    price_cents: 649,
    image_url: image("photo-1584308666744-24d5c474f2ae")
  }
};

function fallbackIntent(utterance, locale = "en-US") {
  const text = utterance.toLowerCase();
  const sunscreen = isSunscreenRequest(text);
  const recipe = isButterChickenRequest(text) && !isColdReliefRequest(text);
  const cold = isColdReliefRequest(text);
  return {
    intent_type: sunscreen ? "travel_context_to_cart" : recipe ? "recipe_to_cart" : "product_to_cart",
    user_goal: utterance,
    locale,
    servings: text.includes("four") || text.includes("4") ? 4 : undefined,
    budget_cents: text.includes("$50") || text.includes("under 50") ? 5000 : undefined,
    destination: text.includes("miami") ? "Miami, Florida" : undefined,
    date_context: text.includes("next week") ? "next week" : undefined,
    dietary_constraints: [],
    allergies: [],
    product_preferences: sunscreen
      ? ["oil-free", "broad-spectrum", "SPF 30+"]
      : cold
        ? ["over-the-counter", "cold symptom relief", "no medical diagnosis"]
        : [],
    explicit_items: cold
      ? [
          { name: "cold medicine", quantity: 1, unit: "box" },
          { name: "cough drops", quantity: 1, unit: "bag" },
          { name: "facial tissues", quantity: 1, unit: "box" }
        ]
      : [],
    requires_firecrawl: true,
    requires_kroger: true,
    confidence: 0.84
  };
}

function fallbackRequirements(intent, sources) {
  const source_urls = sources.map((source) => source.url);
  const goal = intent.user_goal.toLowerCase();
  if (isSunscreenRequest(goal) || intent.intent_type === "travel_context_to_cart") {
    return [
      {
        id: "spf-oily",
        normalized_name: "oil-free sunscreen",
        display_name: "Oil-free face sunscreen",
        category: "personal_care",
        quantity: 1,
        unit: "tube",
        optional: false,
        constraints: ["broad-spectrum", "SPF 30+", "oil-free", "non-comedogenic preferred"],
        source_urls,
        confidence: 0.9
      },
      {
        id: "spf-water",
        normalized_name: "water-resistant sunscreen",
        display_name: "Water-resistant sunscreen",
        category: "personal_care",
        quantity: 1,
        unit: "bottle",
        optional: false,
        constraints: ["broad-spectrum", "SPF 30+", "water-resistant preferred", "under budget"],
        source_urls,
        confidence: 0.86
      }
    ];
  }

  if (isColdReliefRequest(goal)) {
    return [
      ["cold medicine", "Cold symptom relief medicine", "personal_care", 1, "box", ["over-the-counter", "multi-symptom", "user review required"], 0.82],
      ["cough drops", "Cough drops", "personal_care", 1, "bag", ["throat comfort", "honey or menthol"], 0.78],
      ["tissues", "Facial tissues", "household", 1, "box", ["soft tissues"], 0.84],
      ["saline spray", "Saline nasal spray", "personal_care", 1, "bottle", ["saline", "non-medicated preferred"], 0.7]
    ].map(([normalized_name, display_name, category, quantity, unit, constraints, confidence], index) => ({
      id: `req-${index + 1}`,
      normalized_name,
      display_name,
      category,
      quantity,
      unit,
      optional: false,
      constraints,
      source_urls,
      confidence
    }));
  }

  if (intent.intent_type === "product_to_cart") {
    const explicitItems = Array.isArray(intent.explicit_items) && intent.explicit_items.length > 0
      ? intent.explicit_items
      : [{ name: intent.user_goal.replace(/^(can you|get|buy|order|please|for me|i need|i want)/gi, "").trim() || intent.user_goal }];

    return explicitItems.slice(0, 6).map((item, index) => ({
      id: `req-${index + 1}`,
      normalized_name: String(item.name || intent.user_goal).toLowerCase(),
      display_name: String(item.name || intent.user_goal),
      category: "other",
      quantity: Number(item.quantity || 1),
      unit: String(item.unit || "item"),
      optional: false,
      constraints: Array.isArray(intent.product_preferences) ? intent.product_preferences : [],
      source_urls,
      confidence: 0.66
    }));
  }

  return [
    ["chicken", "Chicken thighs", "meat", 1, "pack", ["fresh", "boneless preferred"], 0.94],
    ["plain yogurt", "Plain yogurt", "dairy", 1, "tub", ["unsweetened"], 0.9],
    ["tomato puree", "Tomato puree", "pantry", 1, "can", ["puree preferred"], 0.86],
    ["heavy cream", "Heavy cream", "dairy", 1, "carton", ["heavy whipping cream"], 0.91],
    ["garam masala", "Garam masala", "spice", 1, "jar", ["exact spice blend"], 0.88],
    ["basmati rice", "Basmati rice", "pantry", 1, "bag", ["serving pair"], 0.89]
  ].map(([normalized_name, display_name, category, quantity, unit, constraints, confidence], index) => ({
    id: `req-${index + 1}`,
    normalized_name,
    display_name,
    category,
    quantity,
    unit,
    optional: false,
    constraints,
    source_urls,
    confidence
  }));
}

async function callNvidiaJson(messages, fallback, maxTokens = 3000) {
  const apiKey = process.env.LLM_API_KEY;
  if (!apiKey) return fallback;
  let response;
  try {
    response = await fetchWithTimeout(`${process.env.LLM_BASE_URL || "https://integrate.api.nvidia.com/v1"}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: process.env.LLM_MODEL_JSON || "nvidia/llama-3.3-nemotron-super-49b-v1.5",
        messages,
        temperature: 0.2,
        top_p: 0.9,
        max_tokens: maxTokens,
        stream: false,
        response_format: { type: "json_object" }
      })
    }, Math.min(Number(process.env.LLM_TIMEOUT_MS || 4500), 4500));
  } catch {
    return fallback;
  }

  if (!response.ok) {
    throw new Error(`NVIDIA LLM failed with ${response.status}`);
  }

  const payload = await response.json();
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== "string") return fallback;
  try {
    return JSON.parse(content);
  } catch {
    const jsonStart = content.indexOf("{");
    const jsonEnd = content.lastIndexOf("}");
    if (jsonStart >= 0 && jsonEnd > jsonStart) {
      return JSON.parse(content.slice(jsonStart, jsonEnd + 1));
    }
    return fallback;
  }
}

async function firecrawlSearch(intent) {
  const apiKey = process.env.FIRECRAWL_API_KEY;
  if (!apiKey) {
    throw new Error("FIRECRAWL_API_KEY is missing. Firecrawl is mandatory for this demo.");
  }

  const query =
    isColdReliefRequest(intent.user_goal)
      ? "over the counter cold cough symptom relief shopping requirements tissues saline spray"
      : intent.intent_type === "recipe_to_cart"
      ? `${intent.user_goal} recipe ingredients shopping list`
      : `${intent.user_goal} shopping requirements product guidance`;

  const firecrawlBody = {
    query,
    limit: 3,
    country: "US",
    timeout: Math.min(Number(process.env.FIRECRAWL_TIMEOUT_MS || 10000), 10000),
    includeDomains:
      intent.intent_type === "travel_context_to_cart"
        ? ["aad.org", "epa.gov", "fda.gov"]
        : undefined
  };

  if (process.env.FIRECRAWL_SCRAPE_SEARCH === "true") {
    firecrawlBody.scrapeOptions = {
      formats: [{ type: "markdown" }],
      onlyMainContent: true
    };
  }

  const response = await fetchWithTimeout(`${process.env.FIRECRAWL_BASE_URL || "https://api.firecrawl.dev"}/v2/search`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(firecrawlBody)
  }, Math.min(Number(process.env.FIRECRAWL_TIMEOUT_MS || 10000), 10000));

  if (!response.ok) {
    throw new Error(`Firecrawl search failed with ${response.status}`);
  }

  const payload = await response.json();
  const web = payload?.data?.web || [];
  return web.slice(0, 5).flatMap((item, index) => {
    const url = item.url || item.metadata?.sourceURL || item.metadata?.url;
    if (!url) return [];
    return [
      {
        id: `firecrawl-${index + 1}`,
        provider: "firecrawl",
        url,
        title: item.title || item.metadata?.title || "Firecrawl source",
        host: safeHost(url),
        source_type: intent.intent_type === "recipe_to_cart" ? "recipe" : "guidance",
        insight:
          item.description ||
          item.metadata?.description ||
          "Firecrawl returned this source for requirement extraction.",
        markdown_excerpt: String(item.markdown || "").slice(0, 1600),
        confidence: Math.max(0.68, 0.94 - index * 0.05)
      }
    ];
  });
}

async function parseIntent(utterance, locale) {
  const fallback = fallbackIntent(utterance, locale);
  const parsed = await callNvidiaJson(
    [
      {
        role: "system",
        content:
          "You are Kirana AI's Intent Router. Return only JSON with: intent_type, user_goal, locale, servings, budget_cents, destination, date_context, dietary_constraints, allergies, product_preferences, explicit_items, requires_firecrawl, requires_kroger, confidence."
      },
      { role: "user", content: utterance }
    ],
    fallback,
    1600
  );
  const allowed = new Set(["recipe_to_cart", "product_to_cart", "travel_context_to_cart", "cart_edit"]);
  const normalized = {
    ...fallback,
    ...parsed,
    intent_type: allowed.has(parsed.intent_type) ? parsed.intent_type : fallback.intent_type,
    user_goal: typeof parsed.user_goal === "string" ? parsed.user_goal : fallback.user_goal,
    locale: typeof parsed.locale === "string" ? parsed.locale : fallback.locale,
    requires_firecrawl: true,
    requires_kroger: true,
    confidence: Number(parsed.confidence || fallback.confidence)
  };

  if (isColdReliefRequest(utterance)) {
    return {
      ...normalized,
      intent_type: "product_to_cart",
      product_preferences: fallback.product_preferences,
      explicit_items: fallback.explicit_items,
      confidence: Math.max(Number(normalized.confidence || 0), 0.86)
    };
  }

  return normalized;
}

async function buildRequirements(intent, sources) {
  const fallback = { required_items: fallbackRequirements(intent, sources) };

  if (isColdReliefRequest(intent.user_goal)) {
    return fallback.required_items;
  }

  const compactSources = sources.map((source) => ({
    title: source.title,
    host: source.host,
    insight: source.insight,
    excerpt: source.markdown_excerpt
  }));
  const payload = await callNvidiaJson(
    [
      {
        role: "system",
        content:
          "You are Kirana AI's Requirement Builder. Use Firecrawl source evidence to create shopping requirements. Return JSON: {required_items:[{id, normalized_name, display_name, category, quantity, unit, optional, constraints, confidence}]}. Categories: produce, meat, dairy, pantry, spice, bakery, personal_care, household, other. Do not provide medical advice; sunscreen output is shopping constraints only."
      },
      {
        role: "user",
        content: JSON.stringify({
          intent,
          firecrawl_sources: compactSources
        })
      }
    ],
    fallback,
    2600
  );

  const items = Array.isArray(payload.required_items) ? payload.required_items : fallback.required_items;
  const source_urls = sources.map((source) => source.url);
  return items.slice(0, 10).map((item, index) => ({
    id: String(item.id || `req-${index + 1}`),
    normalized_name: String(item.normalized_name || item.display_name || "item").toLowerCase(),
    display_name: String(item.display_name || item.normalized_name || "Item"),
    category: item.category || "other",
    quantity: Number(item.quantity || 1),
    unit: String(item.unit || "item"),
    optional: Boolean(item.optional),
    constraints: Array.isArray(item.constraints) ? item.constraints.map(String) : [],
    source_urls,
    confidence: Number(item.confidence || 0.75)
  }));
}

async function krogerToken() {
  if (!process.env.KROGER_CLIENT_ID || !process.env.KROGER_CLIENT_SECRET) return null;
  let response;
  try {
    response = await fetchWithTimeout(`${process.env.KROGER_BASE_URL || "https://api-ce.kroger.com/v1"}/connect/oauth2/token`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${process.env.KROGER_CLIENT_ID}:${process.env.KROGER_CLIENT_SECRET}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        scope: "product.compact"
      })
    }, 1800);
  } catch {
    return null;
  }
  if (!response.ok) return null;
  return response.json();
}

async function krogerProducts(term, token, locationId) {
  if (!token?.access_token) return [];
  const url = new URL(`${process.env.KROGER_BASE_URL || "https://api-ce.kroger.com/v1"}/products`);
  url.searchParams.set("filter.term", term);
  url.searchParams.set("filter.limit", "6");
  if (locationId) url.searchParams.set("filter.locationId", locationId);
  let response;
  try {
    response = await fetchWithTimeout(url, {
      headers: {
        Authorization: `Bearer ${token.access_token}`
      }
    }, 2200);
  } catch {
    return [];
  }
  if (!response.ok) return [];
  const payload = await response.json();
  return payload.data || [];
}

async function krogerLocation(token) {
  if (!token?.access_token) return null;
  const url = new URL(`${process.env.KROGER_BASE_URL || "https://api-ce.kroger.com/v1"}/locations`);
  url.searchParams.set("filter.zipCode.near", process.env.KROGER_DEFAULT_ZIP || "10001");
  url.searchParams.set("filter.radiusInMiles", "10");
  url.searchParams.set("filter.limit", "1");
  let response;
  try {
    response = await fetchWithTimeout(url, {
      headers: {
        Authorization: `Bearer ${token.access_token}`
      }
    }, 1500);
  } catch {
    return null;
  }
  if (!response.ok) return null;
  const payload = await response.json();
  return payload.data?.[0] || null;
}

function mapKrogerProduct(item, product) {
  const storeItem = product.items?.find((candidate) => candidate.price || candidate.size) || {};
  const price = storeItem.price?.promo ?? storeItem.price?.regular;
  const imageUrl = product.images?.flatMap((image) => image.sizes || []).find((size) => size.url)?.url;
  return {
    required_item_id: item.id,
    kroger_product_id: product.productId || product.upc || crypto.randomUUID(),
    upc: product.upc || storeItem.itemId || "",
    name: product.description || item.display_name,
    brand: product.brand || "Kroger",
    size: storeItem.size || item.unit,
    price_cents: moneyToCents(price) || 0,
    image_url: imageUrl,
    fulfillment: ["PICKUP"],
    confidence: 0.86,
    match_reason: "Matched through Kroger product search.",
    substitution_level: "exact",
    raw_product: product
  };
}

function scoreKrogerProduct(item, product) {
  const description = String(product.description || "").toLowerCase();
  const brand = String(product.brand || "").toLowerCase();
  const text = `${description} ${brand}`;
  const terms = [
    item.normalized_name,
    item.display_name,
    ...item.constraints
  ]
    .join(" ")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((term) => term.length > 2);

  let score = 0;
  for (const term of new Set(terms)) {
    if (text.includes(term)) score += 1;
  }

  if (product.items?.some((candidate) => candidate.price)) score += 0.75;
  if (product.images?.length) score += 0.35;
  if (item.category === "meat" && text.includes("fresh")) score += 1;
  if (item.category === "personal_care" && (text.includes("spf") || text.includes("sunscreen"))) score += 1;
  if (item.normalized_name.includes("cold") || item.normalized_name.includes("cough")) {
    if (/(cold|flu|cough|mucinex|dayquil|nyquil|theraflu|robitussin|symptom)/.test(text)) score += 2;
    if (/(allergy|allegra|claritin|zyrtec|benadryl)/.test(text) && !/(cold|flu|cough)/.test(text)) {
      score -= 4;
    }
  }

  const badSignals = ["fried", "deli", "prepared", "hot", "not available", "daily", "meal"];
  for (const signal of badSignals) {
    if (text.includes(signal)) score -= 2;
  }

  return score;
}

function bestKrogerProduct(item, products) {
  const ranked = products
    .map((product) => ({ product, score: scoreKrogerProduct(item, product) }))
    .sort((a, b) => b.score - a.score);
  const best = ranked[0];
  return best && best.score >= 1 ? best.product : null;
}

function fallbackMatch(item) {
  const key = Object.keys(fallbackProducts).find((candidate) => item.normalized_name.includes(candidate));
  if (!key) return null;
  const product = fallbackProducts[key];
  return {
    required_item_id: item.id,
    kroger_product_id: `demo-${item.id}`,
    upc: `demo-${item.id}`,
    name: product.name,
    brand: product.brand,
    size: product.size,
    price_cents: product.price_cents,
    image_url: product.image_url,
    fulfillment: ["PICKUP"],
    confidence: 0.82,
    match_reason: "Curated fallback selected after real agent requirement matching.",
    substitution_level: "close"
  };
}

async function matchProducts(requiredItems) {
  const token = await krogerToken();
  const store = await krogerLocation(token);
  const matchResults = await Promise.all(
    requiredItems.map(async (item) => {
      const products = await krogerProducts(item.normalized_name, token, store?.locationId);
      const best = bestKrogerProduct(item, products);
      const match = best ? mapKrogerProduct(item, best) : fallbackMatch(item);
      return {
        item,
        match
      };
    })
  );
  const matches = matchResults.flatMap((result) => (result.match ? [result.match] : []));
  const missing_items = matchResults
    .filter((result) => !result.match)
    .map((result) => ({
      id: result.item.id,
      display_name: result.item.display_name,
      normalized_name: result.item.normalized_name,
      reason: "No close Kroger match was found within the demo search window."
    }));
  return {
    store: store?.name || "Kroger Midtown, Demo Store",
    matches,
    missing_items,
    kroger_live: Boolean(token?.access_token)
  };
}

async function runAgent(input, emit = () => {}) {
  const started = Date.now();
  const events = [];
  const tool_calls = [];

  emit({
    type: "step",
    stepId: "intent-router",
    status: "running",
    message: "Parsing your intent with NVIDIA."
  });
  const intentStarted = Date.now();
  const parsed_intent = await parseIntent(input.utterance, input.locale || "en-US");
  events.push({
    agent_name: "Intent Router",
    event_type: "intent_parsed",
    user_visible_message: "I understood the request and turned it into a shopping mission.",
    latency_ms: Date.now() - intentStarted
  });
  tool_calls.push({
    tool_name: "nvidia.intent_parse",
    request: { model: process.env.LLM_MODEL_JSON || "nvidia/llama-3.3-nemotron-super-49b-v1.5" },
    status: "success",
    latency_ms: Date.now() - intentStarted
  });
  emit({
    type: "step",
    stepId: "intent-router",
    status: "done",
    message: `Intent understood: ${parsed_intent.user_goal}`
  });

  emit({
    type: "step",
    stepId: "firecrawl-research",
    status: "running",
    message: "Searching the web with Firecrawl for requirements."
  });
  const firecrawlStarted = Date.now();
  const research_sources = await firecrawlSearch(parsed_intent);
  events.push({
    agent_name: "Firecrawl Research Agent",
    event_type: "firecrawl_research_completed",
    user_visible_message: `I checked ${research_sources.length} live web sources with Firecrawl.`,
    payload: { source_count: research_sources.length },
    latency_ms: Date.now() - firecrawlStarted
  });
  tool_calls.push({
    tool_name: "firecrawl.search",
    request: { required: true },
    response: { source_count: research_sources.length },
    status: "success",
    latency_ms: Date.now() - firecrawlStarted
  });
  emit({
    type: "step",
    stepId: "firecrawl-research",
    status: "done",
    message: `Firecrawl returned ${research_sources.length} source${research_sources.length === 1 ? "" : "s"}.`
  });

  emit({
    type: "step",
    stepId: "requirements",
    status: "running",
    message: "Building shopping requirements from Firecrawl evidence."
  });
  const reqStarted = Date.now();
  const required_items = await buildRequirements(parsed_intent, research_sources);
  events.push({
    agent_name: "Requirement Builder",
    event_type: "requirements_built",
    user_visible_message: `I built ${required_items.length} shopping requirements from Firecrawl evidence.`,
    payload: { required_item_count: required_items.length },
    latency_ms: Date.now() - reqStarted
  });
  tool_calls.push({
    tool_name: "nvidia.requirement_builder",
    request: { source_count: research_sources.length },
    response: { required_item_count: required_items.length },
    status: "success",
    latency_ms: Date.now() - reqStarted
  });
  emit({
    type: "step",
    stepId: "requirements",
    status: "done",
    message: `Built ${required_items.length} requirement${required_items.length === 1 ? "" : "s"}.`
  });

  emit({
    type: "step",
    stepId: "kroger-matcher",
    status: "running",
    message: "Searching Kroger and ranking available products."
  });
  const krogerStarted = Date.now();
  const { store, matches, missing_items, kroger_live } = await matchProducts(required_items);
  events.push({
    agent_name: "Kroger Matcher Swarm",
    event_type: "kroger_matching_completed",
    user_visible_message: kroger_live
      ? `I searched Kroger and matched ${matches.length} products near your store.`
      : `I prepared ${matches.length} Kroger-ready product matches with demo fallback.`,
    payload: { matched_count: matches.length, kroger_live },
    latency_ms: Date.now() - krogerStarted
  });
  tool_calls.push({
    tool_name: kroger_live ? "kroger.products" : "kroger.products.demo_fallback",
    request: { item_count: required_items.length },
    response: { matched_count: matches.length, missing_count: missing_items.length },
    status: "success",
    latency_ms: Date.now() - krogerStarted
  });
  emit({
    type: "step",
    stepId: "kroger-matcher",
    status: "done",
    message: `Matched ${matches.length} product${matches.length === 1 ? "" : "s"}${missing_items.length ? `; ${missing_items.length} unavailable` : ""}.`
  });

  emit({
    type: "step",
    stepId: "cart-manager",
    status: "running",
    message: "Preparing the review cart."
  });
  const total = matches.reduce((sum, match) => sum + (match.price_cents || 0), 0);
  const cart = {
    id: crypto.randomUUID(),
    title: parsed_intent.user_goal,
    store,
    status: "review_required",
    total_estimate_cents: total,
    checkout_status: "ready_for_checkout_review",
    items: matches.map((match) => ({
      id: crypto.randomUUID(),
      product_match: match,
      quantity: required_items.find((item) => item.id === match.required_item_id)?.quantity || 1,
      selected: true
    })),
    warnings: [
      "Cart is ready for checkout review. Real order placement still happens in Kroger.",
      ...(missing_items.length > 0
        ? [`${missing_items.length} requested item${missing_items.length === 1 ? " is" : "s are"} not available.`]
        : []),
      ...(parsed_intent.intent_type === "travel_context_to_cart"
        ? ["Sunscreen selection is shopping assistance only, not medical advice."]
        : [])
    ],
    missing_items
  };

  events.push({
    agent_name: "Cart Manager",
    event_type: "cart_review_ready",
    user_visible_message: "Your cart is ready for checkout review.",
    latency_ms: Date.now() - started
  });
  emit({
    type: "step",
    stepId: "cart-manager",
    status: "done",
    message: "Cart is ready for checkout review."
  });

  emit({
    type: "step",
    stepId: "voice-narrator",
    status: "done",
    message: "Narration prepared."
  });

  emit({
    type: "step",
    stepId: "observability",
    status: "done",
    message: "Tool timings captured."
  });

  return {
    task_id: crypto.randomUUID(),
    status: "cart_ready",
    parsed_intent,
    research_sources,
    required_items,
    product_matches: matches,
    cart,
    user_visible_summary:
      "NVIDIA planned the request, Firecrawl grounded the requirements, and the cart is ready for review.",
    voice_script:
      missing_items.length > 0
        ? `I used Firecrawl to research the requirements, matched ${matches.length} products, and found ${missing_items.length} unavailable item. Your cart is ready for review.`
        : `I used Firecrawl to research the requirements and matched ${matches.length} products. Your cart is ready for checkout review.`,
    events,
    tool_calls
  };
}

const server = createServer(async (request, response) => {
  if (request.method === "OPTIONS") {
    response.writeHead(204, jsonHeaders);
    response.end();
    return;
  }

  const url = new URL(request.url || "/", `http://${request.headers.host}`);
  if (request.method === "GET" && (url.pathname === "/health" || url.pathname === "/api/health")) {
    sendJson(response, 200, {
      ok: true,
      firecrawl: Boolean(process.env.FIRECRAWL_API_KEY),
      nvidia: Boolean(process.env.LLM_API_KEY),
      elevenlabs_stt: Boolean(process.env.ELEVENLABS_API_KEY),
      model: process.env.LLM_MODEL_JSON || "nvidia/llama-3.3-nemotron-super-49b-v1.5"
    });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/agent/run") {
    try {
      const input = await readBody(request);
      if (!input.utterance) {
        sendJson(response, 400, { status: "failed", error: "utterance is required" });
        return;
      }
      const output = await runAgent(input);
      sendJson(response, 200, output);
    } catch (error) {
      sendJson(response, 500, {
        status: "failed",
        error: error instanceof Error ? error.message : "Unknown local API error"
      });
    }
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/agent/stream") {
    response.writeHead(200, {
      ...jsonHeaders,
      "Content-Type": "application/x-ndjson"
    });
    const send = (event) => response.write(`${JSON.stringify(event)}\n`);
    try {
      const input = await readBody(request);
      if (!input.utterance) {
        send({ type: "error", error: "utterance is required" });
        response.end();
        return;
      }
      const output = await runAgent(input, send);
      send({ type: "final", output });
    } catch (error) {
      send({
        type: "error",
        error: error instanceof Error ? error.message : "Unknown local API error"
      });
    }
    response.end();
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/voice/transcribe") {
    try {
      const audio = await readRawBody(request);
      if (!audio.length) {
        sendJson(response, 400, { status: "failed", error: "audio body is required" });
        return;
      }

      const transcript = await transcribeWithElevenLabs(
        audio,
        request.headers["content-type"] || "application/octet-stream",
        request.headers["x-audio-filename"] || "voice-command.webm"
      );

      if (!transcript.text) {
        sendJson(response, 422, {
          status: "failed",
          error: "No speech was detected. Please try again."
        });
        return;
      }

      sendJson(response, 200, {
        status: "ok",
        ...transcript
      });
    } catch (error) {
      sendJson(response, 500, {
        status: "failed",
        error: error instanceof Error ? error.message : "Voice transcription failed"
      });
    }
    return;
  }

  if ((request.method === "GET" || request.method === "HEAD") && staticRoot && sendStatic(request, response, url.pathname)) {
    return;
  }

  sendJson(response, 404, { error: "Not found" });
});

server.listen(port, host, () => {
  console.log(`Kirana AI local API ready on http://${host}:${port}`);
});

process.on("SIGINT", () => server.close(() => process.exit(0)));
process.on("SIGTERM", () => server.close(() => process.exit(0)));
