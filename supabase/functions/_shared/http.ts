export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json"
    }
  });
}

export function required(value: unknown, message: string) {
  if (!value || typeof value !== "string") {
    throw new Error(message);
  }
  return value;
}

export function safeHost(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "source";
  }
}

export async function timed<T>(fn: () => Promise<T>) {
  const started = Date.now();
  const result = await fn();
  return {
    result,
    latency_ms: Date.now() - started
  };
}
