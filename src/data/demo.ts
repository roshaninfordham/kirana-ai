import type { AgentStep, CartItem, CartState, DemoScenario, ProductMatch } from "../lib/types";

const image = (id: string, query: string) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=240&h=240&q=80&${query}`;

export const baseAgentSteps: AgentStep[] = [
  {
    id: "intent-router",
    agentName: "Intent Router",
    title: "Understanding request",
    description: "Classifies meal, travel, product, or cart-edit intent with strict JSON output.",
    toolName: "LLM_MODEL_ROUTER",
    status: "queued",
    userVisibleMessage: "I’m turning your voice request into a shopping mission.",
    latencyMs: 1100
  },
  {
    id: "firecrawl-research",
    agentName: "Firecrawl Research Agent",
    title: "Researching with Firecrawl",
    description: "Searches and scrapes live web sources, then extracts shopping requirements.",
    toolName: "Firecrawl /v2/search + /v2/scrape",
    status: "queued",
    userVisibleMessage: "I’m checking web sources with Firecrawl.",
    latencyMs: 1400
  },
  {
    id: "requirements",
    agentName: "Requirement Builder",
    title: "Building requirements",
    description: "Normalizes ingredients, quantities, constraints, budget, and substitutions.",
    toolName: "LLM_MODEL_JSON",
    status: "queued",
    userVisibleMessage: "I found the requirements. Now I’m normalizing quantities and constraints.",
    latencyMs: 1200
  },
  {
    id: "kroger-matcher",
    agentName: "Kroger Matcher Swarm",
    title: "Matching Kroger products",
    description: "Runs parallel candidate searches, ranks exact and close matches, and flags fallbacks.",
    toolName: "Kroger Locations + Products APIs",
    status: "queued",
    userVisibleMessage: "I’m matching each item to products near your Kroger.",
    latencyMs: 1500
  },
  {
    id: "cart-manager",
    agentName: "Cart Manager",
    title: "Preparing review cart",
    description: "Creates a local demo cart and keeps Kroger cart write behind user approval.",
    toolName: "Supabase Cart + Kroger Cart OAuth when enabled",
    status: "queued",
    userVisibleMessage: "I’m preparing a review cart. Nothing is sent to Kroger until you approve it.",
    latencyMs: 1150
  },
  {
    id: "voice-narrator",
    agentName: "Voice Narrator",
    title: "Narrating outcome",
    description: "Speaks short progress summaries and exposes captions for accessibility.",
    toolName: "ElevenLabs TTS or browser speech fallback",
    status: "queued",
    userVisibleMessage: "Your cart is ready for checkout review.",
    latencyMs: 900
  },
  {
    id: "observability",
    agentName: "Datadog Skill",
    title: "Recording demo metrics",
    description: "Tracks tool latency, cart readiness, source grounding, and cart patch events.",
    toolName: "Datadog RUM/logs/traces when enabled",
    status: "queued",
    userVisibleMessage: "I logged the agent steps and tool timings for the demo.",
    latencyMs: 800
  }
];

const butterProducts: ProductMatch[] = [
  {
    id: "p-chicken",
    requiredItemId: "chicken",
    name: "Fresh Boneless Chicken Thighs",
    brand: "Kroger",
    size: "2.5 lb pack",
    priceCents: 1049,
    imageUrl: image("photo-1604503468506-a8da13d82791", "chicken"),
    confidence: 0.94,
    matchReason: "Best fit for butter chicken texture and serving size.",
    substitutionLevel: "exact"
  },
  {
    id: "p-yogurt",
    requiredItemId: "yogurt",
    name: "Plain Greek Yogurt",
    brand: "Simple Truth",
    size: "32 oz",
    priceCents: 449,
    imageUrl: image("photo-1488477181946-6428a0291777", "yogurt"),
    confidence: 0.9,
    matchReason: "Plain yogurt works for marinade; no sugar added.",
    substitutionLevel: "exact"
  },
  {
    id: "p-tomato",
    requiredItemId: "tomato",
    name: "Tomato Puree",
    brand: "Kroger",
    size: "15 oz can",
    priceCents: 179,
    imageUrl: image("photo-1561504938-974f3f896bfb", "tomato"),
    confidence: 0.86,
    matchReason: "Close match for tomato base; puree preferred over sauce.",
    substitutionLevel: "close"
  },
  {
    id: "p-cream",
    requiredItemId: "cream",
    name: "Heavy Whipping Cream",
    brand: "Private Selection",
    size: "16 fl oz",
    priceCents: 399,
    imageUrl: image("photo-1584727638096-042c45049ebe", "cream"),
    confidence: 0.92,
    matchReason: "Exact dairy finish for butter chicken.",
    substitutionLevel: "exact"
  },
  {
    id: "p-garam",
    requiredItemId: "garam-masala",
    name: "Garam Masala Spice Blend",
    brand: "Spice Islands",
    size: "2 oz",
    priceCents: 599,
    imageUrl: image("photo-1596040033229-a9821ebd058d", "spices"),
    confidence: 0.88,
    matchReason: "Exact named spice blend.",
    substitutionLevel: "exact"
  },
  {
    id: "p-rice",
    requiredItemId: "rice",
    name: "Basmati Rice",
    brand: "Royal",
    size: "5 lb bag",
    priceCents: 799,
    imageUrl: image("photo-1516684732162-798a0062be99", "rice"),
    confidence: 0.91,
    matchReason: "Common pairing for butter chicken.",
    substitutionLevel: "exact"
  }
];

const butterCartItems: CartItem[] = butterProducts.map((product) => ({
  id: `cart-${product.id}`,
  category:
    product.requiredItemId === "chicken"
      ? "meat"
      : product.requiredItemId === "yogurt" || product.requiredItemId === "cream"
        ? "dairy"
        : product.requiredItemId === "garam-masala"
          ? "spice"
          : "pantry",
  product,
  quantity: 1,
  selected: true,
  userModified: false
}));

const sunscreenProducts: ProductMatch[] = [
  {
    id: "p-sunscreen-gel",
    requiredItemId: "spf-oily",
    name: "Oil-Free Clear Face Sunscreen SPF 50",
    brand: "Neutrogena",
    size: "3 fl oz",
    priceCents: 1399,
    imageUrl: image("photo-1596462502278-27bfdc403348", "sunscreen"),
    confidence: 0.91,
    matchReason: "Oil-free face option, broad-spectrum SPF 50, under budget.",
    substitutionLevel: "exact"
  },
  {
    id: "p-sunscreen-sport",
    requiredItemId: "spf-water",
    name: "Sport Clear Sunscreen SPF 50",
    brand: "Banana Boat",
    size: "6 fl oz",
    priceCents: 999,
    imageUrl: image("photo-1620916566398-39f1143ab7be", "sunscreen"),
    confidence: 0.87,
    matchReason: "Water-resistant travel backup under the $50 total budget.",
    substitutionLevel: "close"
  }
];

const cartTotal = (items: CartItem[]) =>
  items.reduce((total, item) => total + item.quantity * item.product.priceCents, 0);

export const demoScenarios: DemoScenario[] = [
  {
    id: "butter-chicken",
    inputExamples: [
      "I want to make butter chicken tonight for four people.",
      "Make butter chicken tonight.",
      "Dinner for 2 more people"
    ],
    parsedIntent: {
      intentType: "recipe_to_cart",
      userGoal: "Butter chicken dinner for 4 tonight",
      locale: "en-US",
      servings: 4,
      requiresFirecrawl: true,
      requiresKroger: true,
      confidence: 0.94
    },
    firecrawlSources: [
      {
        id: "fc-1",
        title: "Butter Chicken Recipe Ingredients",
        host: "recipetineats.com",
        url: "https://www.recipetineats.com/butter-chicken/",
        insight: "Core ingredients align on chicken, yogurt, tomato, cream, butter, garlic, ginger, and garam masala.",
        confidence: 0.92
      },
      {
        id: "fc-2",
        title: "Indian Butter Chicken",
        host: "foodnetwork.com",
        url: "https://www.foodnetwork.com/",
        insight: "Recipe variants commonly include basmati rice or naan as a serving pair.",
        confidence: 0.84
      },
      {
        id: "fc-3",
        title: "Butter Chicken Ingredient Pattern",
        host: "allrecipes.com",
        url: "https://www.allrecipes.com/",
        insight: "Multiple sources agree that plain yogurt supports the marinade and cream finishes the sauce.",
        confidence: 0.86
      }
    ],
    requiredItems: [
      {
        id: "chicken",
        displayName: "Chicken thighs",
        normalizedName: "chicken",
        category: "meat",
        quantity: 2.5,
        unit: "lb",
        optional: false,
        constraints: ["fresh", "boneless preferred"],
        confidence: 0.94
      },
      {
        id: "yogurt",
        displayName: "Plain yogurt",
        normalizedName: "plain yogurt",
        category: "dairy",
        quantity: 1,
        unit: "tub",
        optional: false,
        constraints: ["unsweetened"],
        confidence: 0.9
      },
      {
        id: "tomato",
        displayName: "Tomato puree",
        normalizedName: "tomato puree",
        category: "pantry",
        quantity: 1,
        unit: "can",
        optional: false,
        constraints: ["puree preferred", "sauce fallback"],
        confidence: 0.86
      },
      {
        id: "cream",
        displayName: "Heavy cream",
        normalizedName: "heavy cream",
        category: "dairy",
        quantity: 1,
        unit: "carton",
        optional: false,
        constraints: ["heavy whipping cream"],
        confidence: 0.92
      },
      {
        id: "garam-masala",
        displayName: "Garam masala",
        normalizedName: "garam masala",
        category: "spice",
        quantity: 1,
        unit: "jar",
        optional: false,
        constraints: ["exact spice blend"],
        confidence: 0.88
      },
      {
        id: "rice",
        displayName: "Basmati rice",
        normalizedName: "basmati rice",
        category: "pantry",
        quantity: 1,
        unit: "bag",
        optional: false,
        constraints: ["serving pair"],
        confidence: 0.91
      }
    ],
    productMatches: butterProducts,
    cart: {
      id: "cart-butter",
      title: "Butter Chicken Cart",
      store: "Kroger Midtown, Demo Store",
      checkoutStatus: "review_required",
      cartItems: butterCartItems,
      totalEstimateCents: cartTotal(butterCartItems),
      warnings: ["Tomato puree may be substituted with tomato sauce if store stock changes."]
    }
  },
  {
    id: "sunscreen",
    inputExamples: [
      "I need two sunscreens for oily skin under $50. I am going to Miami next week.",
      "Sunscreen for Miami under $50"
    ],
    parsedIntent: {
      intentType: "travel_context_to_cart",
      userGoal: "Two sunscreens for oily skin under $50 for Miami next week",
      locale: "en-US",
      budgetCents: 5000,
      destination: "Miami, Florida",
      requiresFirecrawl: true,
      requiresKroger: true,
      confidence: 0.93
    },
    firecrawlSources: [
      {
        id: "fc-spf-1",
        title: "How to Decode Sunscreen Labels",
        host: "aad.org",
        url: "https://www.aad.org/public/everyday-care/sun-protection/shade-clothing-sunscreen/understand-sunscreen-labels",
        insight: "Use broad-spectrum SPF 30 or higher; present as shopping criteria, not medical advice.",
        confidence: 0.94
      },
      {
        id: "fc-spf-2",
        title: "UV Index Scale",
        host: "epa.gov",
        url: "https://www.epa.gov/sunsafety/uv-index-scale-0",
        insight: "Miami travel context suggests prioritizing sun protection and reapplication planning.",
        confidence: 0.88
      },
      {
        id: "fc-spf-3",
        title: "Sunscreen Consumer Guidance",
        host: "fda.gov",
        url: "https://www.fda.gov/drugs/understanding-over-counter-medicines/sunscreen-how-help-protect-your-skin-sun",
        insight: "Broad-spectrum and SPF labeling are useful product constraints for the cart.",
        confidence: 0.9
      }
    ],
    requiredItems: [
      {
        id: "spf-oily",
        displayName: "Oil-free face sunscreen",
        normalizedName: "oil-free sunscreen",
        category: "personal_care",
        quantity: 1,
        unit: "tube",
        optional: false,
        constraints: ["broad-spectrum", "SPF 30+", "oil-free", "non-comedogenic preferred"],
        confidence: 0.91
      },
      {
        id: "spf-water",
        displayName: "Water-resistant sunscreen",
        normalizedName: "water-resistant sunscreen",
        category: "personal_care",
        quantity: 1,
        unit: "bottle",
        optional: false,
        constraints: ["broad-spectrum", "SPF 30+", "water-resistant preferred", "under $50 total"],
        confidence: 0.87
      }
    ],
    productMatches: sunscreenProducts,
    cart: {
      id: "cart-sunscreen",
      title: "Miami Sunscreen Cart",
      store: "Kroger Midtown, Demo Store",
      checkoutStatus: "review_required",
      cartItems: sunscreenProducts.map((product) => ({
        id: `cart-${product.id}`,
        category: "personal_care",
        product,
        quantity: 1,
        selected: true,
        userModified: false
      })),
      totalEstimateCents: cartTotal(
        sunscreenProducts.map((product) => ({
          id: `cart-${product.id}`,
          category: "personal_care",
          product,
          quantity: 1,
          selected: true,
          userModified: false
        }))
      ),
      warnings: ["Selection is shopping assistance only; no medical claim is made."]
    }
  }
];

export const getScenarioForUtterance = (utterance: string) => {
  const normalized = utterance.toLowerCase();
  if (normalized.includes("sunscreen") || normalized.includes("miami") || normalized.includes("spf")) {
    return demoScenarios.find((scenario) => scenario.id === "sunscreen")!;
  }

  return demoScenarios.find((scenario) => scenario.id === "butter-chicken")!;
};

export const cloneCart = (cart: CartState): CartState => ({
  ...cart,
  cartItems: cart.cartItems.map((item) => ({ ...item, product: { ...item.product } })),
  warnings: [...cart.warnings]
});
