# RAG-07 protected Korean evaluation corpus

`corpus.json` (revision `rag07-synthetic-1`) is the benchmark shape from the RAG memo §5.1. It has 120 queries:
72 course queries (6 families × 12), 24 wiki queries and 24 episode queries. 30 are development and 90 are protected. Whole evidence groups stay on one side of the split.
`corpus.ts` validates it, and `tests/rag07-corpus.test.ts` runs that validation in CI.

## What this corpus is and is not

- **Synthetic.** The 52 sources are 28 course passages, 12 learner-wiki entries and 12 episodes. They were written for this fixture over invented courses (HUM-101, QNT-201, CMP-301, term 2099-1). No real course, LMS, student or recording data is in it.
- **Not adjudicated.** The memo asks two Korean-speaking annotators to mark support spans, answerability and forbidden distractors on authorized frozen sources. That has not happened. A single agent lane authored these labels. The acceptance run on authorized real-course sources remains an owner-run, separately labelled evaluation.
- **Deterministic.** Each source is pinned by SHA-256. Each support is a `[sourceId, quote]` pair whose quote occurs exactly once in its source. Ground truth is therefore UTF-16 coordinates, not chunks.

## Field rules (enforced by the validator)

- `expect: "abstain"` if and only if `supports` is empty. Abstain queries list the tempting distractors in `forbidden`.
- `supports` holds alternative minimal support sets. A set counts only when every quote in it is retrieved, as the memo §5.3 requires for multi-hop questions.
- `forbidden` sources are never support for that query. Examples are another section's notice, an older-term syllabus, a superseded, proposed or contested wiki entry, and a deleted episode.
- A deleted episode can never be support.
- `critical` lists exact values the answer must state: dates, numbers and negations.

The families cover the memo §5.1 stress points: changed notices with an applicable correction, Korean–English terms, ASR-noisy transcript wording (`피 값`, `해쉬`), table header and row groups, negation, cross-week support sets, deliberate unanswerables, wiki lifecycle and course-truth conflicts, and episode actor/date attribution with deletion.
