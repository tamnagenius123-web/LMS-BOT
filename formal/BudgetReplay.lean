import Lean.Data.Json
import LmsBot.Budget

open Lean LmsBot.Budget

namespace BudgetReplay

-- Check arity as well as required keys: a per-event unit override would
-- otherwise be silently ignored by Lean's derived structure decoder.
def fields (j : Json) (keys : List String) : Except String Unit := do
  let obj ← j.getObj?
  unless obj.size == keys.length && keys.all (fun k => (j.getObjVal? k).isOk) do
    throw "unexpected or missing trace field"

def id (j : Json) (k : String) : Except String Nat := do
  let n : Nat ← j.getObjValAs? Nat k
  if n ≤ 9007199254740991 then return n else throw "unsafe JSON integer"

def natural (digits : String) : Except String Nat := do
  let some n := digits.toNat? | throw "expected integer NanoUSD string"
  if toString n == digits then return n else throw "noncanonical NanoUSD string"

def nanoUSD (unit : String) (j : Json) : Except String Nat := do
  let digits ← j.getStr?
  if unit == "NanoUSD" then return ← natural digits
  match digits.splitOn "." with
  | [whole] => return (← natural whole) * 1000000000
  | [whole, frac] =>
    unless 0 < frac.length && frac.length ≤ 9 && frac.toList.all Char.isDigit do
      throw "inexact or invalid USD fraction"
    let some n := frac.toNat? | throw "invalid USD fraction"
    return (← natural whole) * 1000000000 + n * 10 ^ (9 - frac.length)
  | _ => throw "invalid USD decimal"

def observe (outcome : String) (during : Option Nat) (s : State) : Json :=
  Json.arr #[toJson outcome, toJson (during.map toString), toJson (toString (exposure s)), toJson s.frozen]

def replay (sample : Json) : Except String (Array Json) := do
  fields sample ["version", "unit", "initial", "events"]
  let unit ← sample.getObjValAs? String "unit"
  unless (← sample.getObjValAs? Nat "version") == 1 && (unit == "NanoUSD" || unit == "USD") do
    throw "unsupported trace version or unit"
  let start ← sample.getObjVal? "initial"
  fields start ["tenant", "user", "task", "day", "cap"]
  let tenant ← id start "tenant"
  let user ← id start "user"
  let task ← id start "task"
  let mut s := initial (← id start "day") (← nanoUSD unit (← start.getObjVal? "cap"))
  let mut out := #[]
  for event in (← (← sample.getObjVal? "events").getArr?) do
    fields event ["kind", "day", "attempt", "bound", "actual"]
    unless (← event.getObjValAs? String "kind") == "paid.call" do throw "unknown formal trace event"
    let day ← id event "day"
    let key : LmsBot.ActionTrace.Attempt := ⟨tenant, user, task, ← id event "attempt"⟩
    let bound ← nanoUSD unit (← event.getObjVal? "bound")
    let raw ← event.getObjVal? "actual"
    let actual ← if raw == Json.null then pure none else some <$> nanoUSD unit raw
    if day != s.day then
      s ← (account s (.rollover day)).elim (.error "invalid day order") .ok
    match reserve s key bound with
    | none => out := out.push (observe "refused" none s)
    | some reserved =>
      let during := exposure reserved
      match actual with
      | none =>
        s ← (account reserved (.unknown key)).elim (.error "missing new hold") .ok
        out := out.push (observe "unknown" (some during) s)
      | some charge =>
        s ← (settle reserved key charge).elim (.error "settlement refused") .ok
        out := out.push (observe (if charge > bound then "overrun" else "settled") (some during) s)
  return out

end BudgetReplay

def main : IO Unit := do
  let input ← (← IO.getStdin).getLine
  let traces ← IO.ofExcept (do (← Json.parse input).getArr?)
  let results := traces.map fun t => match BudgetReplay.replay t with
    | .ok rows => Json.mkObj [("observations", toJson rows)]
    | .error reason => Json.mkObj [("error", toJson reason)]
  IO.println (toJson results).compress
