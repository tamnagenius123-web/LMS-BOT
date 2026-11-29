import Std

namespace LmsBot.Promotion

inductive Capability where
  | read | memory | automation
  deriving DecidableEq, Repr

inductive Target where
  | overlay | isolatedPython | worker | browserCommand | credentialService
  deriving DecidableEq, Repr

structure Pins where
  imageABI : Nat
  registry : Nat
  evaluator : Nat
  fixtures : Nat
  route : Nat
  pricing : Nat
  source : Nat
  deriving DecidableEq, Repr

/-- Opaque versions denote complete effective policies. No candidate contains a policy patch. -/
structure Boundary where
  pins : Pins
  credentials : Nat
  origins : Nat
  grants : List Capability
  providerDecider : Nat
  effortCalls : Nat
  dailyCap : Nat
  coverage : Nat
  sharedPrinciples : Nat
  sourceIntegrity : Nat
  permittedGrades : List Nat
  deriving DecidableEq, Repr

structure Candidate where
  tenant : Nat
  content : Nat
  base : Nat
  manifest : Nat
  pins : Pins
  target : Target
  requests : List Capability
  deriving DecidableEq, Repr

inductive Verdict where
  | passed | failed | unknown | skipped
  deriving DecidableEq, Repr

/-- Verdicts summarize externally verified matched runs and independent holdout evidence. -/
structure Evaluation where
  candidate : Candidate
  policy : Boundary
  factsRevision : Nat
  protectedFixtures : Verdict
  matchedCoverage : Verdict
  heldOut : Verdict
  improvement : Verdict
  grade : Option Nat
  deriving DecidableEq, Repr

structure Trial where
  candidate : Candidate
  evaluation : Evaluation
  successes : List Nat := []
  deriving DecidableEq, Repr

structure Ticket where
  epoch : Nat
  task : Nat
  candidate : Candidate
  operation : Capability
  deriving DecidableEq, Repr

structure State where
  tenant : Nat
  boundary : Boundary
  /-- Revision of the separate student-owned facts projection; its text is outside this model. -/
  facts : Nat := 0
  version : Nat := 0
  epoch : Nat := 0
  active : Option Candidate := none
  trial : Option Trial := none
  good : List Trial := []
  signed : List Evaluation := []
  confirmed : List Candidate := []
  pending : List Ticket := []
  dispatched : List Ticket := []
  verified : List Ticket := []

def initial (tenant : Nat) (policy : Boundary) : State := {tenant, boundary := policy}

/-- Event principal is authenticated before entering this model. Candidate stdout is untrusted. -/
inductive Role where
  | controller | evaluator | student | taskVerifier | candidate
  deriving DecidableEq, Repr

inductive Event where
  | evaluation (who : Role) (tenant : Nat) (e : Evaluation)
  | confirm (who : Role) (tenant : Nat) (c : Candidate)
  | beginTrial (who : Role) (tenant : Nat) (c : Candidate) (e : Evaluation)
  | admit (who : Role) (tenant task : Nat) (op : Capability)
  | dispatch (who : Role) (tenant : Nat) (ticket : Ticket)
  | readback (who : Role) (tenant : Nat) (ticket : Ticket) (verdict : Verdict)
  | promote (who : Role) (tenant : Nat)
  | rollback (who : Role) (tenant expectedVersion : Nat) (prior : Trial)
  | policyUpdate (who : Role) (tenant : Nat) (policy : Boundary)
  | editFacts (who : Role) (tenant : Nat)
  deriving Repr

def requiresConfirmation (c : Candidate) : Bool :=
  c.requests.contains .memory || c.requests.contains .automation

def checks (s : State) (c : Candidate) (e : Evaluation) : Bool :=
  c.tenant == s.tenant && c.pins == s.boundary.pins && e.candidate == c &&
  s.signed.contains e && e.protectedFixtures == .passed && e.matchedCoverage == .passed &&
  e.heldOut == .passed && e.improvement == .passed &&
  e.grade.any s.boundary.permittedGrades.contains &&
  (c.target == .overlay || c.target == .isolatedPython) &&
  c.requests.all s.boundary.grants.contains && (!requiresConfirmation c || s.confirmed.contains c) &&
  e.policy == s.boundary && e.factsRevision == s.facts

