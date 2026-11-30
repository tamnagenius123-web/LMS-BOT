import Lean.Data.Json
import LmsBot.MemoryRestore

open Lean LmsBot.Memory

private def actor : Scope := ⟨1, 1, 1⟩
private def source : Key := ⟨actor, .source, 1⟩
private def note : Key := ⟨actor, .learner, 1⟩
private def hypothesis : Key := ⟨actor, .learner, 2⟩
private def copyKey : Key := ⟨actor, .derived, 1⟩

private def applyEvent (s : State) (e : Event) : Except String State :=
  ((step s e).map Prod.fst).elim (.error "fixture transition refused") .ok

private def pack (s : State) (reader : Scope) (generation : Nat) (pins : List Pin) : Option (List Nat) :=
  (step s (.consume .pack reader ⟨reader, generation, pins⟩)).map fun r => r.2.map Item.value

private def observations : Except String Json := do
  let proposed ← [Event.write .sourceIndexer actor source 0 62 100 0 [],
    .write .student actor note 0 40 100 0 [], .confirm actor ⟨⟨note, 1⟩, 0, 40⟩,
    .write .student actor hypothesis 0 91 100 0 []].foldlM applyEvent initial
  let reindexed ← applyEvent proposed (.write .sourceIndexer actor source 1 63 100 0 [])
  let edited ← applyEvent reindexed (.write .student actor hypothesis 1 92 100 0 [])
  let accepted ← applyEvent edited (.confirm actor ⟨⟨hypothesis, 2⟩, 1, 92⟩)
  let snapshot ← applyEvent accepted (.write .composer actor copyKey 0 110 100 0 [⟨hypothesis, 2⟩])
  let erased ← applyEvent snapshot (.erase actor hypothesis)
  let restored := restoreSnapshot erased snapshot
  let currentPins : List Pin := [⟨source, 2⟩, ⟨note, 1⟩, ⟨hypothesis, 2⟩]
  return Json.mkObj [
    ("beforeReindex", toJson (pack proposed actor 0 [⟨source, 1⟩, ⟨note, 1⟩, ⟨hypothesis, 1⟩])),
    ("afterReindex", toJson (pack reindexed actor 0 [⟨source, 1⟩, ⟨source, 2⟩, ⟨note, 1⟩, ⟨hypothesis, 1⟩])),
    ("staleDecision", toJson (step edited (.confirm actor ⟨⟨hypothesis, 1⟩, 0, 91⟩)).isSome),
    ("beforeErase", toJson (pack snapshot actor 0 currentPins)),
    ("copyBefore", toJson (pack snapshot actor 0 [⟨copyKey, 1⟩])),
    ("otherUser", toJson (pack snapshot ⟨1, 2, 1⟩ 0 currentPins)),
    ("otherTenant", toJson (pack snapshot ⟨2, 1, 1⟩ 0 currentPins)),
    ("afterRestore", toJson (pack restored actor 1 currentPins)),
    ("copyAfter", toJson (pack restored actor 1 [⟨copyKey, 1⟩])),
    ("oldGenerationAccepted", toJson (pack restored actor 0 currentPins).isSome)]

def main : IO Unit := do IO.println (← IO.ofExcept observations).compress
