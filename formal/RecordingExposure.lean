import Lean.Data.Json
import LmsBot.Budget

open Lean LmsBot.Budget
open LmsBot.ActionTrace (Attempt Grant)

private structure Inputs where
  cap : Nat
  ratePerSecond : Nat
  firstSeconds : Nat
  tooLargeSeconds : Nat
  fittingSeconds : Nat
  fittingActual : Nat
  lateActual : Nat
  deriving FromJson

private def readback (i : Inputs) : Except String Json := do
  let first : Attempt := ⟨1, 1, 1, 1⟩
  let second : Attempt := ⟨1, 1, 1, 2⟩
  let grant : Grant := ⟨first, 1, .read, ⟨1, 1, 1, 1, 1, 1, true, none⟩⟩
  let start := initial 1 i.cap
  let quote := i.firstSeconds * i.ratePerSecond
  let some (_, booked) := reserveQuoted (fun _ _ => some quote) start grant | throw "first quote refused"
  let some unknown := account booked (.unknown first) | throw "unknown was refused"
  let fitting := i.fittingSeconds * i.ratePerSecond
  let some next := reserve unknown second fitting | throw "fitting chunk after unknown was refused"
  let some paid := settle next second i.fittingActual | throw "second settlement was refused"
  let some late := settle paid first i.lateActual | throw "late settlement was refused"
  let some duplicate := settle late first i.lateActual | throw "repeated settlement was refused"
  return Json.mkObj [
    ("firstHeld", toJson (exposure booked)),
    ("overCapAdmissible", toJson (reserve booked second (i.tooLargeSeconds * i.ratePerSecond)).isSome),
    ("concurrentFitsLedger", toJson (reserve booked second fitting).isSome),
    ("unknownExposure", toJson (exposure unknown)),
    ("repeatAdmissible", toJson (reserve unknown first quote).isSome),
    ("atSecondDispatch", toJson (exposure next)),
    ("afterSecond", toJson (exposure paid)),
    ("afterLate", toJson (exposure late)),
    ("receiptCount", toJson late.receipts.length),
    ("duplicateUnchanged", toJson (duplicate == late)),
    ("unpricedAdmissible", toJson (reserveQuoted (fun _ _ => none) start grant).isSome)]

def main (args : List String) : IO Unit := do
  let [input] := args | throw (IO.userError "expected recording exposure inputs")
  let result := do readback (← fromJson? (← Json.parse input))
  IO.println (← IO.ofExcept result).compress
