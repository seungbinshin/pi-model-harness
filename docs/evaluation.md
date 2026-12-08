# 프로필 평가

프로필 값은 공개 자료에서 가져온 시작값이다. 사내 모델에 맞는지는 측정해서 정한다.
`eval/run.mjs`는 과제 묶음을 순정 pi로 실행하고 실행마다 기록 1개를 남긴다. `eval/report.mjs`는 기록을 표로 만들고 기준선과 비교해서 채택 여부를 판정한다.

```bash
node eval/run.mjs --model big-latest --variant default        # 기준선
node eval/run.mjs --model big-latest --variant ./variants/a   # 변경한 프로필
node eval/report.mjs eval/results                             # 표와 판정
```

`npm run eval -- <옵션>`과 `npm run eval:report -- <결과 폴더>`도 같다.

## 과제

과제는 폴더 1개다. 폴더 이름이 과제 id다. 파일 3개가 있어야 한다.

| 파일 | 내용 |
|---|---|
| `prompt.md` | 모델에게 주는 요청. 표준 입력으로 pi에 보낸다. 앞뒤 공백을 지우고 CRLF를 LF로 바꾼다 |
| `setup.sh` | 빈 작업 폴더를 준비한다. 작업 폴더에서 실행한다. 종료 코드가 0이 아니면 pi를 실행하지 않는다 |
| `check.sh` | 결과를 판정한다. 작업 폴더에서 실행한다. 종료 코드 0이 성공이다 |

- 두 스크립트는 bash로 실행한다. 환경 변수 `TASK_DIR`가 과제 폴더를 가리킨다. 과제 폴더의 파일은 `"$TASK_DIR/파일"`로 쓴다.
- 두 스크립트의 제한 시간은 각각 120초다.
- 판정은 종료 코드다. 사람이 읽고 판단해야 하는 과제는 넣지 않는다.
- 프롬프트는 `/`로 시작하면 안 된다. pi가 명령으로 실행하기 때문이다. 실행기가 이런 과제를 거부한다.
- 스크립트는 bash와 Node.js만 쓴다. Git Bash에도 있는 도구(`cat`, `cp`, `test`, `tr`, `wc`, `diff`, `printf`)를 쓴다. 네트워크를 쓰지 않는다.

예제 과제 2개가 `eval/tasks/`에 있다.

| 과제 | 내용 |
|---|---|
| `fix-off-by-one` | `sum.js`의 반복문이 마지막 원소를 더하지 않는다. `node test.js`가 통과하게 고친다. `test.js`를 바꾸면 실패다 |
| `count-lines-script` | 첫 인자 파일의 줄 수를 출력하는 `count.sh`를 만든다. 판정 스크립트가 만드는 두 번째 파일로도 확인한다 |

### 사내 과제

사내 코드나 사내 요청이 들어간 과제는 이 저장소에 두지 않는다. 별도 폴더에 두고 `--tasks-dir`로 준다.

```bash
node eval/run.mjs --model big-latest --tasks-dir ~/eval-tasks --tasks review-diff,fix-build
```

`--tasks`는 과제 id 목록이다. 적은 순서로 실행한다. 주지 않으면 과제 폴더의 모든 과제를 이름 순서로 실행한다.

## 변형

`--variant`가 프로필의 변형을 정한다.

| 값 | 내용 |
|---|---|
| `default` (기본값) | 기준선. 모든 모델이 `_default`를 쓴다. pi의 기본 동작이다. `config.json`과 `aliases.json`은 그대로 적용한다 |
| `current` | 지금 pi가 쓰는 프로필: 번들 프로필과 에이전트 폴더의 사용자 프로필 |
| 폴더 경로 | 이 폴더의 프로필 파일. 에이전트 폴더의 사용자 프로필 대신 쓴다. 번들 프로필은 먼저 읽는다 |

변형 폴더의 프로필 파일은 같은 id의 번들 프로필을 **파일 단위로 대체**한다. 값을 합치지 않는다.
그래서 변형 파일에는 시험하는 항목과 이미 채택한 항목을 쓴다. 쓰지 않은 항목은 pi의 기본값이 된다.

결과에 쓰는 변형 이름은 `default`, `current`, 또는 폴더 이름이다. `--label`로 바꿀 수 있다.

실행기는 확장에 환경 변수로 변형을 알려준다. pi의 자식 프로세스(서브에이전트)도 같은 변형과 같은 로그를 쓴다.

| 변수 | 내용 |
|---|---|
| `MODEL_HARNESS_BASELINE=1` | 프로필 파일을 읽지 않는다. 모든 모델이 `_default`다 |
| `MODEL_HARNESS_PROFILES_DIR` | 이 폴더가 에이전트 폴더의 `model-harness/profiles`를 대신한다 |
| `MODEL_HARNESS_LOG` | 이 실행의 로그 파일. `config.json`의 `log`를 대신한다 |

