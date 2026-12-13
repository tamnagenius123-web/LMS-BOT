import Lean.Replay
import Lean.Util.CollectAxioms

open Lean

/-- Recheck project declarations against the published Lean/Std kernel environment.
    Project modules are identified by their defining module, including private helpers. -/
private def replayProject : IO (Environment × Environment) := do
  let imported ← importModules #[{ module := `LmsBot.All }] {}
  let base ← importModules #[{ module := `Lean }, { module := `Std }] {}
  let mut constants : Std.HashMap Name ConstantInfo := {}
  for name in imported.allImportedModuleNames do
    if (`LmsBot).isPrefixOf name then
      let some index := imported.getModuleIdx? name | throw <| IO.userError s!"missing module {name}"
      for decl in imported.header.moduleData[index]!.constants do
        constants := constants.insert decl.name decl
  if constants.isEmpty then throw <| IO.userError "no project declarations to replay"
  return (imported, ← Lean.Environment.replay constants base)

private def audit (env : Environment) (name : Name) : IO (Array String) := do
  let (_, state) := ((CollectAxioms.collect name).run env).run {}
  let allowed := #[`propext, `Classical.choice, `Quot.sound]
  for ax in state.axioms do
    unless allowed.contains ax do throw <| IO.userError s!"{name} uses unapproved axiom {ax}"
  IO.println s!"{name}: axioms {state.axioms}"
  return (state.axioms.map Name.toString).qsort (· < ·)

/-- Arguments come in pairs: declaration of the pinned proposition, theorem or '-'. -/
def main (args : List String) : IO Unit := do
  initSearchPath (← findSysroot)
  let (imported, env) ← replayProject
  if args.isEmpty || args.length % 2 != 0 then throw <| IO.userError "expected statement/proof pairs"
  for i in [:args.length / 2] do
    let raw := args[2 * i]!
    let proof := args[2 * i + 1]!
    let name := raw.toName
    let some (.defnInfo statement) := env.find? name | throw <| IO.userError s!"missing proposition definition {raw}"
    unless statement.type == .sort .zero do throw <| IO.userError s!"{raw} must be a closed Prop"
    let _ ← audit env name
    if proof != "-" then
      let some (.thmInfo thm) := env.find? proof.toName | throw <| IO.userError s!"missing theorem {proof}"
      unless thm.type == mkConst name do throw <| IO.userError s!"{proof} does not prove the pinned {raw}"
      let axioms ← audit env proof.toName
      let some index := imported.getModuleIdxFor? proof.toName | throw <| IO.userError s!"missing module for {proof}"
      let record := Json.mkObj [
        ("statement", toJson raw), ("proof", toJson proof),
        ("proofModule", toJson imported.allImportedModuleNames[index]!.toString),
        ("statementBody", toJson (reprStr statement.value)), ("transitiveAxioms", toJson axioms)]
      IO.println s!"FM07_AUDIT {record.compress}"
