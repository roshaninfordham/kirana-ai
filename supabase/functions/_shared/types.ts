export type AgentRunInput = {
  user_id: string;
  utterance: string;
  locale?: string;
  mode?: "demo" | "real";
  approved_for_cart_write?: boolean;
  kroger_customer_access_token?: string;
  zip_code?: string;
};

export type ParsedIntent = {
  intent_type: "recipe_to_cart" | "product_to_cart" | "travel_context_to_cart" | "cart_edit";
  user_goal: string;
  locale: string;
  servings?: number;
  budget_cents?: number;
  destination?: string;
  date_context?: string;
  dietary_constraints: string[];
  allergies: string[];
  product_preferences: string[];
  explicit_items: Array<{
    name: string;
    quantity?: number;
    unit?: string;
  }>;
  requires_firecrawl: boolean;
  requires_kroger: boolean;
  confidence: number;
};

export type ResearchSource = {
  id: string;
  provider: "firecrawl";
  url: string;
  title: string;
  host: string;
  source_type: "recipe" | "guidance" | "product_context";
  insight: string;
  confidence: number;
};

export type RequiredItem = {
  id: string;
  normalized_name: string;
  display_name: string;
  category:
    | "produce"
    | "meat"
    | "dairy"
    | "pantry"
    | "spice"
    | "bakery"
    | "personal_care"
    | "household"
    | "other";
  quantity: number;
  unit: string;
  optional: boolean;
  constraints: string[];
  source_urls: string[];
  confidence: number;
};

export type ProductMatch = {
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
  raw_product?: unknown;
};

export type CartState = {
  id: string;
  title: string;
  store: string;
  status: "review_required" | "synced_to_kroger" | "demo_ready";
  total_estimate_cents: number;
  checkout_status: "review_required" | "ready_for_checkout_review";
  items: Array<{
    id: string;
    product_match: ProductMatch;
    quantity: number;
    selected: boolean;
  }>;
  warnings: string[];
};

export type AgentEvent = {
  agent_name: string;
  event_type: string;
  user_visible_message: string;
  payload?: Record<string, unknown>;
  latency_ms?: number;
};

export type ToolCall = {
  tool_name: string;
  request: Record<string, unknown>;
  response?: unknown;
  status: "success" | "failed";
  error_message?: string;
  latency_ms: number;
};

export type AgentRunOutput = {
  task_id: string;
  status: "cart_ready" | "needs_clarification" | "failed";
  parsed_intent: ParsedIntent;
  research_sources: ResearchSource[];
  required_items: RequiredItem[];
  product_matches: ProductMatch[];
  cart: CartState;
  user_visible_summary: string;
  voice_script: string;
  events: AgentEvent[];
  tool_calls: ToolCall[];
};