## 절차

1. 기준선을 측정한다: `--variant default`. 모든 과제를 3회씩 실행한다.
2. 한 번에 항목 1개만 바꾼다. 순서는 다음과 같다.
   1. compat과 샘플링 값
   2. 도구
   3. 복구와 턴 예산
   4. 프롬프트
   5. HexaHarness 모듈(`env.HEXAHARNESS_PROFILE`)
3. 채택 규칙: 성공률이 기준선보다 낮지 않고, 토큰 중앙값 또는 턴 중앙값이 기준선보다 낮으면 채택한다. `eval/report.mjs`가 이 규칙으로 판정한다.
4. 채택한 값과 그 수치를 `docs/profile-decisions.md`에 쓴다. 다음 항목은 채택한 값 위에서 시험한다.
5. 다음 항목을 비교할 때는 앞에서 채택한 변형이 기준선이다: `node eval/report.mjs eval/results --baseline <채택한 변형>`. 그래야 보고서가 새 항목의 효과만 보여준다.

반복 횟수는 3회가 최소다. 과제가 적으면 실행 1회의 차이는 결과가 아니다. 차이가 작으면 반복을 늘려서 다시 측정한다.

판정이 없는 경우와 그 이유:

| 이유 | 뜻 |
|---|---|
| `no baseline` | 같은 모델의 기준선 기록이 없다 |
| `the task set differs from the baseline` | 과제 묶음이나 과제별 실행 횟수가 기준선과 다르다 |
| `the token median and the turn median cannot be compared` | 양쪽 중 한쪽에 토큰 수치와 턴 수치가 없다 |
| `request errors: ...` | 변형이나 기준선에 모델 요청이 오류로 끝난 실행이 있다. [요청 오류](#요청-오류)를 본다 |

### 요청 오류

모델 요청이 오류로 끝나도 pi 1.8.0은 종료 코드 0으로 끝난다. 그 턴의 `turn_end`에 `stopReason: "error"`가 있다.
이런 실행의 수치는 모델의 수치가 아니다. 엔드포인트의 상태가 결과를 정했기 때문이다.

- 기록: `errorTurns`가 오류로 끝난 요청의 수다. 오류 글은 기록에 쓰지 않는다.
- 실행기 출력: 그 실행의 줄 끝에 `<N> request error(s): <첫 오류>`가 붙는다.
- 보고서: `Error runs` 열이 오류가 있는 실행의 수다. 변형이나 기준선의 `(all)` 행에 오류 실행이 있으면 판정하지 않는다.
- 실행의 성공은 그대로 `check.sh`의 종료 코드다.

흔한 원인:

- 엔드포인트의 분당 요청 수 한도. 실행 사이에 시간을 두거나 한도를 확인한다.
- 엔드포인트가 받지 않는 요청 필드. 변형 프로필의 `request`나 샘플링 값이 원인일 수 있다. 엔드포인트 조사 스크립트(`scripts/probe-endpoint.mjs`)로 확인한다.

원인을 고친 다음 그 변형과 기준선을 다시 실행한다.

### 다시 평가할 때

- 별칭이 가리키는 모델이 바뀌었다.
- 모델 버전이나 서빙 설정(엔진, tool call parser, 양자화)이 바뀌었다.
- pi 버전이 바뀌었다.

## 기록

기록은 `<결과 폴더>/<날짜>/<모델>/<변형>/<과제>-<번호>.jsonl`에 JSON 1줄로 쓴다. 날짜는 실행기를 시작한 날의 현지 날짜다. 이름의 `/`, `\`, `:`는 `_`로 바꾼다.
같은 날 같은 모델과 변형으로 다시 실행하면, 실행기는 과제의 첫 실행 전에 그 과제의 이전 기록 파일(`<과제>-<번호>.jsonl`, `<과제>-<번호>.events.jsonl`)을 지우고 `replaced <k> earlier record file(s) of <과제>`를 출력한다. 그래서 한 과제의 기록은 언제나 실행기 호출 1번의 기록이다. 이전 기록을 남기려면 `--out`이나 `--label`을 다르게 준다.

| 필드 | 내용 |
|---|---|
| `phase` | 실행을 끝낸 단계. `setup`(setup.sh 실패. pi와 check는 실행하지 않는다), `pi-timeout`(pi가 제한 시간을 넘었다. check는 실행하지 않는다), `check`(check.sh 실패), `done`(성공) |
| `success` | `phase`가 `done`일 때만 `true` |
| `wallMs` | pi 단계의 시간 |
| `turns`, `toolCalls` | pi의 `turn_end`, `tool_execution_end` 이벤트 수 |
| `errorTurns` | 오류로 끝난 모델 요청의 수 |
| `inputTokens`, `outputTokens` | 턴마다 엔드포인트가 알려준 사용량의 합. 입력에는 캐시 토큰을 더한다. 엔드포인트가 사용량을 주지 않으면 `null`이다 |
| `repairs`, `budget` | 확장 로그의 복구와 턴 예산 이벤트 수 |
| `hexaharness` | 작업 폴더의 HexaHarness trip wire 수(`sensor-regression`, `repeated-error`). HexaHarness 이벤트가 없으면 `null` |
| `extensionErrors` | 확장 오류 수. pi 1.8.0의 JSON 모드는 stderr에 `Extension error (...)`를 쓴다. 이 줄도 센다 |
| `piExit`, `checkExit`, `timedOut` | 종료 코드와 제한 시간 초과 여부 |

실행하지 않은 단계의 필드는 `null`이다. 기록에는 프롬프트와 도구 출력이 없다.
`--keep-events`를 주면 pi의 JSON 출력 전체를 `<과제>-<번호>.events.jsonl`에 같이 저장한다. 이 파일에는 프롬프트와 도구 출력이 있다. 사내 과제에서는 보관 위치에 주의한다.

보고서의 열:

| 열 | 내용 |
|---|---|
| Runs, Success | 실행 수, 성공률 |
| Turns, Tool calls, Tokens, Wall s | 중앙값. 그 수치가 있는 실행만 쓴다. 수치가 없으면 `-` |
| Repairs | 복구 요청 수의 합 |
| Budget stops | 소프트 또는 하드 턴 한도가 작동한 실행의 수 |
| Error runs | 모델 요청이 오류로 끝난 실행의 수 |
| HexaHarness events | trip wire 수의 합. HexaHarness 이벤트가 있는 실행이 없으면 `-` |

```bash
node eval/report.mjs eval/results --baseline default --format md --out report.md
node eval/report.mjs eval/results --format json
```

## 실행 방식

실행 1회의 순서는 다음과 같다.

1. 빈 임시 작업 폴더를 만든다.
2. `setup.sh`를 실행한다.
3. pi를 실행한다: `pi -p --mode json --no-session --model <provider>/<id>`. 프롬프트는 표준 입력으로 보낸다. `-`로 시작하는 프롬프트를 옵션으로 읽지 않고, 명령줄 길이 제한도 없다.
4. `check.sh`를 실행한다.
5. 기록을 쓰고 임시 폴더를 지운다.

- `<provider>`는 `config.json`의 `provider`다. `--model`에 `/`가 있으면 그대로 쓴다.
- pi에는 `PI_OFFLINE=1`을 준다.
- 제한 시간(`--timeout-ms`, 기본값 900000)을 넘으면 pi와 그 자식 프로세스를 멈춘다. Linux와 macOS에서는 pi의 프로세스 그룹에 SIGTERM을 보낸다. pi가 bash 도구의 명령을 멈춘다. 3초 뒤에 남은 프로세스에 SIGKILL을 보낸다. Windows에서는 `taskkill /T /F`를 쓴다.
- 실행기가 SIGINT나 SIGTERM을 받으면 진행 중인 pi를 같은 방법으로 멈추고 임시 폴더를 지운 다음 종료한다. 멈춘 실행은 기록하지 않는다.
- 종료 코드: 모든 실행을 기록하면 0. 사용법이나 준비 문제(모델 없음, 과제 없음, `config.json` 오류, 변형 폴더 없음, pi 없음, bash 없음)는 2.

## 한계

- 서브에이전트 프로세스의 토큰은 수치에 없다. 메인 프로세스의 출력만 센다. 복구와 턴 예산 이벤트는 같은 로그에 쓰므로 서브에이전트 것도 센다.
- 실행은 한 번에 1개씩 한다. 과제가 많으면 오래 걸린다.
- 모델의 응답은 매번 다르다. 기록 수가 적으면 판정도 흔들린다.

## Windows에서

- `setup.sh`와 `check.sh`는 Git Bash로 실행한다. 실행기는 pi와 같은 순서로 Git Bash를 찾는다: `%ProgramFiles%\Git\bin\bash.exe`, `%ProgramFiles(x86)%\Git\bin\bash.exe`, `PATH`에 있는 git의 설치 폴더.
- PATH의 `bash`는 쓰지 않는다. 대개 WSL 실행기이고, Windows 경로의 스크립트를 실행하지 못한다.
- Git Bash가 다른 곳에 있으면 `--shell <bash.exe 경로>`를 준다.
- 저장소의 `.gitattributes`가 `.sh` 파일을 LF 줄 끝으로 받게 한다. 사내 과제 폴더에도 같은 규칙을 둔다: `*.sh text eol=lf`.
