import Std

namespace LmsBot.Memory

/-- Numeric identifiers, exact content tokens and absolute expiry ticks are opaque model inputs. -/
structure Scope where
  tenant : Nat
  user : Nat
  course : Nat
  deriving DecidableEq, Repr

inductive Kind where
  | source | learner | observed | tuning | derived
  deriving DecidableEq, Repr

structure Key where
  scope : Scope
  kind : Kind
  id : Nat
  deriving DecidableEq, Repr

structure Pin where
  key : Key
  revision : Nat
  deriving DecidableEq, Repr

structure Row where
  pin : Pin
  baseRevision : Nat
  value : Nat
  expiresAt : Nat
  /-- Direct inputs and their transitive provenance, fixed by the installing transition. -/
  dependencies : List Pin
  deriving DecidableEq, Repr

structure Confirmation where
  pin : Pin
  baseRevision : Nat
  value : Nat
  deriving DecidableEq, Repr

structure Item where
  pin : Pin
  value : Nat
  dependencies : List Pin
  deriving DecidableEq, Repr

structure Context where
  scope : Scope
  generation : Nat
  /-- Restored indexes and cached contexts supply references, never authoritative text. -/
  refs : List Pin
  deriving DecidableEq, Repr

structure State where
  now : Nat := 0
  rows : List Row := []
  originals : List (Pin × Nat) := []
  confirmations : List Confirmation := []
  deleted : List Key := []
  suspended : List Pin := []
  generation : Scope → Nat := fun _ => 0

def initial : State := {}

/-- The identity and route of each authenticated principal are environmental assumptions. -/
inductive Principal where
  | student | sourceIndexer | observer | tuningAuthority | composer
  deriving DecidableEq, Repr

inductive Stage where
  | pack | dispatch | publish
  deriving DecidableEq, Repr

inductive Event where
  | tick (now : Nat)
  | write (principal : Principal) (actor : Scope) (key : Key)
      (baseRevision value expiresAt generation : Nat) (inputs : List Pin)
  | confirm (actor : Scope) (receipt : Confirmation)
  | suspend (actor : Scope) (pin : Pin)
  | erase (actor : Scope) (key : Key)
  | consume (stage : Stage) (actor : Scope) (context : Context)
  deriving Repr

def current (s : State) (key : Key) : Option Row :=
  s.rows.find? fun row => row.pin.key == key

def original (s : State) (pin : Pin) : Option Nat :=
  ((s.originals.find? fun entry => entry.1 == pin).map Prod.snd)

def receiptFor (r : Row) : Confirmation := ⟨r.pin, r.baseRevision, r.value⟩

/-- Read from the current revision. The source route reads its pinned original value. -/
def primary (s : State) (actor : Scope) (pin : Pin) : Option Nat := do
  guard (pin.key.scope == actor && !s.deleted.contains pin.key && !s.suspended.contains pin)
  let row ← current s pin.key
  guard (row.pin == pin && s.now < row.expiresAt)
  match pin.key.kind with
  | .source => original s pin
  | .learner =>
    guard (s.confirmations.contains (receiptFor row))
    pure row.value
  | _ => pure row.value

def resolve (s : State) (actor : Scope) (pin : Pin) : Option Item := do
  let value ← primary s actor pin
  let row ← current s pin.key
  guard (row.dependencies.all fun dep => (primary s actor dep).isSome)
  pure ⟨pin, value, row.dependencies⟩

def writer : Kind → Principal
  | .source => .sourceIndexer
  | .learner => .student
  | .observed => .observer
  | .tuning => .tuningAuthority
  | .derived => .composer

/-- Success emits items only on use. A refused transition has no successor or output. -/
def step (s : State) : Event → Option (State × List Item)
  | .tick now => do
    guard (s.now ≤ now)
    pure ({s with now}, [])
  | .write principal actor key base value expires generation inputs => do
    guard (actor == key.scope && principal == writer key.kind && !s.deleted.contains key)
    guard (generation == s.generation actor &&
      ((current s key).map (fun r => r.pin.revision)).getD 0 == base && s.now < expires)
    guard (if key.kind == .derived then !inputs.isEmpty else key.kind == .tuning || inputs.isEmpty)
    let parents ← inputs.mapM (resolve s actor)
    let deps := (parents.flatMap fun item => item.pin :: item.dependencies).eraseDups
    let pin := Pin.mk key (base + 1)
    let row := Row.mk pin base value expires deps
    let originals := if key.kind == .source then (pin, value) :: s.originals else s.originals
    pure ({s with rows := row :: s.rows, originals}, [])
  | .confirm actor receipt => do
    let key := receipt.pin.key
    let row ← current s key
    guard (key.scope == actor && key.kind == .learner && !s.deleted.contains key)
    guard (receipt == receiptFor row && s.now < row.expiresAt)
    pure ({s with confirmations := receipt :: s.confirmations}, [])
  | .suspend actor pin => do
    guard (pin.key.scope == actor && pin.key.kind != .source)
    let row ← current s pin.key
    guard (row.pin == pin && !s.suspended.contains pin)
    pure ({s with suspended := pin :: s.suspended}, [])
  | .erase actor key => do
    guard (key.scope == actor && key.kind != .source && !s.deleted.contains key)
    guard ((current s key).isSome)
    let generation := fun other => s.generation other + (if other == actor then 1 else 0)
    pure ({s with deleted := key :: s.deleted, generation}, [])
  | .consume _ actor ctx => do
    guard (actor == ctx.scope && ctx.generation == s.generation actor)
    pure (s, ctx.refs.filterMap (resolve s actor))

