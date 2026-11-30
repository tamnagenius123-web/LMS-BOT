---
type: Evidence
title: "ST01 — STT conformance evidence (live run, 2026-11-29)"
description: "Live-run conformance evidence for the rescoped ST01: one real 600-second chunk, two-speaker diarization and Korean lecture audio through the merged MAI adapter at the $0.01837 reserve bound."
tags: [stt, evidence]
x-lms-profile: "1"
x-lms-id: lms.design.st01-conformance-evidence
x-lms-status: draft
x-lms-relations:
  - {kind: validates, target: lms.design.addenda-supplement}
---
# ST01 — STT conformance evidence (live run, 2026-11-29)

ST01 was rescoped by the addenda audit (§3-1) to evidence only: the adapter
already exists and is merged (PR #38, `packages/providers/src/openrouter-speech.ts`
behind `guardedSpeechPort`). What remained unproven was one real
600-second chunk, two-speaker diarization with chunk-local speaker
identity, and Korean lecture audio, at the merged $0.01837 reserve bound.
This document records that run. Nothing here is synthetic: the audio is a
real lecture recording, the call went through the merged adapter, gate and
paid counter, and the figures below are the endpoint's own settlement.

## Run

- **When:** 2026-11-29 21:33 KST, one paid call, no retries.
- **Path:** `scripts/run-live-st01-conformance.py` →
  `tests/live-st01-conformance-check.ts` → `guardedSpeechPort` →
  `OpenRouterSpeechAdapter` with `MAI_TRANSCRIBE_PROFILE`
  (`microsoft/mai-transcribe-2`, pricing revision 2026-11-29, launch price
  $1.67/1,000 min through 2026-12-31). No language hint was passed; the
  profile default (auto-detect) transcribed the Korean audio.
- **Audio:** 현대영미시 lecture recording of 2026-09-10
  (`음성 260910_120751.m4a`), source window 1800–2400 s — a professor–student
  Q&A segment — cut with ffmpeg to the extraction format (mono, 16 kHz,
  64 kbps MP3): **600.01 s, 4,801,180 bytes, sha256
  `0df8606724036f824df3e847922eacd4498c47b6e98eba2439b0214c5a6859b0`**.
  The audio file is not committed (it is the owner's lecture recording);
  it is reproducible from the named source and window, and the chunk
  artifact carried this sha256 into the run.

## Receipt (measured)

| Field | Value |
|---|---|
| Reserved bound | $0.018370 (600.01 s × upper rate, list + 10% headroom) |
| Settled (`usage.cost`) | **$0.016694** — within bound; 601 whole seconds billed at the $0.10/h rate |
| Provider request id | `gen-stt-1795955596-TVOcNfK9k7z0EKcAtnej` (X-Generation-Id) |
| Wall time | 6,931 ms |
| Transcript | 2,697 chars of Korean (excerpt below) |
| Word timestamps | 680 words; first `안` at 0.08 s, last `네.` ending 588.30 s |
| Speaker labels (chunk-local) | **3 distinct**: `0` = 526 words, `1` = 102 words, `2` = 52 words |
| Paid counter readback | day 2026-11-29, used $0.016694, busy 0, frozen 0 (clean settlement) |

Transcript excerpt (first ~300 chars, verbatim from the response):

> 안 되는 부분 있어요? 없어요? 없으신 분 있어요? 없으신 분 없어요? 있어요?
> 없습니까? 네. 그 눈을 파먹힌 기사가 자연에 대한 미래나 비전이 없어졌다는 걸
> 시사한 건 알고 있는데 네. 그게 어떻게 그 인간, 인간에게도 인간에게도
> 미래나 비전이 파괴된다는 것까지 연결되는. 아, 그 연결고리가 잘 모르겠어요.
> 기사라서 그런가요? 기자가 사람이라서? 아, 그건 아니고요. …

## Reading of the result

- **Two-speaker diarization: shown.** The contract asks for two-speaker
  diarization with chunk-local speaker identity. The endpoint returned
  three chunk-local labels; the two dominant ones (526 + 102 words) carry
  the professor–student exchange, and the third (52 words) is additional
  diarization granularity in the same window, not a missing second
  speaker. Labels are the endpoint's numeric labels normalized to strings
  by the adapter; they are chunk-local and make no cross-chunk identity
  claim.
- **600-second chunk: shown.** A full-length chunk at the extraction
  format was accepted, transcribed completely (words span 0.08–588.30 s),
  and settled inside the reserved bound — the whole-second billing (601 s)
  is exactly what the bound's 10% headroom exists to cover.
- **Korean lecture audio: shown.** Real Korean lecture speech, including
  a student question and the professor's answer, transcribed with word
  timestamps and diarization under the profile's default language setting.
- **Corroboration.** The owner's semester transcription pipeline previously
  ran this same source window through the same model route and recorded
  usage of 601 s / $0.016694 with three speaker labels — an independent
  agreement on both the billing shape and the diarization result.

## What this does not prove

- Korean word-error rate: no reference transcript was scored, so accuracy
  is shown qualitatively (a coherent Q&A transcript), not as a WER figure.
- Reliability beyond one chunk: a single successful 600 s call is
  conformance evidence, not a long-form failure-rate measurement.
- Pricing past 2026-12-31: the settled rate is the launch price; the
  adapter already refuses dispatch once the verified pricing window ends
  until a new revision is recorded.
