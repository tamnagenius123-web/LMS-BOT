import Lean.Data.Json
import LmsBot.Budget

open Lean LmsBot.Budget

private structure Inputs where
  first : Nat
  second : Nat
  decimalCap : Nat
  cap : Nat
  heldBound : Nat
  lowCap : Nat
  nextBound : Nat
  actual : Nat
  deriving FromJson

private def readback (inputs : Inputs) : Except String Json := do
  let ⟨first, second, decimalCap, cap, heldBound, lowCap, nextBound, actual⟩ := inputs
  let k : LmsBot.ActionTrace.Attempt := ⟨1, 1, 1, 1⟩
  let k2 : LmsBot.ActionTrace.Attempt := ⟨1, 1, 1, 2⟩
  let some booked := reserve (initial 1 decimalCap) k first | throw "first decimal admission"
  let some paid := settle booked k first | throw "first decimal settlement"
  let some exact := reserve paid k2 second | throw "second decimal admission"

  let k3 : LmsBot.ActionTrace.Attempt := ⟨1, 1, 1, 3⟩
  let some decimalPaid := settle exact k2 second | throw "second decimal settlement"

  let some pending := reserve (initial 1 cap) k heldBound | throw "prior-day admission"
  let some unknown := account pending (.unknown k) | throw "unknown outcome"
  let some tomorrow := account unknown (.rollover 2) | throw "rollover"
  let some lower := account tomorrow (.setCap lowCap) | throw "set model cap"
  let some late := settle lower k actual | throw "late original receipt"
  let some repeated := settle late k actual | throw "duplicate original receipt"
  return Json.mkObj [
    ("decimalExposure", toJson (toString (exposure exact))),
    ("decimalAfter", toJson (toString (exposure decimalPaid))),
    ("decimalExtraRefused", toJson (reserve decimalPaid k3 1).isNone),
    ("carried", toJson (toString (carried lower.day lower.pending))),
    ("frozen", toJson lower.frozen),
    ("canReserve", toJson (reserve lower k2 nextBound).isSome),
    ("lateExposure", toJson (toString (exposure late))),
    ("duplicateUnchanged", toJson (repeated == late)),
    ("receiptCount", toJson repeated.receipts.length),
    ("conflictingDuplicateRefused", toJson (settle repeated k (actual + 1)).isNone)]

def main (args : List String) : IO Unit := do
  let [input] := args | throw (IO.userError "expected the NanoUSD scenario")
  let result := do readback (← fromJson? (← Json.parse input))
  IO.println (← IO.ofExcept result).compress
