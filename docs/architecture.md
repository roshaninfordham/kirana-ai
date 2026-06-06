# Kirana AI Architecture

Kirana AI is an intent-to-cart commerce assistant. A user speaks or types a goal, an orchestrator routes the request through specialist agents, Firecrawl grounds the requirements with live web research, Kroger APIs provide product candidates, and the app prepares a cart for review.

## Product Framing

**Problem:** Grocery apps are search-first, but users are goal-first. They ask for meals, travel needs, household supplies, cold relief, budgets, dietary rules, and last-minute changes. They should not need to translate those goals into product searches and package comparisons.

**Solution:** Kirana AI turns a spoken goal into a reviewable cart while making every agent action visible. It keeps the user in control by requiring approval before any real cart sync.

**Hackathon wedge:** Firecrawl is visible and central. The UI shows when Firecrawl is researching, which sources were used, what requirements were extracted, and how confident the system is.

## Product Scope

Keep the MVP to three features:

- Voice-first profile home.
- Firecrawl-powered requirement builder.
- Kroger product matching plus cart revision.

Out of scope for the MVP:

- Autonomous order placement.
- Medical diagnosis.
- Full marketplace browsing.
- Hidden chain-of-thought narration.

The product can say "ready for checkout review." It should not say "order placed" unless a real checkout integration exists.

## End-to-End Flow

```mermaid
sequenceDiagram
  actor User
  participant UI as iPhone PWA
  participant STT as Voice Transcription
  participant API as Local/Supabase API
  participant Router as Intent Router
  participant FC as Firecrawl Research
  participant Req as Requirement Builder
  participant KG as Kroger Matcher
  participant Cart as Cart Manager

  User->>UI: Tap mic and speak a goal
  UI->>STT: POST /api/voice/transcribe
  STT-->>UI: Transcript
  UI->>API: POST /api/agent/stream
  API->>Router: Parse intent as strict JSON
  Router-->>UI: Event: Understanding request
  API->>FC: Search web and scrape useful sources
  FC-->>UI: Event: Researching with Firecrawl
  FC-->>Req: Source-backed requirement data
  Req-->>UI: Event: Building requirements
  API->>KG: Search and rank Kroger products
  KG-->>UI: Event: Matching products
  KG-->>Cart: Selected matches and unavailable items
  Cart-->>UI: Event: Cart ready
  UI-->>User: Review cart, approve, or revise
```

## System Design

```mermaid
flowchart TD
  A["iPhone Safari / iOS-style PWA"] --> B{"Access path"}
  B -->|Local dev| C["Vite dev server"]
  B -->|Phone demo| D["Public HTTPS tunnel"]
  D --> E["Node static + API server"]
  C --> F["React app"]
  E --> F
  E --> G["/api/agent/run"]
  E --> H["/api/agent/stream"]
  E --> I["/api/voice/transcribe"]
  G --> J["Agent Orchestrator"]
  H --> J
  I --> K["ElevenLabs Scribe STT"]
  J --> L["Intent Router"]
  J --> M["Firecrawl Research Agent"]
  J --> N["Requirement Builder"]
  J --> O["Kroger Matcher Swarm"]
  J --> P["Cart Manager"]
  J --> Q["Voice Narrator"]
  J --> R["Observability Skill"]
  M --> S["Firecrawl /v2/search"]
  M --> T["Firecrawl /v2/scrape JSON"]
  O --> U["Kroger Locations API"]
  O --> V["Kroger Products API"]
  P --> W["Kroger Cart API after OAuth + approval"]
  P --> X["Local demo cart fallback"]
```

## Agent Swarm

The user experiences one assistant. Internally, focused agents make the workflow accurate and observable.

