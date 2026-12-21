# 변경 기록

## 0.4.0

### DeepSeek V4.1 Flash 1217

- 1217 전용 프로필과 프롬프트를 추가했다. `deepseek-1217`은 예시 별칭이다. 버전이 없는 이름과 기존 1017 매핑은 그대로 둔다. 1217의 설정은 1017에서 복사한 시작값이며 사내 모델 측정이 필요하다.
- 별칭이 가리키는 모델이 바뀌어도 현재 실행의 복구 요청은 기존 프로필의 요청 필드를 유지한다. 다음 입력부터 새 프로필을 쓴다.

### 응답 복구

- 재시도를 다 쓴 빈 응답이나 텍스트 도구 호출이 정상 종료로 처리되던 문제를 고쳤다. `pi -p`는 종료 코드 1, JSON과 RPC는 `stopReason: "error"`와 `HARNESS-REPAIR-FAILED:` 진단을 준다. 서브에이전트 실패도 부모에게 전달된다.
- 복구에 턴 한도를 적용한다. 구조화된 호출, 코드 블록의 예시, 중단, 서버 오류, 출력 잘림 때문에 복구를 다시 요청하지 않는다. 서버 오류는 pi 자체 재시도까지 기다려 판정한다.
- 로그에서 재시도와 최종 실패(`repair_failed`)를 구분한다. 평가 보고서는 `Repair failures` 열을 추가했다. 복구 실패가 있으면 과제 점수를 보존하고 프로필 채택 판정을 보류한다.
- 위임 테스트벤치는 메인 모델의 마지막 답변이 오류나 중단이면 `single`과 `parallel`을 실패로 처리한다.
- Node.js 24에서 `t3-js-tests`의 기준 풀이를 테스트가 없는 파일로 오인하지 않도록 결과 형식을 TAP으로 지정했다.

## 0.3.1

확장(`extensions/`)과 번들 프로필은 바뀌지 않았다. 이미 설치한 확장은 그대로 동작한다.

### 위임 예제

- `examples/agents/worker.md`: 구현용 에이전트. 과제 1개를 자기 컨텍스트에서 하고 바꾼 파일과 실행한 확인을 보고한다. 예시 모델은 `internal/llm-latest`다.
- `examples/prompts/fanout.md`: pi 프롬프트 템플릿 `/fanout <목표>`. 메인 모델이 목표를 독립된 과제로 나누고 `subagent` 도구를 병렬 모드로 1번 호출해서 `worker` 에이전트들에게 맡긴다.
- `examples/delegation/`: 서로 의존하지 않는 과제 3개가 있는 데모 프로젝트와 기준 풀이.

### 위임 테스트벤치

- `scripts/delegation.mjs` (`npm run delegation`): 작업 중에 여러 모델을 쓰는 위임 경로를 한 줄씩 점검한다. 결과는 `ok`, `warn`, `FAIL`, `skip`이고, `FAIL`이 있으면 종료 코드가 1이다.
- 모델 요청이 없는 점검(`--static`): pi를 프롬프트 없이 시작해서 확인한다. 메인 세션의 모델과 프로필, `subagent` 도구, 에이전트 정의(pi 패키지의 YAML 리더로 읽는다. 읽지 못하는 파일이 있으면 도구가 모든 에이전트에서 실패하므로 `FAIL`이다), 정의마다 pi가 그 `model` 줄로 시작되는지, 메인 모델과 다른 모델을 쓰는 에이전트가 있는지, 프롬프트 템플릿.
- 모델 요청이 있는 단계: `agents`(에이전트마다 서브에이전트 프로세스로 답하는지), `single`(메인 모델이 에이전트 1개를 호출하고 토큰이 돌아오는지), `parallel`(`/fanout` 프롬프트로 데모 프로젝트의 과제 3개가 `worker` 프로세스들에 가고 테스트가 통과하는지).
- 테스트벤치는 자기 로그 파일과 작업 폴더를 쓴다. 설정 파일과 사용자의 `harness.log`를 바꾸지 않는다. API 키, 헤더 값, 엔드포인트 주소를 출력하지 않는다. bash가 필요 없다.
- `docs/delegation.md`: 이 패키지가 모델을 고르지 않는다는 것, 위임의 조건 4가지, 준비 명령, 예제, 테스트벤치의 줄과 조치.

