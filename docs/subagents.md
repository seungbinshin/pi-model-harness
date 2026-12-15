# 서브에이전트

이 확장은 pi에 들어 있는 `subagent` 예제 확장과 함께 동작한다. 이 문서는 예제의 동작 방식, 설치, 에이전트 정의, 그리고 이 확장이 서브에이전트에서 하는 일을 설명한다.
pi 1.8.0의 예제로 확인했다.

메인 모델은 요청을 받아야 위임한다. 구현용 `worker` 에이전트, 병렬 위임 프롬프트(`/fanout`), 그리고 사내에서 위임을 확인하는 테스트벤치는 [delegation.md](delegation.md)에 있다.

## 예제의 동작 방식

pi 패키지의 `examples/extensions/subagent`는 `subagent` 도구를 등록한다. 모델이 이 도구를 호출하면 예제는 pi 프로세스를 새로 시작한다.

- 명령은 `pi --mode json -p --no-session`이다. 셸 없이 시작한다. 메인 pi가 `node`와 pi 스크립트로 실행 중이면 같은 `node`와 같은 스크립트를 쓴다.
- 에이전트 정의에 `model`이 있으면 `--model <값>`을 준다. 없으면 메인 세션의 모델과 thinking level을 준다.
- 에이전트 정의에 `tools`가 있으면 `--tools <목록>`을 준다.
- 에이전트 정의의 본문은 시스템 프롬프트 뒤에 붙인다(`--append-system-prompt`).
- 자식 프로세스는 메인 프로세스의 환경 변수를 받는다.
- 작업 1개에 프로세스 1개다. 병렬 모드(작업 8개까지, 동시에 4개)와 체인 모드도 같다.

자식 pi는 같은 에이전트 폴더의 패키지를 읽는다. 그래서 이 확장은 자식 프로세스에서도 로드된다. 자식 프로세스는 자기 모델의 프로필을 적용한다. 따로 연결할 것이 없다.

## 설치

예제는 pi 패키지 안에 있다. 에이전트 폴더로 복사한다. 이 저장소의 에이전트 정의 예도 복사한다.

bash:

```bash
PI_PKG="$(npm root -g)/@earendil-works/pi-coding-agent"
mkdir -p ~/.pi/agent/extensions/subagent ~/.pi/agent/agents
cp "$PI_PKG/examples/extensions/subagent/index.ts" "$PI_PKG/examples/extensions/subagent/agents.ts" ~/.pi/agent/extensions/subagent/
cp examples/agents/*.md ~/.pi/agent/agents/
```

PowerShell:

```powershell
$piPkg = Join-Path (npm root -g) "@earendil-works\pi-coding-agent"
New-Item -ItemType Directory -Force "$env:USERPROFILE\.pi\agent\extensions\subagent", "$env:USERPROFILE\.pi\agent\agents" | Out-Null
Copy-Item "$piPkg\examples\extensions\subagent\index.ts", "$piPkg\examples\extensions\subagent\agents.ts" "$env:USERPROFILE\.pi\agent\extensions\subagent\"
Copy-Item examples\agents\*.md "$env:USERPROFILE\.pi\agent\agents\"
```

복사한 파일은 pi를 갱신해도 그대로다. pi를 갱신한 다음 다시 복사한다. 위임 테스트벤치의 `subagent tool` 줄이 복사한 파일과 설치된 pi의 예제가 같은지 알려준다.

## 에이전트 정의

에이전트 정의는 `~/.pi/agent/agents/*.md` 파일이다. 예제는 기본으로 이 폴더의 정의만 읽는다. 앞부분에 YAML이 있고, 본문은 그 에이전트의 프롬프트다.

```markdown
---
name: vision
description: Reads images and diagrams and returns a text description
tools: read, ls
model: internal/vision-latest
---

Describe the image that the task names. Return text only.
```

