import LmsBot.ActionTrace

namespace LmsBot.Budget

open ActionTrace (Attempt Grant Authority)

/-- All monetary quantities are integer NanoUSD after conservative conversion.
One book protects one student across routes and keys. Day IDs are ordered
Asia/Seoul admission days supplied by the trusted clock. -/
structure Hold where
  attempt : Attempt
  day : Nat
  bound : Nat
  deriving DecidableEq, Repr

structure Receipt where
  hold : Hold
  actual : Nat
  deriving DecidableEq, Repr

structure State where
  day : Nat
  cap : Nat
  settled : Nat
  pending : List Hold
  receipts : List Receipt
  frozen : Bool
  deriving DecidableEq, Repr

def initial (day cap : Nat) : State := ⟨day, cap, 0, [], [], false⟩

def outstanding : List Hold → Nat
  | [] => 0
  | h :: tail => h.bound + outstanding tail

def held (day : Nat) : List Hold → Nat
  | [] => 0
  | h :: tail => (if h.day = day then h.bound else 0) + held day tail

def carried (day : Nat) : List Hold → Nat
  | [] => 0
  | h :: tail => (if h.day = day then 0 else h.bound) + carried day tail

theorem split_exposure (day : Nat) (pending : List Hold) :
    outstanding pending = held day pending + carried day pending := by
  induction pending with
  | nil => rfl
  | cons h tail ih =>
    by_cases eq : h.day = day <;> simp [held, carried, outstanding, eq, ih] <;> omega

def exposure (s : State) : Nat := s.settled + outstanding s.pending

/-- Look up and consume a reservation in a single pure transition. -/
def removeHold (key : Attempt) : List Hold → Option (Hold × List Hold)
  | [] => none
  | h :: tail =>
    if h.attempt = key then some (h, tail)
    else (removeHold key tail).map fun (found, rest) => (found, h :: rest)

theorem removeHold_accounts {k hs h rest} (got : removeHold k hs = some (h, rest)) :
    h.attempt = k ∧ outstanding hs = h.bound + outstanding rest := by
  induction hs generalizing h rest with
  | nil => simp [removeHold] at got
  | cons x xs ih =>
    by_cases hit : x.attempt = k
    · simp [removeHold, hit] at got
      obtain ⟨rfl, rfl⟩ := got
      exact ⟨hit, rfl⟩
    · cases found : removeHold k xs with
      | none => simp [removeHold, hit, found] at got
      | some pair =>
        rcases pair with ⟨y, ys⟩
        simp [removeHold, hit, found] at got
        obtain ⟨rfl, rfl⟩ := got
        obtain ⟨id, amount⟩ := ih found
        exact ⟨id, by simp only [outstanding]; omega⟩

def fresh (s : State) (key : Attempt) : Bool :=
  !(s.pending.any fun h => h.attempt == key) &&
    !(s.receipts.any fun r => r.hold.attempt == key)

def reserve (s : State) (key : Attempt) (bound : Nat) : Option State :=
  if !s.frozen && fresh s key && decide (0 < bound ∧ exposure s + bound ≤ s.cap)
  then some { s with pending := ⟨key, s.day, bound⟩ :: s.pending } else none

/-- Receipt input comes from an authenticated billing boundary. A settlement
records actual exposure even if the provider disproves its upper bound. -/
def settle (s : State) (key : Attempt) (actual : Nat) : Option State :=
  match removeHold key s.pending with
  | none =>
    if s.receipts.any fun r => r.hold.attempt == key && r.actual == actual then some s else none
  | some (h, rest) => some { s with
      pending := rest, receipts := ⟨h, actual⟩ :: s.receipts,
      settled := s.settled + (if h.day = s.day then actual else 0),
      frozen := s.frozen || decide (h.bound < actual) }

inductive Accounting where
  | settle (key : Attempt) (actual : Nat)
  | unknown (key : Attempt)
  | rollover (nextDay : Nat)
  | setCap (nextCap : Nat)
  deriving DecidableEq, Repr

def account (s : State) : Accounting → Option State
  | .settle k n => settle s k n
  | .unknown k => if s.pending.any (fun h => h.attempt == k) then some s else none
  | .rollover d => if s.day < d then some { s with day := d, settled := 0 } else none
  | .setCap cap => some { s with cap, frozen := s.frozen || decide (cap < exposure s) }

def Safe (s : State) : Prop := s.frozen = false → exposure s ≤ s.cap

