import Lean.Data.Json
import LmsBot.Budget

open Lean LmsBot.Budget

namespace BudgetReplay

structure Call where
  day : Nat
  id : Nat
  bound : Nat
  actual : Option Nat
  deriving FromJson

structure Scenario where
  cap : Nat
  calls : Array Call
  deriving FromJson

/-- The fixture uses dyadic USD amounts so SQLite REAL and integer NanoUSD
represent the same inputs exactly. The Lean side retains NanoUSD internally. -/
def quarter : Nat := 250000000

def asQuarters (amount : Nat) : Except String Nat :=
  if amount % quarter = 0 then .ok (amount / quarter) else .error "sub-quarter exposure in exact replay"

def observe (outcome : String) (during : Option Nat) (s : State) : Except String Json := do
  let atDispatch ← during.mapM asQuarters
  return Json.arr #[toJson outcome, toJson atDispatch, toJson (← asQuarters (exposure s)), toJson s.frozen]

def replay (sample : Scenario) : Except String (Array Json) := do
  let mut s := initial 1 (sample.cap * quarter)
  let mut out := #[]
  for call in sample.calls do
    if call.day != s.day then
      s ← (account s (.rollover call.day)).elim (.error "invalid day order") .ok
    let key : LmsBot.ActionTrace.Attempt := ⟨1, 1, 1, call.id⟩
    match reserve s key (call.bound * quarter) with
    | none => out := out.push (← observe "refused" none s)
    | some reserved =>
      let during := exposure reserved
      match call.actual with
      | none =>
        s ← (account reserved (.unknown key)).elim (.error "missing new hold") .ok
        out := out.push (← observe "unknown" (some during) s)
      | some actual =>
        s ← (settle reserved key (actual * quarter)).elim (.error "settlement refused") .ok
        let outcome := if actual > call.bound then "overrun" else "settled"
        out := out.push (← observe outcome (some during) s)
  return out

end BudgetReplay

def main : IO Unit := do
  let line ← (← IO.getStdin).getLine
  let result := do
    let json ← Json.parse line
    let samples ← fromJson? (α := Array BudgetReplay.Scenario) json
    samples.mapM BudgetReplay.replay
  let output ← IO.ofExcept result
  IO.println (toJson output).compress