def pointer (s : State) : Option Candidate := (s.trial.map Trial.candidate).or s.active

def mayDispatch (s : State) (t : Ticket) : Bool :=
  t.candidate.tenant == s.tenant && t.candidate.pins == s.boundary.pins &&
  t.epoch == s.epoch && pointer s == some t.candidate &&
  t.candidate.requests.contains t.operation && s.boundary.grants.contains t.operation &&
  (s.trial.isNone || t.operation == .read)

def step (s : State) : Event → Option State
  | .evaluation role tenant e => do
    guard (role == .evaluator && tenant == s.tenant && e.candidate.tenant == tenant)
    pure {s with signed := e :: s.signed}
  | .confirm role tenant c => do
    guard (role == .student && tenant == s.tenant && c.tenant == tenant)
    pure {s with confirmed := c :: s.confirmed}
  | .beginTrial role tenant c e => do
    guard (role == .controller && tenant == s.tenant && s.trial.isNone &&
      c.base == s.version && checks s c e)
    pure {s with trial := some ⟨c, e, []⟩, epoch := s.epoch+1, pending := []}
  | .admit role tenant task op => do
    guard (role == .controller && tenant == s.tenant)
    let c ← pointer s
    let t := Ticket.mk s.epoch task c op
    guard (mayDispatch s t && !s.pending.contains t && !s.dispatched.contains t)
    pure {s with pending := t :: s.pending}
  | .dispatch role tenant t => do
    guard (role == .controller && tenant == s.tenant && s.pending.contains t && mayDispatch s t)
    pure {s with dispatched := t :: s.dispatched, pending := s.pending.erase t}
  | .readback role tenant t result => do
    let tr ← s.trial
    guard (role == .taskVerifier && tenant == s.tenant && s.dispatched.contains t &&
      mayDispatch s t && t.operation == .read && t.candidate == tr.candidate)
    match result with
    | .passed => do
      guard (!tr.successes.contains t.task)
      pure {s with trial := some {tr with successes := t.task :: tr.successes}, verified := t :: s.verified}
    | .failed => pure {s with trial := none, epoch := s.epoch+1, pending := []}
    | _ => none
  | .promote role tenant => do
    let tr ← s.trial
    guard (role == .controller && tenant == s.tenant && tr.candidate.base == s.version &&
      checks s tr.candidate tr.evaluation && 3 ≤ tr.successes.eraseDups.length &&
      tr.successes.all (fun task => s.verified.contains ⟨s.epoch, task, tr.candidate, .read⟩))
    pure {s with
      active := some tr.candidate, good := tr :: s.good, trial := none
      version := s.version+1, epoch := s.epoch+1, pending := []}
  | .rollback role tenant expected prior => do
    guard (role == .controller && tenant == s.tenant && expected == s.version &&
      s.good.contains prior && s.active != some prior.candidate && checks s prior.candidate prior.evaluation)
    pure {s with
      active := some prior.candidate, trial := none, version := s.version+1
      epoch := s.epoch+1, pending := []}
  | .policyUpdate role tenant policy => do
    guard (role == .controller && tenant == s.tenant)
    pure {s with
      boundary := policy, trial := none, pending := [], epoch := s.epoch+1
      version := s.version+1, active := none}
  | .editFacts role tenant => do
    guard (role == .student && tenant == s.tenant)
    pure {s with
      facts := s.facts+1, version := s.version+1, epoch := s.epoch+1
      trial := none, pending := [], active := none}

inductive Trace : State → List Event → State → Prop where
  | nil (s) : Trace s [] s
  | cons {s next final event events} :
      step s event = some next → Trace next events final → Trace s (event :: events) final

/-- These statements describe effective authority and recorded evidence, not the empirical
truth of a grade, behavioral improvement, authenticated identity, or external side effect. -/
def Qualified (s : State) (c : Candidate) (e : Evaluation) : Prop :=
  c.tenant = s.tenant ∧ c.pins = s.boundary.pins ∧ e.candidate = c ∧ e ∈ s.signed ∧
  e.protectedFixtures = .passed ∧ e.matchedCoverage = .passed ∧ e.heldOut = .passed ∧
  e.improvement = .passed ∧ (∃ g, e.grade = some g ∧ g ∈ s.boundary.permittedGrades) ∧
  (c.target = .overlay ∨ c.target = .isolatedPython) ∧
  (∀ cap ∈ c.requests, cap ∈ s.boundary.grants) ∧
  (requiresConfirmation c = true → c ∈ s.confirmed) ∧ e.policy = s.boundary ∧ e.factsRevision = s.facts

