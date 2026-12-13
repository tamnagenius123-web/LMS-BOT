import type { AuditCompletion, AuditEntry, AuditPort, AuditRecord } from "../../contracts/src/gateway.js";
import { hashValue } from "../../core/src/collection.js";
import type { ObjectStorePort } from "./object-store.js";

/** One conditional object is both durable admission and its first completion. */
export class ObjectAudit implements AuditPort {
  constructor(private readonly objects: ObjectStorePort) {}
  private async key(tenantId: string, requestId: string): Promise<string> {
    if (!tenantId || !requestId) throw new Error("audit scope required");
    return `action-audit/${encodeURIComponent(tenantId)}/${await hashValue(requestId)}`;
  }
  private async read(key: string, tenantId: string, requestId: string) {
    const stored = await this.objects.get(key);
    if (!stored) throw new Error("audit admission missing");
    const entry = JSON.parse(new TextDecoder().decode(stored.body)) as AuditEntry;
    if (entry.record.tenantId !== tenantId || entry.record.requestId !== requestId) throw new Error("audit scope mismatch");
    return { entry, etag: stored.etag };
  }
  async record(record: AuditRecord): Promise<AuditEntry | null> {
    const key = await this.key(record.tenantId, record.requestId);
    if (await this.objects.putIfMatch(key, new TextEncoder().encode(JSON.stringify({ record, completion: null })), null)) return null;
    return (await this.read(key, record.tenantId, record.requestId)).entry;
  }
  async complete(tenantId: string, requestId: string, completion: AuditCompletion): Promise<void> {
    const key = await this.key(tenantId, requestId);
    for (let attempt = 0; attempt < 32; attempt++) {
      const { entry, etag } = await this.read(key, tenantId, requestId);
      if (entry.completion !== null) return;
      if (await this.objects.putIfMatch(key, new TextEncoder().encode(JSON.stringify({ ...entry, completion })), etag)) return;
    }
    throw new Error("audit completion contention");
  }
}
