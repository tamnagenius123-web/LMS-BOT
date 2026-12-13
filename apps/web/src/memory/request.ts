export async function postMemory(path: string, body: object, fetcher: typeof fetch) {
  return fetcher(path, { method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
    signal: AbortSignal.timeout(10_000), headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ requestId: crypto.randomUUID(), ...body }) });
}