theorem reserve_safe {s t key bound} (ok : reserve s key bound = some t) :
    Safe t ∧ (⟨key, s.day, bound⟩ : Hold) ∈ t.pending := by
  unfold reserve at ok
  split at ok
  next h =>
    cases ok
    simp only [Bool.and_eq_true, decide_eq_true_eq] at h
    exact ⟨fun _ => by simp only [exposure, outstanding] at *; omega, List.mem_cons_self⟩
  next => contradiction

theorem settle_safe {s t key actual} (safe : Safe s) (ok : settle s key actual = some t) : Safe t := by
  cases found : removeHold key s.pending with
  | none =>
    unfold settle at ok
    simp only [found] at ok
    split at ok
    · cases ok; exact safe
    · contradiction
  | some pair =>
    rcases pair with ⟨h, rest⟩
    simp only [settle, found, Option.some.injEq] at ok
    subst t
    intro active
    simp only [Bool.or_eq_false_iff, decide_eq_false_iff_not] at active
    have before := safe active.1
    have cost := (removeHold_accounts found).2
    simp only [exposure] at *
    split <;> omega

theorem account_safe {s e t} (safe : Safe s) (ok : account s e = some t) : Safe t := by
  cases e with
  | settle k n => exact settle_safe safe ok
  | unknown k =>
    simp only [account] at ok
    split at ok
    · cases ok; exact safe
    · contradiction
  | rollover d =>
    simp only [account] at ok
    split at ok
    · cases ok
      intro active
      have h := safe active
      simp only [exposure] at *
      omega
    · contradiction
  | setCap cap =>
    simp only [account, Option.some.injEq] at ok
    subst t
    intro active
    simp only [Bool.or_eq_false_iff, decide_eq_false_iff_not] at active
    exact Nat.le_of_not_lt active.2

theorem frozen_no_new_admission (s : State) (key : Attempt) (bound : Nat) (f : s.frozen = true) :
    reserve s key bound = none := by simp [reserve, f]

/-- Authenticated, conservatively converted provider upper bounds. The trusted
adapter keys each quote by admission day and the exact grant (including operation
digest and route revision). An unknown maximum has no quote. -/
abbrev PriceBook := Nat → Grant → Option Nat

def reserveQuoted (prices : PriceBook) (s : State) (g : Grant) : Option (Nat × State) := do
  let bound ← prices s.day g
  let t ← reserve s g.attempt bound
  pure (bound, t)

theorem quote_binding {prices s g n t} (ok : reserveQuoted prices s g = some (n, t)) :
    prices s.day g = some n ∧ reserve s g.attempt n = some t := by
  cases quote : prices s.day g with
  | none => simp [reserveQuoted, quote] at ok
  | some m =>
    cases grant : reserve s g.attempt m with
    | none => simp [reserveQuoted, quote, grant] at ok
    | some u =>
      simp [reserveQuoted, quote, grant] at ok
      obtain ⟨rfl, rfl⟩ := ok
      exact ⟨rfl, grant⟩

/-- Local linearization model. Dispatch has both checks at the same boundary.
The accepted history contains all control and dispatch events in chronological
order. External work, provider receipt authentication and correct native-credit
conversion are environmental assumptions. Freeze is sticky in this model.
The current TS REAL-valued counter resets the day; cross-day carry and durable
per-attempt receipts are BK04/FM03 targets, not observed TS conformance. -/
inductive Run (prices : PriceBook) (a : Authority) (day cap : Nat) :
    List ActionTrace.Event → ActionTrace.State → State → Prop where
  | start : Run prices a day cap [] (ActionTrace.initial a) (initial day cap)
  | admit {p s b g t} : Run prices a day cap p s b → ActionTrace.step s (.admit g) = some t →
      Run prices a day cap (p ++ [.admit g]) t b
  | rotate {p s b v t} : Run prices a day cap p s b → ActionTrace.step s (.rotate v) = some t →
      Run prices a day cap (p ++ [.rotate v]) t b
  | dispatch {p s b g t u n} : Run prices a day cap p s b → ActionTrace.step s (.dispatch g) = some t →
      reserveQuoted prices b g = some (n, u) → Run prices a day cap (p ++ [.dispatch g]) t u
  | account {p s b e u} : Run prices a day cap p s b → account b e = some u → Run prices a day cap p s u

theorem run_invariants {prices a d c p s b} (run : Run prices a d c p s b) : ActionTrace.Run a p s ∧ Safe b := by
  induction run with
  | start => exact ⟨.start, by simp [Safe, exposure, initial, outstanding]⟩
  | admit _ authorized ih => exact ⟨.next ih.1 authorized, ih.2⟩
  | rotate _ authorized ih => exact ⟨.next ih.1 authorized, ih.2⟩
  | dispatch _ authorized billed ih => exact ⟨.next ih.1 authorized, (reserve_safe (quote_binding billed).2).1⟩
  | account _ update ih => exact ⟨ih.1, account_safe ih.2 update⟩