| Agent | Scope | Tools | Visible UI result |
| --- | --- | --- | --- |
| Orchestrator | Owns task state from utterance to cart | LLM, DB, tool clients | Mission summary and final result |
| Intent Router | Detects recipe, product, health-shopping, travel, or cart edit intent | NVIDIA/OpenAI-compatible LLM plus deterministic rules | "Understanding request" |
| Firecrawl Research Agent | Finds sources and extracts requirements | Firecrawl Search/Scrape | Source cards and extracted insights |
| Requirement Builder | Normalizes items, quantities, budgets, and constraints | LLM JSON plus rules | Requirement cards |
| Kroger Matcher Swarm | Searches products in parallel and ranks candidates | Kroger Products/Locations | Product cards, substitutions, unavailable items |
| Cart Manager | Creates and patches the review cart | Local state, Supabase, Kroger Cart API | Cart review screen |
| Voice Narrator | Turns events into short captions/speech | ElevenLabs TTS or browser fallback | Audio and captions |
| Safety Validator | Checks budget, allergies, cart approval, and medical-claim boundaries | Rules plus LLM | Warnings and approval gates |
| Observability Skill | Records step timing and failures | Datadog or local logs | Metrics and logs |

## Intent Routing

The system must not reuse stale demo data for new commands. Every user command starts from intent parsing and requirement generation unless it is explicitly a cart patch.

```mermaid
flowchart TD
  A[New utterance] --> B{Mentions current cart?}
  B -->|Yes| C[Cart edit parser]
  B -->|No| D[Fresh intent parse]
  D --> E{Intent type}
  E -->|Recipe| F[Recipe-to-cart]
  E -->|Product need| G[Product-to-cart]
  E -->|Travel/context| H[Context-to-cart]
  E -->|Cold/medicine shopping| I[Health-shopping-to-cart]
  E -->|Unknown| J[Ask concise clarification]
  F --> K[Firecrawl research]
  G --> K
  H --> K
  I --> K
  C --> L[Patch existing cart]
  K --> M[Build requirements]
  M --> N[Kroger product matching]
  N --> O[New review cart]
  L --> O
```

## Real-Time UX

"Real-time" means the user never sees a dead screen. Agent events should appear every 1-2 seconds during demo mode, even if external tools take longer.

```mermaid
flowchart LR
  A["0s: record command"] --> B["1s: transcribe"]
  B --> C["2s: intent router"]
  C --> D["3s: Firecrawl research"]
  D --> E["5s: requirement builder"]
  E --> F["6s: Kroger matcher swarm"]
  F --> G["8s: cart manager"]
  G --> H["9s: narration"]
```

Implementation rules:

- Use streamed agent events through `/api/agent/stream` when available.
- Show loading rows immediately after command submission.
- Never wait for all tools before showing progress.
- Speak short progress summaries, not hidden reasoning.
- Reset old cart data when a new non-edit command is detected.

## Data Flow

```mermaid
flowchart LR
  U[Utterance] --> T[Transcript]
  T --> PI[ParsedIntent]
  PI --> RB[ResearchBundle]
  RB --> RI[RequiredItem array]
  RI --> PM[ProductMatch array]
  PM --> CS[CartState]
  CS --> CP[CartPatch]
  CP --> CS
  RB -.-> RS[(research_sources)]
  PI -.-> ST[(shopping_tasks)]
  RI -.-> RT[(required_items)]
  PM -.-> PC[(product_candidates)]
  CS -.-> CT[(carts + cart_items)]
  PI -.-> AE[(agent_events)]
  RB -.-> TC[(tool_calls)]
```

## Core Types

```ts
type IntentType =
  | "recipe_to_cart"
  | "product_to_cart"
  | "travel_context_to_cart"
  | "health_shopping_to_cart"
  | "cart_edit"
  | "general_question";

type ParsedIntent = {
  intent_type: IntentType;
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

type RequiredItem = {
  id: string;
  task_id: string;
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
    | "health"
    | "household"
    | "other";
  quantity: number;
  unit: string;
  optional: boolean;
  constraints: string[];
  source_urls: string[];
  confidence: number;
};

type ProductMatch = {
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
```

## Firecrawl Strategy

Use Firecrawl for requirements, not just for a hidden backend call. The UI must display Firecrawl as part of the workflow.

```mermaid
flowchart TD
  A[Parsed intent] --> B{Research need}
  B -->|Dish| C[Search recipe ingredients]
  B -->|Travel or product guidance| D[Search authoritative guidance]
  B -->|Cold relief shopping| E[Search reputable guidance for OTC shopping categories]
  C --> F[Scrape or read result pages]
  D --> F
  E --> F
  F --> G[Extract structured JSON]
  G --> H[Merge common requirements]
  H --> I[Attach source URLs and confidence]
  I --> J[Show Firecrawl source cards]
```

