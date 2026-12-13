---
type: Memo
title: "확장 방향 — 설계 입력 메모 (2026-11-29)"
description: "Design-input memo recording the owner's four expansion directions of 2026-11-29 (Google Workspace integration, the humanizer family, user voice-style analysis and application, server-side recording with realtime transcription) before unitization."
tags: [expansion, memo]
x-lms-profile: "1"
x-lms-id: lms.design.expansion-directions
x-lms-status: draft
---
# 확장 방향 — 설계 입력 메모 (2026-11-29)

소유자가 2026-11-29 22:08 KST에 지시한 확장 방향 4건을 **설계 입력**으로 기록한다.
아직 로드맵 단위(units)가 아니다 — 단위화는 설계층 회부와 설계 랜딩 이후에 한다. (2026-11-30 갱신: 단위화 완료 — 아래 「상태와 다음 단계」의 갱신 행 참조.)
이 메모는 dots의 연구 심화 패킷(INORI 등급·GPT-Live 과금 노출·RAG 적합성·BAZE 가격
프로파일)과 함께 Astra Pro 설계 세션에 회부된다.

## 1. Google Workspace MCP 연동

유저의 Google 워크스페이스를 서비스에 연결한다.

- **Drive**: 유저가 음성녹음을 Google Drive에 올리면 수집 입력으로 삼는다.
- **Gmail**: 교수 연락을 Gmail로 받아 공지·일정 흐름에 연결한다.
- **이메일 초안**: 교수에게 보낼 이메일 초안을 작성한다. (발송·제출은 유저가
  한다는 기존 원칙은 그대로다 — 서비스는 초안까지.)
- **Calendar**: 일정을 Google Calendar에 등록해 유저의 핸드폰에 연동되게 한다.

## 2. 휴머나이저 계열 (별도 라인)

생성된 초안 등을 사람의 말투로 다듬는 휴머나이저 계열을 별도 라인으로 넣는다.
독립된 계열로 두는 것이 소유자 지시의 핵심이다 — 기존 생성 경로에 섞지 않는다.

## 3. 유저 말투 분석·적용

유저의 말투를 분석하고, 그 결과를 초안 작성 등에 적용하는 부분을 둔다.
2번(휴머나이저)과 같은 지시에서 함께 나왔으며, 짝을 이루는 입력 쪽이다.

## 4. 서버 저장소 + 사이트 내 녹음·실시간 전사

- 서버 자체에 저장소를 둬서 음성녹음 파일을 바로 올릴 수 있게 한다.
- 노트북·핸드폰에서 사이트 자체로 바로 녹음하고, 실시간 전사로 내용을
  그 자리에서 띄워주는 기능을 넣는다.

## 상태와 다음 단계

- 상태: 설계 입력 (미단위화). 이 메모 자체는 어떤 단위의 상태도 바꾸지 않는다.
- 갱신 (2026-11-30): 위 절차는 완료됐다 — 네 방향 모두 단위화됐고 (GW01–GW06 · HZ01–HZ03 · VS01–VS02 · VX01–VX08), GW01–GW05와 HZ01은 머지됐다. 이 메모는 설계 입력 기록으로 보존한다.
- 다음: dots 연구 패킷 랜딩 → 뮤즈 검토 → 패킷 + 이 메모를 Astra Pro 설계
  세션에 회부 → 설계가 랜딩되면 그때 단위화한다.
