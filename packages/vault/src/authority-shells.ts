import { TenantDurableStore, type DurableKind } from "./tenant-durable.js";

// Class shells (BE01.2) over the tenant-bound store. UserRuntimeDO
// already exists and is not replaced here.

class AuthorityShell {
  constructor(
    private readonly store: TenantDurableStore,
    private readonly tenantId: string,
    private readonly kind: DurableKind,
  ) {}
  put(recordId: string, body: string): void { this.store.put(this.tenantId, this.kind, recordId, body); }
  read(recordId: string): string | null { return this.store.read(this.tenantId, this.kind, recordId); }
  revoke(recordId: string): void { this.store.revoke(this.tenantId, this.kind, recordId); }
}

export class UserIdentityDO extends AuthorityShell {
  constructor(store: TenantDurableStore, tenantId: string) { super(store, tenantId, "identity"); }
}
export class UserSecretDO extends AuthorityShell {
  constructor(store: TenantDurableStore, tenantId: string) { super(store, tenantId, "secret"); }
}
export class UserKnowledgeDO extends AuthorityShell {
  constructor(store: TenantDurableStore, tenantId: string) { super(store, tenantId, "knowledge"); }
}
