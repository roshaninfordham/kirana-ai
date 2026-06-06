// Supabase Edge Function for the production Lovable build.
// The local Vite demo still uses deterministic fixtures in src/data/demo.ts.

import {
  buildResearchQuery,
  fallbackRequirementsFromIntent,
  firecrawlSearch,
  summarizeFirecrawlSources
} from "../_shared/firecrawl.ts";
import { json, required, timed } from "../_shared/http.ts";
import {
  buildCartState,
  krogerAddToCart,
  krogerFindLocations,
  krogerGetClientCredentialsToken,
  krogerSearchProducts,
  rankProductMatches
} from "../_shared/kroger.ts";
import { buildVoiceScript } from "../_shared/voice.ts";
import type {
  AgentEvent,
  AgentRunInput,
  AgentRunOutput,
  ParsedIntent,
  ProductMatch,
  ToolCall
} from "../_shared/types.ts";

type EdgeEnv = {
  FIRECRAWL_API_KEY?: string;
  FIRECRAWL_BASE_URL?: string;
  FIRECRAWL_TIMEOUT_MS?: string;
  KROGER_CLIENT_ID?: string;
  KROGER_CLIENT_SECRET?: string;
  KROGER_BASE_URL?: string;
  KROGER_DEFAULT_ZIP?: string;
  KROGER_CUSTOMER_ACCESS_TOKEN?: string;
  LLM_BASE_URL?: string;
  LLM_API_KEY?: string;
  LLM_MODEL_ROUTER?: string;
  LLM_MODEL_JSON?: string;
  KROGER_DEMO_MODE?: string;
};

declare const Deno: {
  env: {
    toObject(): Record<string, string>;
  };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

async function parseInput(request: Request): Promise<AgentRunInput> {
  const body = await request.json();
  return {
    user_id: required(body.user_id, "user_id is required"),
    utterance: required(body.utterance, "utterance is required"),
    locale: typeof body.locale === "string" ? body.locale : "en-US",
    mode: body.mode === "real" ? "real" : "demo",
    approved_for_cart_write: body.approved_for_cart_write === true,
    kroger_customer_access_token:
      typeof body.kroger_customer_access_token === "string"
        ? body.kroger_customer_access_token
        : undefined,
    zip_code: typeof body.zip_code === "string" ? body.zip_code : undefined
  };
}

async function callOpenAICompatibleJson<T>(env: EdgeEnv, messages: unknown[], fallback: T) {
  const baseUrl = required(env.LLM_BASE_URL, "LLM_BASE_URL is not configured");
  const apiKey = required(env.LLM_API_KEY, "LLM_API_KEY is not configured");
  const model = required(env.LLM_MODEL_JSON ?? env.LLM_MODEL_ROUTER, "LLM_MODEL_JSON is not configured");

  const response = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.2,
      response_format: { type: "json_object" }
    })
  });

  if (!response.ok) {
    throw new Error(`LLM call failed with ${response.status}`);
  }

  const payload = await response.json();
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== "string") {
    return fallback;
  }

  try {
    return JSON.parse(content) as T;
  } catch {
    return fallback;
  }
}

function fallbackIntent(input: AgentRunInput): ParsedIntent {
  const text = input.utterance.toLowerCase();
  const isSunscreen = text.includes("sunscreen") || text.includes("miami") || text.includes("spf");
  const isRecipe = text.includes("cook") || text.includes("make") || text.includes("recipe") || text.includes("chicken");
  return {
    intent_type: isSunscreen ? "travel_context_to_cart" : isRecipe ? "recipe_to_cart" : "product_to_cart",
    user_goal: input.utterance,
    locale: input.locale ?? "en-US",
    servings: text.includes("four") || text.includes("4") ? 4 : undefined,
    budget_cents: text.includes("$50") || text.includes("50") ? 5000 : undefined,
    destination: text.includes("miami") ? "Miami, Florida" : undefined,
    date_context: text.includes("next week") ? "next week" : undefined,
    dietary_constraints: [],
    allergies: [],
    product_preferences: isSunscreen ? ["oil-free", "broad-spectrum", "SPF 30+"] : [],
    explicit_items: [],
    requires_firecrawl: true,
    requires_kroger: true,
    confidence: 0.82
  };
}

