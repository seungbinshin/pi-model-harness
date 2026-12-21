# 여러 모델로 일하기: 위임 예제와 테스트벤치

이 문서는 작업 중에 여러 모델을 쓰는 방법, 그 예제, 그리고 사내에서 정상 동작을 확인하는 테스트벤치를 설명한다.
pi 1.8.0과 pi의 `subagent` 예제로 확인했다.

## 이 패키지가 하는 것과 하지 않는 것

- 이 패키지는 모델을 고르지 않는다. 선택된 모델에 맞는 프로필을 적용한다.
- 다른 모델은 위임으로만 일한다. 메인 모델이 `subagent` 도구로 에이전트에게 과제를 준다. 에이전트는 별도 pi 프로세스다. 에이전트 정의의 `model` 줄에 있는 모델로 실행된다. 그 프로세스에는 그 모델의 프로필이 적용된다.
- 메인 모델은 요청을 받아야 위임한다. `subagent` 도구의 설명에는 에이전트 목록이 없다. 번들 프로필에는 위임 지시가 없다.
- 요청마다 모델을 자동으로 고르는 기능(라우팅)은 이 패키지에 없다. pi에는 그런 기능을 만드는 API가 있다(가상 모델, pi 패키지의 `docs/virtual-models.md`). 이 패키지는 그 API를 쓰지 않는다.

그래서 아래 4가지가 모두 맞아야 다른 모델이 일한다. 하나라도 틀리면 메인 모델 혼자 일한다.

| # | 조건 | 틀렸을 때 |
|---|---|---|
| 1 | pi의 `subagent` 예제 확장이 에이전트 폴더에 있다 | 메인 모델에 `subagent` 도구가 없다 |
| 2 | 에이전트 정의가 `~/.pi/agent/agents`에 있고, 모든 정의의 YAML이 올바르다 | 도구가 `Unknown agent` 오류를 낸다. YAML이 틀린 파일이 1개 있으면 도구가 모든 에이전트에서 실패한다 |
| 3 | 정의의 `model` 줄이 pi가 아는 id이고, 메인 모델과 다른 모델이다 | 서브에이전트가 시작하지 못한다. 또는 엔드포인트가 요청을 거부한다. 또는 메인 모델과 같은 모델로 실행된다 |
| 4 | 메인 모델에 위임을 요청한다 | 메인 모델이 직접 한다 |

