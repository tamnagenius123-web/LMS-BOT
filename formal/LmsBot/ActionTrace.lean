import Std

namespace LmsBot.ActionTrace

/-- IDs model verified principal and operation bindings. Digests are opaque values.
Admission and authority changes are authenticated gateway inputs. -/
structure Attempt where
  tenant : Nat
  user : Nat
  task : Nat
  id : Nat
  deriving DecidableEq, Repr

structure AttendanceScope where
  term : Nat
  course : Nat
  deriving DecidableEq, Repr

inductive Operation where
  | read | attendance (scope : AttendanceScope) | submit
  deriving DecidableEq, Repr

structure Authority where
  tenant : Nat
  user : Nat
  controlEpoch : Nat
  credentialRevision : Nat
  routeRevision : Nat
  modelRevision : Nat
  readAllowed : Bool
  attendanceOptIn : Option AttendanceScope
  deriving DecidableEq, Repr

structure Grant where
  attempt : Attempt
  digest : Nat
  operation : Operation
  authority : Authority
  deriving DecidableEq, Repr

def allowed (a : Authority) (g : Grant) : Bool :=
  a == g.authority && a.tenant == g.attempt.tenant && a.user == g.attempt.user &&
    match g.operation with
    | .read => a.readAllowed
    | .attendance scope => a.attendanceOptIn == some scope
    | .submit => false

structure State where
  authority : Authority
  admissions : List Grant
  dispatched : List Attempt
  deriving DecidableEq, Repr

inductive Event where
  | admit (grant : Grant)
  | dispatch (grant : Grant)
  | rotate (authority : Authority)
  deriving DecidableEq, Repr

def initial (a : Authority) : State := ⟨a, [], []⟩

def step (s : State) : Event → Option State
  | .admit g =>
    if allowed s.authority g then some { s with admissions := g :: s.admissions } else none
  | .dispatch g =>
    if allowed s.authority g ∧ g ∈ s.admissions ∧ g.attempt ∉ s.dispatched
    then some { s with dispatched := g.attempt :: s.dispatched } else none
  | .rotate a =>
    if a.tenant = s.authority.tenant ∧ a.user = s.authority.user ∧ s.authority.controlEpoch < a.controlEpoch
    then some { s with authority := a } else none

/-- The list is chronological. Only successful steps extend a run. -/
inductive Run (a : Authority) : List Event → State → Prop where
  | start : Run a [] (initial a)
  | next {past s e t} : Run a past s → step s e = some t → Run a (past ++ [e]) t

theorem audit_origin {a past s} (h : Run a past s) :
    ∀ g ∈ s.admissions, Event.admit g ∈ past := by
  induction h with
  | start => simp [initial]
  | @next past s e t _ hs ih =>
    intro g hg
    cases e with
    | admit k =>
      simp only [step] at hs
      split at hs
      · cases hs
        rcases List.mem_cons.mp hg with same | earlier
        · simp [same]
        · simp [ih g earlier]
      · contradiction
    | dispatch k =>
      simp only [step] at hs
      split at hs
      · cases hs
        simp [ih g hg]
      · contradiction
    | rotate b =>
      simp only [step] at hs
      split at hs
      · cases hs
        simp [ih g hg]
      · contradiction

/-- An earlier admission has the same principal, task, attempt, operation digest
and authority revisions; they are rechecked at dispatch. A repeated delivery
cannot dispatch an attempt that has already crossed this boundary. -/
theorem dispatch_authorized {a past s g t}
    (h : Run a past s) (hs : step s (.dispatch g) = some t) :
    Event.admit g ∈ past ∧ allowed s.authority g = true ∧
      g.attempt ∉ s.dispatched ∧ g.attempt ∈ t.dispatched := by
  simp only [step] at hs
  split at hs
  next ok =>
    cases hs
    exact ⟨audit_origin h g ok.2.1, ok.1, ok.2.2, List.mem_cons_self⟩
  next => contradiction

theorem submission_refused (s : State) (g : Grant) (h : g.operation = .submit) :
    step s (.dispatch g) = none := by simp [step, allowed, h]

/-- Independent specification over chronological events. Every dispatch in the
prefix, including those before a later revocation, had a strictly earlier audit. -/
inductive AuditOrder : List Event → Prop where
  | empty : AuditOrder []
  | admit {p g} : AuditOrder p → AuditOrder (p ++ [.admit g])
  | rotate {p a} : AuditOrder p → AuditOrder (p ++ [.rotate a])
  | dispatch {p g} : AuditOrder p → Event.admit g ∈ p → AuditOrder (p ++ [.dispatch g])

theorem audit_order {a past s} (h : Run a past s) : AuditOrder past := by
  induction h with
  | start => exact .empty
  | @next p s e t run hs ih =>
    cases e with
    | admit _ => exact .admit ih
    | rotate _ => exact .rotate ih
    | dispatch _ => exact .dispatch ih (dispatch_authorized run hs).1

end LmsBot.ActionTrace
