export type Screen = "home" | "working" | "cart";

export type IntentType =
  | "recipe_to_cart"
  | "travel_context_to_cart"
  | "product_to_cart"
  | "cart_edit";

export type AgentStatus = "queued" | "running" | "done" | "failed";

export type AgentStep = {
  id: string;
  agentName: string;
  title: string;
  description: string;
  toolName?: string;
  status: AgentStatus;
  userVisibleMessage: string;
  latencyMs: number;
};

export type FirecrawlSource = {
  id: string;
  title: string;
  host: string;
  url: string;
  insight: string;
  confidence: number;
};

export type RequiredItem = {
  id: string;
  displayName: string;
  normalizedName: string;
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
  confidence: number;
};

export type ProductMatch = {
  id: string;
  requiredItemId: string;
  name: string;
  brand: string;
  size: string;
  priceCents: number;
  imageUrl: string;
  confidence: number;
  matchReason: string;
  substitutionLevel: "exact" | "close" | "fallback";
};

export type CartItem = {
  id: string;
  category: RequiredItem["category"];
  product: ProductMatch;
  quantity: number;
  selected: boolean;
  userModified: boolean;
};

export type CartState = {
  id: string;
  title: string;
  store: string;
  checkoutStatus: "review_required" | "approved" | "demo_ready";
  cartItems: CartItem[];
  totalEstimateCents: number;
  warnings: string[];
  missingItems?: Array<{
    id: string;
    displayName: string;
    reason: string;
  }>;
};

export type ParsedIntent = {
  intentType: IntentType;
  userGoal: string;
  locale: string;
  servings?: number;
  budgetCents?: number;
  destination?: string;
  requiresFirecrawl: boolean;
  requiresKroger: boolean;
  confidence: number;
};

export type DemoScenario = {
  id: string;
  inputExamples: string[];
  parsedIntent: ParsedIntent;
  firecrawlSources: FirecrawlSource[];
  requiredItems: RequiredItem[];
  productMatches: ProductMatch[];
  cart: CartState;
};

export type AgentRunResult = {
  scenario: DemoScenario;
  steps: AgentStep[];
  summary: string;
  voiceScript: string;
};