1번부터 3번은 [테스트벤치](#테스트벤치)가 모델 요청 없이 확인한다. 4번은 [`/fanout` 프롬프트](#fanout-프롬프트)가 요청하고, 테스트벤치의 `single`과 `parallel` 단계가 실제 모델로 확인한다.

## 준비

명령은 패키지 폴더에서 실행한다. 패키지 폴더는 저장소를 받은 폴더다. pi가 직접 받았으면 `~/.pi/agent/git/github.com/seungbinshin/pi-model-harness`다.

bash:

```bash
PI_PKG="$(npm root -g)/@earendil-works/pi-coding-agent"
mkdir -p ~/.pi/agent/extensions/subagent ~/.pi/agent/agents ~/.pi/agent/prompts
cp "$PI_PKG/examples/extensions/subagent/index.ts" "$PI_PKG/examples/extensions/subagent/agents.ts" ~/.pi/agent/extensions/subagent/
cp examples/agents/*.md ~/.pi/agent/agents/
cp examples/prompts/*.md ~/.pi/agent/prompts/
```

PowerShell:

```powershell
$piPkg = Join-Path (npm root -g) "@earendil-works\pi-coding-agent"
$agent = "$env:USERPROFILE\.pi\agent"
New-Item -ItemType Directory -Force "$agent\extensions\subagent", "$agent\agents", "$agent\prompts" | Out-Null
Copy-Item "$piPkg\examples\extensions\subagent\index.ts", "$piPkg\examples\extensions\subagent\agents.ts" "$agent\extensions\subagent\"
Copy-Item examples\agents\*.md "$agent\agents\"
Copy-Item examples\prompts\*.md "$agent\prompts\"
```

그다음 `~/.pi/agent/agents/*.md`의 `model` 줄을 사내 id로 고친다. id는 아래 명령으로 본다.

```bash
pi --list-models internal
```

- `model`에는 `<provider>/<서빙 id>`를 쓴다. 목록에 없는 글을 쓰면 pi는 경고만 내고 그 글을 모델 id로 엔드포인트에 보낸다.
- `model` 줄이 없는 에이전트는 메인 세션의 모델로 실행된다. 그 에이전트는 다른 모델을 쓰지 않는다.
- pi 패키지의 샘플 에이전트(`examples/extensions/subagent/agents`)는 `model: claude-...`를 쓴다. 사내에서는 그 줄을 고쳐야 한다. 고치지 않으면 서브에이전트가 시작하지 못하고 메인 모델이 혼자 계속한다.
- 같은 이름의 파일이 이미 있으면 덮어쓴다. 고친 정의가 있으면 먼저 다른 곳에 둔다.
- 정의의 앞부분은 YAML이다. 값에 `: `(콜론과 공백)가 있으면 값을 따옴표로 감싼다. 예: `description: "Finds files: fast"`. pi의 예제는 도구를 호출할 때마다 폴더의 모든 정의를 읽는다. YAML이 틀린 파일이 1개 있으면 그 호출은 실패한다.

## 예제

### 에이전트

`examples/agents/`에 정의 3개가 있다. `model` 값은 예시다.

| 이름 | 예시 모델 | 도구 | 용도 |
|---|---|---|---|
| `scout` | `internal/small-latest` | `read, grep, find, ls` | 과제에 필요한 파일과 코드를 찾고 짧게 요약한다. 파일을 바꾸지 못한다 |
| `vision` | `internal/vision-latest` | `read, ls` | 이미지와 도식을 글로 설명한다. 파일을 바꾸지 못한다 |
| `worker` | `internal/llm-latest` | pi의 기본 도구 | 구현 과제 1개를 자기 컨텍스트에서 하고, 바꾼 파일과 실행한 확인을 보고한다 |

`worker`에는 빠른 모델을 쓴다. 메인 모델이 계획과 확인을 하고, `worker`가 구현을 한다.

### `/fanout` 프롬프트

`examples/prompts/fanout.md`는 pi의 프롬프트 템플릿이다. `~/.pi/agent/prompts`에 두면 pi에서 `/fanout`으로 쓴다.

```
/fanout src/parser의 함수 3개에 단위 테스트를 추가해라
```

템플릿은 메인 모델에 아래를 요청한다.

1. 목표를 서로 의존하지 않는 과제로 나눈다. 두 과제가 같은 파일을 바꾸면 안 된다.
2. 과제가 2개 이상이면 `subagent` 도구를 병렬 모드로 1번 호출한다. 과제마다 `worker` 에이전트 1개를 쓴다.
3. 과제의 글은 그것만 읽고도 할 수 있게 쓴다. `worker`는 메인 세션의 대화를 보지 못한다.
4. 서로 의존하는 부분은 메인 모델이 직접 순서대로 한다.
5. `worker`가 끝나면 보고를 읽고, 전체 확인을 직접 실행하고, 실패한 것을 고친다.

알아둘 것:

- pi의 예제는 한 번의 호출에 과제 8개까지 받고, 동시에 4개를 실행한다.
- 빨라지는 것은 과제가 서로 독립일 때다. 프로세스마다 시작 시간이 있고, `worker`는 필요한 파일을 처음부터 읽는다. 작은 과제 1개는 위임하면 더 느리다.
- 위임은 한 단계다. `worker`는 다시 위임하지 못한다.
- 템플릿의 글은 고쳐도 된다. 테스트벤치는 에이전트 폴더의 `prompts/fanout.md`를 읽는다. 그래서 고친 글을 사내 모델로 바로 확인할 수 있다.

### 데모 프로젝트

`examples/delegation/project`는 서로 의존하지 않는 과제 3개가 있는 작은 Node.js 프로젝트다. 테스트벤치의 `parallel` 단계가 이 프로젝트의 복사본을 쓴다. 손으로 해 보는 방법은 [examples/delegation/README.md](../examples/delegation/README.md)에 있다.

## 테스트벤치

`scripts/delegation.mjs`는 위임 경로를 단계별로 확인한다. 한 줄에 점검 1개가 나온다. 줄에는 결과(`ok`, `warn`, `FAIL`, `skip`), 이름, 설명 1개가 있다.

```bash
node scripts/delegation.mjs --static    # 모델 요청 없이: 설정만 확인한다
node scripts/delegation.mjs             # 전체: 실제 모델로 위임을 실행한다
```

`npm run delegation -- --static`도 같다.

- `FAIL`이 1개라도 있으면 종료 코드는 1이다. `warn`과 `skip`은 종료 코드를 바꾸지 않는다. 사용법 오류는 2다.
- 설정 파일을 바꾸지 않는다. 사용자의 `harness.log`에 쓰지 않는다. 실행 중에 생기는 파일은 새 임시 폴더에 둔다.
- API 키, 헤더 값, 엔드포인트 주소는 출력하지 않는다. 출력에는 모델 id와 실제 모델 이름이 나온다.
- bash가 필요 없다. Windows PowerShell에서도 같은 명령을 쓴다.

| 옵션 | 내용 |
|---|---|
| `--agent-dir <폴더>` | pi 에이전트 폴더. 기본값은 `PI_CODING_AGENT_DIR`, 없으면 `~/.pi/agent` |
| `--main <모델>` | 메인 세션의 모델. `pi --model`에 주는 값과 같다. 기본값은 pi의 기본 모델 |
| `--static` | 모델 요청이 없는 점검만 한다 |
| `--stages <목록>` | 모델 요청이 있는 단계를 고른다: `agents,single,parallel`. 기본값은 3개 모두 |
| `--agent <이름>` | `single` 단계가 호출할 에이전트. 기본값은 메인 모델과 다른 모델을 쓰는 첫 에이전트 |
| `--timeout-ms <숫자>` | 단계 안의 pi 실행 1회의 제한 시간. 기본값은 600000 |
| `--work-dir <폴더>` | 실행 파일을 둘 폴더. 비어 있거나 없는 폴더여야 한다. 기본값은 새 임시 폴더 |

### 모델 요청이 없는 점검

항상 실행한다. pi를 프롬프트 없이 시작하고, 확장이 쓴 로그에서 모델, 프로필, 도구를 읽는다. pi를 메인 세션용으로 1번, 에이전트마다 1번 시작한다.

| 줄 | 확인하는 것 |
|---|---|
| `main session` | pi가 시작된다. 설명에 메인 세션의 모델, 실제 모델 이름, 프로필이 나온다. 프로필이 없거나 시작할 때 설정 문제가 있으면 `warn`이다 |
| `subagent tool` | 메인 세션에 `subagent` 도구가 있다. 설명에 복사한 파일이 설치된 pi의 예제와 같은지 나온다 |
| `agents` | `<에이전트 폴더>/agents`에 정의가 있고, pi가 모든 파일의 YAML을 읽는다. 파일은 설치된 pi 패키지의 YAML 리더로 읽는다. pi가 쓰지 않는 파일(이름이나 설명이 없는 파일)을 아래에 적는다 |
| `agent <이름>` | pi가 그 정의의 `model` 줄로 시작된다. 설명에 pi가 고른 모델, 실제 모델 이름, 프로필, 도구가 나온다. `model` 줄이 없거나 프로필이 없으면 `warn`이다 |
| `other models` | 에이전트 1개 이상이 메인 세션과 다른 모델로 실행된다. 실제 모델 이름으로 비교한다. 별칭이 달라도 같은 모델이면 같은 모델이다 |
| `fanout prompt` | `<에이전트 폴더>/prompts/fanout.md`가 있다. 없으면 `warn`이고, `parallel` 단계는 패키지의 예제를 쓴다 |

### 모델 요청이 있는 단계

`--static`이 없으면 실행한다. 실제 모델을 호출한다.

| 단계 | 줄 | 하는 일 | 통과 조건 |
|---|---|---|---|
| `agents` | `run <이름>` | 에이전트마다 프로세스 1개를 pi의 예제와 같은 인자로 시작하고 한 단어 과제를 준다 | 프로세스가 `subagent` 역할로 실행되고, 모델 요청이 성공하고, 답에 그 단어가 있다 |
| `single` | `single` | 메인 모델에 `subagent` 도구만 주고, 에이전트 1개를 호출해서 토큰을 받아 오라고 요청한다 | 메인 모델이 그 에이전트를 단일 모드로 호출한다. 에이전트 프로세스가 자기 모델로 실행되고 토큰을 돌려준다. 메인 모델의 답에 토큰이 있다 |
| `parallel` | `parallel` | 데모 프로젝트의 복사본에서 메인 모델에 `/fanout Do the three tasks in TASKS.md.`의 프롬프트를 준다. 메인 모델은 모든 도구를 가진다 | 메인 모델이 `subagent`를 병렬 모드로 호출하고 `worker` 과제가 2개 이상이다. `worker` 프로세스 2개 이상이 `worker`의 모델로 실행된다. 프로젝트의 테스트 3개가 통과한다 |

- `single`과 `parallel`에서는 메인 모델의 마지막 응답도 확인한다. 마지막 응답이 오류나 중단이면 토큰이 있거나 과제 테스트가 통과해도 `FAIL`이다. `HARNESS-REPAIR-FAILED:`가 보이면 [복구 실패 진단](../README.md#응답-복구와-최종-실패)을 확인한다.
- `parallel` 단계는 테스트를 실행하기 전에 테스트 파일을 패키지의 것으로 되돌린다. 테스트를 고쳐서 통과시킨 결과는 실패다.
- `parallel` 단계는 이름이 `worker`인 에이전트가 필요하다.
- 앞에서 실패한 에이전트는 뒤 단계가 쓰지 않는다. 원인 1개에 `FAIL` 1개가 나오고, 그 에이전트가 필요한 단계는 `skip`이다.
- `single`과 `parallel` 단계는 사용자의 실제 설정으로 실행한다: 스킬, `AGENTS.md`, 프로필이 그대로 적용된다.

요청 수의 기준(모든 것이 한 번에 될 때): `agents`는 에이전트마다 1개, `single`은 메인 모델 2개와 에이전트 1개다. `parallel`은 모델이 정한다. 메인 모델이 파일을 읽고 확인을 실행하는 만큼, `worker`가 파일을 읽고 고치고 확인하는 만큼 요청이 생긴다.

### 출력 예

모든 단계가 통과한 경우다. 모델 id는 예시다.

```
ok    main session    internal/big-latest (moonshotai/Kimi-K3.1-Pro), profile kimi-k3.1-pro
ok    subagent tool   active in the main session; the files are the same as the example of pi 1.8.0
ok    agents          3 definitions in /home/user/.pi/agent/agents: scout, vision, worker
ok    agent scout     internal/small-latest (Qwen/Qwen3.6-35B-A3B), profile qwen3.6-35b-a3b, tools read,grep,find,ls
ok    agent vision    internal/vision-latest (Qwen/Qwen3.6-35B-A3B), profile qwen3.6-35b-a3b, tools read,ls
ok    agent worker    internal/llm-latest (deepseek-ai/DeepSeek-V4.1-Flash-1017), profile deepseek-v4.1-flash-1017, tools read,bash,edit,write,parallel_execute
ok    other models    3 of 3 agents that can start run on a model that is not the model of the main session: scout, vision, worker
ok    fanout prompt   /home/user/.pi/agent/prompts/fanout.md
ok    run scout       READY in 0.5 s, 1 turn
ok    run vision      READY in 0.5 s, 1 turn
ok    run worker      READY in 0.5 s, 1 turn
ok    single          the main model called subagent (agent scout); internal/small-latest returned the token; 1.0 s
ok    parallel        1 parallel call with 3 tasks for worker; 3 worker processes on internal/llm-latest started in 0.3 s; tests 3/3; 1.4 s (subagent call 1.0 s)

All checks passed.
Files of this run: /tmp/pi-delegation-Ab12Cd
```

이 예의 시간은 모의 엔드포인트의 값이다. 실제 모델은 더 오래 걸린다.

설정을 처음 한 경우의 예다. `subagent` 확장을 복사하지 않았고, `model` 줄을 고치지 않았다.

```
ok    main session    internal/big-latest (moonshotai/Kimi-K3.1-Pro), profile kimi-k3.1-pro
FAIL  subagent tool   the main session has no tool with the name subagent. Copy index.ts and agents.ts of pi's subagent example to /home/user/.pi/agent/extensions/subagent (docs/subagents.md).
ok    agents          3 definitions in /home/user/.pi/agent/agents: scout, vision, worker
FAIL  agent scout     pi does not know the model "internal/my-small-model": it sends this text to the endpoint as a model id. Write a model id of "pi --list-models" in the model line.
ok    agent vision    internal/vision-latest (Qwen/Qwen3.6-35B-A3B), profile qwen3.6-35b-a3b, tools read,ls
FAIL  agent worker    pi cannot start with the model "claude-sonnet-4-5": Error: Model "claude-sonnet-4-5" is ambiguous across providers: ... Write a model id of "pi --list-models" in the model line.
ok    other models    1 of 1 agent that can start runs on a model that is not the model of the main session: vision
warn  fanout prompt   not in /home/user/.pi/agent/prompts: pi has no command /fanout. The stage parallel uses examples/prompts/fanout.md of this package.

3 checks failed: subagent tool, agent scout, agent worker.
No model request was sent.
Files of this run: /tmp/pi-delegation-Ab12Cd
```

### 결과 읽기

위에서부터 고친다. 앞 줄의 문제가 뒤 줄의 원인일 수 있다.

| 줄 | 결과와 설명 | 원인 | 조치 |
|---|---|---|---|
| `main session` | `FAIL`, `pi did not start` 또는 `pi ended with status` | pi를 찾지 못했다. 또는 pi가 시작할 때 오류를 냈다 | `npm run doctor`를 실행한다 |
| `main session` | `FAIL`, `pi does not know the model` | `--main`의 값이 pi의 모델 목록에 없다 | `pi --list-models`의 id를 준다 |
| `main session` | `FAIL`, `wrote no log line` | 이 에이전트 폴더에 패키지가 설치되어 있지 않다 | `pi list`로 확인하고 설치한다 |
| `main session` | `warn`, `no profile matches this model` | 메인 모델에 맞는 프로필이 없다. 또는 pi의 기본 모델이 쓰려는 모델이 아니다 | 설명의 모델을 본다. 다른 모델이면 `--main <id>`를 준다 |
| `subagent tool` | `FAIL` | `subagent` 확장이 에이전트 폴더에 없다. 또는 pi가 그 확장을 읽다가 오류를 냈다 | [준비](#준비)의 복사 명령을 실행한다. 파일이 있는데도 실패하면 pi를 시작해서 오류를 본다 |
| `agents` | `FAIL`, `no agent definition` | 정의가 없다 | `examples/agents/*.md`를 복사한다 |
| `agents` | `FAIL`, `pi cannot read the front matter` | 정의 파일의 YAML이 틀렸다. 이 상태에서는 `subagent` 도구가 모든 에이전트에서 실패한다 | 아래 줄의 파일 이름과 위치를 보고 고친다. 값에 `: `가 있으면 따옴표로 감싼다 |
| `agent <이름>` | `FAIL`, `pi does not know the model` | `model` 줄이 pi의 모델 목록에 없다. 예시 id를 그대로 둔 경우다 | `pi --list-models`의 id로 고친다 |
| `agent <이름>` | `FAIL`, `pi cannot start with the model` | `model` 줄이 다른 제공자의 id다. pi 샘플 에이전트의 `claude-...`가 그렇다 | 위와 같다 |
| `agent <이름>` | `warn`, `no model line` | 이 에이전트는 메인 모델로 실행된다 | 다른 모델을 쓰려면 `model` 줄을 더한다 |
| `other models` | `FAIL` | 모든 에이전트가 메인 모델로 실행된다. 위임해도 같은 모델이 일한다 | 에이전트의 `model` 줄에 다른 모델을 쓴다 |
| `run <이름>` | `FAIL`, `the model request failed` | 엔드포인트가 그 모델의 요청을 거부했다 | 설명의 오류를 본다. 필드 이름이 있으면 `npm run probe`의 제안을 `config.json`에 합친다 |
| `run <이름>` | `FAIL`, `no answer in N s` | 제한 시간 안에 답이 없다 | `--timeout-ms`를 늘린다 |
| `single` | `FAIL`, `did not call the subagent tool` | 메인 모델이 도구를 호출하지 않았다 | 작업 폴더의 `single.jsonl`에서 메인 모델의 답을 본다. 도구 호출이 글로 왔으면 프로필의 `repair.toolCallAsText`를 켠다 |
| `single` | `FAIL`, `the subagent failed` | 에이전트 프로세스가 실패했다. 또는 pi의 예제가 그 에이전트 이름을 모른다(`Unknown agent`) | 설명의 원인을 본다. `--stages agents`로 에이전트를 확인한다 |
| `parallel` | `FAIL`, `it did the work alone` | 메인 모델이 위임하지 않고 직접 했다 | `prompts/fanout.md`의 글을 고치고 `--stages parallel`로 다시 실행한다 |
| `parallel` | `FAIL`, `not in parallel mode` | 메인 모델이 단일 호출이나 체인으로 위임했다 | 위와 같다 |
| `parallel` | `FAIL`, `tests 2/3` | `worker`의 결과가 테스트를 통과하지 못했다 | 작업 폴더의 `project/`와 `parallel.jsonl`을 본다 |

### 실행 파일

마지막 줄의 `Files of this run`이 작업 폴더다. 테스트벤치는 이 폴더를 지우지 않는다.

| 파일 | 내용 |
|---|---|
| `harness.log` | 이 실행의 pi 프로세스들이 쓴 확장 로그. 모델 id, 프로필 id, 도구 이름이 있다 |
| `run-<이름>.jsonl`, `single.jsonl`, `parallel.jsonl` | pi의 JSON 기록. 프롬프트와 모델의 답이 있다 |
| `prompt-<이름>.md` | 에이전트 정의의 본문 |
| `project/` | `parallel` 단계가 작업한 데모 프로젝트의 복사본 |

JSON 기록에는 모델의 답과 오류 메시지가 그대로 있다. 오류 메시지에 엔드포인트 주소가 들어갈 수 있다. 밖으로 보내기 전에 확인한다. 화면 출력에는 주소와 키가 없다.

### 테스트벤치가 확인하지 않는 것

- 메인 모델이 요청 없이 스스로 위임하는지. 테스트벤치의 프롬프트는 위임을 직접 요청한다.
- 위임이 실제 작업을 빠르게 하는지. 데모 과제는 작다. 설명의 시간은 참고 값이다. 효과는 [docs/benchmark.md](benchmark.md)의 방법으로 잰다.
- 프로젝트 폴더의 에이전트 정의(`.pi/agents`). 테스트벤치는 에이전트 폴더의 정의만 읽는다.
- `vision` 에이전트의 이미지 입력. 한 단어 과제로 시작과 응답만 확인한다.

## 검증 범위

- 검사 `M1`부터 `M7`이 모의 엔드포인트, 순정 pi, pi의 `subagent` 예제로 테스트벤치를 실행한다. 모의 엔드포인트가 메인 모델, 에이전트, `worker`의 답을 정해진 대로 낸다.
- 실제 모델로는 실행하지 않았다. `fanout.md`와 `worker.md`의 글이 사내 모델에서 의도한 대로 동작하는지는 `single`과 `parallel` 단계가 사내에서 확인한다.
- Windows에서 실행해서 검증하지는 않았다.
