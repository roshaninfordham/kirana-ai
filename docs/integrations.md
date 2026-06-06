# Integration Guide

Kirana AI integrates with Firecrawl, Kroger, ElevenLabs, NVIDIA NIM, and optional Datadog. All provider calls must happen server-side. The browser should receive only public URLs and non-secret configuration.

## Secret Policy

Keep credentials in `.env.local` for local demos or Lovable/Supabase secrets for hosted deployments. Do not use `VITE_*` variables for provider keys.

```bash
cp .env.example .env.local
```

Then fill values locally. `.env.local` is ignored by git.

Because provider credentials may have been shared during development, rotate them before a public deployment.

## Local API Surface

For the phone demo, `make online` serves the app and API from one origin:

| Route | Purpose |
| --- | --- |
| `/api/health` | Confirms local API and configured providers. |
| `/api/voice/transcribe` | Accepts recorded audio and returns transcript text. |
| `/api/agent/run` | Runs the full intent-to-cart workflow and returns JSON. |
| `/api/agent/stream` | Streams visible agent events for real-time UI progress. |

```mermaid
sequenceDiagram
  actor User
  participant Browser as iPhone Browser
  participant API as Local API
  participant STT as ElevenLabs STT
  participant Agent as Agent Orchestrator

  User->>Browser: Speak command
  Browser->>API: POST /api/voice/transcribe
  API->>STT: Send audio file
  STT-->>API: Transcript + language
  API-->>Browser: Transcript
  Browser->>API: POST /api/agent/stream
  API->>Agent: Run latest transcript
  Agent-->>Browser: Stream progress events
```

## Firecrawl

Firecrawl is mandatory for the hackathon and should be visible in the UI.

Use cases:

- Recipe requests: search for ingredient requirements.
- Travel/product requests: search for guidance and shopping constraints.
- Cold/medicine requests: search for shopping categories and reputable guidance, without making diagnosis claims.
- Unfamiliar products: search the web before matching to Kroger.

Expected tool pattern:

```mermaid
flowchart TD
  A[Parsed intent] --> B[Build Firecrawl query]
  B --> C[Firecrawl Search]
  C --> D{Useful pages?}
  D -->|Yes| E[Scrape/parse content]
  D -->|No| F[Low-confidence fallback]
  E --> G[Extract requirements]
  G --> H[Show source cards]
  H --> I[Pass RequiredItem list to Kroger matcher]
```

Implementation notes:

- Prefer `/v2/search` for quick web grounding.
- Use structured extraction when a schema is available.
- Store source title, URL, excerpt, extracted JSON, and confidence.
- Do not fabricate sources.
- If Firecrawl fails in demo mode, show a failure event and continue with marked fallback requirements.

## Kroger

Kroger has two very different flows:

- Product and location lookup can use client credentials.
- Real customer cart writes require Authorization Code OAuth and user approval.

```mermaid
sequenceDiagram
  participant API as Server API
  participant Kroger as Kroger API
  participant User as User

  API->>Kroger: Client credentials token
  API->>Kroger: Search locations/products
  Kroger-->>API: Product candidates
  API-->>User: Review cart
  User->>API: Approve cart
  alt Customer OAuth token exists
    API->>Kroger: Add approved items to cart
    Kroger-->>API: Cart write result
    API-->>User: Ready for checkout review
  else No customer OAuth token
    API-->>User: Demo ready-for-checkout review
  end
```

Rules:

- Never claim the order is placed.
- Never send items to Kroger without approval.
- If a product is unavailable, show it in an unavailable section.
- If Cart API auth is unavailable, keep the local review cart and label it as demo/checkout review.

## Kroger OAuth Functions

| Function | Purpose |
| --- | --- |
| `kroger-auth-url` | Builds the customer authorization URL. |
| `kroger-oauth-callback` | Exchanges the authorization code for token metadata. |
| `agent-run` | Uses customer token only after explicit cart approval. |

```mermaid
sequenceDiagram
  actor User
  participant App as Kirana AI
  participant AuthUrl as kroger-auth-url
  participant Kroger as Kroger OAuth
  participant Callback as kroger-oauth-callback
  participant Agent as agent-run

  User->>App: Connect Kroger
  App->>AuthUrl: Request auth URL
  AuthUrl-->>App: authorization_url + state
  App->>Kroger: Redirect to customer consent
  Kroger->>Callback: code + state
  Callback->>Kroger: Exchange code for token
  Callback-->>App: Connected
  User->>App: Approve cart
  App->>Agent: approved_for_cart_write=true
  Agent->>Kroger: Add approved items
  Agent-->>App: Ready for checkout review
```

## ElevenLabs Voice

The current demo supports real microphone capture and server-side speech-to-text.

```mermaid
flowchart TD
  A[Mic button] --> B[getUserMedia]
  B --> C[MediaRecorder]
  C --> D[Audio blob]
  D --> E[POST /api/voice/transcribe]
  E --> F[ElevenLabs Scribe]
  F --> G[Transcript + language]
  G --> H[Submit to agent workflow]
```

Fallback order:

1. ElevenLabs STT through `/api/voice/transcribe`.
2. Browser speech recognition where supported.
3. Typed input.

Voice UX rules:

- Stop TTS while recording so the app does not transcribe itself.
- Show live recording and transcription states.
- Keep spoken updates short.
- Always display captions for accessibility.

## NVIDIA NIM LLM

The local API uses OpenAI-compatible configuration so the LLM can be swapped by environment variable.

Recommended roles:

- `LLM_MODEL_ROUTER`: fast intent parsing.
- `LLM_MODEL_JSON`: strict JSON schema repair and extraction.
- `LLM_MODEL_PLANNER`: complex requirement planning.
- `LLM_MODEL_FAST`: short narration and summaries.

Do not depend only on the LLM for routing. Keep deterministic safety normalizers for common demo intents such as recipe, sunscreen, and cold/medicine shopping.

## Datadog

Datadog is optional but useful for judge-facing engineering quality.

Track:

- Screen views: `voice_home`, `agent_working`, `cart_review`.
- Actions: `voice_start`, `utterance_submit`, `cart_ready`, `cart_approved`.
- Backend spans: `voice.stt`, `llm.intent_parse`, `firecrawl.search`, `kroger.products`.

Redact:

- API keys.
- OAuth tokens.
- Full voice transcripts by default.
- Home zip or profile PII unless debug mode is intentionally enabled.

## Online Phone Demo

```bash
make online
```

Provider choices:

```bash
TUNNEL_PROVIDER=localhostrun make online
TUNNEL_PROVIDER=cloudflare make online
TUNNEL_PROVIDER=localtunnel make online
```

The command verifies:

- Public HTML page responds.
- `/api/health` responds.
- Provider configuration is visible as booleans, not secrets.

## Hosted Deployment

For a permanent deployment:

```mermaid
flowchart TD
  A[Hosted frontend] --> B[Lovable/Supabase Edge Functions]
  B --> C[Provider secrets]
  B --> D[Firecrawl]
  B --> E[Kroger]
  B --> F[ElevenLabs]
  B --> G[NVIDIA NIM]
  B --> H[(Supabase Postgres)]
```

Hosted requirements:

- Set provider secrets in Lovable/Supabase.
- Configure CORS for the hosted frontend.
- Use Authorization Code OAuth for customer cart writes.
- Keep demo mode available as a fallback.

## Verification

Run:

```bash
make check
```

Then:

```bash
make online
```

Open the printed `Online:` URL from the iPhone and test:

- English voice command.
- Hindi or romanized Hindi voice command.
- Typed fallback.
- New unrelated command after a previous cart.
- Cart revision command.