/-- Restoring or replaying an old context never replaces the accepted event history. -/
inductive Trace : State → List Event → State → Prop where
  | nil (s) : Trace s [] s
  | cons {s next final event events output} :
      step s event = some (next, output) → Trace next events final → Trace s (event :: events) final

/-- An extensional criterion over authoritative records, independently of the retrieval algorithm. -/
def Live (s : State) (actor : Scope) (p : Pin) : Prop :=
  p.key.scope = actor ∧ p.key ∉ s.deleted ∧ p ∉ s.suspended ∧
  ∃ r, current s p.key = some r ∧ r.pin = p ∧ s.now < r.expiresAt ∧
    (p.key.kind = .learner → receiptFor r ∈ s.confirmations) ∧
    (p.key.kind = .source → ∃ v, original s p = some v)

def Admissible (s : State) (actor : Scope) (item : Item) : Prop :=
  Live s actor item.pin ∧
  (∀ d ∈ item.dependencies, Live s actor d) ∧
  ∃ r, current s item.pin.key = some r ∧ item.dependencies = r.dependencies ∧
    (if item.pin.key.kind = .source then original s item.pin = some item.value
     else item.value = r.value)

/-- A source refresh preserves other owners' rows and exact confirmations.
Scope uses one course; authentication and clock input are trusted. Content tokens are opaque.
The model assumes generated outputs declare all actual direct inputs and that a caller emits
only the returned items. It cannot discover unreported copying from an arbitrary model's text. -/
def SourceUpdatePreservesOthers : Prop :=
  ∀ s actor key base value expires generation inputs next output other, key.kind = .source →
    step s (.write .sourceIndexer actor key base value expires generation inputs) = some (next, output) →
    other ≠ key → current next other = current s other ∧ next.confirmations = s.confirmations

/-- FM01.1's first ranked statement. The second conjunct covers all later consumption,
including restored context and dispatch; the third protects separately owned annotations. -/
def CanonicalMemoryConsumptionSafe : Prop :=
  (∀ history s stage actor ctx next pack, Trace initial history s →
    step s (.consume stage actor ctx) = some (next, pack) →
    ctx.scope = actor ∧ ctx.generation = s.generation actor ∧
      ∀ item ∈ pack, Admissible s actor item) ∧
  (∀ before s owner key deleted after later stage actor ctx next pack,
    Trace initial before s → step s (.erase owner key) = some (deleted, []) →
    Trace deleted after later → step later (.consume stage actor ctx) = some (next, pack) →
    ∀ item ∈ pack, item.pin.key ≠ key ∧ ∀ dep ∈ item.dependencies, dep.key ≠ key) ∧
  SourceUpdatePreservesOthers

section Witnesses

private def alice : Scope := ⟨1, 7, 12⟩
private def note : Key := ⟨alice, .learner, 1⟩
private def fact : Key := ⟨alice, .source, 1⟩
private def summaryKey : Key := ⟨alice, .derived, 2⟩
private def confirmed : List Event := [
  .write .student alice note 0 40 100 0 [], .confirm alice ⟨⟨note, 1⟩, 0, 40⟩,
  .write .sourceIndexer alice fact 0 62 100 0 [],
  .write .composer alice summaryKey 0 90 100 0 [⟨note, 1⟩, ⟨fact, 1⟩]]

private def witness (events : List Event) (generation : Nat) (refs : List Pin) : Option (List Nat) := do
  let state ← events.foldlM (fun s e => (step s e).map Prod.fst) initial
  let (_, pack) ← step state (.consume .dispatch alice ⟨alice, generation, refs⟩)
  pure (pack.map Item.value)

#guard witness confirmed 0 [⟨note, 1⟩, ⟨fact, 1⟩, ⟨summaryKey, 1⟩] == some [40, 62, 90]
#guard witness (confirmed ++ [.erase alice note]) 0 [⟨summaryKey, 1⟩] == none
#guard witness (confirmed ++ [.erase alice note]) 1 [⟨note, 1⟩, ⟨summaryKey, 1⟩, ⟨fact, 1⟩] == some [62]
#guard witness (confirmed ++ [.write .student alice note 1 40 100 0 []]) 0 [⟨note, 2⟩] == some []
#guard witness (confirmed ++ [.write .sourceIndexer alice fact 1 63 100 0 []])
  0 [⟨note, 1⟩, ⟨fact, 1⟩, ⟨fact, 2⟩, ⟨summaryKey, 1⟩] == some [40, 63]

end Witnesses

end LmsBot.Memory
