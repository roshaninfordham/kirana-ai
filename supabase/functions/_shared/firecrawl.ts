import { required, safeHost } from "./http.ts";
import type { ParsedIntent, RequiredItem, ResearchSource } from "./types.ts";

type FirecrawlConfig = {
  apiKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
};

type FirecrawlSearchResponse = {
  success?: boolean;
  data?: {
    web?: Array<{
      title?: string;
      description?: string;
      url?: string;
      markdown?: string;
      metadata?: {
        title?: string;
        description?: string;
        sourceURL?: string;
        url?: string;
      };
    }>;
  };
};

const base = (config: FirecrawlConfig) => config.baseUrl ?? "https://api.firecrawl.dev";

export async function firecrawlSearch(
  config: FirecrawlConfig,
  query: string,
  options: {
    limit?: number;
    includeDomains?: string[];
    excludeDomains?: string[];
    country?: string;
    location?: string;
  } = {}
) {
  const apiKey = required(config.apiKey, "FIRECRAWL_API_KEY is not configured");
  const response = await fetch(`${base(config).replace(/\/$/, "")}/v2/search`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      query,
      limit: options.limit ?? 5,
      country: options.country ?? "US",
      location: options.location,
      includeDomains: options.includeDomains,
      excludeDomains: options.excludeDomains,
      timeout: config.timeoutMs ?? 60000,
      scrapeOptions: {
        formats: [{ type: "markdown" }],
        onlyMainContent: true
      }
    })
  });

  if (!response.ok) {
    throw new Error(`Firecrawl search failed with ${response.status}`);
  }

  return (await response.json()) as FirecrawlSearchResponse;
}

export async function firecrawlScrapeToJson(
  config: FirecrawlConfig,
  url: string,
  schema: Record<string, unknown>,
  prompt: string
) {
  const apiKey = required(config.apiKey, "FIRECRAWL_API_KEY is not configured");
  const response = await fetch(`${base(config).replace(/\/$/, "")}/v2/scrape`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      url,
      onlyMainContent: true,
      timeout: config.timeoutMs ?? 60000,
      formats: [
        "markdown",
        {
          type: "json",
          schema,
          prompt
        }
      ]
    })
  });

  if (!response.ok) {
    throw new Error(`Firecrawl scrape failed with ${response.status}`);
  }

  return response.json();
}

export function buildResearchQuery(intent: ParsedIntent) {
  if (intent.intent_type === "recipe_to_cart") {
    return `${intent.user_goal} recipe ingredients shopping list`;
  }
  if (intent.intent_type === "travel_context_to_cart") {
    return `${intent.user_goal} authoritative shopping guidance`;
  }
  return `${intent.user_goal} product buying guide requirements`;
}

export function summarizeFirecrawlSources(
  response: FirecrawlSearchResponse,
  intent: ParsedIntent
): ResearchSource[] {
  const sourceType =
    intent.intent_type === "recipe_to_cart"
      ? "recipe"
      : intent.intent_type === "travel_context_to_cart"
        ? "guidance"
        : "product_context";

  return (response.data?.web ?? []).slice(0, 5).flatMap((item, index) => {
    const url = item.url ?? item.metadata?.sourceURL ?? item.metadata?.url;
    if (!url) return [];
    return [
      {
        id: `firecrawl-${index + 1}`,
        provider: "firecrawl" as const,
        url,
        title: item.title ?? item.metadata?.title ?? "Firecrawl source",
        host: safeHost(url),
        source_type: sourceType,
        insight:
          item.description ??
          item.metadata?.description ??
          "Firecrawl returned this source for requirement extraction.",
        confidence: Math.max(0.65, 0.92 - index * 0.05)
      }
    ];
  });
}

export function fallbackRequirementsFromIntent(
  intent: ParsedIntent,
  sources: ResearchSource[]
): RequiredItem[] {
  const sourceUrls = sources.map((source) => source.url);
  const goal = intent.user_goal.toLowerCase();

  if (goal.includes("sunscreen") || goal.includes("spf") || intent.intent_type === "travel_context_to_cart") {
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
        source_urls: sourceUrls,
        confidence: 0.88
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
        source_urls: sourceUrls,
        confidence: 0.84
      }
    ];
  }

  if (goal.includes("butter chicken") || intent.intent_type === "recipe_to_cart") {
    return [
      ["chicken", "Chicken thighs", "meat", 2.5, "lb", ["fresh", "boneless preferred"], 0.94],
      ["plain yogurt", "Plain yogurt", "dairy", 1, "tub", ["unsweetened"], 0.9],
      ["tomato puree", "Tomato puree", "pantry", 1, "can", ["puree preferred"], 0.86],
      ["heavy cream", "Heavy cream", "dairy", 1, "carton", ["heavy whipping cream"], 0.91],
      ["garam masala", "Garam masala", "spice", 1, "jar", ["exact spice blend"], 0.88],
      ["basmati rice", "Basmati rice", "pantry", 1, "bag", ["serving pair"], 0.89]
    ].map(([normalized, display, category, quantity, unit, constraints, confidence], index) => ({
      id: `req-${index + 1}`,
      normalized_name: normalized as string,
      display_name: display as string,
      category: category as RequiredItem["category"],
      quantity: quantity as number,
      unit: unit as string,
      optional: false,
      constraints: constraints as string[],
      source_urls: sourceUrls,
      confidence: confidence as number
    }));
  }

  return intent.explicit_items.map((item, index) => ({
    id: `req-${index + 1}`,
    normalized_name: item.name.toLowerCase(),
    display_name: item.name,
    category: "other",
    quantity: item.quantity ?? 1,
    unit: item.unit ?? "item",
    optional: false,
    constraints: intent.product_preferences,
    source_urls: sourceUrls,
    confidence: 0.75
  }));
}
