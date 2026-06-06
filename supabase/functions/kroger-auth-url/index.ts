import { json, required } from "../_shared/http.ts";
import { krogerBuildAuthorizationUrl } from "../_shared/kroger.ts";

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
    const state = crypto.randomUUID();
    const authorization_url = krogerBuildAuthorizationUrl({
      clientId: required(env.KROGER_CLIENT_ID, "KROGER_CLIENT_ID is not configured"),
      redirectUri: required(env.KROGER_REDIRECT_URI, "KROGER_REDIRECT_URI is not configured"),
      baseUrl: env.KROGER_BASE_URL,
      scopes: ["profile.compact", "cart.basic:write"],
      state
    });

    return json({
      authorization_url,
      state,
      scopes: ["profile.compact", "cart.basic:write"]
    });
  } catch (error) {
    return json(
      {
        error: error instanceof Error ? error.message : "Unknown error"
      },
      500
    );
  }
});
