# LMS-BOT 마스코트 — 새싹 봇 (이름 제안: 싹싹이)

상태: **draft**. 소유자 요청(2026-11-29): "귀여운 마스코트 이미지도 만들어줘".

![상태별 포즈, 세 가지 배경 위](sheets/poses-on-backgrounds.png)

## 왜 이 캐릭터인가

콘셉트 3방향 × 2장을 만들어 비교했다 ([`sheets/concepts.png`](sheets/concepts.png)): 스티키 메모 요정, 동그란 봇, 동물 공부 친구. 그중 동그란 봇(2a)을 골랐다.

![콘셉트 6종](sheets/concepts.png)

- **에이전트로 읽힌다.** 공지 묶음을 토트백에 담아 걷는 '봇'이 곧 제품(LMS-BOT)이다. 스티키 메모 요정은 보드와 잘 맞지만 소품으로 읽혀서 보조로 둔다.
- **작게 써도 보인다.** 실루엣이 둥근 몸과 잎 하나뿐이라 보드 위 커서 크기(24–32px)로 줄여도 알아볼 수 있다.
- **강조색 규칙을 지킨다.** 라임은 새싹 잎 한 곳에만 쓴다 (소유자 결정: 라임 한 색). 몸은 오프화이트에 검정 손그림 선이라 라이트와 다크 양쪽에서 선다.
- **무해한 귀여움이다.** 리서치 결론 '몸을 가진 무해한 에이전트'에 맞춘 직접 그린 원본 캐릭터다. 다른 제품의 캐릭터 형태를 따르지 않았고, 교표나 학교 상징은 쓰지 않았다.
- **이름 제안 '싹싹이'**는 세 가지를 겹친 말장난이다: 싹싹하다(살갑고 눈치 있다), 새싹, "공지를 싹 다 모아 와요". 이름은 소유자가 정한다.

## 상태별 포즈 (투명 PNG 512×512, 흰 스티커 테두리)

| 파일 | 쓰는 곳 (에이전트 상태 칩과 짝) |
|---|---|
| [`stickers/idle-wave.png`](stickers/idle-wave.png) | 기본, 첫 연결 온보딩, 인사 |
| [`stickers/reading.png`](stickers/reading.png) | 작업 중: 공지 본문을 읽고 판정하는 중 |
| [`stickers/waiting-you.png`](stickers/waiting-you.png) | 나를 기다림: 로그인 이어받기, 학생 확정 대기 |
| [`stickers/done.png`](stickers/done.png) | 완료, 올클리어 (드문 축하 순간에만) |
| [`stickers/oops.png`](stickers/oops.png) | 오류, 부분 실패 ('모름'을 솔직하게) |
| [`stickers/sleepy.png`](stickers/sleepy.png) | 빈 상태: 새 항목 없음, 조용한 날 |

사용 규칙:
- 화면당 마스코트는 하나만 둔다 (리서치: 화면당 시그니처 1개).
- 마스코트는 상태를 대신하지 않는다. 상태는 항상 글자 칩(작업 중 / 나를 기다림 / 완료 / 부분 완료 / 오류)으로 말하고, 마스코트는 옆에서 거든다.
- 표정 변화는 이미지 교체로 하고, 루프 애니메이션은 쓰지 않는다. 움직임은 등장할 때 한 번 하는 스프링 정도로 그친다 (reduced-motion에서는 페이드만).

## 만든 방법

- **도구:** OpenAI Images API `gpt-image-2`, quality `medium`, 1024×1024, background `opaque`, 소유자 키(세션 환경 변수). 키는 어디에도 기록하지 않았다.
  - 콘셉트 6장: `images/generations`.
  - 포즈 6장: 콘셉트 2a를 기준 이미지로 넣은 `images/edits` (같은 캐릭터 유지).
- **비용:** 출력 토큰은 12 × 1,756 = 21,072이다. 요청 기록(키 제외)은 [`generation-log.json`](generation-log.json)에 있다.
- **후처리:**
  1. 가장자리에서 시작하는 flood fill로 흰 배경만 투명하게 만든다. 몸통의 오프화이트는 검정 외곽선에 막혀 보존된다.
  2. 전경을 12px 팽창시켜 흰 스티커 테두리를 만든다.
  3. 여백을 맞춰 정사각형으로 자르고 512px로 줄인다.

공통 스타일 문구 (콘셉트):

> Original cute mascot character design for a Korean university student app. Hand-drawn sticker style: confident, slightly wobbly black ink outline, flat fills, no gradients, no 3D render, no glossy highlights. Palette limited to lime yellow-green (#D9F84A), warm off-white (#FAF8F2), soft black (#1A1A1A) and tiny blush-pink cheeks. Simple dot eyes and a small mouth; harmless, slightly clumsy charm like the Korean 2020s 'harmless' character trend; cute but not childish, like a sticker a university student would put on a laptop. Plain pure white background (#FFFFFF) with nothing else. Centered full body, three-quarter view, about 55% of the canvas, generous padding. No text, no letters, no numbers, no logos, no school emblems.

포즈 문구는 각 포즈 설명 뒤에 같은 캐릭터 유지 지시를 붙였다. 전문은 `generation-log.json`의 `prompt`에 있다.