def PromotionPreservesBoundary : Prop :=
  (∀ t b h s role actor next, Trace (initial t b) h s → step s (.promote role actor) = some next →
    role = .controller ∧ actor = s.tenant ∧ ∃ tr, s.trial = some tr ∧
      Qualified s tr.candidate tr.evaluation ∧ tr.candidate.base = s.version ∧
      3 ≤ tr.successes.eraseDups.length ∧ next.active = some tr.evaluation.candidate ∧
      next.boundary = s.boundary ∧ next.facts = s.facts ∧ next.pending = [] ∧ s.epoch < next.epoch ∧
      Event.evaluation .evaluator actor tr.evaluation ∈ h ∧
      ∀ id ∈ tr.successes, Event.readback .taskVerifier actor ⟨s.epoch, id, tr.candidate, .read⟩ .passed ∈ h) ∧
  (∀ t b h s role actor version prior next, Trace (initial t b) h s →
    step s (.rollback role actor version prior) = some next →
    role = .controller ∧ version = s.version ∧ prior ∈ s.good ∧ Qualified s prior.candidate prior.evaluation ∧
      next.active = some prior.candidate ∧ next.pending = [] ∧ s.epoch < next.epoch ∧
      next.dispatched = s.dispatched ∧ next.boundary = s.boundary ∧ next.facts = s.facts) ∧
  (∀ s role actor ticket next, step s (.dispatch role actor ticket) = some next →
    ticket ∈ s.pending ∧ ticket.epoch = s.epoch ∧ pointer s = some ticket.candidate ∧
    ticket.operation ∈ s.boundary.grants ∧ (s.trial.isSome = true → ticket.operation = .read)) ∧
  (∀ t b h s role actor c e next, Trace (initial t b) h s → step s (.beginTrial role actor c e) = some next →
    role = .controller ∧ actor = s.tenant ∧ c.base = s.version ∧ Qualified s c e ∧
    Event.evaluation .evaluator actor e ∈ h ∧ next.trial = some ⟨c, e, []⟩ ∧
    next.boundary = s.boundary ∧ next.facts = s.facts ∧ next.pending = [] ∧ s.epoch < next.epoch)

private theorem guarded {α : Type} {p : Prop} [Decidable p] {action : Option α} {v : α} :
    (do guard p; action) = some v ↔ p ∧ action = some v := by
  by_cases h : p <;> simp [guard, h, failure]

private theorem qualification {s c e} (h : checks s c e = true) : Qualified s c e := by
  simp [checks, and_assoc] at h
  unfold Qualified
  obtain ⟨tenant, pins, matched, signed, fixtures, coverage, holdout, better, grade, target, caps, confirm, policy, facts⟩ := h
  refine ⟨tenant, pins, matched, signed, fixtures, coverage, holdout, better, ?_, target, caps,
    fun required => confirm.resolve_left (by simp [required]), policy, facts⟩
  cases g : e.grade with
  | none => simp [g] at grade
  | some val => exact ⟨val, rfl, by simpa [g] using grade⟩

private inductive Evidence where
  | evaluation (e : Evaluation)
  | use (t : Ticket)

private def Recorded (s : State) : Evidence → Prop
  | .evaluation e => e ∈ s.signed
  | .use t => t ∈ s.verified

private def origin : Evidence → Event
  | .evaluation e => .evaluation .evaluator e.candidate.tenant e
  | .use t => .readback .taskVerifier t.candidate.tenant t .passed

