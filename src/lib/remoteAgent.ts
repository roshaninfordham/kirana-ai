import { baseAgentSteps, cloneCart } from "../data/demo";
import type {
  AgentRunResult,
  AgentStep,
  CartState,
  DemoScenario,
  FirecrawlSource,
  ProductMatch,
  RequiredItem
} from "./types";

type EdgeRequiredItem = {
  id: string;
  normalized_name: string;
  display_name: string;
  category: RequiredItem["category"];
  quantity: number;
  unit: string;
  optional: boolean;
  constraints: string[];
  confidence: number;
};

type EdgeProductMatch = {
  required_item_id: string;
  kroger_product_id: string;
  upc: string;
  name: string;
  brand?: string;
  size?: string;
  price_cents?: number;
  image_url?: string;
  fulfillment?: string[];
  confidence: number;
  match_reason: string;
  substitution_level: "exact" | "close" | "fallback";
};

type EdgeAgentRunOutput = {
  status: "cart_ready" | "needs_clarification" | "failed";
  parsed_intent: {
    intent_type: DemoScenario["parsedIntent"]["intentType"];
    user_goal: string;
    locale: string;
    servings?: number;
    budget_cents?: number;
    destination?: string;
    requires_firecrawl: boolean;
    requires_kroger: boolean;
    confidence: number;
  };
  research_sources: Array<{
    id: string;
    title: string;
    host: string;
    url: string;
    insight: string;
    confidence: number;
  }>;
  required_items: EdgeRequiredItem[];
  product_matches: EdgeProductMatch[];
  cart: {
    id: string;
    title: string;
    store: string;
    checkout_status: "review_required" | "ready_for_checkout_review";
    total_estimate_cents: number;
    warnings: string[];
    missing_items?: Array<{
      id: string;
      display_name: string;
      reason: string;
    }>;
    items: Array<{
      id: string;
      quantity: number;
      selected: boolean;
      product_match: EdgeProductMatch;
    }>;
  };
  user_visible_summary: string;
  voice_script: string;
};

type StreamEvent =
  | {
      type: "step";
      stepId: string;
      status: "queued" | "running" | "done" | "failed";
      message: string;
    }
  | {
      type: "final";
      output: EdgeAgentRunOutput;
    }
  | {
      type: "error";
      error: string;
    };

const fallbackImage =
  "https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=240&h=240&q=80";

export function isRealAgentEnabled() {
  return Boolean(import.meta.env.VITE_AGENT_RUN_URL) && import.meta.env.VITE_AGENT_MODE === "real";
}

export function initialRealAgentSteps() {
  return baseAgentSteps.map((step) => ({ ...step, status: "queued" as const }));
}

export function updateStepStatus(
  steps: AgentStep[],
  stepId: string,
  status: "queued" | "running" | "done" | "failed",
  message?: string
) {
  return steps.map((step) =>
    step.id === stepId
      ? {
          ...step,
          status,
          userVisibleMessage: message ?? step.userVisibleMessage
        }
      : step
  );
}

const toCamelRequiredItem = (item: EdgeRequiredItem): RequiredItem => ({
  id: item.id,
  normalizedName: item.normalized_name,
  displayName: item.display_name,
  category: item.category,
  quantity: item.quantity,
  unit: item.unit,
  optional: item.optional,
  constraints: item.constraints,
  confidence: item.confidence
});

const toCamelProductMatch = (match: EdgeProductMatch): ProductMatch => ({
  id: match.kroger_product_id || match.upc,
  requiredItemId: match.required_item_id,
  name: match.name,
  brand: match.brand ?? "Kroger",
  size: match.size ?? "Store size",
  priceCents: match.price_cents ?? 0,
  imageUrl: match.image_url ?? fallbackImage,
  confidence: match.confidence,
  matchReason: match.match_reason,
  substitutionLevel: match.substitution_level
});

