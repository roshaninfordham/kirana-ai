# Kirana AI

Kirana AI is a voice-first, agentic shopping assistant that turns real-world intent into a Kroger-ready review cart. A user speaks a goal like "I want to make butter chicken tonight for four people" or "I need sunscreen for oily skin under $50 for Miami," and Kirana AI researches the requirements, matches products, prepares a cart, and keeps checkout behind explicit user approval.

Built for the Firecrawl hackathon, the product is intentionally simple on the surface: profile, mic, visible agent progress, and cart review. Under the hood, it uses an orchestrated workflow to parse intent, research requirements with Firecrawl, match products with Kroger, and keep the user informed with voice captions.

## Product Demo

| Voice-first command | Agent workflow | Source-grounded requirements |
| --- | --- | --- |
| ![Kirana AI home screen with voice command input](docs/assets/screenshots/01-home-voice-command.png) | ![Kirana AI agent swarm progress screen](docs/assets/screenshots/02-agent-swarm-progress.png) | ![Firecrawl sources and normalized requirements screen](docs/assets/screenshots/03-firecrawl-requirements.png) |

| Generated review cart | Conversational cart revision | Approved checkout review |
| --- | --- | --- |
| ![Butter chicken Kroger-ready cart](docs/assets/screenshots/04-butter-chicken-cart.png) | ![Butter chicken cart revised for extra guests](docs/assets/screenshots/05-cart-revision.png) | ![Approved demo cart ready for checkout review](docs/assets/screenshots/06-approved-review-cart.png) |

| Multi-intent capability |
| --- |
| ![Miami sunscreen cart with budgeted personal-care recommendations](docs/assets/screenshots/07-sunscreen-cart.png) |

## Why It Matters

Most grocery apps make users think in search terms, SKUs, package sizes, substitutions, and store availability. Kirana AI lets users think in goals:

- "Make butter chicken tonight."
- "Two friends are coming. Update the cart."
- "I need sunscreen for oily skin under $50 for Miami."
- "I have a cold. Get me useful medicines and supplies."

Kirana AI bridges that gap with a visible, auditable agent flow: intent routing, Firecrawl research, requirement normalization, Kroger product matching, review cart creation, and voice narration.

## What It Shows

- **Voice-first UX:** mic input, captions, text fallback, and multilingual demo prompts.
- **Agent transparency:** each specialist step is visible instead of hidden behind a spinner.
- **Grounded shopping logic:** Firecrawl sources are converted into concrete product constraints.
- **Kroger-ready carting:** items are grouped by category with quantities, pricing, confidence, match reasons, and substitutions.
- **Natural cart edits:** users can revise the cart conversationally before checkout review.
- **Responsible commerce boundary:** the app says "ready for checkout review" and does not claim an order was placed.
- **Real integration path:** local demo fallback today, plus server-side routes for Firecrawl, Kroger, ElevenLabs, NVIDIA NIM, Supabase, and observability hooks.

## Problem

Grocery and personal-care shopping still forces users to think in SKUs, search terms, package sizes, substitutions, budgets, and store availability. Busy professionals, expats, students, travelers, and parents usually think in goals instead:

- "Make butter chicken tonight."
- "I have a cold. Get me useful medicines and supplies."
- "I need sunscreen for oily skin under $50 for Miami."
- "Two friends are coming. Update the cart."

Kirana AI solves the gap between human intent and a reviewable cart.

## Solution

Kirana AI is an intent-to-cart system:

1. The user speaks or types a goal.
2. The agent parses the request into structured intent.
3. Firecrawl searches the web and extracts grounded requirements.
4. The system searches Kroger products and ranks available matches.
5. A visible cart is prepared for approval.
6. The user can revise the cart naturally by voice or text.

The app never claims an order has been placed. Until full Kroger customer OAuth and checkout are available, Kirana AI says "ready for checkout review."