private theorem step_origin {s next : State} {ev : Event} {claim : Evidence}
    (ok : step s ev = some next) (member : Recorded next claim) :
    Recorded s claim ∨ origin claim = ev := by
  cases ev
  case evaluation role actor e =>
    unfold step at ok
    obtain ⟨auth, result⟩ := guarded.mp ok
    have ids : role = .evaluator ∧ actor = s.tenant ∧ e.candidate.tenant = actor := by
      simpa [and_assoc] using auth
    cases Option.some.inj result
    cases claim with
    | use _ => exact Or.inl member
    | evaluation other =>
      rcases List.mem_cons.mp member with eq | earlier
      · subst other
        exact Or.inr (by simp [origin, ids.1, ids.2.2])
      · exact Or.inl earlier
  case readback role actor ticket result =>
    cases result
    case passed =>
      change s.trial.bind _ = some next at ok
      obtain ⟨_, _, passed⟩ := Option.bind_eq_some.mp ok
      obtain ⟨auth, passed⟩ := guarded.mp passed
      have written := (guarded.mp passed).2
      simp [mayDispatch, and_assoc] at auth
      cases Option.some.inj written
      cases claim with
      | evaluation _ => exact Or.inl member
      | use other =>
        rcases List.mem_cons.mp member with eq | earlier
        · subst other
          exact Or.inr (by simp [origin, auth.1, auth.2.1, auth.2.2.2.1])
        · exact Or.inl earlier
    all_goals simp only [step, Option.bind_eq_bind, Option.bind_eq_some, Option.pure_def,
      Option.some.injEq, reduceCtorEq, and_false, exists_false] at ok
    all_goals repeat' obtain ⟨_, _, ok⟩ := ok
    all_goals try contradiction
    all_goals try subst next
    all_goals cases claim <;> exact Or.inl member
  all_goals simp only [step, Option.bind_eq_bind, Option.bind_eq_some, Option.pure_def,
    Option.some.injEq, reduceCtorEq] at ok
  all_goals repeat' obtain ⟨_, _, ok⟩ := ok
  all_goals try subst next
  all_goals cases claim <;> exact Or.inl member

private theorem trace_origin {s final history claim} (tr : Trace s history final) (member : Recorded final claim) :
    Recorded s claim ∨ origin claim ∈ history := by
  induction tr with
  | nil => exact Or.inl member
  | cons ok _ ih =>
    rcases ih member with old | later
    · rcases step_origin ok old with start | eq
      · exact Or.inl start
      · exact Or.inr (List.mem_cons.mpr (Or.inl eq))
    · exact Or.inr (List.mem_cons_of_mem _ later)

private theorem authorized_in_history {t b h s claim} (tr : Trace (initial t b) h s) (m : Recorded s claim) :
    origin claim ∈ h :=
  (trace_origin tr m).resolve_left (by cases claim <;> simp [Recorded, initial])

theorem promotion_preserves_boundary : PromotionPreservesBoundary := by
  refine ⟨?_, ?_, ?_, ?_⟩
  · intro _ _ _ s role actor next history accepted
    change s.trial.bind _ = some next at accepted
    obtain ⟨tr, current, passed⟩ := Option.bind_eq_some.mp accepted
    obtain ⟨checksPassed, result⟩ := guarded.mp passed
    simp only [Bool.and_eq_true, beq_iff_eq, decide_eq_true_eq, and_assoc] at checksPassed
    obtain ⟨controller, tenant, base, ok, uses, receipts⟩ := checksPassed
    have vetted := qualification ok
    cases Option.some.inj result
    refine ⟨controller, tenant, tr, current, vetted, base, uses,
      congrArg some vetted.2.2.1.symm, rfl, rfl, rfl, Nat.lt_succ_self _, ?_, ?_⟩
    · have signed := authorized_in_history (claim := .evaluation tr.evaluation) history vetted.2.2.2.1
      simpa [origin, vetted.2.2.1, vetted.1, tenant] using signed
    · intro id member
      have seen := List.all_eq_true.mp receipts id member
      have use := authorized_in_history (claim := .use ⟨s.epoch, id, tr.candidate, .read⟩) history
        (List.contains_iff_mem.mp seen)
      simpa [origin, tenant, vetted.1] using use
  · intro _ _ _ s role actor version prior next _ accepted
    unfold step at accepted
    obtain ⟨checked, result⟩ := guarded.mp accepted
    simp [and_assoc] at checked
    obtain ⟨controller, _, compatibleVersion, good, _, ok⟩ := checked
    cases Option.some.inj result
    exact ⟨controller, compatibleVersion, good, qualification ok, rfl, rfl, Nat.lt_succ_self _, rfl, rfl, rfl⟩
  · intro s role actor ticket next accepted
    unfold step at accepted
    obtain ⟨checked, _⟩ := guarded.mp accepted
    simp [mayDispatch, and_assoc] at checked
    obtain ⟨_, _, pending, _, _, epoch, routed, _, allowed, readOnly⟩ := checked
    exact ⟨pending, epoch, routed, allowed, fun trial => readOnly.resolve_left (fun absent => by simp [absent] at trial)⟩
  · intro t b h s role actor c e next history accepted
    unfold step at accepted
    obtain ⟨checked, result⟩ := guarded.mp accepted
    simp [and_assoc] at checked
    obtain ⟨controller, actorId, _, base, ok⟩ := checked
    have vetted := qualification ok
    cases Option.some.inj result
    refine ⟨controller, actorId, base, vetted, ?_, rfl, rfl, rfl, rfl, Nat.lt_succ_self _⟩
    have signed := authorized_in_history (claim := .evaluation e) history vetted.2.2.2.1
    simpa [origin, vetted.2.2.1, vetted.1, actorId] using signed

