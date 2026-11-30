---
x-lms-scope: excluded
---
# Filing addendum — Astra Round 5 Research & Design Delta

Filed alongside `ROUND5_DELTA.md` (the audited answer, byte-identical) and `AUDIT.md` at landing time, 2026-11-30. The filed original and the audit are not edited; the corrections and state notes below are recorded here instead.

## 1. §4.4 BA03.1 figure — corrected

The delta's §4.4 states: "The measured BA03.1 case is 62 blocked descendants, not the approximately 75 figure repeated in the original Round 4 response." The correction of the ~75 figure is right, but 62 is itself stale: it was the count blocked at packet time, while BA03.1 was still gating. Measured state (tracker commission audit, confirmed against the Round 5 audit's baseline fetch): **BA03.1 is merged; its transitive descendant set is 83, of which 58 remain unmerged but unblocked.** No design conclusion in §4 depends on the number — the four deferral ports are motivated by the incident class — so this is a figure correction only.

## 2. G-A8 vocabulary — use the filed form

The delta's §4.8 inventory table carries G-A8 under its draft name "Weakness inference". The landed list-up filing (`docs/design/INTERNAL_SYSTEMS_LISTUP.md`, §2.8 landing amendment) records G-A8 under weakness-**hypothesis** vocabulary: weakness hypotheses, derived and revisable; no mastery percentages; no "unlock after validation" implication. When OR07 (internal-system declaration registry) registers, its G-A8 declaration uses the filed vocabulary, not the delta's draft name.

## 3. Blanks B16/B17 — partially closable from the landed tracker answer

The delta's §7 leaves B16 ("Tracker's eventual claim/frontier/bottleneck port schema — separate commission pending") and B17 ("Whether any tracker change requires an adapter version bump") open because the tracker commission was still pending at packet time. That commission has since landed and been audited (Agent Workroom tracker answer + audit):

- The tracker answer supplies the coordination vocabulary the four §4.4 ports defer to: two-level WorkItem/Claim states with monotonic assignment epochs and ACK-TTL leases (CoordinationPort), a computed ready-frontier definition — all predecessors merged ∧ no active primary claim (ReadyFrontierPort), and bottleneck priority as Algorithm A's lexicographic tuple (BottleneckSignalPort). The delta nowhere imports Round 4 §3.5's scalar B=D×W×A, so the tracker audit's D19 substitution (tuple supersedes scalar) slots in without a delta change.
- B16/B17 are therefore closable at integration time from the tracker audit: the port schemas take the tracker answer's mechanisms as their semantics, and any adapter version bump is decided in the tracker integration review the blank names. AR02/AR03 registration itself still waits on the owner's D19 answer and is not performed by this filing.

## 4. Sequencing note — audit baseline vs the Round 4 landing

The audit's baseline was board revision 107, fetched just before the Round 4 landing lane finished. That lane has since completed: PR #336 registered OR01–OR04, ER01, ER02, MR01, MR02, AR04, IM01, PD01, CA01 and BE01–BE05 (board revision 109). Consequences for this memo's §5:

- **ER01/ER02 are registered exactly once** — by the Round 4 lane, from Round 4 §7.2. This memo's §5.2 is their design fill (§1.5 is the effort policy ER02's registration obliges), not a second registration; none is opened from this memo. The audit's owner-decision item on single-registration ownership is resolved by this fact: the Round 4 lane's PR carried them.
- ER02's OR01 predecessor and MR06's IM01 predecessor now exist on the board; the audit's dangling-predecessor findings for those units are discharged. TX01, MR03–MR06 and OR05–OR09 remain unregistered here: their version placements (v1.1.0–v1.4.0) still presuppose the owner's unconfirmed ladder-extension confirmation.
- The FM07.1 → FM07.2 → FM07.3 chain (all v1.0.0, every external predecessor present) is registered in a separate PR from this filing, per the audit's landing plan §B.
