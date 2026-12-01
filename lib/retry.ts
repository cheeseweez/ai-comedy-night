// Retry a POST on transient upstream errors (429 rate limit, 529 overloaded, 503) with
// capped exponential backoff plus jitter. Honors Retry-After when the upstream sends it.
// The request body must be a string (re-sendable), which both Claude calls use.
export async function fetchWithRetry(url: string, init: RequestInit, tries = 3): Promise<Response> {
  let res = await fetch(url, init);
  for (let attempt = 1; attempt < tries; attempt++) {
    if (res.status !== 429 && res.status !== 529 && res.status !== 503) return res;
    const retryAfter = Number(res.headers.get("retry-after"));
    const wait = Number.isFinite(retryAfter) && retryAfter > 0
      ? Math.min(retryAfter * 1000, 6000)
      : Math.min(4000, 400 * 2 ** (attempt - 1)) + Math.floor(Math.random() * 250);
    await new Promise((r) => setTimeout(r, wait));
    res = await fetch(url, init);
  }
  return res;
}
