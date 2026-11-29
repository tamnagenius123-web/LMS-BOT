import LmsBot.Memory

namespace LmsBot.Memory

private theorem guarded {α : Type} {pred : Prop} [Decidable pred] {action : Option α} {v : α} :
    (do guard pred; action) = some v ↔ pred ∧ action = some v := by
  by_cases h : pred <;> simp [guard, h, failure]

private theorem primary_sound {s : State} {actor : Scope} {p : Pin} {v : Nat}
    (ok : primary s actor p = some v) :
    Live s actor p ∧ ∃ r, current s p.key = some r ∧
      (if p.key.kind = .source then original s p = some v else v = r.value) := by
  unfold primary at ok
  rw [guarded] at ok
  obtain ⟨basic, rest⟩ := ok
  have bounds : (p.key.scope = actor ∧ p.key ∉ s.deleted) ∧ p ∉ s.suspended := by simpa using basic
  obtain ⟨⟨scope, present⟩, active⟩ := bounds
  change (current s p.key).bind _ = some v at rest
  obtain ⟨r, row, rest⟩ := Option.bind_eq_some.mp rest
  rw [guarded] at rest
  obtain ⟨valid, authority⟩ := rest
  simp only [Bool.and_eq_true, beq_iff_eq, decide_eq_true_eq] at valid
  cases kind : p.key.kind <;> simp only [kind] at authority
  case learner =>
    obtain ⟨kept, same⟩ := guarded.mp authority
    simp at kept same
    simp [Live, row, scope, present, active, valid.1, valid.2, kind, kept, same]
  all_goals try simp at authority
  all_goals simp [Live, row, scope, present, active, valid.1, valid.2, kind, authority]

private theorem resolve_sound {s : State} {actor : Scope} {p : Pin} {item : Item}
    (ok : resolve s actor p = some item) : Admissible s actor item := by
  change (primary s actor p).bind _ = some item at ok
  obtain ⟨v, readValue, next⟩ := Option.bind_eq_some.mp ok
  change (current s p.key).bind _ = some item at next
  obtain ⟨r, row, next⟩ := Option.bind_eq_some.mp next
  obtain ⟨checks, result⟩ := guarded.mp next
  have eqItem : Item.mk p v r.dependencies = item := Option.some.inj result
  subst item
  obtain ⟨live, other, otherRow, provenance⟩ := primary_sound readValue
  rw [row] at otherRow
  cases Option.some.inj otherRow
  refine ⟨live, ?_, r, row, rfl, provenance⟩
  intro dep member
  obtain ⟨_, readDep⟩ := Option.isSome_iff_exists.mp (List.all_eq_true.mp checks dep member)
  exact (primary_sound readDep).1

private theorem consume_sound {s next : State} {stage : Stage} {actor : Scope} {ctx : Context}
    {pack : List Item} (ok : step s (.consume stage actor ctx) = some (next, pack)) :
    ctx.scope = actor ∧ ctx.generation = s.generation actor ∧ ∀ item ∈ pack, Admissible s actor item := by
  unfold step at ok
  obtain ⟨checked, result⟩ := guarded.mp ok
  have bounds : actor = ctx.scope ∧ ctx.generation = s.generation actor := by simpa using checked
  cases Option.some.inj result
  refine ⟨bounds.1.symm, bounds.2, ?_⟩
  intro item member
  obtain ⟨_, _, read⟩ := List.mem_filterMap.mp member
  exact resolve_sound read

private theorem deletion_persists_step {s next : State} {e : Event} {out : List Item} {key : Key}
    (ok : step s e = some (next, out)) (member : key ∈ s.deleted) : key ∈ next.deleted := by
  cases e <;> simp only [step, guarded, Option.bind_eq_bind, Option.bind_eq_some,
    Option.pure_def, Option.some.injEq, Prod.mk.injEq] at ok
  all_goals repeat' obtain ⟨_, _, ok⟩ := ok
  all_goals subst next
  all_goals first | exact member | exact List.mem_cons_of_mem _ member

private theorem deletion_persists {s later : State} {events : List Event} {key : Key}
    (tr : Trace s events later) (member : key ∈ s.deleted) : key ∈ later.deleted := by
  induction tr with
  | nil => exact member
  | cons stepOk _ ih => exact ih (deletion_persists_step stepOk member)

private theorem erased {s next : State} {actor : Scope} {key : Key}
    (ok : step s (.erase actor key) = some (next, [])) : key ∈ next.deleted := by
  unfold step at ok
  have result := (guarded.mp (guarded.mp ok).2).2
  cases Option.some.inj result
  exact List.mem_cons_self

private theorem source_update_preserves_others : SourceUpdatePreservesOthers := by
  intro s actor key base value expires generation inputs next output other _ ok different
  unfold step at ok
  have remaining := (guarded.mp (guarded.mp (guarded.mp ok).2).2).2
  change (inputs.mapM (resolve s actor)).bind _ = some (next, output) at remaining
  obtain ⟨_, _, written⟩ := Option.bind_eq_some.mp remaining
  cases Option.some.inj written
  simp [current, Ne.symm different]

/-- Every emitted item and dependency is live, including after arbitrarily many accepted steps
following a deletion. Source refreshes preserve other owners' authoritative rows. -/
theorem canonical_memory_consumption_safe : CanonicalMemoryConsumptionSafe := by
  refine ⟨?_, ?_, source_update_preserves_others⟩
  · intro _ _ _ _ _ _ _ _ read
    exact consume_sound read
  · intro _ _ _ key _ _ _ _ _ _ _ _ _ erase suffix read item member
    have gone := deletion_persists suffix (erased erase)
    have safe := (consume_sound read).2.2 item member
    refine ⟨?_, ?_⟩
    · intro same
      exact safe.1.2.1 (same ▸ gone)
    · intro dep inDeps same
      exact (safe.2.1 dep inDeps).2.1 (same ▸ gone)

end LmsBot.Memory