Guardrails:

- Do not fabricate sources.
- If sources are weak, mark confidence low.
- For health-shopping requests, provide shopping assistance only. Do not diagnose or prescribe.
- Prefer source-backed categories such as tissues, saline spray, cough drops, fever reducer, or cough/cold medicine when appropriate.

## Kroger Strategy

```mermaid
flowchart TD
  A[RequiredItem] --> B[Find selected or nearby Kroger location]
  B --> C[Search Products API]
  C --> D[Normalize candidates]
  D --> E[Rank by semantic match, availability, price, size, preferences]
  E --> F{Candidate found?}
  F -->|Yes| G[Add to review cart]
  F -->|No| H[Show unavailable item]
  G --> I{User approves?}
  I -->|No| J[Allow voice/text revision]
  I -->|Yes + customer OAuth| K[Send to Kroger cart]
  I -->|Yes + no OAuth| L[Demo ready-for-checkout state]
```

Ranking formula:

```ts
score =
  0.35 * semanticMatch +
  0.20 * availability +
  0.15 * priceFit +
  0.10 * sizeFit +
  0.10 * userPreferenceFit +
  0.05 * brandReliability +
  0.05 * metadataCompleteness;
```

## Cart Lifecycle

```mermaid
stateDiagram-v2
  [*] --> Empty
  Empty --> Building: new intent
  Building --> ReviewReady: products matched
  Building --> PartialReady: some products unavailable
  ReviewReady --> Editing: user asks change
  PartialReady --> Editing: user asks substitute
  Editing --> ReviewReady: cart patched
  ReviewReady --> Approved: user approves
  Approved --> KrogerSynced: OAuth available
  Approved --> CheckoutReview: demo/no OAuth
  KrogerSynced --> CheckoutReview
```

## Local and Online Demo Topology

```mermaid
flowchart TD
  Dev["Developer Mac"] --> Build["make online"]
  Build --> Dist["Vite dist"]
  Build --> Server["Node static + API server"]
  Server --> Health["/api/health"]
  Server --> Agent["/api/agent/stream"]
  Server --> Voice["/api/voice/transcribe"]
  Server --> Tunnel{"Tunnel provider"}
  Tunnel -->|localhost.run| Public1["https://*.lhr.life"]
  Tunnel -->|cloudflared| Public2["https://*.trycloudflare.com"]
  Tunnel -->|localtunnel| Public3["https://*.loca.lt"]
  Public1 --> Phone["iPhone Safari"]
  Public2 --> Phone
  Public3 --> Phone
```

## Risk and Breakage Map

```mermaid
flowchart TD
  A[Demo risk] --> B[Phone cannot reach LAN URL]
  A --> C[Tunnel provider blocked]
  A --> D[Mic permission or MIME issue]
  A --> E[STT provider fails]
  A --> F[Firecrawl slow or rate-limited]
  A --> G[Kroger OAuth/cart unavailable]
  A --> H[LLM returns wrong intent]
  A --> I[Product unavailable]
  A --> J[Secrets leak into client or repo]

  B --> B1[Use make online]
  C --> C1[Switch TUNNEL_PROVIDER]
  D --> D1[Use typed fallback and captions]
  E --> E1[Use browser speech or typed fallback]
  F --> F1[Show source failure and demo fallback]
  G --> G1[Use ready-for-checkout review state]
  H --> H1[Strict JSON validation + deterministic normalizers]
  I --> I1[Show unavailable section and substitutions]
  J --> J1[.gitignore + make check secret scan]
```

## Observability

Track client actions:

- `voice_start`
- `voice_stop`
- `utterance_submit`
- `firecrawl_research_started`
- `firecrawl_research_completed`
- `kroger_product_matching_started`
- `cart_ready`
- `cart_patch_requested`
- `cart_patch_completed`
- `cart_approved`

Track backend spans:

- `voice.stt`
- `llm.intent_parse`
- `firecrawl.search`
- `firecrawl.scrape`
- `kroger.locations`
- `kroger.products`
- `kroger.cart_add`
- `voice.tts`

