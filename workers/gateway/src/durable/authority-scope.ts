export function isAppTenant(tenantId: string): boolean {
  return /^app:[0-9a-f]{32}$/.test(tenantId);
}

export async function authorityName(kind: "identity" | "secret" | "runtime", tenantId: string): Promise<string> {
  if (!isAppTenant(tenantId)) throw new Error("invalid application identity");
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(tenantId));
  return kind + ":" + Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
}
