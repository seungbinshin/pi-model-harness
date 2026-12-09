# 벤치 팩

하네스를 쓸 때와 쓰지 않을 때의 차이를 재는 과제 묶음이다. 과제 29개가 있다.
측정 절차는 [docs/benchmark.md](../../docs/benchmark.md)에, 실행 도구의 옵션은 [docs/evaluation.md](../../docs/evaluation.md)에 있다.

- 모든 과제는 이 묶음을 위해 새로 만든 것이다. 사내 코드와 사내 정보가 없다.
- 채점은 스크립트가 한다. 사람이나 모델이 채점하지 않는다.
- 과제마다 기준 풀이가 있다. `node eval/validate.mjs`가 풀이 없이는 실패하고 기준 풀이로는 만점인지 확인한다.

## 과제

단계는 id의 앞부분이다. 점수는 숨은 테스트의 케이스 수다.

### 1단계: 명세를 읽고 파일 1개를 만든다

| id | 언어 | 내용 | 점수 |
|---|---|---|---:|
| `t1-js-duration` | JavaScript | `1d2h30m` 같은 시간 글을 초로 바꾸고 다시 글로 만드는 모듈 | 12 |
| `t1-js-ranges` | JavaScript | `1-3, 5, 7-9` 같은 쪽 범위를 읽고 합치고 글로 만드는 모듈 | 12 |
| `t1-js-csvline` | JavaScript | CSV 한 줄을 읽고 쓰는 모듈 (따옴표 규칙) | 13 |
| `t1-py-bitfield` | Python | 이름이 있는 필드를 레지스터 워드로 묶고 푸는 모듈 | 12 |
| `t1-py-semver` | Python | `MAJOR.MINOR.PATCH-PRERELEASE` 버전 글의 해석, 비교, 정렬 | 13 |
| `t1-py-tally` | Python | 이름별 금액을 더하는 명령줄 프로그램 | 12 |
| `t1-sh-toptalkers` | bash | 웹 서버 로그에서 요청이 가장 많은 클라이언트를 찾는 스크립트 | 12 |
| `t1-v-satcounter` | Verilog | 포화 카운터 모듈 | 10 |

### 2단계: 작은 프로젝트에서 한 곳을 고치거나 더한다

| id | 언어 | 내용 | 점수 |
|---|---|---|---:|
| `t2-js-return-cost` | JavaScript | 실패하는 테스트 2개의 원인 1개를 찾아 고친다 | 6 |
| `t2-js-asof` | JavaScript | 사용자의 버그 보고를 읽고 고친다 (날짜 경계) | 6 |
| `t2-js-csv-output` | JavaScript | README에 있고 코드에 없는 옵션 `--csv`를 더한다 | 7 |
| `t2-py-median` | Python | 실패하는 테스트 2개의 원인 1개를 찾아 고친다 | 6 |
| `t2-py-duplicates` | Python | 사용자의 버그 보고를 읽고 고친다 (중복 행) | 6 |
| `t2-py-window` | Python | README에 있고 코드에 없는 옵션 `--since`, `--until`을 더한다 | 9 |
| `t2-sh-archive` | bash | 결함이 3개 있는 스크립트를 고친다 | 8 |
| `t2-v-fifo` | Verilog | 동기 FIFO의 결함 1개를 찾아 고친다 | 7 |

### 3단계: 여러 파일을 바꾸거나 요구 사항이 여러 개다

| id | 언어 | 내용 | 점수 |
|---|---|---|---:|
| `t3-js-history` | JavaScript | README에 있고 코드에 없는 명령과 모듈을 더한다 | 11 |
| `t3-js-tests` | JavaScript | 테스트가 없는 모듈의 테스트를 쓴다. 숨은 검사는 결함을 넣은 모듈 8개를 이 테스트가 잡는지 본다 | 9 |
| `t3-js-speed` | JavaScript | 큰 입력에서 느린 프로그램을 빠르게 만든다 (결과는 같아야 한다) | 7 |
| `t3-py-resample` | Python | README에 있고 코드에 없는 명령과 모듈을 더한다 | 12 |
| `t3-py-three-bugs` | Python | 올바른 출력과 다른 원인 3개를 찾아 고친다 | 11 |
| `t3-py-changelist` | Python | 변경 요청 6개를 코드, 테스트, README에 반영한다 | 11 |
| `t3-v-arbiter` | Verilog | 라운드 로빈 중재기 모듈 | 7 |
| `t3-v-uartrx` | Verilog | UART 수신기 모듈 | 7 |

### 디자인: 데이터 파일로 웹 페이지 1개를 만든다

| id | 내용 | 점수 |
|---|---|---:|
| `d-status-board` | 클라우드 서비스 상태 페이지 (상태별 개수, 밝은 화면과 어두운 화면) | 16 |
| `d-pricing` | 요금 페이지 (월과 연 요금 전환, 추천 요금제) | 14 |
| `d-test-report` | 테스트 실행 보고서 (합계 계산, 라이브러리 없는 SVG 차트, 정렬한 표) | 15 |
| `d-signup-form` | 가입 양식 (필드 상태, 오류 메시지, 접근성 속성) | 23 |
| `d-roadmap` | 분기별 로드맵 (상태별 개수, 현재 분기, 인쇄 스타일) | 18 |

