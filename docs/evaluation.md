# 프로필 평가

번들 프로필 값은 시작값이다. 사내 모델에 맞는지는 측정해서 정한다.
`eval/run.mjs`는 과제 묶음을 순정 pi로 실행하고 실행마다 기록 1개를 남긴다. `eval/report.mjs`는 기록을 표로 만들고 기준선과 비교해서 채택 여부를 판정한다.

```bash
node eval/run.mjs --model big-latest --variant default        # 기준선
node eval/run.mjs --model big-latest --variant ./variants/a   # 변경한 프로필
node eval/report.mjs eval/results                             # 표와 판정
```

`npm run eval -- <옵션>`과 `npm run eval:report -- <결과 폴더>`도 같다.

| 도구 | 하는 일 |
|---|---|
| `eval/run.mjs` | 과제 묶음을 실행하고 기록을 쓴다 |
| `eval/report.mjs` | 기록으로 표와 판정을 만든다 |
| `eval/validate.mjs` | 모델 없이 과제 묶음을 검증한다: [과제 묶음 검증](#과제-묶음-검증) |
| `eval/compare.mjs` | 사람이 두 변형의 결과 파일을 블라인드로 비교한다: [블라인드 비교](#블라인드-비교) |

하네스의 효과를 재는 과제 묶음은 `eval/bench/`에 있다([설명](../eval/bench/README.md)). 사내에서 재는 절차는 [benchmark.md](benchmark.md)에 있다.

## 과제

과제는 폴더 1개다. 폴더 이름이 과제 id다. 파일 3개가 있어야 한다.

| 파일 | 내용 |
|---|---|
| `prompt.md` | 모델에게 주는 요청. 표준 입력으로 pi에 보낸다. 앞뒤 공백을 지우고 CRLF를 LF로 바꾼다 |
| `setup.sh` | 빈 작업 폴더를 준비한다. 작업 폴더에서 실행한다. 종료 코드가 0이 아니면 pi를 실행하지 않는다 |
| `check.sh` | 결과를 판정한다. 작업 폴더에서 실행한다. 종료 코드 0이 성공이다 |

- 두 스크립트는 bash로 실행한다. 환경 변수 `TASK_DIR`가 과제 폴더를 가리킨다. 과제 폴더의 파일은 `"$TASK_DIR/파일"`로 쓴다.
- pi는 `TASK_DIR`를 받지 않는다. pi가 받는 것은 `setup.sh`가 준비한 작업 폴더와 요청뿐이다. 숨기는 테스트는 과제 폴더에 두고 `check.sh`가 거기에서 실행한다.
- 두 스크립트의 제한 시간은 각각 120초다.
- 성공은 `check.sh`의 종료 코드다. 사람이 채점하는 과제는 넣지 않는다. 사람이 봐야 하는 결과는 [보관](#결과-파일-보관)하고 [블라인드로 비교](#블라인드-비교)한다.
- 프롬프트는 `/`로 시작하면 안 된다. pi가 명령으로 실행하기 때문이다. 실행기가 이런 과제를 거부한다.
- 스크립트는 Git Bash에도 있는 도구(`cat`, `cp`, `test`, `tr`, `wc`, `diff`, `printf`)를 쓴다. 네트워크를 쓰지 않는다.
- bash와 Node.js가 아닌 프로그램이 필요한 스크립트는 그 프로그램이 없을 때 stderr에 `MISSING: <프로그램>`을 쓰고 종료 코드 97로 끝난다. `eval/validate.mjs`가 이 과제를 `no tool`로 알려준다.

과제 폴더에 더 둘 수 있는 것:

| 파일 | 내용 |
|---|---|
| `artifacts.txt` | 사람이 볼 결과 파일의 목록: [결과 파일 보관](#결과-파일-보관) |
| 그 밖의 파일과 폴더 | 스크립트가 `"$TASK_DIR/..."`로 쓴다. 예: 시작 파일, 숨은 테스트 |

### 점수

`check.sh`는 부분 점수를 남길 수 있다. 환경 변수 `SCORE_FILE`이 가리키는 파일의 첫 줄에 `통과/전체`를 쓴다. 예: `7/12`.

- 전체는 1 이상이고 통과는 전체보다 클 수 없다. 형식이 다르면 점수가 없는 실행이다.
- 성공은 여전히 종료 코드다. 점수는 실패한 실행이 얼마나 가까웠는지를 보여준다.
- 기록의 `checkPassed`, `checkTotal`이 이 값이다. 보고서의 `Score` 열은 실행별 `통과/전체`의 평균이다.
- 한 모델에서 어느 실행이든 점수를 쓴 과제는 "점수가 있는 과제"다. 이 과제의 실행 중 점수를 쓰지 못한 실행(제한 시간 초과, `setup.sh` 실패)은 0으로 센다.

케이스 하나를 끝낼 때마다 파일을 다시 쓰면, 스크립트가 제한 시간에 걸려도 그때까지의 점수가 남는다.

### 결과 파일 보관

`artifacts.txt`는 작업 폴더의 파일 경로를 한 줄에 1개씩 적는다. 빈 줄과 `#`로 시작하는 줄은 무시한다.

- 경로는 작업 폴더 기준이고 `/`로 나눈다. 절대 경로, `..`, `\`는 쓸 수 없다. 실행기가 이런 목록을 거부한다(종료 코드 2). 20개까지 쓴다.
- `--keep-artifacts`를 주면 실행기가 pi와 `check.sh`가 끝난 뒤에 이 파일들을 `<과제>-<번호>.artifacts/`에 복사한다. 주지 않으면 복사하지 않는다.
- 일반 파일만 복사한다. 링크, 폴더, 5 MiB보다 큰 파일은 복사하지 않는다. 모델이 쓰지 않은 파일은 건너뛴다.
- 기록의 `artifacts`는 복사한 파일 수다. `--keep-artifacts`를 주지 않았거나 과제에 `artifacts.txt`가 없으면 `null`이다.
- 이 파일들은 모델의 출력이다. 사내 과제에서는 보관 위치에 주의한다.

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
`*`로 끝나는 이름은 그 글로 시작하는 모든 과제다(이름 순서). 예: `--tasks "t1-*,t2-*"`. 셸이 `*`를 바꾸지 않게 따옴표를 쓴다. 맞는 과제가 없으면 실행기가 멈춘다.

### 과제 묶음 검증

```bash
node eval/validate.mjs                                 # eval/bench/tasks
node eval/validate.mjs --tasks-dir ~/eval-tasks --solutions-dir ~/eval-solutions
```

모델을 호출하지 않는다. 과제마다 새 임시 폴더에서 2번 실행한다.

| 실행 | 순서 | 기대 |
|---|---|---|
| 1 | `setup.sh`, `check.sh` | 실패한다. 아직 풀지 않았기 때문이다 |
| 2 | `setup.sh`, 풀이 적용, `check.sh` | 성공한다. 점수를 쓰는 과제는 만점이다 |

풀이는 `<풀이 폴더>/<과제 id>/`에 둔다. 풀이 폴더의 기본값은 과제 묶음 옆의 `solutions`다. 형식은 3가지다.

| 풀이 폴더의 내용 | 적용 방법 |
|---|---|
| `solve.sh` | 작업 폴더에서 bash로 실행한다. `TASK_DIR`와 `SOLUTION_DIR`가 있다 |
| `fix.patch` | 작업 폴더에서 `git apply`로 적용한다 |
| 그 밖의 파일 | 작업 폴더에 덮어쓴다 |

출력은 과제마다 한 줄이다.

| 줄 | 뜻 |
|---|---|
| `ok  <과제>  0/12 -> 12/12  0.4 s` | 실행 1과 실행 2의 점수, 걸린 시간. 점수를 쓰지 않는 과제는 `-`다 |
| `no tool  <과제>  MISSING: iverilog` | 이 컴퓨터에 필요한 프로그램이 없다. 실패가 아니다 |
| `FAIL  <과제>  <이유>` | 과제나 풀이에 결함이 있다. 예: `the check passes before the solution` |

마지막 줄 `Runnable tasks (for --tasks): ...`는 `ok`인 과제의 목록이다. 실행기의 `--tasks`에 그대로 쓴다.
종료 코드: `FAIL`이 없으면 0, 있으면 1, 사용법 문제는 2.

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
| `repair failures ...` | 변형이나 기준선에 [응답 복구 실패](#응답-복구-실패)가 있다 |

### 응답 복구 실패

복구 도중 실행이 끝나면 턴이나 토큰이 줄어도 작업 효율이 좋아졌다고 볼 수 없다. `check.sh`의 성공 여부와 점수는 그대로 두고, 복구 실패가 한 번이라도 있으면 채택 판정을 보류한다.

- 메인 세션은 로그의 `repair_failed` 수와 JSON의 `HARNESS-REPAIR-FAILED:` 오류 수 중 큰 값을 쓴다. 두 곳에 기록된 같은 실패를 두 번 세지 않는다. 여기에 서브에이전트가 로그에 남긴 `repair_failed` 수를 더한다.
- 복구 요청과 실패는 별도로 센다. 빈 응답에 한 번 다시 요청했는데 또 빈 응답으로 끝나면 `Repairs`와 `Repair failures`가 각각 1이다. 실행기 출력에는 `1 repair failure(s)`가 붙는다.
- 하네스가 표시한 복구 실패는 모델 요청 오류에 더하지 않는다. 복구 요청 자체가 서버 오류로 끝나면 두 열에 모두 기록하고 판정 이유로 요청 오류를 먼저 보여준다.
- 이전 기록에는 `repairFailures`가 없어 합계에 0으로 반영한다. 복구 실패 여부를 확인하려면 같은 버전으로 두 변형을 다시 실행한다.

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
같은 날 같은 모델과 변형으로 다시 실행하면, 실행기는 과제의 첫 실행 전에 그 과제의 이전 기록 파일(`<과제>-<번호>.jsonl`, `<과제>-<번호>.events.jsonl`)과 보관한 결과 파일(`<과제>-<번호>.artifacts/`)을 지우고 `replaced <k> earlier record file(s) of <과제>`를 출력한다. 그래서 한 과제의 기록은 언제나 실행기 호출 1번의 기록이다. 이전 기록을 남기려면 `--out`이나 `--label`을 다르게 준다.

| 필드 | 내용 |
|---|---|
| `phase` | 실행을 끝낸 단계. `setup`(setup.sh 실패. pi와 check는 실행하지 않는다), `pi-timeout`(pi가 제한 시간을 넘었다. check는 실행하지 않는다), `check`(check.sh 실패), `done`(성공) |
| `success` | `phase`가 `done`일 때만 `true` |
| `wallMs` | pi 단계의 시간 |
| `turns`, `toolCalls` | pi의 `turn_end`, `tool_execution_end` 이벤트 수 |
| `errorTurns` | 오류로 끝난 모델 요청의 수 |
| `inputTokens`, `outputTokens` | 턴마다 엔드포인트가 알려준 사용량의 합. 입력에는 캐시 토큰을 더한다. 엔드포인트가 사용량을 주지 않으면 `null`이다 |
| `repairs`, `budget` | 확장 로그의 복구와 턴 예산 이벤트 수 |
| `repairFailures` | 실행 중 기록한 응답 복구 실패 횟수. 서브에이전트 포함 |
| `hexaharness` | 작업 폴더의 HexaHarness trip wire 수(`sensor-regression`, `repeated-error`). HexaHarness 이벤트가 없으면 `null` |
| `extensionErrors` | 확장 오류 수. pi 1.8.0의 JSON 모드는 stderr에 `Extension error (...)`를 쓴다. 이 줄도 센다 |
| `piExit`, `checkExit`, `timedOut` | 종료 코드와 제한 시간 초과 여부 |
| `checkPassed`, `checkTotal` | `check.sh`가 `$SCORE_FILE`에 쓴 [점수](#점수). 쓰지 않았으면 `null` |
| `artifacts` | [보관한 결과 파일](#결과-파일-보관)의 수. 보관하지 않는 실행은 `null` |

실행하지 않은 단계의 필드는 `null`이다. 기록에는 프롬프트와 도구 출력이 없다.
`--keep-events`를 주면 pi의 JSON 출력 전체를 `<과제>-<번호>.events.jsonl`에 같이 저장한다. 이 파일에는 프롬프트와 도구 출력이 있다. 사내 과제에서는 보관 위치에 주의한다.

보고서의 열:

| 열 | 내용 |
|---|---|
| Runs, Success | 실행 수, 성공률 |
| Score | [점수](#점수)의 평균. 점수가 있는 과제의 실행만 쓴다. 그런 과제가 없으면 `-` |
| Turns, Tool calls, Tokens, Wall s | 중앙값. 그 수치가 있는 실행만 쓴다. 수치가 없으면 `-` |
| Repairs | 복구 요청 수의 합 |
| Repair failures | 응답 복구 실패 횟수의 합 |
| Budget stops | 소프트 또는 하드 턴 한도가 작동한 실행의 수 |
| Error runs | 모델 요청이 오류로 끝난 실행의 수 |
| HexaHarness events | trip wire 수의 합. HexaHarness 이벤트가 있는 실행이 없으면 `-` |

```bash
node eval/report.mjs eval/results --baseline default --format md --out report.md
node eval/report.mjs eval/results --format json
```

## 블라인드 비교

디자인처럼 테스트로 판정할 수 없는 결과는 사람이 본다. `eval/compare.mjs`는 두 변형의 보관한 결과 파일을 좌우에 보여준다.
어느 쪽이 어느 변형인지는 쌍마다 무작위로 정하고 페이지에 쓰지 않는다.

```bash
node eval/run.mjs --model big-latest --variant default --tasks "d-*" --tasks-dir eval/bench/tasks --keep-artifacts
node eval/run.mjs --model big-latest --variant current --tasks "d-*" --tasks-dir eval/bench/tasks --keep-artifacts
node eval/compare.mjs eval/results --model big-latest --a default --b current
# compare.html을 브라우저에서 열고, 쌍마다 고르고, "Save the choices"로 compare-choices.json을 저장한다
node eval/compare.mjs --score compare-choices.json --key <출력 폴더>/compare-key.json
```

| 옵션 | 내용 |
|---|---|
| `--model`, `--a`, `--b` | 모델과 두 변형. 기록에 있는 이름 그대로 쓴다 |
| `--tasks <a,b*>` | 보여줄 과제. 기본값은 두 변형에 다 있는 모든 과제 |
| `--seed <n>` | 순서와 좌우를 정하는 난수의 시작값. 기본값은 무작위다. 키 파일에 남는다 |
| `--out <폴더>` | 기본값은 `<결과 폴더>/compare-<모델>-<a>-vs-<b>` |
| `--tasks-dir <폴더>` | 과제 묶음. 페이지가 과제의 `prompt.md`를 같이 보여준다. 기본값은 `eval/bench/tasks` |
| `--format md\|json` | `--score`의 출력 형식 |

- 쌍은 두 변형에 다 있는 과제와 실행 번호다. `--keep-artifacts`로 실행한 기록만 쓴다. 모델이 파일을 쓰지 않은 실행은 `No file.`로 나온다.
- 같은 과제와 번호가 여러 날에 있으면 가장 늦은 실행을 쓴다.
- `.html` 파일은 프레임 안에서 보여준다. 스크립트는 실행되지만 네트워크 주소와 다른 파일은 읽지 못한다. 그림 파일은 그림으로, 그 밖의 파일은 글(앞의 20,000자)로 보여준다.
- 페이지는 변형의 이름과 경로를 담지 않는다. `compare-key.json`에 쌍마다 왼쪽이 어느 변형인지 있다. **선택을 저장하기 전에 열지 않는다.**
- 선택은 브라우저의 저장 공간에도 남는다. 페이지를 다시 열어도 이어서 고를 수 있다.
- `--score`는 과제별로 각 변형이 더 낫다고 고른 쌍의 수, `Same`의 수, 고르지 않은 쌍의 수를 출력한다. 그리고 한쪽을 고른 쌍으로 부호 검정(양쪽)의 p 값을 계산한다.
- p 값은 "두 변형이 같을 때 이만큼 치우친 결과가 나올 확률"이다. 0.05보다 작으면 차이가 있다고 본다. 한쪽을 고른 쌍이 5개 이하면 0.05보다 작아질 수 없다.
- 종료 코드: 0, 또는 사용법 문제, 쌍이 없는 경우, 키와 맞지 않는 선택 파일은 2.

## 실행 방식

실행 1회의 순서는 다음과 같다.

1. 빈 임시 작업 폴더를 만든다.
2. `setup.sh`를 실행한다.
3. pi를 실행한다: `pi -p --mode json --no-session --model <provider>/<id>`. 프롬프트는 표준 입력으로 보낸다. `-`로 시작하는 프롬프트를 옵션으로 읽지 않고, 명령줄 길이 제한도 없다.
4. `check.sh`를 실행한다. pi가 제한 시간을 넘었으면 실행하지 않는다.
5. `--keep-artifacts`가 있으면 `artifacts.txt`의 파일을 복사한다. pi가 제한 시간을 넘은 실행에서도 복사한다.
6. 기록을 쓰고 임시 폴더를 지운다.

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
