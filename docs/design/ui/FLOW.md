# Demo flow map

The screens in the order the demo runs (PRODUCTION_PLAN §1.2), with the state transitions that join them. Each node is a screen and state that opens directly: `ui-library/product/screens/<screen>.html?state=<state>`. The same map, with thumbnails, is `ui-library/product/index.html`.

```mermaid
flowchart TD
  subgraph S1["① 연결 · U18"]
    A1["settings · first<br/>앱 계정 → 학교 계정 저장"]
  end
  subgraph S2["② 로그인 · U19 (+U21, 경로 밖 — C2)"]
    B1["자동 로그인 1회<br/>LMS ‘통합 로그인’"]
    B2["settings · takeover<br/>waiting_user · 스마트ID 이어받기"]
    B3["settings · verifying<br/>서버가 LMS·Canvas 로그인 확인"]
    B4["settings · resumed<br/>재개됨 = 전이 이벤트 (C1)"]
  end
  subgraph S3["③ 시간표 → 수집 · U29 U30 U31"]
    C1["home · running<br/>과목 6 · queued/running"]
    C2["home · ready<br/>부분 성공 4 ✓ · 1 🔒 · 1 ✕"]
    C3["home · empty<br/>6과목 확인 · 변경 0"]
    C4["home · error<br/>source_unavailable · 지난 결과 유지"]
  end
  subgraph S4["④ 강의 영상 · U35–U39"]
    D1["course · processing<br/>전사 청크 3/6"]
    D2["course · ready<br/>핵심 구간 6 · 공지 대조"]
    D3["course · budget<br/>waiting_budget"]
    D4["course · error<br/>빈 청크 → 조립 중단"]
  end
  subgraph S5["⑤ 공지 → 캘린더 · U43 U44"]
    E1["calendar · ready<br/>휴강 빗금 · ▶ 영상 · 후보 트레이"]
    E2["calendar · indexing"]
  end
  subgraph S6["⑥ 복습 페이지 · U49 U51"]
    F1["study · draft<br/>해시 승인 대기"]
    F2["study · ready<br/>게시 rev 3 · 진도 5/16"]
    F3["study · error<br/>검증 598/600 → 미게시"]
  end

  A1 --> B1
  B1 -- "세션 유효" --> C1
  B1 -- "응답 없음 (실측: 자동 제출 미완료)" --> B2
  B2 -- "로그인 끝났어요" --> B3
  B3 -- "확인됨" --> B4 --> C1
  B3 -- "확인 실패" --> B2
  C1 --> C2
  C1 --> C3
  C1 --> C4
  C2 -- "인증 대기 과목" --> B2
  C2 -- "강의 복습 열기" --> D1
  D1 --> D2
  D1 -- "일일 한도" --> D3 -- "한도 열림" --> D1
  D1 -- "빈 청크" --> D4
  C2 -- "이번 주 보기" --> E1
  D2 -- "공지성 발언 대조" --> E1
  E2 -.-> E1
  D2 -- "복습 페이지" --> F1
  F1 -- "이 초안 게시 (sha256 고정)" --> F2
  F1 -- "무결성 실패" --> F3
```

Reading notes:

- **Step ② branches on a measured fact, not a guess.** ORIGINALS_FIELDS §1 records automated smartID submit as effectively never completing, so the takeover branch is the expected path. U21, which builds the takeover bridge, is not in the listed demo chain. That gap is conflict C2 in `UI_DESIGN.md` §5.
- **"재개됨" is drawn as a node but is a transition.** DESIGN §5 has no `resumed` state (conflict C1).
- **The labelled arrows are clickable in the mock.** “저장하고 연결”, “로그인 끝났어요” (verifying moves on to resumed by itself), “게시 승인” and “이 날짜로 확정” advance the screen without the review bar. Nothing is sent or stored. Arrows without a button (running → ready, processing → ready) still need the review bar.
- **Every arrow out of a needs-you state leads back into the flow.** Awaiting-auth returns to takeover, budget wait returns to processing, and a failed integrity check returns to draft regeneration. No state is a dead end on the demo path.
