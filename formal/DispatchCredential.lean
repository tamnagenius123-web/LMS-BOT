import Lean.Data.Json
import LmsBot.ActionTrace

open Lean LmsBot.ActionTrace

-- Isolate the credential revision and permission bits of the existing
-- dispatch predicate. An earlier HTTP 429 is outside this projection.
private def permitted (revision : Nat) (enabled : Bool) : Bool :=
  let original : Authority := ⟨1, 2, 1, 1, 1, 1, true, none⟩
  let grant : Grant := ⟨⟨1, 2, 3, 4⟩, 7, .read, original⟩
  let current := { original with credentialRevision := revision, readAllowed := enabled }
  allowed current grant

def main : IO Unit :=
  IO.println (toJson [permitted 1 true, permitted 2 true, permitted 1 false]).compress