async function parseIntent(env: EdgeEnv, input: AgentRunInput, events: AgentEvent[], toolCalls: ToolCall[]) {
  const fallback = fallbackIntent(input);
  const { result, latency_ms } = await timed(() =>
    callOpenAICompatibleJson<ParsedIntent>(
      env,
      [
        {
          role: "system",
          content:
            "Parse the Kirana AI shopping utterance into strict JSON with intent_type, user_goal, locale, servings, budget_cents, destination, date_context, dietary_constraints, allergies, product_preferences, explicit_items, requires_firecrawl, requires_kroger, confidence."
        },
        { role: "user", content: input.utterance }
      ],
      fallback
    )
  );
  events.push({
    agent_name: "Intent Router",
    event_type: "intent_parsed",
    user_visible_message: "I understood the request and turned it into a shopping mission.",
    latency_ms
  });
  toolCalls.push({
    tool_name: "llm.intent_parse",
    request: { utterance_length: input.utterance.length },
    response: { intent_type: result.intent_type, confidence: result.confidence },
    status: "success",
    latency_ms
  });
  return result;
}

async function researchWithFirecrawl(
  env: EdgeEnv,
  intent: ParsedIntent,
  events: AgentEvent[],
  toolCalls: ToolCall[]
) {
  const query = buildResearchQuery(intent);
  const { result, latency_ms } = await timed(() =>
    firecrawlSearch(
      {
        apiKey: env.FIRECRAWL_API_KEY,
        baseUrl: env.FIRECRAWL_BASE_URL,
        timeoutMs: Number(env.FIRECRAWL_TIMEOUT_MS ?? 60000)
      },
      query,
      {
        limit: 5,
        includeDomains:
          intent.intent_type === "travel_context_to_cart"
            ? ["aad.org", "epa.gov", "fda.gov"]
            : undefined
      }
    )
  );

  const sources = summarizeFirecrawlSources(result, intent);
  events.push({
    agent_name: "Firecrawl Research Agent",
    event_type: "firecrawl_research_completed",
    user_visible_message: `I checked ${sources.length} web sources with Firecrawl.`,
    payload: { source_count: sources.length },
    latency_ms
  });
  toolCalls.push({
    tool_name: "firecrawl.search",
    request: { query },
    response: { source_count: sources.length },
    status: "success",
    latency_ms
  });
  return sources;
}

async function matchProductsWithKroger(
  env: EdgeEnv,
  input: AgentRunInput,
  requiredItems: ReturnType<typeof fallbackRequirementsFromIntent>,
  events: AgentEvent[],
  toolCalls: ToolCall[]
) {
  const config = {
    clientId: env.KROGER_CLIENT_ID,
    clientSecret: env.KROGER_CLIENT_SECRET,
    baseUrl: env.KROGER_BASE_URL
  };

  const tokenCall = await timed(() => krogerGetClientCredentialsToken(config, ["product.compact"]));
  toolCalls.push({
    tool_name: "kroger.oauth.client_credentials",
    request: { scopes: ["product.compact"] },
    response: { token_type: tokenCall.result.token_type, scope: tokenCall.result.scope },
    status: "success",
    latency_ms: tokenCall.latency_ms
  });

  const zipCode = input.zip_code ?? env.KROGER_DEFAULT_ZIP ?? "10001";
  const locationsCall = await timed(() =>
    krogerFindLocations(config, tokenCall.result.access_token, zipCode, 10, 5)
  );
  const selectedStore = locationsCall.result.data?.[0];
  toolCalls.push({
    tool_name: "kroger.locations",
    request: { zip_code: zipCode, limit: 5 },
    response: { selected_store: selectedStore?.name, location_id: selectedStore?.locationId },
    status: "success",
    latency_ms: locationsCall.latency_ms
  });

  const productMatches: ProductMatch[] = [];
  const productSearches = await Promise.all(
    requiredItems.map(async (item) => {
      const { result, latency_ms } = await timed(() =>
        krogerSearchProducts(
          config,
          tokenCall.result.access_token,
          item.normalized_name,
          selectedStore?.locationId,
          8
        )
      );
      const matches = rankProductMatches(item, result.data ?? []);
      toolCalls.push({
        tool_name: "kroger.products",
        request: { term: item.normalized_name, location_id: selectedStore?.locationId },
        response: { result_count: result.data?.length ?? 0, selected: matches[0]?.name },
        status: "success",
        latency_ms
      });
      return matches[0];
    })
  );

  for (const match of productSearches) {
    if (match?.upc) {
      productMatches.push(match);
    }
  }

  events.push({
    agent_name: "Kroger Matcher Swarm",
    event_type: "kroger_matching_completed",
    user_visible_message: `I matched ${productMatches.length} items to Kroger products near your store.`,
    payload: { matched_count: productMatches.length },
    latency_ms: toolCalls
      .filter((call) => call.tool_name === "kroger.products")
      .reduce((sum, call) => sum + call.latency_ms, 0)
  });

  return { productMatches, selectedStore };
}