### 고침

- README의 `npm test` 기대 결과(3단계, 8단계)가 0.2.0의 수였다. 지금 값으로 고쳤다.
- `docs/subagents.md`: pi가 모르는 `model` 값과 `model` 줄이 없는 에이전트의 동작을 적었다.

### 내부

- `scripts/lib/settings.mjs`(설정 파일 읽기, 출력에서 가릴 글)와 `scripts/lib/process-tree.mjs`(pi와 자식 프로세스 멈추기)를 `scripts/doctor.mjs`와 `eval/run.mjs`에서 꺼냈다. 동작은 같다.

### 검사

- 통합 검사 7개: `M1`~`M7`. 모의 엔드포인트가 메인 모델, 에이전트, `worker`의 답을 낸다.
- 단위 테스트 49개: 에이전트 정의 읽기, pi 기록과 확장 로그 읽기, 단계별 판정, 프롬프트 템플릿 채우기, 데모 프로젝트, 설정 도우미, 프로세스 멈추기.
- 변이 항목 17개: 테스트벤치에서 동작 하나를 지우면 `M` 검사가 실패한다.

## 0.3.0

### 벤치 팩

- `eval/bench/`: 하네스를 쓸 때와 쓰지 않을 때의 차이를 재는 과제 29개. 난이도 3단계 × 8개(JavaScript, Python, bash, Verilog)와 디자인 5개다.
- 과제마다 숨은 테스트와 기준 풀이가 있다. 숨은 테스트는 케이스 수로 부분 점수를 준다.
- 디자인 과제는 데이터 파일로 `index.html` 1개를 만든다. `eval/bench/lib/htmlcheck.js`가 요청이 적은 요소, 글, 계산한 숫자가 페이지에 있는지 센다.
- `eval/bench/REFERENCE.md`: 기준 풀이의 결과와 블라인드 실행의 결과. 숨은 테스트를 모르는 Claude Haiku 5.5가 29개를 모두 1회에 통과했다.
- `docs/benchmark.md`: 사내 벤치마크 절차. 사내 저장소의 커밋으로 과제를 만드는 방법과 pi에게 주는 요청이 있다.

### 평가 도구

- `eval/validate.mjs`: 모델 없이 과제 묶음을 검증한다. 과제마다 풀이 없이(실패해야 한다), 기준 풀이로(만점이어야 한다) 실행한다. 프로그램이 없는 과제는 `no tool`로 알려준다.
- `eval/compare.mjs`: 사람이 두 변형의 결과 파일을 블라인드로 비교한다. 좌우는 쌍마다 무작위이고 페이지에 변형 이름이 없다. 저장한 선택을 키 파일과 맞춰서 세고 부호 검정의 p 값을 낸다.
- 점수: `check.sh`가 `$SCORE_FILE`에 `통과/전체`를 쓰면 기록의 `checkPassed`, `checkTotal`과 보고서의 `Score` 열에 나온다.
- 결과 파일 보관: 과제의 `artifacts.txt`가 적은 파일을 `--keep-artifacts`로 `<과제>-<번호>.artifacts/`에 복사한다. 기록의 `artifacts`가 복사한 수다.
- `--tasks`에서 `*`로 끝나는 이름은 그 글로 시작하는 모든 과제다. 예: `--tasks "t1-*,t2-*"`.
- npm 스크립트: `eval:validate`, `eval:compare`.

### 검사

- 통합 검사 6개: `E4`, `E5`, `V1`, `V2`, `C1`, `B1`. `B1`은 벤치 팩 전체를 기준 풀이로 검증한다.
- 단위 테스트: 과제 고르기와 점수, 검증 판정, 비교, 디자인 채점.

## 0.2.0

### 프로필

- 프로필의 `prompt`와 `subagentPrompt`가 `.md` 파일을 가리킬 수 있다. 상대 경로는 프로필 파일의 폴더 기준이다.
- 번들 프로필의 프롬프트는 `profiles/prompts/<프로필 id>.md`에 있다.
- 프롬프트 파일을 읽을 수 없거나 비어 있으면 그 프로필 파일을 쓰지 않는다. 원인은 `problems`에 나온다.
- 프로필이 없는 모델을 고르면 경고한다. UI가 없으면 메인 프로세스가 stderr에 한 줄을 쓴다.

