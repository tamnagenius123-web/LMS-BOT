import Lean.Data.Json
import LmsBot.ActionTrace

open Lean LmsBot.ActionTrace

private structure ChoiceCase where
  name : String
  operation : String
  offered : Nat
  selected : Nat
  issuedEpoch : Nat
  currentEpoch : Nat
  deriving FromJson

private structure RequestCase where
  name : String
  operation : String
  revokeAfterAudit : Bool
  permissions : List Bool
  deriving FromJson

private structure Fixture where
  choices : List ChoiceCase
  requests : List RequestCase
  deriving FromJson

private def operation (name : String) : Except String Operation :=
  match name with
  | "read" => .ok .read
  | "submit" => .ok .submit
  | _ => .error "unknown action fixture operation"

private def authority (epoch : Nat) (allowed : Bool) : Authority :=
  ⟨1, 2, epoch, 3, 4, 5, allowed, none⟩

private def grant (a : Authority) (digest : Nat) (op : Operation) : Grant :=
  ⟨⟨1, 2, 3, 4⟩, digest, op, a⟩

private def choiceAccepted (c : ChoiceCase) : Except String Bool := do
  let issued := authority c.issuedEpoch true
  let offered := grant issued c.offered (← operation c.operation)
  let start := initial issued
  let some admitted := step start (.admit offered) | return false
  let current ← if c.currentEpoch == c.issuedEpoch then pure admitted else
    match step admitted (.rotate (authority c.currentEpoch true)) with
    | some next => pure next
    | none => throw "invalid control epoch transition"
  return (step current (.dispatch { offered with digest := c.selected })).isSome

private def handoffs (c : RequestCase) : Except String (List Bool) := do
  let op ← operation c.operation
  let mut state := initial (authority 0 false)
  let mut out := #[]
  for permission in c.permissions do
    if state.authority.readAllowed != permission then
      let some next := step state (.rotate (authority (state.authority.controlEpoch + 1) permission))
        | throw "invalid permission transition"
      state := next
    let g := grant state.authority 7 op
    if let some admitted := step state (.admit g) then state := admitted
    if c.revokeAfterAudit then
      let some revoked := step state (.rotate (authority (state.authority.controlEpoch + 1) false))
        | throw "invalid in-flight revocation"
      state := revoked
    let sent := step state (.dispatch g)
    out := out.push sent.isSome
    if let some next := sent then state := next
  return out.toList

def main : IO Unit := do
  let input ← (← IO.getStdin).getLine
  let result : Except String Json := do
    let f : Fixture ← fromJson? (← Json.parse input)
    return Json.mkObj [("choices", toJson (← f.choices.mapM choiceAccepted)),
      ("handoffs", toJson (← f.requests.mapM handoffs))]
  IO.println (← IO.ofExcept result).compress
