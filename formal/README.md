# LMS-BOT formal verification

Run `node scripts/ci/formal.mjs` from the repository using the Lean release in `formal/lean-toolchain`. Linux CI verifies the release archive checksum. Lake uses Lean Core/Std and the committed manifest.

The ranked theorem index is [claims.json](claims.json). The research memo and its pin correction are identified by normalized UTF-8 SHA-256. A statement-only entry declares a proposition and may have executable examples. A model-checked entry additionally names a kernel-checked theorem of exactly that proposition. CI prints the checkout SHA, transitive axioms and status after replaying project declarations against Lean/Std. The allowed foundational axioms are `propext`, `Classical.choice` and `Quot.sound`.

The TypeScript paths in each entry identify contracts or decisions constrained by the model. They are not evidence of implementation conformance. In particular, the current vault's immutable artifacts and the study page's revision checks do not establish all learner-memory deletion behavior. Independent TypeScript/model replay has its own status.