### 도구

- 확장이 바꾼 도구를 기록하고 되돌린다. `/reload`, `--continue`, `/resume`, 포크, 트리 이동 뒤에 앞 프로필이 바꾼 도구가 남지 않는다.
- 기록은 세션에도 쓴다(`customType`: `model-harness-tools`). 모델에게 보내지 않는다.
- 명령줄이 고른 도구는 남는다. 예: `--tools read,parallel_execute`의 `parallel_execute`.
- 명령줄에 도구 플래그가 있으면 세션의 도구 기록을 쓰지 않는다.
- 트리를 이동해도 사람이 고른 thinking level이 남는다.

### 모듈

- 확장의 코드를 모듈로 나눴다: `resolve.ts`, `guards.ts`, `apply.ts`, `parallel.ts`. 동작은 같다.

### 평가

- 평가 실행기 `eval/run.mjs`: 과제 묶음을 프로필 변형별로 순정 pi에서 실행한다. 실행마다 수치 기록 1개를 쓴다.
- 평가 보고서 `eval/report.mjs`: 중앙값 표를 만들고 기준선과 비교해서 채택 여부를 판정한다.
- 환경 변수 3개: `MODEL_HARNESS_PROFILES_DIR`, `MODEL_HARNESS_BASELINE`, `MODEL_HARNESS_LOG`. `/harness`가 설정한 변수를 보여준다.
- 모델 요청이 오류로 끝난 실행은 기록과 보고서에 나온다. 이런 실행이 있으면 판정하지 않는다.
- 같은 날 같은 모델과 변형으로 다시 실행하면 과제의 이전 기록을 바꾼다.

### 환경 점검과 엔드포인트 조사

- 환경 점검 `npm run doctor`: 사내 설정에 필요한 항목마다 한 줄을 출력한다. 필수 항목이 실패하면 종료 코드가 1이다.
- 조사 보고서에 `reasoning pass-back` 행이 있다. 엔드포인트가 `reasoning_content`를 요구하면 `compat.requiresReasoningContentOnAssistantMessages`를 제안한다.
- 도구 결과 왕복이 `reasoning_content` 없이는 모두 거부되면, `reasoning_content`를 넣고 다시 조사한다. 그래서 그런 엔드포인트에서도 `requiresNonNullAssistantContent`와 `requiresToolResultName`을 찾는다.
- 조사 보고서의 마지막 절 `Checks to do by hand`: 스크립트가 찾을 수 없어서 손으로 확인할 항목.

### 문서

- `docs/evaluation.md`: 평가 절차.
- `docs/profile-decisions.md`: 채택한 프로필 값의 기록.
- `docs/subagents.md`: 서브에이전트.
- `docs/hexaharness.md`: HexaHarness 연결.
- `CHANGELOG.md`: 이 파일.

## 0.1.1

- 검사가 Windows에서 시작한다. pi를 `node`와 pi 스크립트로 시작하고, 모의 엔드포인트는 빈 포트를 쓴다. 시작에 실패하면 원인을 보여준다.
- 설정 파일(`config.json`, `aliases.json`, 프로필)에 BOM이 있거나 UTF-16이어도 읽는다. 메모장과 Windows PowerShell이 이런 파일을 쓴다.

## 0.1.0

- 첫 버전.
- 모델을 고르면 그 모델의 프로필을 적용한다: 프롬프트, 도구, thinking level, 요청 필드, 턴 예산, 응답 복구, 환경 변수.
- 서빙 id(별칭)를 실제 모델 이름으로 해석하고, 별칭의 대상이 바뀌면 새 프로필을 적용한다.
- 서브에이전트 프로세스도 자기 모델의 프로필을 적용한다.
- 엔드포인트의 컨텍스트 한계를 읽고, 엔드포인트가 거부하는 요청 필드를 뺀다.
- `parallel_execute` 도구, 설정 점검, 엔드포인트 조사 스크립트.