Redact API keys, OAuth tokens, PII, and full voice transcripts by default.

## Environment Variables

Use generic LLM names so NVIDIA NIM or any OpenAI-compatible provider can be swapped.

```bash
APP_PUBLIC_NAME=Kirana AI
VITE_AGENT_MODE=real
VITE_AGENT_RUN_URL=/api/agent/run
VITE_AGENT_STREAM_URL=/api/agent/stream

LLM_PROVIDER=nvidia_nim
LLM_BASE_URL=https://integrate.api.nvidia.com/v1
LLM_API_KEY=
LLM_MODEL_ROUTER=
LLM_MODEL_PLANNER=
LLM_MODEL_FAST=
LLM_MODEL_JSON=

FIRECRAWL_API_KEY=
FIRECRAWL_BASE_URL=https://api.firecrawl.dev

KROGER_CLIENT_ID=
KROGER_CLIENT_SECRET=
KROGER_REDIRECT_URI=
KROGER_BASE_URL=https://api.kroger.com/v1
KROGER_DEFAULT_ZIP=10001
KROGER_DEMO_MODE=true

ELEVENLABS_API_KEY=
ELEVENLABS_STT_MODEL=scribe_v2
ELEVENLABS_TTS_MODEL=eleven_flash_v2_5
VOICE_ENABLED=true
```

## Edge Function Contract

`POST /agent/run` or `POST /api/agent/run`

Input:

```json
{
  "user_id": "demo-user",
  "utterance": "I want to make butter chicken tonight for four people.",
  "locale": "en-US",
  "mode": "demo"
}
```

Output:

```json
{
  "task_id": "uuid",
  "status": "cart_ready",
  "parsed_intent": {},
  "required_items": [],
  "product_matches": [],
  "cart": {},
  "unavailable_items": [],
  "user_visible_summary": "Your cart is ready for review.",
  "voice_script": "Your cart is ready for review.",
  "events": []
}
```

## Prompt Pack

### Orchestrator

```text
You are the Kirana AI Agent Orchestrator. Convert the user's latest utterance into a reviewable cart.

Rules:
- Always parse the latest utterance before reusing any existing cart state.
- Treat explicit cart-change language as a cart edit; otherwise create a fresh task.
- Use Firecrawl for recipes, travel/product guidance, health-shopping requirements, and unfamiliar products.
- Use Kroger tools only through server-side calls.
- Return strict JSON matching the schema.
- If no product is available, put it in unavailable_items and explain it in the UI.
- Do not claim order placement.
- Require user approval before real cart writes.
- Narrate only short progress summaries.
```

### Intent Router

```text
Classify the utterance into recipe_to_cart, product_to_cart, travel_context_to_cart, health_shopping_to_cart, cart_edit, or general_question.
Extract servings, budget, destination, date context, allergies, preferences, explicit items, and whether Firecrawl/Kroger are required.
Return confidence, language, and a concise user_goal.
```

### Firecrawl Research Agent

```text
Use Firecrawl to find live web sources and extract shopping requirements.
For recipes, search for ingredient patterns.
For travel and product guidance, prefer reputable source domains.
For cold/medicine shopping, extract shopping categories only; do not diagnose or prescribe.
Never fabricate source URLs.
```

### Kroger Matcher Swarm

```text
For each RequiredItem, search Kroger products near the selected store.
Return at least two candidates when possible.
Rank by semantic match, availability, price, size, preferences, brand reliability, and metadata completeness.
Flag substitutions, low-confidence matches, and unavailable items.
```

## Source Notes

- Firecrawl docs: https://docs.firecrawl.dev/introduction
- Firecrawl Search API: https://docs.firecrawl.dev/api-reference/endpoint/search
- Firecrawl Scrape API: https://docs.firecrawl.dev/api-reference/endpoint/scrape
- Kroger developer portal: https://developer.kroger.com/api-products
- ElevenLabs Speech to Text: https://elevenlabs.io/speech-to-text
- Datadog RUM browser docs: https://docs.datadoghq.com/real_user_monitoring/application_monitoring/browser/
