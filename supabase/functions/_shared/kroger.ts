import { required } from "./http.ts";
import type { CartState, ProductMatch, RequiredItem } from "./types.ts";

type KrogerConfig = {
  clientId?: string;
  clientSecret?: string;
  baseUrl?: string;
};

type KrogerToken = {
  access_token: string;
  token_type: string;
  expires_in?: number;
  scope?: string;
  refresh_token?: string;
};

type KrogerLocation = {
  locationId?: string;
  name?: string;
  address?: {
    addressLine1?: string;
    city?: string;
    state?: string;
    zip?: string;
  };
};

type KrogerProduct = {
  productId?: string;
  upc?: string;
  brand?: string;
  description?: string;
  images?: Array<{
    perspective?: string;
    sizes?: Array<{
      size?: string;
      url?: string;
    }>;
  }>;
  items?: Array<{
    itemId?: string;
    size?: string;
    price?: {
      regular?: number;
      promo?: number;
    };
    fulfillment?: {
      curbside?: boolean;
      delivery?: boolean;
      inStore?: boolean;
      shipToHome?: boolean;
    };
  }>;
};

const base = (config: KrogerConfig) => config.baseUrl ?? "https://api.kroger.com/v1";

const authHeader = (config: KrogerConfig) =>
  `Basic ${btoa(`${required(config.clientId, "KROGER_CLIENT_ID is not configured")}:${required(
    config.clientSecret,
    "KROGER_CLIENT_SECRET is not configured"
  )}`)}`;

export async function krogerGetClientCredentialsToken(config: KrogerConfig, scopes = ["product.compact"]) {
  const response = await fetch(`${base(config).replace(/\/$/, "")}/connect/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: authHeader(config),
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      scope: scopes.join(" ")
    })
  });

  if (!response.ok) {
    throw new Error(`Kroger client credentials token failed with ${response.status}`);
  }

  return (await response.json()) as KrogerToken;
}

export function krogerBuildAuthorizationUrl(options: {
  clientId: string;
  redirectUri: string;
  scopes?: string[];
  state?: string;
  baseUrl?: string;
}) {
  const params = new URLSearchParams({
    client_id: options.clientId,
    redirect_uri: options.redirectUri,
    response_type: "code",
    scope: (options.scopes ?? ["profile.compact", "cart.basic:write"]).join(" ")
  });

  if (options.state) {
    params.set("state", options.state);
  }

  return `${(options.baseUrl ?? "https://api.kroger.com/v1").replace(
    /\/$/,
    ""
  )}/connect/oauth2/authorize?${params.toString()}`;
}

export async function krogerExchangeAuthorizationCode(
  config: KrogerConfig,
  code: string,
  redirectUri: string
) {
  const response = await fetch(`${base(config).replace(/\/$/, "")}/connect/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: authHeader(config),
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri
    })
  });

  if (!response.ok) {
    throw new Error(`Kroger authorization code exchange failed with ${response.status}`);
  }

  return (await response.json()) as KrogerToken;
}

export async function krogerRefreshCustomerToken(config: KrogerConfig, refreshToken: string) {
  const response = await fetch(`${base(config).replace(/\/$/, "")}/connect/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: authHeader(config),
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken
    })
  });

  if (!response.ok) {
    throw new Error(`Kroger refresh token failed with ${response.status}`);
  }

  return (await response.json()) as KrogerToken;
}

export async function krogerFindLocations(
  config: KrogerConfig,
  accessToken: string,
  zipCode: string,
  radiusMiles = 10,
  limit = 5
) {
  const url = new URL(`${base(config).replace(/\/$/, "")}/locations`);
  url.searchParams.set("filter.zipCode.near", zipCode);
  url.searchParams.set("filter.radiusInMiles", String(radiusMiles));
  url.searchParams.set("filter.limit", String(limit));

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`
    }
  });

  if (!response.ok) {
    throw new Error(`Kroger locations failed with ${response.status}`);
  }

  return (await response.json()) as { data?: KrogerLocation[] };
}