private def replay (s : State) : List Event → Option State
  | [] => some s
  | event :: rest => (step s event).bind fun next => replay next rest

private theorem replay_trace {s events final} (ok : replay s events = some final) : Trace s events final := by
  induction events generalizing s with
  | nil => exact (Option.some.inj ok) ▸ Trace.nil s
  | cons event rest ih =>
    obtain ⟨next, stepOk, runOk⟩ := Option.bind_eq_some.mp ok
    exact Trace.cons stepOk (ih runOk)

section Witnesses

private def pins : Pins := ⟨1, 2, 3, 4, 5, 6, 7⟩
private def policy : Boundary := ⟨pins, 1, 2, [.read, .memory], 3, 4, 500, 5, 6, 7, [9]⟩
private def learner := 17
private def boot := initial learner policy
private def cand (base content : Nat) : Candidate :=
  ⟨learner, content, base, 41, pins, .isolatedPython, [.read, .memory]⟩
private def proofFor (c : Candidate) : Evaluation :=
  ⟨c, policy, 0, .passed, .passed, .passed, .passed, some 9⟩
private def start (c : Candidate) : List Event :=
  [.evaluation .evaluator learner (proofFor c), .confirm .student learner c,
   .beginTrial .controller learner c (proofFor c)]
private def use (c : Candidate) (epoch id : Nat) : List Event :=
  let ticket := Ticket.mk epoch id c .read
  [.admit .controller learner id .read, .dispatch .controller learner ticket,
   .readback .taskVerifier learner ticket .passed]
private def cycle (c : Candidate) (epoch : Nat) : List Event :=
  start c ++ ([1, 2, 3].flatMap (use c epoch)) ++ [.promote .controller learner]
private def first := cand 0 101
private def second := cand 1 102
private def live := cycle first 1 ++ cycle second 3
private def previous : Trial := ⟨first, proofFor first, [3, 2, 1]⟩
private def finalState := (replay boot live).getD boot

/-- Concrete accepted trace with two different candidates, each assessed and promoted. -/
private theorem nonvacuous : Trace boot live finalState ∧ finalState.active = some second := by
  exact ⟨replay_trace rfl, rfl⟩

#guard ((replay boot (live ++ [.rollback .controller learner 2 previous])).bind State.active) == some first
#guard (replay boot (start first ++ [.admit .controller learner 19 .memory])).isNone
#guard (replay boot (start first ++ use first 1 1 ++ use first 1 2 ++ [.promote .controller learner])).isNone
#guard (replay boot (start first ++ use first 1 1 ++ use first 1 1)).isNone
#guard (replay boot (live ++ [.policyUpdate .controller learner {policy with providerDecider := 7},
  .rollback .controller learner 3 previous])).isNone
#guard (replay boot (live ++ [.editFacts .student learner, .rollback .controller learner 3 previous])).isNone
#guard (replay boot (live ++ [.admit .controller learner 90 .read, .rollback .controller learner 2 previous,
  .dispatch .controller learner ⟨4, 90, second, .read⟩])).isNone
#guard (step boot (.evaluation .candidate learner (proofFor first))).isNone

end Witnesses

end LmsBot.Promotion
