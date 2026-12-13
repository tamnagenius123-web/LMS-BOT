import Lean.Data.Json
import LmsBot.Budget

open Lean LmsBot

namespace GuardedAttempt

/-- One tenant-scoped logical request ID. Each reservation has a fresh physical ID in the budget. -/
structure Binding where
  digest : Nat
  route : Nat
  connection : Nat
  credential : Nat
  bound : Nat
  deriving DecidableEq, FromJson

inductive Slot where
  | vacant
  | checking (binding : Binding)
  | unsent (binding : Binding)
  | sent (binding : Binding)
  deriving DecidableEq

inductive Admission where | start | replay | conflict deriving DecidableEq

def admission (slot : Slot) (b : Binding) : Admission :=
  match slot with
  | .vacant => .start
  | .unsent old => if old = b then .start else .conflict
  | .checking old | .sent old => if old = b then .replay else .conflict

theorem unsent_resume_iff (old b : Binding) : admission (.unsent old) b = .start ↔ old = b := by
  by_cases h : old = b <;> simp [admission, h]

theorem sent_cannot_restart (old b : Binding) : admission (.sent old) b ≠ .start := by
  by_cases h : old = b <;> simp [admission, h]

theorem checking_cannot_restart (old b : Binding) : admission (.checking old) b ≠ .start := by
  by_cases h : old = b <;> simp [admission, h]

structure Ledger where
  book : Budget.State
  slot : Slot := .vacant
  serial : Nat := 0
  sends : Nat := 0

private def physical (n : Nat) : ActionTrace.Attempt := ⟨1, 1, 1, n⟩

def beginCheck (s : Ledger) (b : Binding) : Option Ledger := do
  guard (admission s.slot b = .start)
  let next := s.serial + 1
  let book ← Budget.reserve s.book (physical next) b.bound
  return { s with book, serial := next, slot := .checking b }

/-- The flag is the counter's pre-transport decision. A denied or failed check takes the false branch. -/
def finishCheck (s : Ledger) (authorized : Bool) : Option Ledger := do
  let .checking b := s.slot | none
  if authorized then return { s with slot := .sent b, sends := s.sends + 1 }
  let book ← Budget.settle s.book (physical s.serial) 0
  return { s with book, slot := .unsent b }

theorem cancellation_preserves_sends {s t : Ledger} (h : finishCheck s false = some t) : t.sends = s.sends := by
  cases slot : s.slot <;> simp [finishCheck, slot] at h
  cases e : Budget.settle s.book (physical s.serial) 0 <;> simp [e] at h
  cases h
  rfl

theorem sent_cannot_cancel (s : Ledger) (b : Binding) (h : s.slot = .sent b) : finishCheck s false = none := by
  simp [finishCheck, h]

structure Input where
  binding : Binding
  gate : String
  actual : Option Nat
  deriving FromJson

private def call (s : Ledger) (i : Input) : Except String (String × Ledger) := do
  match admission s.slot i.binding with
  | .conflict => return ("conflict", s)
  | .replay => return ("replay", s)
  | .start =>
    let some pending := beginCheck s i.binding | return ("budget", s)
    unless ["allow", "deny", "error"].contains i.gate do throw "unknown gate input"
    let some checked := finishCheck pending (i.gate == "allow") | throw "gate transition failed"
    if i.gate != "allow" then return ("unsent", checked)
    let key := physical checked.serial
    match i.actual with
    | none =>
      let some book := Budget.account checked.book (.unknown key) | throw "unknown outcome without hold"
      return ("unknown", { checked with book })
    | some actual =>
      let some book := Budget.settle checked.book key actual | throw "settlement without hold"
      return ("settled", { checked with book })

def replay (calls : Array Input) : Except String (Array Json) := do
  let mut s : Ledger := { book := Budget.initial 1 4000000000 }
  let mut rows := #[]
  for i in calls do
    let (outcome, next) ← call s i
    s := next
    rows := rows.push (Json.arr #[toJson outcome, toJson s.sends, toJson (Budget.exposure s.book),
      toJson s.book.receipts.length, toJson s.book.pending.length])
  return rows

end GuardedAttempt

def main : IO Unit := do
  let input ← (← IO.getStdin).getLine
  let result := do
    let traces : Array (Array GuardedAttempt.Input) ← fromJson? (← Json.parse input)
    traces.mapM GuardedAttempt.replay
  IO.println (toJson (← IO.ofExcept result)).compress
