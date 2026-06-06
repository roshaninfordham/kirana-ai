# Demo Runbook

This runbook is for a live Kirana AI hackathon demo from an iPhone.

## Quick Start

```bash
make check
make online
```

Open the printed `Online:` URL on the iPhone.

Do not close the terminal while presenting. The public URL is tied to the running tunnel process.

## Expected Startup

The terminal should show:

- Local app/API server URL.
- Public `Online:` URL.
- `/api/health` verification.
- A note that Kirana AI is ready for demo.

```mermaid
flowchart LR
  A["make online"] --> B["Build app"]
  B --> C["Start API/static server"]
  C --> D["Start HTTPS tunnel"]
  D --> E["Verify public app"]
  E --> F["Verify /api/health"]
  F --> G["Open iPhone URL"]
```

## Primary Demo

1. Open Kirana AI on the iPhone.
2. Tap the mic.
3. Say:

```text
I want to make butter chicken tonight for four people.
```

Expected result:

- Transcript appears.
- Agent steps appear every 1-2 seconds.
- Firecrawl research step is visible.
- Kroger product matching is visible.
- Cart review appears with ingredients and product cards.

4. On the cart screen, say:

```text
Actually two friends are coming. Add one boneless chicken pack and one bone-in pack.
```

Expected result:

- Existing cart is patched.
- Chicken items update.
- The cart remains ready for checkout review.

## Intent-Switch Demo

After the butter chicken cart, give a totally different command:

```text
I have a cold. Can you get some medicines for me?
```

Expected result:

- The system starts a fresh task, not butter chicken.
- It researches cold-relief shopping categories.
- It builds a cart with items such as cough drops, tissues, saline spray, or cold medicine categories when available.
- It avoids diagnosis language.

## Multilingual Demo

Try either:

```text
Mujhe sardi hai. Mere liye dawa aur cough drops la do.
```

or:

```text
मुझे सर्दी है। मेरे लिए दवाई और कफ ड्रॉप्स ला दो।
```

Expected result:

- The transcript is returned by voice STT.
- Intent maps to cold/medicine shopping.
- Requirements and products are not confused with previous carts.

## What To Say To Judges

```text
Kirana AI is intent-first commerce. The user says a goal, the agent parses intent, uses Firecrawl for live web-grounded requirements, matches products through Kroger, and prepares a ready-to-review cart. Every tool call is visible, and the user can revise the cart naturally before approval.
```

## Troubleshooting

```mermaid
flowchart TD
  A[Issue] --> B[Phone cannot open URL]
  A --> C[Mic does not record]
  A --> D[Transcript wrong or empty]
  A --> E[Agent returns old cart]
  A --> F[Firecrawl is slow]
  A --> G[Kroger item missing]
  A --> H[Tunnel fails]

  B --> B1[Use make online instead of make phone]
  C --> C1[Allow Safari mic permission and retry]
  D --> D1[Use typed command fallback]
  E --> E1[Submit a fresh non-edit command; system resets task state]
  F --> F1[Show visible fallback event; continue demo]
  G --> G1[Show unavailable item or substitution]
  H --> H1[Try TUNNEL_PROVIDER=cloudflare or localtunnel]
```

## Final Pre-Demo Checklist

- `make check` passes.
- `.env.local` exists locally and is not committed.
- `make online` prints a public URL.
- `/api/health` reports provider booleans, not secrets.
- iPhone Safari has mic permission.
- Typed input fallback works.
- Butter chicken, cold medicine, and cart patch demos work.
