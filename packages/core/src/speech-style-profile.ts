import type { SpeechStyleProfile } from "../../contracts/src/speech-style-profile.js";

// VS02 publishability guard: only a proposed, not-yet-approved exact
// revision whose every feature carries examples can be submitted for
// the user's approval.

export function assertPublishableProfile(p: SpeechStyleProfile): void {
  if (!p.tenantId || !p.profileId || !p.revision || p.features.length === 0)
    throw new Error("profile identity and feature examples required");
  if (p.features.some(f => !f.featureId || f.examples.length === 0 || f.examples.some(x => !x.trim())))
    throw new Error("each profile feature requires examples");
  if (p.status !== "proposed" || p.approvedByUserId !== null || p.approvedRevision !== null)
    throw new Error("only a proposed exact revision can be submitted for approval");
}
