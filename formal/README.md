# LMS-BOT formal verification

Install the repository's Node dependencies with `pnpm install --frozen-lockfile`, add the release in `formal/lean-toolchain` to PATH, and run `node scripts/ci/formal.mjs`. Linux CI verifies the Lean release archive checksum. Lake uses Lean Core/Std and the committed manifest.

The ranked theorem index is [claims.json](claims.json). The research memo and its pin correction are identified by normalized UTF-8 SHA-256. A statement-only entry declares a proposition and may have executable examples. A model-checked entry additionally names a kernel-checked theorem of exactly that proposition. CI prints the checkout SHA, transitive axioms and status after replaying project declarations against Lean/Std. The allowed foundational axioms are `propext`, `Classical.choice` and `Quot.sound`.

The TypeScript paths in each entry identify contracts or decisions constrained by the model. They are not evidence of implementation conformance. In particular, the current vault's immutable artifacts and the study page's revision checks do not establish all learner-memory deletion behavior. Independent TypeScript/model replay has its own status.

## SQLite budget replay

CI feeds the same synthetic requests to the production SQLite counter and the Lean accounting transitions. The fixture records expected outcomes, exposure at dispatch, exposure after the call and frozen state. All amounts are multiples of USD 0.25, which both SQLite and NanoUSD can represent exactly. The replay also checks two known differences:

- Repeating a settled caller attempt starts another reservation in SQLite. The Lean ledger recognizes the attempt ID and refuses it.
- After midnight, SQLite admits work into a fresh daily bucket. Lean carries unresolved prior-day reservations into the new day's exposure.

If the counter closes a gap, update its fixture expectation and scope label alongside the fix. The comparison covers sequential counter calls. It does not exercise gateway authorization, concurrent reservations or independent receipt delivery. See [the replay inputs](../tests/formal-conformance/budget-traces.json).
