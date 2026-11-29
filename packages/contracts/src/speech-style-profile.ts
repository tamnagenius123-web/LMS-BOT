// Speech-style profile contracts (VS02). The registered scope is the
// lifecycle — a proposed exact revision the user approves, revokes,
// resets or deletes — over feature entries that carry examples. No
// feature taxonomy is invented here, and nothing in this surface
// infers personality, mental health, identity, or other traits.
// SPEC-UNDECIDED: profile feature taxonomy; extraction method;
// examples count; semantic meaning of each feature; retention and
// scope details beyond the registered lifecycle; any inference rules.

export interface SpeechStyleProfile {
  readonly tenantId: string; readonly profileId: string; readonly revision: string;
  readonly features: readonly { readonly featureId: string; readonly examples: readonly string[] }[];
  readonly status: "proposed" | "published" | "revoked" | "reset" | "deleted";
  readonly approvedByUserId: string | null; readonly approvedRevision: string | null;
}
export interface SpeechStyleProfileStore {
  publishExactRevision(tenantId: string, profileId: string, revision: string, userId: string): Promise<void>;
  revoke(tenantId: string, profileId: string, revision: string, userId: string): Promise<void>;
  reset(tenantId: string, profileId: string, userId: string): Promise<void>;
  delete(tenantId: string, profileId: string, userId: string): Promise<void>;
}