**Intent-to-cart flow:** User goal -> Intent Router -> Firecrawl Research -> Requirement Builder -> Kroger Product Matching -> Cart Review -> User approval.

After approval, the app can hand off to a Kroger cart when OAuth checkout is enabled. In demo mode, it stops at a clearly labeled checkout review state. If the user asks for a change, the flow loops back through the agent workflow and updates the cart before approval.

## MVP Features

- **Voice-first home:** large profile image, text fallback, mic recording, captions, and example commands.
- **Visible agent workflow:** intent parsing, Firecrawl research, requirement building, Kroger matching, cart preparation, and status narration are shown as live steps.
- **Kroger-ready cart review:** products, quantities, confidence, substitutions, unavailable items, and user approval are visible.

## One-Command Demo

Use this for the hackathon phone demo:

```bash
make online
```

What it does:

- Installs dependencies if needed.
- Builds the production Vite app.
- Starts one local Node server that serves both the app and `/api/*`.
- Exposes the server through a public HTTPS tunnel.
- Verifies the public page and `/api/health`.
- Prints an `Online:` URL that opens from an iPhone.

If the default localhost.run tunnel is blocked:

```bash
TUNNEL_PROVIDER=cloudflare make online
```

If Cloudflare is blocked too:

```bash
TUNNEL_PROVIDER=localtunnel make online
```

For same-Wi-Fi phone access without a public tunnel:

```bash
make phone
```

If the LAN URL opens on the Mac but not on the iPhone, the environment is likely behind VM/NAT routing or a firewall. Use `make online`.

## Other Commands

```bash
make demo      # browser + iOS Simulator attempt
make browser   # desktop browser only
make ios       # iOS Simulator only, when Xcode simulator is available
make phone     # LAN phone URL
make online    # public HTTPS phone URL
make build     # production build
make check     # build, Supabase function type-check, and secret scan
make clean     # remove generated artifacts
```

## Demo Script

Start with:

```text
I want to make butter chicken tonight for four people.
```

Then revise:

```text
Actually two friends are coming. Add one boneless chicken pack and one bone-in pack.
```

Show a different intent:

```text
I have a cold. Can you get some medicines for me?
```

Multilingual examples:

```text
Mujhe sardi hai. Mere liye dawa aur cough drops la do.
मुझे सर्दी है। मेरे लिए दवाई और कफ ड्रॉप्स ला दो।
```

## Runtime Architecture

**Runtime path:** iPhone Safari or the desktop browser loads the Vite app through the local demo server or public HTTPS tunnel. The local server serves the built frontend and keeps `/api/*` provider calls server-side.

**Provider layer:** `/api/*` can connect to ElevenLabs for speech, NVIDIA NIM for LLM reasoning, Firecrawl for web search and scraping, Kroger for products and cart APIs, and Supabase for cart persistence when enabled.

The frontend never receives provider secrets. `.env.local` is loaded only by the local API server and is ignored by git.

## Documentation

- [Architecture](docs/architecture.md): system design, agent workflow, data flow, risk diagrams, and contracts.
- [Integrations](docs/integrations.md): Firecrawl, Kroger, ElevenLabs, NVIDIA NIM, and tunnel setup.
- [Demo Runbook](docs/demo-runbook.md): exact demo procedure, verification, and troubleshooting.
- [Supabase schema](supabase/migrations/0001_initial_schema.sql): database tables and RLS policies.

## Verification

Before pushing or presenting:

```bash
make check
```

`make check` builds the app, type-checks Supabase Edge Function sources, and scans committed files for secret-like values.

## Security Notes

- Do not commit `.env.local`, `.env`, provider keys, OAuth tokens, or tunnel credentials.
- Rotate any credentials that were pasted into chat or shared with a teammate.
- Use server-side calls for Firecrawl, Kroger, ElevenLabs, NVIDIA, and Datadog.
- Keep real cart writes behind user approval.