export async function krogerSearchProducts(
  config: KrogerConfig,
  accessToken: string,
  term: string,
  locationId?: string,
  limit = 8
) {
  const url = new URL(`${base(config).replace(/\/$/, "")}/products`);
  url.searchParams.set("filter.term", term);
  url.searchParams.set("filter.limit", String(limit));
  if (locationId) {
    url.searchParams.set("filter.locationId", locationId);
  }

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`
    }
  });

  if (!response.ok) {
    throw new Error(`Kroger products failed with ${response.status}`);
  }

  return (await response.json()) as { data?: KrogerProduct[] };
}

export async function krogerAddToCart(
  config: KrogerConfig,
  customerAccessToken: string,
  items: Array<{ upc: string; quantity: number; modality?: "PICKUP" | "DELIVERY" | "IN_STORE" }>
) {
  const response = await fetch(`${base(config).replace(/\/$/, "")}/cart/add`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${customerAccessToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      items: items.map((item) => ({
        upc: item.upc,
        quantity: item.quantity,
        modality: item.modality ?? "PICKUP"
      }))
    })
  });

  if (!response.ok && response.status !== 204) {
    throw new Error(`Kroger cart add failed with ${response.status}`);
  }

  return { status: "synced_to_kroger" as const };
}

function bestImage(product: KrogerProduct) {
  const allSizes = product.images?.flatMap((image) => image.sizes ?? []) ?? [];
  return allSizes.find((size) => size.url)?.url;
}

function productSize(product: KrogerProduct) {
  return product.items?.find((item) => item.size)?.size;
}

function productPriceCents(product: KrogerProduct) {
  const price = product.items?.find((item) => item.price)?.price;
  const amount = price?.promo ?? price?.regular;
  return typeof amount === "number" ? Math.round(amount * 100) : undefined;
}

function fulfillment(product: KrogerProduct) {
  const item = product.items?.find((candidate) => candidate.fulfillment)?.fulfillment;
  if (!item) return [];
  return [
    item.curbside ? "PICKUP" : undefined,
    item.delivery ? "DELIVERY" : undefined,
    item.inStore ? "IN_STORE" : undefined,
    item.shipToHome ? "SHIP" : undefined
  ].filter(Boolean) as string[];
}

function scoreProduct(item: RequiredItem, product: KrogerProduct) {
  const haystack = `${product.description ?? ""} ${product.brand ?? ""}`.toLowerCase();
  const terms = [item.normalized_name, item.display_name, ...item.constraints].map((term) =>
    term.toLowerCase()
  );
  const semanticMatch =
    terms.filter((term) => haystack.includes(term.split(" ")[0])).length / Math.max(1, terms.length);
  const availability = fulfillment(product).length > 0 ? 1 : 0.4;
  const priceFit = productPriceCents(product) ? 1 : 0.55;
  const sizeFit = productSize(product) ? 1 : 0.6;
  const metadata = product.upc && product.description ? 1 : 0.5;

  return (
    0.4 * semanticMatch +
    0.2 * availability +
    0.15 * priceFit +
    0.1 * sizeFit +
    0.05 * metadata +
    0.1
  );
}

export function rankProductMatches(item: RequiredItem, products: KrogerProduct[]): ProductMatch[] {
  return products
    .map((product) => {
      const confidence = Math.min(0.98, Math.max(0.35, scoreProduct(item, product)));
      return {
        required_item_id: item.id,
        kroger_product_id: product.productId ?? product.upc ?? crypto.randomUUID(),
        upc: product.upc ?? product.items?.[0]?.itemId ?? "",
        name: product.description ?? item.display_name,
        brand: product.brand,
        size: productSize(product),
        price_cents: productPriceCents(product),
        image_url: bestImage(product),
        fulfillment: fulfillment(product),
        confidence,
        match_reason:
          confidence >= 0.8
            ? "Strong catalog match for the requirement."
            : confidence >= 0.6
              ? "Close match; verify size and constraints before approval."
              : "Fallback candidate; user review recommended.",
        substitution_level:
          confidence >= 0.8 ? ("exact" as const) : confidence >= 0.6 ? ("close" as const) : ("fallback" as const),
        raw_product: product
      };
    })
    .sort((a, b) => b.confidence - a.confidence);
}

export function buildCartState(options: {
  title: string;
  store?: KrogerLocation;
  matches: ProductMatch[];
  requiredItems: RequiredItem[];
  syncedToKroger?: boolean;
}) {
  const total = options.matches.reduce((sum, match) => sum + (match.price_cents ?? 0), 0);
  const storeName = options.store?.name ?? "Kroger selected store";
  const lowConfidence = options.matches.filter((match) => match.confidence < 0.65);

  return {
    id: crypto.randomUUID(),
    title: options.title,
    store: storeName,
    status: options.syncedToKroger ? "synced_to_kroger" : "review_required",
    total_estimate_cents: total,
    checkout_status: "ready_for_checkout_review",
    items: options.matches.map((match) => ({
      id: crypto.randomUUID(),
      product_match: match,
      quantity: options.requiredItems.find((item) => item.id === match.required_item_id)?.quantity ?? 1,
      selected: true
    })),
    warnings: [
      ...lowConfidence.map((match) => `${match.name} is a lower-confidence match and needs review.`),
      "Kroger checkout must be completed by the authenticated customer."
    ]
  } satisfies CartState;
}
