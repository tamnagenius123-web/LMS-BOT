# 옵션 C 서체 (자체 호스팅)

옵션 C 「크롬」의 서체 네 개다. 빌드가 이 파일들을 옵션 C 스타일시트 안에 `data:` URL로 넣는다 (`apps/web/build.mjs`의 `.woff2` dataurl 로더). 그래서 일반 주소(live)도 자기 출처 밖으로 요청하지 않으면서 시안 C 서체로 그려진다. 디스크에서 연 미리보기도 마찬가지다.

파일은 눈누 웹폰트 코드가 가리키던 jsDelivr 파일을 2026-12-19에 내려받은 **원본 그대로**다. 서브셋을 만들거나 고치지 않았다. 기후위기 KR VF에는 예약 서체 이름("Climate Crisis")이 있어서, 서브셋처럼 고친 판은 같은 이름으로 배포할 수 없다.

| 파일 | 서체 | 크기 (B) | sha256 | 받은 주소 |
|---|---|---|---|---|
| `ClimateCrisisKRVF.woff2` | 기후위기 KR VF (YEAR 축) · 눈누 #1066 | 393200 | `2fa9312116031e3f61bd22cf375cf41fb6d6e6445b58aae3c87e623d9172276c` | https://cdn.jsdelivr.net/gh/projectnoonnu/noonfonts_2212@1.0/ClimateCrisisKRVF.woff2 |
| `SUIT-Variable.woff2` | 수트 Variable · 눈누 #845 | 630068 | `56f83c52284ab859132491de6fc0a858c9d7c9f90cb57174b323dacb479a161c` | https://cdn.jsdelivr.net/gh/Project-Noonnu/2611030106@font-variable-845/variable-845/SUIT-Variable.woff2 |
| `DepartureMono-Regular.woff2` | Departure Mono · 눈누 #1487 | 13912 | `dde13b0c91677b860d947620018cde6aea067855317e512429de843375b8cc8a` | https://cdn.jsdelivr.net/gh/projectnoonnu/2409-1@1.0/DepartureMono-Regular.woff2 |
| `Galmuri11-Bold.woff2` | 갈무리11 Bold · 눈누 #801 | 166584 | `ecbf896bb10be379f3952e92872040f99812bb50ec4c5d75d649813e356aaff2` | https://cdn.jsdelivr.net/gh/projectnoonnu/2506-1@1.0/Galmuri11-Bold.woff2 |

## 라이선스

네 서체 모두 SIL Open Font License 1.1이다. 각 파일의 name 테이블(nameID 13)에 그렇게 적혀 있다. 저작권 줄과 라이선스 전문은 [`OFL.txt`](OFL.txt)에 있다. OFL은 서체를 소프트웨어와 함께 묶어 배포하는 것을 허용하고, 서체만 따로 파는 것은 금지한다.

## 비용

네 파일은 1,203,764 B다. woff2는 이미 압축돼 있어서 문서의 gzip 크기가 거의 그만큼 커진다. 측정값과 결정은 이 파일을 넣은 PR의 결정 행에 있다. 서체를 문서와 따로 캐시되는 같은 출처 파일로 내보내는 것이 후속이다.
