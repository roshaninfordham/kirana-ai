# Kirana AI
<iframe src="https://drive.google.com/file/d/1joDHE880X9xvGMJ0rUxmAOOW4DHIy39o/view?usp=sharing" width="640" height="480" allow="autoplay" frameborder="0" allowfullscreen></iframe>

Kirana AI is a voice-first, agentic shopping assistant for the Firecrawl hackathon. A user speaks a real-world goal, such as "I want to make butter chicken tonight for four people" or "I have a cold, can you get some medicines for me," and Kirana AI turns that intent into a Kroger-ready review cart.

The product is intentionally simple on the surface: profile, mic, visible agent progress, and cart review. Under the hood, it uses an orchestrated agent workflow: parse intent, research requirements with Firecrawl, match products with Kroger, and keep the user informed with voice captions.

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

```mermaid
flowchart LR
  A[User goal] --> B[Intent Router]
  B --> C[Firecrawl Research]
  C --> D[Requirement Builder]
  D --> E[Kroger Product Matching]
  E --> F[Cart Review]
  F --> G{User approves?}
  G -->|Yes + OAuth| H[Send to Kroger cart]
  G -->|No OAuth or demo| I[Ready for checkout review]
  G -->|Needs change| B
```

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

```mermaid
flowchart TD
  Phone["iPhone Safari / iOS-style PWA"] --> Tunnel["Public HTTPS tunnel"]
  Tunnel --> Local["Local Node demo server"]
  Local --> Static["Built Vite app"]
  Local --> API["/api routes"]
  API --> Voice["ElevenLabs STT"]
  API --> LLM["NVIDIA NIM LLM"]
  API --> Firecrawl["Firecrawl Search"]
  API --> Kroger["Kroger Products API"]
  API --> Cart["Local or OAuth-backed cart"]
```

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