Deno.serve(async (request) => {
  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  try {
    const input = await parseInput(request);
    const env = Deno.env.toObject() as EdgeEnv;
    const demoMode = input.mode === "demo" || env.KROGER_DEMO_MODE === "true";
    const events: AgentEvent[] = [];
    const toolCalls: ToolCall[] = [];

    if (demoMode) {
      return json({
        task_id: crypto.randomUUID(),
        status: "cart_ready",
        parsed_intent: {
          intent_type: input.utterance.toLowerCase().includes("sunscreen")
            ? "travel_context_to_cart"
            : "recipe_to_cart",
          user_goal: input.utterance,
          locale: input.locale,
          requires_firecrawl: true,
          requires_kroger: true,
          confidence: 0.9
        },
        required_items: [],
        product_matches: [],
        cart: {
          status: "review_required",
          checkout_status: "demo_ready"
        },
        user_visible_summary: "Demo cart is ready for checkout review.",
        voice_script: "Your cart is ready for review.",
        events: [
          {
            agent_name: "Orchestrator",
            event_type: "demo_result",
            user_visible_message: "Demo mode returned a safe review cart."
          }
        ]
      });
    }

    const parsedIntent = await parseIntent(env, input, events, toolCalls);
    const researchSources = parsedIntent.requires_firecrawl
      ? await researchWithFirecrawl(env, parsedIntent, events, toolCalls)
      : [];
    const requiredItems = fallbackRequirementsFromIntent(parsedIntent, researchSources);

    events.push({
      agent_name: "Requirement Builder",
      event_type: "requirements_built",
      user_visible_message: `I built ${requiredItems.length} shopping requirements from the research.`,
      payload: { required_item_count: requiredItems.length }
    });

    const { productMatches, selectedStore } = await matchProductsWithKroger(
      env,
      input,
      requiredItems,
      events,
      toolCalls
    );

    let syncedToKroger = false;
    const customerAccessToken =
      input.kroger_customer_access_token ?? env.KROGER_CUSTOMER_ACCESS_TOKEN;

    if (input.approved_for_cart_write && customerAccessToken) {
      const cartWrite = await timed(() =>
        krogerAddToCart(
          {
            clientId: env.KROGER_CLIENT_ID,
            clientSecret: env.KROGER_CLIENT_SECRET,
            baseUrl: env.KROGER_BASE_URL
          },
          customerAccessToken,
          productMatches.map((match) => ({
            upc: match.upc,
            quantity:
              requiredItems.find((item) => item.id === match.required_item_id)?.quantity ?? 1,
            modality: "PICKUP"
          }))
        )
      );
      syncedToKroger = true;
      toolCalls.push({
        tool_name: "kroger.cart_add",
        request: { item_count: productMatches.length },
        response: cartWrite.result,
        status: "success",
        latency_ms: cartWrite.latency_ms
      });
      events.push({
        agent_name: "Cart Manager",
        event_type: "kroger_cart_synced",
        user_visible_message: "I added the approved items to your Kroger cart.",
        latency_ms: cartWrite.latency_ms
      });
    } else {
      events.push({
        agent_name: "Cart Manager",
        event_type: "cart_review_ready",
        user_visible_message:
          "I prepared the cart for review. I will not add items to Kroger until you approve and authenticate."
      });
    }

    const cart = buildCartState({
      title: parsedIntent.user_goal,
      store: selectedStore,
      matches: productMatches,
      requiredItems,
      syncedToKroger
    });

    const voiceScript = buildVoiceScript(events, cart.title);
    const output: AgentRunOutput = {
      task_id: crypto.randomUUID(),
      status: "cart_ready",
      parsed_intent: parsedIntent,
      research_sources: researchSources,
      required_items: requiredItems,
      product_matches: productMatches,
      cart,
      user_visible_summary: syncedToKroger
        ? "The approved items were added to the authenticated Kroger cart and are ready for checkout review."
        : "The cart is ready for review. Authenticate and approve before adding items to Kroger.",
      voice_script: voiceScript,
      events,
      tool_calls: toolCalls
    };

    return json(output);
  } catch (error) {
    return json(
      {
        status: "failed",
        error: error instanceof Error ? error.message : "Unknown error"
      },
      500
    );
  }
});