- `model`에는 `<provider>/<서빙 id>`를 쓴다. 서빙 id는 별칭이다. 실제 모델 이름을 쓰지 않는다.
- 별칭의 대상이 바뀌어도 정의를 고치지 않는다. 자식 프로세스의 확장이 시작할 때 별칭을 해석하고 새 대상의 프로필을 적용한다.
- `examples/agents/`의 `model` 값은 예시다. 사내 id로 바꾼다. id는 `pi --list-models`로 본다.
- pi의 모델 목록에 없는 글을 `model`에 쓰면 pi는 stderr에 경고 1줄만 내고 그 글을 모델 id로 엔드포인트에 보낸다. 그 프로세스의 프로필은 `_default`다.
- `model`이 없는 에이전트는 메인 세션의 모델로 실행된다. 위임해도 같은 모델이 일한다.
- `tools`가 없으면 자식 프로세스는 pi의 기본 도구로 시작한다. 프로필의 `tools.enable`과 `tools.disable`이 그 위에 적용된다.
- 예제는 도구를 호출할 때마다 폴더의 모든 정의를 읽는다. YAML이 틀린 파일이 1개 있으면 그 호출은 모든 에이전트에서 실패한다. 값에 `: `가 있으면 값을 따옴표로 감싼다.

## 역할 표시 `MODEL_HARNESS_DEPTH`

확장은 로드될 때 환경 변수 `MODEL_HARNESS_DEPTH`를 읽는다. 값이 없으면 0이다. 그다음 자기 프로세스의 환경에 그 값 + 1을 쓴다. 이 프로세스가 시작하는 자식 프로세스는 그 값을 받는다.

| 값 | 역할 |
|---|---|
| 0 | `main`. 사람이 시작한 pi |
| 1 이상 | `subagent`. pi 프로세스가 시작한 pi |

- 이 변수는 손으로 설정하지 않는다.
- pi 프로세스가 시작한 pi는 모두 서브에이전트다. bash 도구로 실행한 pi도 같다.
- 같은 프로세스에서 확장을 다시 로드해도(`/new`, `/resume`, `/fork`, `/reload`) 역할은 그대로다.
- 역할은 `/harness`의 첫 줄(`model-harness  role=main`), 시스템 프롬프트 섹션의 `HARNESS-ROLE=`, 로그의 `role` 필드에 나온다.

## 위임은 한 단계

서브에이전트에는 `subagent` 도구가 없다. 확장이 그 도구를 끈다. 그래서 서브에이전트는 다시 위임하지 않는다.

## 도구 목록을 넓히지 않는다

에이전트 정의의 `tools`는 자식 프로세스의 `--tools`가 된다. 명령줄에 도구 플래그가 있으면 프로필은 도구를 더하지 않는다. 프로필의 `tools.disable`은 그대로 적용한다.
그래서 프로필은 에이전트 정의의 도구 목록을 좁힐 수는 있지만 넓히지는 않는다.

## 스킬과 프롬프트

- `config.json`의 `hideSkillsInSubagents`에 있는 스킬은 서브에이전트에게 보이지 않는다. 기본값은 `["hexaharness"]`다. 그래서 HexaHarness 스킬은 서브에이전트에서 숨겨진다. 작업 절차는 메인 세션이 가진다([HexaHarness 연결](hexaharness.md)).
- 서브에이전트에서는 프로필의 `subagentPrompt`를 `prompt` 뒤에 붙인다.

## 확인

로그에서 프로세스마다 `apply` 줄을 본다. 프로세스(`pid`)가 2개이고, 각 프로세스의 프로필이 자기 모델의 프로필이어야 한다.

```bash
grep '"event":"apply"' ~/.pi/agent/model-harness/harness.log | tail -4
```

검사 `T2`, `T8`, `T6`이 모의 엔드포인트와 pi의 예제로 이 동작을 확인한다.

사내 설정은 위임 테스트벤치로 확인한다. 테스트벤치는 자기 로그 파일을 쓰고, 사용자의 `harness.log`를 읽지 않는다. 설명은 [delegation.md](delegation.md#테스트벤치)에 있다.

```bash
node scripts/delegation.mjs --static    # 모델 요청 없이
node scripts/delegation.mjs             # 실제 모델로
```

## 지원하지 않는 것

한 프로세스 안에서 서브에이전트를 실행하는 패키지는 검증할 때까지 지원하지 않는다.
이 확장은 역할(`MODEL_HARNESS_DEPTH`), 프로필의 환경 변수, 도구 기록을 프로세스 단위로 둔다. 같은 프로세스 안의 서브에이전트는 이 값을 메인 세션과 나눠 쓴다. 그래서 역할과 프로필이 서브에이전트의 모델에 맞지 않을 수 있다.