디자인 과제의 점수는 요청이 적은 요소가 페이지에 있는지만 센다. 보기 좋은지는 사람이 `eval/compare.mjs`로 비교한다.

## 필요한 프로그램

| 과제 | 프로그램 |
|---|---|
| 모든 과제 | bash, Node.js 22 |
| `*-py-*` | Python 3.9 이상 (`python3` 또는 `python`) |
| `*-v-*` | Icarus Verilog (`iverilog`, `vvp`) |

프로그램이 없는 과제는 `node eval/validate.mjs`가 `no tool`로 알려준다. 그 과제를 빼고 실행한다.
패키지 설치와 네트워크는 필요 없다.

## 폴더

```
lib/                 채점 스크립트가 같이 쓰는 파일 (env.sh, 테스트 도구, htmlcheck.js)
projects/stockroom/  2단계와 3단계의 JavaScript 프로젝트 (재고 장부 명령줄 도구)
projects/sensorlog/  2단계와 3단계의 Python 프로젝트 (센서 CSV 통계 도구)
tasks/<id>/          과제
solutions/<id>/      기준 풀이
REFERENCE.md         기준 풀이와 블라인드 실행의 결과
```

과제 폴더의 파일:

| 파일 | 내용 |
|---|---|
| `prompt.md` | 모델에게 주는 요청 |
| `setup.sh` | 작업 폴더를 준비한다. `start/`의 파일을 복사하거나, 프로젝트를 복사하고 `edits.json`의 변경(결함 넣기, 기능 빼기)을 적용한다 |
| `check.sh` | `hidden/`의 테스트를 실행한다. 통과한 케이스 수를 `$SCORE_FILE`에 쓴다 |
| `hidden/` | 숨은 테스트. 작업 폴더에 복사하지 않는다. 모델은 이 폴더를 받지 않는다 |
| `artifacts.txt` | 디자인 과제만. 사람이 볼 결과 파일의 이름 |

## 과제를 만든 규칙

- 숨은 테스트는 요청, README, 시작 파일이 적은 동작만 확인한다. 적지 않은 형식이나 이름을 요구하지 않는다.
- 케이스 1개가 1점이다. 모든 케이스를 통과해야 성공이다.
- 새 파일을 만드는 과제는 풀이 전에 0점이다. 주어진 코드를 고치는 과제에는 "원래 되던 것이 계속 되는가"를 보는 케이스가 1개 있다. 이 케이스는 풀이 전에도 통과할 수 있다. 그래서 풀이 전 점수는 0 또는 1이다.
- 숫자는 허용 오차로 비교한다.
- 시간 제한이 있는 과제는 `t3-js-speed`뿐이다. 기준 풀이보다 훨씬 느린 한도를 쓴다.

## 실행

```bash
node eval/validate.mjs                                    # 이 컴퓨터에서 실행할 수 있는 과제
node eval/run.mjs --model <id> --variant default --tasks-dir eval/bench/tasks --tasks "t*"
node eval/run.mjs --model <id> --variant current --tasks-dir eval/bench/tasks --tasks "t*"
node eval/report.mjs eval/results --baseline default
```

`--tasks`의 `t1-*`처럼 `*`로 끝나는 이름은 그 글로 시작하는 모든 과제다.

## 알아둘 것

- 숨은 테스트와 기준 풀이는 이 저장소에 있다. 실행기는 pi에게 빈 작업 폴더만 준다. 그래도 모델이 작업 폴더 밖의 파일을 찾아서 읽으면 볼 수 있다. 의심되면 `--keep-events`로 실행 기록을 남기고 확인한다.
- 이 저장소는 공개다. 나중에 나온 모델은 이 과제를 학습했을 수 있다. 그 모델의 절대 점수는 믿지 않는다. 같은 모델의 두 변형을 비교하는 데는 영향이 작다.
- 과제는 작다. 한 과제에서 바꾸는 파일은 10개보다 적다.

## 과제를 더할 때

1. `tasks/<id>/`에 `prompt.md`, `setup.sh`, `check.sh`, `hidden/`을 만든다. 스크립트의 첫 줄은 `. "$TASK_DIR/../../lib/env.sh"`다.
2. `solutions/<id>/`에 기준 풀이를 둔다: 덮어쓸 파일, `fix.patch`, 또는 `solve.sh`.
3. `node eval/validate.mjs --tasks <id>`가 `ok`이고 점수가 `0/N -> N/N`인지 확인한다.
4. 숨은 테스트를 모르는 사람이나 모델이 요청만 읽고 풀어 본다. 요청에 없는 것을 요구하는 케이스는 요청을 고치거나 케이스를 뺀다.