def GovernedExecutionPreservesExposure : Prop :=
  ∀ {prices a d c past s b}, Run prices a d c past s b →
    ActionTrace.AuditOrder past ∧
    (b.frozen = false → b.settled + held b.day b.pending + carried b.day b.pending ≤ b.cap) ∧
    (∀ (g : Grant) t u n, ActionTrace.step s (.dispatch g) = some t →
      reserveQuoted prices b g = some (n, u) →
      ActionTrace.Event.admit g ∈ past ∧ ActionTrace.allowed s.authority g = true ∧
      g.attempt ∉ s.dispatched ∧ prices b.day g = some n ∧ (⟨g.attempt, b.day, n⟩ : Hold) ∈ u.pending)

theorem governed_execution_preserves_exposure : GovernedExecutionPreservesExposure := by
  intro prices a d c past s b run
  obtain ⟨actions, safe⟩ := run_invariants run
  refine ⟨ActionTrace.audit_order actions, ?_, ?_⟩
  · intro live
    have h := safe live
    unfold exposure at h
    rw [split_exposure b.day b.pending] at h
    omega
  · intro g t u n ok billed
    obtain ⟨earlier, current, freshAttempt, _⟩ := ActionTrace.dispatch_authorized actions ok
    obtain ⟨quote, debit⟩ := quote_binding billed
    exact ⟨earlier, current, freshAttempt, quote, (reserve_safe debit).2⟩

/- Kernel-checked, independently specified expected states. These integer
examples use units of NanoUSD; scaling every amount preserves the cases. -/
private def reader : Authority := ⟨1, 2, 3, 4, 5, 6, true, none⟩
private def readKey : Attempt := ⟨1, 2, 7, 1⟩
private def nextKey : Attempt := ⟨1, 2, 7, 2⟩
private def readGrant : Grant := ⟨readKey, 70, .read, reader⟩
private def testPrices : PriceBook := fun d g => if d = 1 ∧ g = readGrant then some 4 else none
private def admittedAction : ActionTrace.State := ⟨reader, [readGrant], []⟩
private def sentAction : ActionTrace.State := ⟨reader, [readGrant], [readKey]⟩
private def fourHeld : State := ⟨1, 5, 0, [⟨readKey, 1, 4⟩], [], false⟩

theorem permitted_paid_trace_exists :
    Run testPrices reader 1 5 [.admit readGrant, .dispatch readGrant] sentAction fourHeld :=
  Run.dispatch (t := sentAction) (u := fourHeld) (n := 4)
    (Run.admit (t := admittedAction) Run.start rfl) rfl rfl

example : ActionTrace.step sentAction (.dispatch readGrant) = none := by decide
private def enrolled : Authority := { reader with attendanceOptIn := some ⟨1, 42⟩ }
private def attend (term course : Nat) : Grant := ⟨readKey, 72, .attendance ⟨term, course⟩, enrolled⟩
example : ActionTrace.allowed enrolled (attend 1 42) = true := by decide
example : ActionTrace.allowed enrolled (attend 1 43) = false := by decide
example : ActionTrace.allowed enrolled (attend 2 42) = false := by decide
example : ActionTrace.allowed { reader with modelRevision := 9 } readGrant = false := by decide
example : reserveQuoted (fun _ _ => none) (initial 1 5) readGrant = none := by decide
example : ActionTrace.step admittedAction (.dispatch { readGrant with digest := 71 }) = none := by decide
example : (do
    let s ← ActionTrace.step admittedAction (.rotate { reader with controlEpoch := 4 })
    ActionTrace.step s (.dispatch readGrant)) = none := by decide

example : account fourHeld (.unknown readKey) = some fourHeld := by decide
example : reserve fourHeld readKey 1 = none := by decide
example : (do
    let s ← account fourHeld (.unknown readKey)
    let next ← account s (.rollover 2)
    reserve next nextKey 2) = none := by decide

example : (do
    let next ← account fourHeld (.rollover 2)
    let paid ← settle next readKey 3
    let same ← settle paid readKey 3
    pure (same.settled, exposure same, same.receipts)) =
    some (0, 0, [⟨⟨readKey, 1, 4⟩, 3⟩]) := by decide

example : (do
    let low ← account fourHeld (.setCap 3)
    pure (low.frozen, exposure low, reserve low nextKey 1)) = some (true, 4, none) := by decide
example : (do
    let over ← settle fourHeld readKey 6
    pure (over.frozen, over.settled, reserve over nextKey 1)) = some (true, 6, none) := by decide

end LmsBot.Budget