function outputToResult(output: EdgeAgentRunOutput, utterance: string): AgentRunResult {
  if (output.status !== "cart_ready") {
    throw new Error("Agent did not return a cart.");
  }

  const firecrawlSources: FirecrawlSource[] = output.research_sources.map((source) => ({
    id: source.id,
    title: source.title,
    host: source.host,
    url: source.url,
    insight: source.insight,
    confidence: source.confidence
  }));
  const requiredItems = output.required_items.map(toCamelRequiredItem);
  const productMatches = output.product_matches.map(toCamelProductMatch);
  const cartItems = output.cart.items.map((item) => ({
    id: item.id,
    category:
      requiredItems.find((required) => required.id === item.product_match.required_item_id)?.category ??
      "other",
    product: toCamelProductMatch(item.product_match),
    quantity: item.quantity,
    selected: item.selected,
    userModified: false
  }));
  const cart: CartState = {
    id: output.cart.id,
    title: output.cart.title,
    store: output.cart.store,
    checkoutStatus: "review_required",
    cartItems,
    totalEstimateCents: output.cart.total_estimate_cents,
    warnings: output.cart.warnings
      .filter(Boolean),
    missingItems: output.cart.missing_items?.map((item) => ({
      id: item.id,
      displayName: item.display_name,
      reason: item.reason
    }))
  };

  const scenario: DemoScenario = {
    id: output.parsed_intent.intent_type,
    inputExamples: [utterance],
    parsedIntent: {
      intentType: output.parsed_intent.intent_type,
      userGoal: output.parsed_intent.user_goal,
      locale: output.parsed_intent.locale,
      servings: output.parsed_intent.servings,
      budgetCents: output.parsed_intent.budget_cents,
      destination: output.parsed_intent.destination,
      requiresFirecrawl: output.parsed_intent.requires_firecrawl,
      requiresKroger: output.parsed_intent.requires_kroger,
      confidence: output.parsed_intent.confidence
    },
    firecrawlSources,
    requiredItems,
    productMatches,
    cart: cloneCart(cart)
  };

  return {
    scenario,
    steps: baseAgentSteps.map((step) => ({ ...step, status: "done" })),
    summary: output.user_visible_summary,
    voiceScript: output.voice_script
  };
}

export async function tryRunRemoteAgent(utterance: string): Promise<AgentRunResult | null> {
  const endpoint = import.meta.env.VITE_AGENT_RUN_URL as string | undefined;
  if (!isRealAgentEnabled() || !endpoint) {
    return null;
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 24000);
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    signal: controller.signal,
    body: JSON.stringify({
      user_id: "demo-user",
      utterance,
      locale: navigator.language || "en-US",
      mode: "real",
      approved_for_cart_write: false
    })
  });
  window.clearTimeout(timer);

  if (!response.ok) {
    throw new Error(`Remote agent failed with ${response.status}`);
  }

  return outputToResult((await response.json()) as EdgeAgentRunOutput, utterance);
}

export async function runRemoteAgentStream(
  utterance: string,
  onStep: (stepId: string, status: "queued" | "running" | "done" | "failed", message: string) => void
): Promise<AgentRunResult> {
  const endpoint = import.meta.env.VITE_AGENT_STREAM_URL || import.meta.env.VITE_AGENT_RUN_URL;
  if (!isRealAgentEnabled() || !endpoint) {
    throw new Error("Real agent mode is not configured.");
  }

  const streamEndpoint = String(endpoint).replace(/\/api\/agent\/run$/, "/api/agent/stream");
  const response = await fetch(streamEndpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      user_id: "demo-user",
      utterance,
      locale: navigator.language || "en-US",
      mode: "real",
      approved_for_cart_write: false
    })
  });

  if (!response.ok || !response.body) {
    throw new Error(`Remote agent stream failed with ${response.status}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalOutput: EdgeAgentRunOutput | null = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      const event = JSON.parse(line) as StreamEvent;
      if (event.type === "step") {
        onStep(event.stepId, event.status, event.message);
      }
      if (event.type === "final") {
        finalOutput = event.output;
      }
      if (event.type === "error") {
        throw new Error(event.error);
      }
    }
  }

  if (!finalOutput) {
    throw new Error("Agent stream ended before final cart.");
  }

  return outputToResult(finalOutput, utterance);
}
