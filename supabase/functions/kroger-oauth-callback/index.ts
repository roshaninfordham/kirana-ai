import { json, required } from "../_shared/http.ts";
import { krogerExchangeAuthorizationCode } from "../_shared/kroger.ts";

declare const Deno: {
  env: {
    toObject(): Record<string, string>;
  };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

Deno.serve(async (request) => {
  if (request.method !== "GET" && request.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  try {
    const env = Deno.env.toObject();
    const url = new URL(request.url);
    const body = request.method === "POST" ? await request.json() : {};
    const code =
      typeof body.code === "string" ? body.code : url.searchParams.get("code") ?? undefined;
    const state =
      typeof body.state === "string" ? body.state : url.searchParams.get("state") ?? undefined;

    const token = await krogerExchangeAuthorizationCode(
      {
        clientId: env.KROGER_CLIENT_ID,
        clientSecret: env.KROGER_CLIENT_SECRET,
        baseUrl: env.KROGER_BASE_URL
      },
      required(code, "OAuth code is required"),
      required(env.KROGER_REDIRECT_URI, "KROGER_REDIRECT_URI is not configured")
    );

    // Production note:
    // Store access_token and refresh_token encrypted against the authenticated user.
    // Do not expose tokens to browser logs or analytics.
    return json({
      status: "connected",
      state,
      token_type: token.token_type,
      expires_in: token.expires_in,
      scopes: token.scope,
      has_refresh_token: Boolean(token.refresh_token)
    });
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
