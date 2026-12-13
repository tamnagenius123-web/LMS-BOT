import LmsBot.MemoryProof

namespace LmsBot.Memory

/-- Restores may replace records, confirmations, and cached references with arbitrarily old ones.
The independent deletion registry and its current owner generations survive. Model time cannot rewind. -/
def restoreSnapshot (live snapshot : State) : State :=
  { snapshot with
    deleted := live.deleted ++ snapshot.deleted
    generation := live.generation
    now := max live.now snapshot.now }

inductive Recovery : State → State → Prop where
  | start (s) : Recovery s s
  | event {s t u e out} : Recovery s t → step t e = some (u, out) → Recovery s u
  | restore {s t} (snapshot : State) : Recovery s t → Recovery s (restoreSnapshot t snapshot)

theorem recovery_preserves_deletion {s t : State} {k : Key} (run : Recovery s t) (gone : k ∈ s.deleted) :
    k ∈ t.deleted := by
  induction run with
  | start => exact gone
  | event _ accepted ih => exact deletion_persists_step accepted ih
  | restore _ _ ih => exact List.mem_append_left _ ih

/-- Applies at packing, dispatch and publication, even after multiple restores interleaved with writes. -/
theorem recovered_outputs_exclude_deleted {s t next : State} {k : Key} {stage actor ctx items}
    (gone : k ∈ s.deleted) (run : Recovery s t) (read : step t (.consume stage actor ctx) = some (next, items)) :
    ∀ item ∈ items, item.pin.key ≠ k ∧ ∀ dep ∈ item.dependencies, dep.key ≠ k := by
  have deleted := recovery_preserves_deletion run gone
  intro item member
  have valid := (consume_sound read).2.2 item member
  refine ⟨fun same => valid.1.2.1 (same ▸ deleted), ?_⟩
  intro dep included same
  exact (valid.2.1 dep included).2.1 (same ▸ deleted)

theorem learner_output_has_owner_confirmation {s next : State} {stage actor ctx items item}
    (read : step s (.consume stage actor ctx) = some (next, items)) (member : item ∈ items)
    (learner : item.pin.key.kind = .learner) :
    item.pin.key.scope = actor ∧ ∃ r, current s item.pin.key = some r ∧
      r.pin = item.pin ∧ r.value = item.value ∧ receiptFor r ∈ s.confirmations := by
  have valid := (consume_sound read).2.2 item member
  obtain ⟨scope, _, _, r, head, pin, _, confirmed, _⟩ := valid.1
  obtain ⟨sameRow, otherHead, _, value⟩ := valid.2.2
  rw [head] at otherHead
  cases Option.some.inj otherHead
  have exactValue : item.value = r.value := by simpa [learner] using value
  exact ⟨scope, r, head, pin, exactValue.symm, confirmed learner⟩

end LmsBot.Memory
