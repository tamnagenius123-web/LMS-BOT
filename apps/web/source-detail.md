# 검색 결과의 수집 원문 열기

일반 학생 화면에서 **노트북 자료 선택 → 노트북 열기 → 자료 선택 → 선택 저장 → 공지·과제 검색 → 결과 제목**으로 원문을 연다. 전체 본문은 수집한 해당 버전 그대로 표시한다. **원문 닫기**를 누르면 검색 결과로 돌아가며, 다시 눌러 열 수 있다.

본문에 날짜 표현이 있으면 기존 결정론 파서가 찾은 후보와 원문 표현을 함께 보여준다. 불확실한 날짜·시간은 확인이 필요하다고 표시하며, 확정 일정이나 캘린더 변경을 뜻하지 않는다. 출처 주소가 안전한 HTTPS 링크일 때만 **원래 출처 열기**를 제공한다. 원문 열기에는 모델 호출, 재수집, 외부 전송 또는 추가 사용료가 없다.

자료 선택·검색어·계정 상태가 바뀌거나 화면을 떠나면 표시한 원문을 지운다. 읽기 중 접근 권한 또는 선택 버전이 바뀌어도 본문을 반환하지 않는다. 과거 수집 버전은 현재 노트북에서 명시적으로 선택하고 그 학생의 관찰 권한이 남아 있을 때만 읽을 수 있다.

## 검증과 운영 확인의 구분

`tests/student-source-detail-integration.test.ts`는 실제 앱 연결 API가 발급한 세션으로 합성 authenticated collector, Vault/관찰 권한, 노트북 선택, 실제 단어 검색, 원문 읽기와 연결 해제를 검증한다. upstream source와 collection state port는 합성 시험 지점이다. 운영 수집 버튼의 round/course 입력 구성이나 실제 LMS 로그인을 증명하지 않는다.

`tests/student-source-detail-chromium.mjs`는 빌드한 일반 학생 화면에서 같은 발급 세션을 사용하여 자료 선택·검색·제목 클릭·닫기·선택 변경 중 늦은 응답·연결 해제를 검증한다. 연결 양식 제출 자체를 이 시험의 증거로 계산하지 않는다. 모든 브라우저 요청은 로컬 합성 origin에서 처리한다.

```sh
node workers/gateway/build.mjs
node --import tsx --test tests/student-source-detail.test.ts tests/student-source-detail-integration.test.ts tests/web-source-detail.test.ts
NODE_PATH=$(npm root -g) LMS_CHROMIUM_BIN=/path/to/chromium node --import tsx tests/student-source-detail-chromium.mjs
```

승인된 배포 뒤 지정 테스트 계정 담당자가 위 버튼 경로로 접근해 수집된 공지의 끝부분까지 읽고, 닫기·재열기·자료 선택 해제·계정 연결 해제를 확인해야 운영 인수가 완료된다. PR 병합 및 합성 브라우저 통과만으로 배포 또는 실제 학생 사용 성공을 주장하지 않는다. 이 변경은 새 리소스나 배포를 수행하지 않는다.
