# pi-model-harness

Model-specific harness selecting system

pi 코딩 에이전트(`@earendil-works/pi-coding-agent`)용 확장이다.
선택한 모델에 맞는 하네스 프로필을 자동으로 적용한다.
모델을 바꾸면 프로필도 바뀐다. 서브에이전트가 다른 모델을 쓰면 그 모델의 프로필이 적용된다.

대상은 사내 OpenAI 호환 엔드포인트다. 이런 환경에는 세 가지 조건이 있다.

- 모델마다 약점이 다르다. 한 모델에 맞춘 프롬프트와 도구 설정은 다른 모델에 맞지 않는다.
- 모델을 별칭으로 부른다. 별칭이 가리키는 모델은 바뀔 수 있다.
- 배포의 한계가 공개 모델과 다르다. 컨텍스트 길이가 더 짧거나, 일부 요청 필드를 받지 않는다.

이 확장은 순정 pi 위에서 동작한다. pi를 포크하지 않는다. npm 의존성이 없다.

문서:

- [docs/subagents.md](docs/subagents.md): 서브에이전트. pi의 `subagent` 예제, 에이전트 정의, 역할 표시
- [docs/delegation.md](docs/delegation.md): 여러 모델로 일하기. 위임 예제(`worker` 에이전트, `/fanout` 프롬프트, 데모 프로젝트)와 위임 테스트벤치
- [docs/hexaharness.md](docs/hexaharness.md): HexaHarness 연결. 폐쇄망의 첫 실행, 모듈을 빼는 순서, 작업 한도
- [docs/evaluation.md](docs/evaluation.md): 프로필 평가 절차
- [docs/profile-decisions.md](docs/profile-decisions.md): 채택한 프로필 값의 기록
- [CHANGELOG.md](CHANGELOG.md): 변경 기록

## 목차

1. [하는 일](#하는-일)
2. [요구 사항](#요구-사항)
3. [사내 테스트 절차](#사내-테스트-절차)
4. [Windows에서](#windows에서)
5. [동작 방식](#동작-방식)
6. [설정 참조](#설정-참조)
7. [번들 프로필](#번들-프로필)
8. [`/harness` 명령과 로그](#harness-명령과-로그)
9. [서브에이전트](#서브에이전트)
10. [HexaHarness 연결](#hexaharness-연결)
11. [엔드포인트 조사 스크립트](#엔드포인트-조사-스크립트)
12. [프로필 평가](#프로필-평가)
13. [테스트](#테스트)
14. [검증 범위](#검증-범위)
15. [한계](#한계)
16. [문제 해결](#문제-해결)
17. [저장소 구조](#저장소-구조)

## 하는 일

| 기능 | 내용 |
|---|---|
| 프로필 적용 | 모델을 선택하면 그 모델의 프로필을 적용한다: 시스템 프롬프트 섹션, 도구 목록, thinking level, 요청 필드, 턴 예산, 응답 복구, 환경 변수 |
| 이름 해석 | 서빙 id(별칭) → 실제 모델 이름 → 프로필. 엔드포인트가 알려주는 이름, `aliases.json`, id 순서로 찾는다 |
| 별칭 변경 추적 | 별칭의 대상이 바뀌면 새 프로필을 적용한다. 시작할 때와 세션 중에 모두 확인한다 |
| 서브에이전트 | pi 프로세스마다 자기 모델의 프로필을 적용한다. 메인과 서브에이전트의 모델이 달라도 된다 |
| 배포 한계 반영 | 엔드포인트의 컨텍스트 한계를 읽는다. 엔드포인트가 거부하는 요청 필드를 뺀다 |
| 응답 복구 | 도구 호출이 텍스트로 온 응답과 빈 응답에 다시 요청한다. 횟수를 다 쓰면 실패를 알린다 |
| 턴 예산 | 검증을 반복하는 모델을 소프트 한도와 하드 한도로 멈춘다 |
| `parallel_execute` | 병렬 도구 호출이 불안정한 모델용 도구. 도구 호출 1개로 여러 호출을 동시에 실행한다 |
| 설정 점검 | `config.json`, `aliases.json`, 프로필 파일, 프롬프트 파일의 오류를 시작할 때 찾아서 보여준다 |
| 엔드포인트 조사 | 스크립트가 엔드포인트의 사실을 조사하고 `config.json` 값을 제안한다 |
| 환경 점검 | `npm run doctor`가 사내 설정에 필요한 항목을 한 줄씩 점검한다: Node.js, pi, bash, 설정 파일, 프로필, 엔드포인트, Python |
| 위임 점검 | `npm run delegation`이 여러 모델을 쓰는 위임 경로를 한 줄씩 점검한다: `subagent` 도구, 에이전트 정의와 그 모델, 실제 모델로 하는 단일 위임과 병렬 위임 |
| 프로필 평가 | 과제 묶음을 프로필 변형별로 실행하고, 기준선과 비교해서 채택 여부를 판정한다 |

모델은 사용자가 고른다. 이 확장은 모델을 고르지 않는다. 요청마다 모델을 자동으로 고르는 기능(라우팅)은 없다.
작업 중에 여러 모델을 쓰는 방법은 위임이다: 메인 모델이 `subagent` 도구로 다른 모델의 에이전트에게 과제를 준다. 준비, 예제, 확인 방법은 [docs/delegation.md](docs/delegation.md)에 있다.

## 요구 사항

- Node.js 22.19 이상
- pi 1.8.0. 이 버전에서 검증했다. 더 낮은 버전은 검증하지 않았다.
- OpenAI 호환 chat completions 엔드포인트
- 선택: HexaHarness 1.1.0과 Python 3.12 이상. 폐쇄망에서는 패키지 색인 미러도 필요하다([docs/hexaharness.md](docs/hexaharness.md)).
- Windows: Git for Windows. pi가 `bash` 도구에 Git Bash를 쓴다.

이 패키지는 설치할 때 npm 레지스트리에서 받는 것이 없다.

## 사내 테스트 절차

순서대로 진행한다. 각 단계에 기대 결과가 있다. 결과가 다르면 [문제 해결](#문제-해결)을 본다.

명령은 bash 기준이다. Windows PowerShell의 명령은 [Windows에서](#windows에서)에 있다.

### 1단계. 환경 점검

저장소를 받고 환경 점검을 실행한다. 이후 명령은 이 저장소 폴더에서 실행한다.

```bash
git clone https://github.com/seungbinshin/pi-model-harness.git
cd pi-model-harness
npm run doctor
```

사내 설정에 필요한 항목마다 한 줄을 출력한다. 한 줄에는 결과(`ok`, `FAIL`, `skip`), 항목 이름, 설명 1개가 있다.

| 항목 | 필수 | 확인하는 것 |
|---|---|---|
| `Node.js` | 예 | 22.19.0 이상이다 |
| `pi` | 예 | pi 패키지를 찾고 `pi --version`이 실행된다. 설명에 버전과 pi를 시작하는 방법이 나온다 |
| `bash` | 예 | bash를 찾고 `bash --version`이 실행된다. Windows에서는 Git Bash를 찾는다 |
| `config.json` | 예 | 파일이 있고 오류가 없다. 오류와 경고를 한 줄씩 보여준다 |
| `aliases.json` | 아니오 | 파일에 오류가 없다. 파일이 없으면 `skip`이다 |
| `profiles` | 예 | 쓰지 않는 프로필 파일이 없다. 경고만 있으면 `ok`이고 경고 수가 나온다. 문제는 한 줄씩 보여준다 |
| `endpoint` | 예 | 모델 목록 요청이 성공한다. 설명에 서빙 id의 수나 실패 원인이 나온다 |
| `Python` | 아니오 | `python3` 또는 `python`이 3.12 이상이다. HexaHarness만 Python을 쓴다 |

필수 항목이 `FAIL`이면 종료 코드는 1이다. 처음에는 `pi`, `config.json`, `endpoint`가 `FAIL`이거나 `skip`일 수 있다. 다음 단계들이 이것을 준비한다. 4단계가 끝나면 다시 실행한다.

이 스크립트는 파일을 바꾸지 않는다. 엔드포인트에는 모델 목록 요청 1개만 보낸다. API 키와 엔드포인트 주소는 출력하지 않는다.

| 옵션 | 내용 |
|---|---|
| `--agent-dir <폴더>` | pi 에이전트 폴더. 기본값은 `PI_CODING_AGENT_DIR`, 없으면 `~/.pi/agent` |
| `--shell <경로>` | bash 프로그램. Windows에서 Git Bash를 찾지 못할 때 준다 |
| `--no-endpoint` | 모델 목록 요청을 보내지 않는다 |

npm으로 실행할 때는 옵션을 `--` 뒤에 준다: `npm run doctor -- --no-endpoint`.

### 2단계. pi와 패키지 설치

```bash
npm install -g @earendil-works/pi-coding-agent@1.8.0
pi --version        # 1.8.0
pi install .        # 이 저장소를 로컬 경로로 설치한다
pi list             # 설치한 패키지와 경로가 나온다
```

`@1.8.0`은 검사에 쓴 버전이다. 더 새 버전을 쓰려면 먼저 3단계의 `npm test`를 실행한다. 통과하면 그 버전을 쓴다.
로컬 경로로 설치하면 스크립트와 테스트를 같은 폴더에서 실행할 수 있다.

pi가 직접 받게 할 수도 있다. 이때 pi는 `~/.pi/agent/git/github.com/seungbinshin/pi-model-harness`에 저장소를 받는다. 경로는 `pi list`로 확인한다.

```bash
pi install git:github.com/seungbinshin/pi-model-harness
```

갱신: 로컬 설치는 저장소에서 `git pull`을 실행한다. git 설치는 `pi update --extensions`를 실행한다.

폐쇄망에서는 pi를 `PI_OFFLINE=1` 또는 `--offline`으로 실행한다. pi의 `docs/environment-variables.md`에 따르면 이 설정은 pi가 시작할 때 `pi.dev`로 보내는 자동 요청을 끈다: 최신 버전 확인과 모델 카탈로그 갱신. 설정한 모델 엔드포인트로 보내는 요청은 그대로 보낸다. 이 저장소의 검사와 평가 실행기도 pi를 `PI_OFFLINE=1`로 실행한다.

```bash
export PI_OFFLINE=1
```

### 3단계. 설치 확인 (엔드포인트 없이)

테스트는 모의 엔드포인트를 로컬에 띄운다. 실제 모델을 호출하지 않는다.

```bash
npm test
```

기대 결과:

```
ℹ pass 206
ℹ fail 0
pi 1.8.0 (node <pi 패키지>/dist/bundle/cli.js), node v24.x, <플랫폼>, mock endpoint http://127.0.0.1:<포트>/v1
...
78 passed, 0 failed, 1 skipped
```

Node.js 22에서 단위 테스트 요약은 `# pass 206`, `# fail 0`처럼 표시될 수 있다.
`T6`은 HexaHarness 경로가 있어야 실행된다([테스트](#테스트) 참조). 이 단계가 통과하면 pi와 확장의 조합은 정상이다.
실패하면 출력 전체를 보관한다. 첫 줄들이 원인을 말한다: pi를 시작한 방법, 모의 엔드포인트가 시작하지 못한 이유.

### 4단계. 설정 파일 작성

설정 파일은 pi 에이전트 폴더의 `model-harness` 아래에 둔다. 기본 위치는 `~/.pi/agent/model-harness/`다.

```bash
mkdir -p ~/.pi/agent/model-harness
cp examples/config.example.json ~/.pi/agent/model-harness/config.json
```

`config.json`에서 두 값을 고친다.

```json
{
  "provider": "internal",
  "baseUrl": "https://<엔드포인트 주소>/v1",
  "apiKey": "$INTERNAL_LLM_API_KEY",
  "log": "harness.log"
}
```

- `baseUrl`: 사내 엔드포인트의 base URL.
- `apiKey`: `"$이름"` 형식이면 환경 변수에서 읽는다. 키를 파일에 쓰지 않아도 된다.

```bash
export INTERNAL_LLM_API_KEY=<키>
```

설정 파일을 쓴 다음 환경 점검을 다시 실행한다. 필수 항목이 모두 `ok`여야 한다.

```bash
npm run doctor
```

아래는 모의 엔드포인트와 `config.json`만 있는 에이전트 폴더로 실행한 출력이다. 경로는 줄였다. 버전과 서빙 id의 수는 환경마다 다르다.

```
ok    Node.js       22.23.5
ok    pi            1.8.0 (node <pi 패키지>/dist/bundle/cli.js)
ok    bash          bash: GNU bash, version 5.2.21(1)-release (x86_64-pc-linux-gnu)
ok    config.json   <pi 에이전트 폴더>/model-harness/config.json
skip  aliases.json  no file. It is necessary only for a served id whose model name the endpoint does not give.
ok    profiles      9 profiles: the bundled profiles
ok    endpoint      the model list has 13 served ids
ok    Python        Python 3.13.18 (python3). Only HexaHarness needs Python.

All required checks passed.
```

`FAIL` 줄의 설명이 원인과 조치를 말한다. `config.json`의 오류와 경고는 그 줄 아래에 한 줄씩 나온다.

### 5단계. 엔드포인트 조사

```bash
node scripts/probe-endpoint.mjs
```

모델마다 짧은 테스트 요청을 약 17개 보낸다. 결과는 현재 폴더의 `endpoint-facts.md`에 쓴다.
보고서에는 API 키가 없다. 엔드포인트 주소는 `--show-url`을 줄 때만 쓴다.

보고서에서 네 곳을 본다.

1. **Served models 표**: 서빙 id마다 엔드포인트가 알려주는 이름, 컨텍스트 한계, 맞는 프로필이 나온다.
2. **Suggested config.json values**: 이 JSON을 `config.json`에 합친다. `{}`이면 바꿀 것이 없다.
3. **Notes**: `aliases.json`에 넣을 id와 프로필에서 고칠 값이 나온다.
4. **Checks to do by hand**: 스크립트가 찾을 수 없는 사실이다. 엔드포인트 담당자에게 확인하고 보고서와 함께 보관한다: 프록시의 API 종류(chat completions 또는 responses)와 상위 주소, 엔드포인트가 알려주지 않는 모델별 한도(요청당 토큰, 분당 요청, 동시 요청), 직접 서빙하는 모델의 서빙 설정(엔진과 버전, tool call parser, multi-token prediction), 프로필이 없는 id와 이름이 `-batch`로 끝나는 id의 용도, HexaHarness launcher가 쓸 Python 3.12 이상과 패키지 색인.

엔드포인트가 모델 이름을 알려주지 않는 id는 `aliases.json`에 쓴다.

```bash
cp examples/aliases.example.json ~/.pi/agent/model-harness/aliases.json
```

```json
{
  "<서빙 id>": "<실제 모델 이름>",
  "big-latest": "Kimi-K3.1-Pro"
}
```

예제 파일의 id는 예시다. 사내 id로 바꾼다. 사내 id는 이 저장소에 올리지 않는다.

### 6단계. 적용 확인

```bash
pi --list-models internal        # 채팅 모델만 나온다. 임베딩과 리랭커는 나오지 않는다
pi --model internal/<서빙 id>
```

pi 안에서 `/harness`를 입력한다.

```
model-harness  role=main
config: /home/<사용자>/.pi/agent/model-harness/config.json
model list from: endpoint
model: internal/big-latest -> moonshotai/Kimi-K3.1-Pro -> profile kimi-k3.1-pro
limits: context window 1048576 (from profile kimi-k3.1-pro), max output 32768
active tools: read, bash, edit, write
served models:
  big-latest -> moonshotai/Kimi-K3.1-Pro -> kimi-k3.1-pro
  ...
```

확인할 것:

- `model:` 줄의 프로필이 기대한 프로필이다. `_default`이면 맞는 프로필이 없다.
- `limits:` 줄의 컨텍스트 한계가 사내 배포의 한계와 같다.
- `problems:` 항목이 없다. 있으면 그 내용대로 파일을 고친다.

상태줄에는 `harness: <프로필 id>`가 나온다.

### 7단계. 모델 전환과 서브에이전트

모델 전환: pi 안에서 `/model`로 다른 모델을 고른다. `/harness`를 다시 실행한다. 프로필이 바뀌어야 한다.

서브에이전트: pi에 들어 있는 `subagent` 예제 확장을 사용한다. pi 패키지에서 복사한다. 이 저장소의 에이전트 정의와 프롬프트 템플릿도 복사한다. 자세한 내용은 [docs/subagents.md](docs/subagents.md)와 [docs/delegation.md](docs/delegation.md)에 있다.

```bash
PI_PKG="$(npm root -g)/@earendil-works/pi-coding-agent"
mkdir -p ~/.pi/agent/extensions/subagent ~/.pi/agent/agents ~/.pi/agent/prompts
cp "$PI_PKG/examples/extensions/subagent/index.ts" "$PI_PKG/examples/extensions/subagent/agents.ts" ~/.pi/agent/extensions/subagent/
cp examples/agents/*.md ~/.pi/agent/agents/
cp examples/prompts/*.md ~/.pi/agent/prompts/
```

`~/.pi/agent/agents/*.md`의 `model:` 줄을 사내 id로 고친다. 그다음 위임 테스트벤치를 실행한다. 먼저 모델 요청 없이 설정을 확인하고, 그다음 실제 모델로 위임을 실행한다.

```bash
node scripts/delegation.mjs --static    # 모델 요청 없이: subagent 도구, 에이전트 정의, 모델 id
node scripts/delegation.mjs             # 실제 모델로: 에이전트별 응답, 단일 위임, 병렬 위임
```

**기대 결과:** 모든 줄이 `ok`이고 마지막에 `All checks passed.`가 나온다. `FAIL` 줄의 설명이 원인과 조치를 말한다. 줄의 뜻은 [docs/delegation.md](docs/delegation.md#결과-읽기)에 있다.

메인 모델은 요청을 받아야 위임한다. pi 안에서는 아래처럼 요청한다. `/fanout`은 독립된 과제들을 `worker` 에이전트들에게 동시에 맡기는 프롬프트 템플릿이다.

```
vision 에이전트에게 docs/diagram.png 설명을 맡겨라.
/fanout src/parser의 함수 3개에 단위 테스트를 추가해라
```

사용자의 로그에서도 확인할 수 있다. 프로세스가 2개 이상이고, 각 프로세스의 프로필이 자기 모델의 프로필이어야 한다.

```bash
grep '"event":"apply"' ~/.pi/agent/model-harness/harness.log | tail -4
```

```
{"time":"...","pid":4101,"role":"main","event":"apply","model":"internal/big-latest","profile":"kimi-k3.1-pro",...}
{"time":"...","pid":4188,"role":"subagent","event":"apply","model":"internal/vision-latest","profile":"qwen3.6-35b-a3b",...}
```

### 8단계. HexaHarness 연결 (선택)

```bash
pi install git:github.com/seungbinshin/hexaharness
```

pi가 저장소의 `skills/hexaharness`를 스킬로 읽는다. 설치한 다음 `T6`을 포함해서 검사를 다시 실행한다.

```bash
HEXA_SKILL_DIR=~/.pi/agent/git/github.com/seungbinshin/hexaharness/skills/hexaharness npm test
```

기대 결과: `79 passed, 0 failed, 0 skipped`. 이 검사는 bash에 `python3` 명령이 있어야 한다.

폐쇄망에서는 HexaHarness의 첫 실행에 Python 3.12 이상과 패키지 색인 미러가 필요하다. 실제 모델로만 할 수 있는 확인도 1개 있다: `change` 작업 1개를 `complete`까지 끝낸다. 자세한 내용은 [docs/hexaharness.md](docs/hexaharness.md)에 있다.

### 9단계. 결과 기록

프로필 값은 시작값이다. 사내에서 측정하고 고친다. 측정 방법은 [프로필 평가](#프로필-평가)에 있다. 아래 자료가 있으면 원인을 찾을 수 있다.

- `npm run doctor` 출력: 환경의 사실. API 키와 엔드포인트 주소가 없다.
- `endpoint-facts.md`: 엔드포인트의 사실. API 키와 주소가 없다.
- `/harness` 출력: 해석 결과와 설정 문제.
- `harness.log`: 모델 id, 프로필 id, 횟수만 있다. 프롬프트, 코드, 도구 출력은 없다.

### 10단계. 하네스의 효과 측정 (선택)

같은 모델로 하네스가 없을 때(`default`)와 있을 때(`current`)를 비교한다. 과제 묶음은 [벤치 팩](#벤치-팩)이고, 절차는 [docs/benchmark.md](docs/benchmark.md)에 있다.

```bash
node eval/validate.mjs    # 먼저 이 컴퓨터에서 실행할 수 있는 과제를 확인한다. 모델을 호출하지 않는다
```

**기대 결과:** 마지막 두 줄이 `<N> ok, <M> no tool, 0 failed`와 `Runnable tasks (for --tasks): ...`다. `no tool`은 Python이나 Icarus Verilog가 없는 과제다.

## Windows에서

확장은 플랫폼에 따른 코드가 없다. 검사 실행기는 Windows에서도 같은 방식으로 동작하도록 만들었다. pi를 `node`와 pi 스크립트로 시작하고, 모의 엔드포인트는 빈 포트를 쓴다.
**Windows에서 실행해서 검증하지는 않았다.** 실패하면 출력 전체가 원인을 찾는 자료다.

Git Bash에서는 위 절차의 bash 명령을 그대로 쓴다. PowerShell에서는 아래 명령을 쓴다.

```powershell
# 1단계: 환경 점검
git clone https://github.com/seungbinshin/pi-model-harness.git
cd pi-model-harness
npm run doctor

# 2단계: 폐쇄망에서 pi를 실행할 때
$env:PI_OFFLINE = "1"                        # 이 창에서만 유효하다

# 3단계: 설치 확인
npm test

# 4단계: 설정 파일
$dir = "$env:USERPROFILE\.pi\agent\model-harness"
New-Item -ItemType Directory -Force $dir | Out-Null
Copy-Item examples\config.example.json "$dir\config.json"
notepad "$dir\config.json"
$env:INTERNAL_LLM_API_KEY = "<키>"          # 이 창에서만 유효하다

# 5단계: 엔드포인트 조사
node scripts\probe-endpoint.mjs
Copy-Item examples\aliases.example.json "$dir\aliases.json"

# 6단계: 적용 확인
pi --list-models internal
pi --model internal/<서빙 id>

# 7단계: 서브에이전트 예제, 에이전트 정의, 프롬프트 템플릿
$piPkg = Join-Path (npm root -g) "@earendil-works\pi-coding-agent"
New-Item -ItemType Directory -Force "$env:USERPROFILE\.pi\agent\extensions\subagent", "$env:USERPROFILE\.pi\agent\agents", "$env:USERPROFILE\.pi\agent\prompts" | Out-Null
Copy-Item "$piPkg\examples\extensions\subagent\index.ts", "$piPkg\examples\extensions\subagent\agents.ts" "$env:USERPROFILE\.pi\agent\extensions\subagent\"
Copy-Item examples\agents\*.md "$env:USERPROFILE\.pi\agent\agents\"
Copy-Item examples\prompts\*.md "$env:USERPROFILE\.pi\agent\prompts\"

# 7단계: 위임 테스트벤치 (model 줄을 사내 id로 고친 다음)
node scripts\delegation.mjs --static
node scripts\delegation.mjs

# 로그 확인
Select-String -Path "$dir\harness.log" -Pattern '"event":"apply"' | Select-Object -Last 4
```

Windows에서 알아둘 것:

- 설정 폴더는 `%USERPROFILE%\.pi\agent\model-harness`다.
- 메모장이나 PowerShell로 만든 JSON 파일은 BOM이 붙거나 UTF-16일 수 있다. 확장과 조사 스크립트는 이런 파일을 읽는다.
- 프롬프트 파일(`.md`)도 BOM과 UTF-16을 읽는다. CRLF 줄 끝은 LF로 바꾼다. 그래서 git이 CRLF로 받은 파일도 같은 프롬프트가 된다.
- 검사 실행기나 환경 점검이 pi 패키지를 찾지 못하면 `PI_PACKAGE_DIR`을 준다: `$env:PI_PACKAGE_DIR = Join-Path (npm root -g) "@earendil-works\pi-coding-agent"`.
- 환경 점검의 `bash` 줄은 pi와 같은 순서로 Git Bash를 찾는다. 다른 곳에 있으면 경로를 준다: `npm run doctor -- --shell "<bash.exe 경로>"`.
- 검사 `T3d`, `T4a`, `T4b`, `T4c`, `T4d`, `T4f`, `T4g`, `T7`은 pi의 `bash` 도구를 쓴다. Git Bash가 없으면 실패한다.
- 검사 `E1`, `E2`, `E3`, `E3b`와 평가 실행기는 과제의 `.sh` 파일을 Git Bash로 실행한다. `.gitattributes`가 `.sh` 파일을 LF 줄 끝으로 받게 한다.
- `T6`은 `HEXA_SKILL_DIR`을 줄 때만 실행된다. bash에 `python3` 명령이 없으면 주지 않는다.
- 위임 테스트벤치(`scripts/delegation.mjs`)는 bash를 쓰지 않는다. `parallel` 단계에서 `worker`가 실행하는 확인 명령은 pi의 `bash` 도구를 쓴다.

## 동작 방식

### 계층

```
L2  HexaHarness 스킬       작업 절차 (계획, 수정, 검증, 리뷰)
                           프로필의 env.HEXAHARNESS_PROFILE이 절차의 양을 정한다
L1  model-harness 확장     모델마다 프롬프트, 도구, 요청, 예산, 복구를 바꾼다
    + 프로필               (이 저장소)
L0  순정 pi                에이전트 루프, 도구, 세션, 서브에이전트 예제
```

### 이름 해석

프로필의 키는 실제 모델 이름이다. 별칭은 키가 아니다. 그래서 별칭의 대상이 바뀌어도 프로필 파일은 그대로다.

서빙 id 하나에 이름 후보가 최대 3개 있다. 프로필과 맞는 첫 후보가 결정한다.

| 순서 | 후보 | 출처 |
|---|---|---|
| 1 | 엔드포인트가 알려주는 이름 | `GET /v1/models`의 `root` 필드. 세션 중에는 응답의 `model` 필드 |
| 2 | `aliases.json`의 값 | 사용자가 쓴 파일 |
| 3 | 서빙 id | id가 모델 이름과 같은 경우 |

맞는 후보가 없으면 `_default` 프로필을 쓴다. `_default`는 아무것도 바꾸지 않는다. pi의 기본 동작이다.
이때 경고를 낸다. UI가 있으면(터미널 UI, RPC) 알림으로 보여준다. UI가 없으면(`-p`, `--mode json`) 메인 프로세스가 stderr에 한 줄을 쓴다: `model-harness: no profile for <이름>. pi runs with its default behavior.`

비교하기 전에 이름을 정규화한다: 소문자로 바꾼다. 마지막 `/` 앞을 지운다. 공백과 `_`를 `-`로 바꾼다.
예: `moonshotai/Kimi K3.1-Pro` → `kimi-k3.1-pro`.
프로필의 `match`는 접두사 목록이다. 가장 긴 접두사가 이긴다. `<모델 이름>-batch` 같은 변형 id도 같은 프로필에 맞는다.

### 적용 시점

| pi 이벤트 | 확장이 하는 일 |
|---|---|
| 확장 로드 (pi 시작, `/new`, `/resume`, `/fork`, `/reload`) | 설정을 읽고 점검한다. 모델 목록을 요청한다(기본 3초 제한). provider와 채팅 모델을 등록한다 |
| `session_start`, `model_select` | 현재 모델의 프로필을 적용한다: 도구 목록, thinking level, 환경 변수, 상태줄. `session_start`에서는 먼저 [기본 도구](#기본-도구)를 되찾는다. 모델이 그대로여도 다시 적용한다 |
| `session_tree` | [기본 도구](#기본-도구)를 되찾고, 현재 프로필의 도구 목록을 다시 설정한다. thinking level과 환경 변수는 그대로 둔다 |
| `before_agent_start` | 프로필의 `prompt`를 시스템 프롬프트의 `model_harness` 섹션에 넣는다. 횟수를 0으로 되돌린다. 도구 기록이 바뀌었으면 세션에 쓴다 |
| `before_provider_request` | 프로필의 `request` 필드를 요청에 합친다. `dropRequestFields`의 필드를 뺀다 |
| `provider_stream_event` | 응답의 `model` 이름을 본다. 프로필이 다른 모델로 바뀌었으면 다음 실행부터 새 프로필을 쓴다 |
| `message_end` | 복구할 수 없는 응답을 pi가 저장하기 전에 오류로 표시한다 |
| `turn_end` | 복구 요청과 소프트 턴 한도를 처리한다. 복구 한도에 도달하면 원인을 기록한다 |
| `agent_settled` | pi 자체 재시도까지 끝난 뒤에도 복구가 완료되지 않았으면 오류 또는 중단을 기록한다 |
| `tool_call` | 하드 턴 한도. 한도를 넘으면 도구 호출을 막고 실행을 끝낸다 |

### 응답 복구와 최종 실패

사용자 입력마다 빈 응답(`emptyResponse`)과 텍스트로 온 도구 호출(`toolCallAsText`)의 재시도 횟수를 따로 센다. 설정이 없거나 0이면 해당 유형으로 복구를 시작하지 않는다. 구조화된 도구 호출이나 도구 결과가 있으면 같은 호출을 다시 요청하지 않는다. 텍스트로 받은 인자를 직접 실행하지 않는다.

예를 들어 1217 프로필에서 빈 응답이 오면 한 번 더 요청한다. 다시 빈 응답이 오면 `repair_empty_response` 1건과 `repair_failed` 1건이 남는다. 재시도 중 유형이 바뀌면 새 유형의 남은 횟수를 쓴다. 그 횟수가 0이거나 `hardTurns`에 닿았으면 더 요청하지 않는다.

- `pi -p`는 복구 한도를 소진하면 종료 코드 1과 `HARNESS-REPAIR-FAILED:`로 시작하는 진단을 남긴다. 마지막 턴에 도구는 실행되지 않았다. 이전 턴의 작업은 남아 있으므로 재실행 전에 변경 내용을 확인한다.
- `--mode json`과 RPC에서는 마지막 assistant의 `stopReason`이 `error`이고 `errorMessage`에 같은 진단이 있다. pi 1.8.0의 JSON 모드는 종료 코드가 0일 수 있으므로 마지막 `turn_end`를 확인한다. pi의 `subagent` 예제도 이 오류를 부모에게 전달한다.
- 서버 오류, 실행 중단, 출력 잘림(`length`)은 pi의 원래 종료 사유와 자체 복구 절차를 유지한다. pi가 자체 재시도에서 정상 응답을 받으면 최종 복구 실패를 기록하지 않는다.

### 기본 도구

프로필은 기본 도구를 바꾼다. 기본 도구는 pi와 사람이 고른 도구 목록이다. 여기서 `tools.disable`의 도구를 빼고 `tools.enable`의 도구를 더한다.
그래서 다른 모델로 바꾸면 앞 프로필이 바꾼 도구가 남지 않는다.

pi는 켜진 도구 목록을 그대로 두거나 복원한다. `/reload`는 켜진 도구를 그대로 둔다. 대화 기록이 있는 세션은 마지막 요청의 도구로 시작한다(`--continue`, `/resume`, 포크, 트리 이동).
이 목록에는 앞 프로필이 바꾼 내용이 들어 있다. 그래서 확장은 자기가 한 일을 기록한다: 기본 도구와, 자기가 설정한 목록.
기록은 프로세스 안에 두고, 세션에도 쓴다. 세션의 기록은 사용자 정의 항목(`customType`: `model-harness-tools`)이다. 모델에게 보내지 않는다.

세션이 시작하거나 트리를 이동하면 확장은 켜진 도구에서 기록의 변경을 되돌린다. 그 결과가 기본 도구다.

- 기록이 더한 도구는 뺀다. 기록이 뺀 도구는 다시 넣는다.
- 다른 차이는 그대로 둔다. pi나 사람이 더한 도구는 남는다. 사람이 뺀 도구는 빠진 채로 남는다.
- `/reload` 뒤에는 이 프로세스의 기록을 쓴다. 이 기록이 없으면 세션의 기록을 쓴다. 다른 경우에는 세션 브랜치의 가장 새 기록을 쓴다. 이 프로세스의 기록은 다른 세션의 것일 수 있기 때문이다.
- 명령줄에 도구 플래그(`--tools`, `--no-builtin-tools` 등)가 있으면 세션의 기록을 쓰지 않는다. 플래그가 이 프로세스의 도구를 정한다. 플래그 없이 쓴 기록이 플래그가 끈 도구를 다시 켜면 안 된다.

트리를 이동해도 모델은 그대로다. 그래서 현재 프로필의 도구 목록만 다시 설정한다. 사람이 고른 thinking level과 환경 변수는 그대로 둔다.
세션에는 기록이 바뀔 때만 쓴다. 프로필이 도구를 바꾸지 않는 세션에는 항목이 생기지 않는다.
같은 세션 안에서 사람이 손으로 바꾼 내용은 다음 모델 선택 때 없어진다. 확장은 그 세션의 기본 도구에서 다시 계산한다.
이전 버전이 만든 세션에는 기록이 없다. 그런 세션을 이어가면 켜진 도구가 기본 도구다.

### 모델 목록 요청이 실패할 때

모델 목록 요청이 실패하거나 제한 시간을 넘으면 `aliases.json`의 id를 등록하고 계속한다.
원인은 `/harness`의 `problems`와 로그에 남는다. 터미널 UI가 없는 모드(`-p`, `--mode json`, `--mode rpc`)에서는 stderr에도 쓴다.

`aliases.json`에만 있는 id도 모델 목록에 등록한다. 프록시가 목록에 없는 별칭을 받는 경우를 위한 것이다.

## 설정 참조

파일 위치: `<pi 에이전트 폴더>/model-harness/`. 기본값은 `~/.pi/agent/model-harness/`다. `PI_CODING_AGENT_DIR`을 쓰면 그 아래다.

```
model-harness/
├── config.json        엔드포인트와 배포의 사실
├── aliases.json       서빙 id → 실제 모델 이름 (선택)
├── profiles/*.json    사용자 프로필 (선택). 같은 id의 번들 프로필을 대체한다
├── profiles/prompts/  프로필의 prompt가 가리키는 .md 파일 (선택)
└── harness.log        로그 (config.json의 log를 쓸 때)
```

역할 구분: 프로필은 **모델의 성질**을 쓴다. `config.json`은 **이 배포의 사실**을 쓴다.
사내 컨텍스트 한계나 거부되는 필드는 `config.json`에 쓴다. 그러면 프로필 파일을 복사해서 고칠 필요가 없다.

오류가 있는 파일은 쓰지 않는다. 오류의 원인은 `/harness`에 나온다. 모르는 필드는 경고만 하고 무시한다.

### config.json

| 필드 | 필수 | 기본값 | 내용 |
|---|---|---|---|
| `provider` | 예 | | pi의 provider id. 모델은 `<provider>/<서빙 id>`로 고른다 |
| `baseUrl` | 예 | | OpenAI 호환 base URL. `http://` 또는 `https://`로 시작한다 |
| `apiKey` | | `"none"` | 키 문자열, 또는 `"$이름"`(환경 변수) |
| `api` | | `"openai-completions"` | pi의 API 종류 |
| `headers` | | | 추가 요청 헤더. 값에 `"$이름"`을 쓸 수 있다 |
| `compat` | | `{}` | 모든 모델에 적용할 pi compat 플래그. 예: `{"maxTokensField": "max_tokens", "supportsStore": false}` |
| `dropRequestFields` | | `[]` | 이 엔드포인트가 거부하는 요청 필드. 모든 요청에서 뺀다 |
| `models` | | `{}` | 서빙 id별 값. pi 모델 필드(`contextWindow`, `maxTokens`, `compat` 등)와 그 id 전용 `dropRequestFields` |
| `log` | | 없음 | 로그 파일. 상대 경로는 `model-harness/` 기준이다. 없으면 로그를 쓰지 않는다 |
| `discoveryTimeoutMs` | | `3000` | 모델 목록 요청의 제한 시간 |
| `hideSkillsInSubagents` | | `["hexaharness"]` | 서브에이전트에게 보이지 않을 스킬 |

예: 사내 배포의 컨텍스트가 131,072 토큰이고, 한 모델이 `parallel_tool_calls`를 받지 않는 경우.

```json
{
  "provider": "internal",
  "baseUrl": "https://<엔드포인트 주소>/v1",
  "apiKey": "$INTERNAL_LLM_API_KEY",
  "compat": { "maxTokensField": "max_tokens" },
  "models": {
    "big-latest": { "contextWindow": 131072 },
    "llm-latest": { "dropRequestFields": ["parallel_tool_calls"] }
  },
  "log": "harness.log"
}
```

컨텍스트 한계의 우선순위는 낮은 것부터 다음과 같다.

1. 기본값 128,000
2. 프로필의 `model.contextWindow`
3. 엔드포인트가 모델 목록에 주는 한계(`max_model_len`, `context_length`, `context_window`). 프로필 값보다 작을 때 쓴다. 프로필에 값이 없으면 항상 쓴다
4. `config.json`의 `models.<id>.contextWindow`

pi는 출력 한도(`max_tokens`)를 요청마다 컨텍스트 창에 맞춰 줄인다. 그래서 컨텍스트 한계가 맞으면 출력 한도 오류가 나지 않는다.

`compat`의 우선순위는 낮은 것부터 `config.compat`, 프로필의 `model.compat`, `config.models.<id>.compat`다.

`apiKey`의 `!명령` 형식은 pi가 모델 요청에서만 처리한다. 확장의 모델 목록 요청은 키 문자열과 `"$이름"`만 처리한다.

### 평가용 환경 변수

평가 실행기(`eval/run.mjs`)가 설정한다. 손으로 설정해도 된다. 확장은 로드할 때 한 번 읽는다. pi의 자식 프로세스(서브에이전트)도 같은 값을 받는다.

| 변수 | 내용 |
|---|---|
| `MODEL_HARNESS_PROFILES_DIR` | 이 폴더가 `<pi 에이전트 폴더>/model-harness/profiles`를 대신한다. 번들 프로필은 먼저 읽는다. 폴더가 없으면 `problems`에 원인을 남기고 번들 프로필만 쓴다 |
| `MODEL_HARNESS_BASELINE=1` | 프로필 파일을 읽지 않는다. 모든 모델이 `_default`(pi 기본 동작)를 쓰고, 프로필이 없다는 경고를 쓰지 않는다. `config.json`과 `aliases.json`은 그대로 적용한다. `MODEL_HARNESS_PROFILES_DIR`보다 우선한다 |
| `MODEL_HARNESS_LOG` | 로그 파일. `config.json`의 `log`를 대신한다. 상대 경로는 `model-harness/` 기준이다 |

설정한 변수는 `/harness`에 한 줄씩 나온다: `profiles from: <폴더>`, `baseline: every model uses _default`, `log: <파일>`.

### aliases.json

```json
{ "<서빙 id>": "<실제 모델 이름>" }
```

엔드포인트가 모델 이름을 알려주면 이 파일은 필요 없다. 엔드포인트의 이름이 프로필과 맞지 않을 때는 이 파일이 결정한다.

예를 들어 `deepseek-1217`이 실제 서빙 id이고 엔드포인트가 모델 이름을 주지 않으면 다음 항목을 `aliases.json`에 넣는다. [예제](examples/aliases.example.json)의 id는 배포에 맞게 바꾼다. 파일에 쓴 id는 pi 모델 목록에 그대로 추가된다.

```json
{ "deepseek-1217": "DeepSeek-V4.1-Flash-1217" }
```

`deepseek-ai/DeepSeek-V4.1-Flash-1217`과 `deepseek v4.1 flash 1217`은 모두 `deepseek-v4.1-flash-1217`에 맞는다. 버전이 없는 `DeepSeek-V4.1-Flash`는 기존 1017 프로필을 유지한다. 서버가 버전 없는 이름을 `root`로 주면 그 이름이 별칭보다 우선한다. `/harness`에서 최종 프로필을 확인한다.

### 프로필

| 필드 | 내용 |
|---|---|
| `id` | 필수. 프로필 id. 파일 이름과 같게 쓴다 |
| `match` | 필수. 모델 이름 접두사 목록 |
| `kind` | `chat`(기본), `embedding`, `reranker`. 채팅 모델이 아니면 pi 모델 목록에 넣지 않는다 |
| `notes` | 사람이 읽는 메모. 확장은 쓰지 않는다 |
| `model` | pi 모델 필드: `reasoning`, `input`, `contextWindow`, `maxTokens`, `samplingParams`, `thinkingLevelMap`, `compat` 등 |
| `thinkingLevel` | `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`. 모델을 고를 때와 세션이 시작할 때(`/reload` 포함) 설정한다. 그 사이에 손으로 바꾼 값은 유지된다. 트리를 이동해도 유지된다 |
| `tools.enable` | 켤 도구. 명령줄에 도구 플래그(`--tools`, `--no-tools` 등)가 있으면 켜지 않는다. 이때 명령줄이 켠 도구는 `tools.disable`에 없으면 남는다(예: `--tools read,parallel_execute`의 `parallel_execute`) |
| `tools.disable` | 끌 도구 |
| `prompt` | 시스템 프롬프트의 `model_harness` 섹션에 넣을 글. 한 줄이고 `.md`로 끝나는 값(대소문자 무관)은 파일 경로다. 그 파일의 글을 쓴다. 경로에 공백이 있어도 된다. 상대 경로는 프로필 파일이 있는 폴더 기준이다. 그래서 프롬프트 글은 `.md`로 끝나면 안 된다 |
| `subagentPrompt` | 이 프로세스가 서브에이전트일 때 `prompt` 뒤에 붙일 글. 한 줄이고 `.md`로 끝나는 값은 `prompt`와 같이 파일 경로다 |
| `request` | 모든 요청에 합칠 필드. `tool_choice`와 `parallel_tool_calls`는 도구가 없는 요청에서 뺀다 |
| `budget.softTurns` | 이 턴 수에 "검증을 멈추고 결과를 보고하라"는 지시를 1회 넣는다 |
| `budget.hardTurns` | 이 턴 수부터 도구 호출을 막고 실행을 끝낸다. `softTurns`보다 커야 한다 |
| `repair.toolCallAsText` | 도구 호출이 텍스트로 온 응답에 다시 요청할 최대 횟수(실행 1회 기준) |
| `repair.emptyResponse` | 도구 호출도 글도 없는 응답에 다시 요청할 최대 횟수 |
| `env` | 이 프로세스가 실행하는 도구에 내보낼 환경 변수. 예: `HEXAHARNESS_PROFILE` |

프롬프트 파일은 읽을 때 CRLF를 LF로 바꾸고 앞뒤 공백을 지운다. 줄바꿈이 있는 값은 `.md`로 끝나도 글이다.
파일을 읽을 수 없거나 내용이 비어 있으면 그 프로필 파일을 쓰지 않는다. 원인은 `/harness`의 `problems`에 나온다.
`.md`로 끝나는 한 줄 글도 파일 경로로 읽으므로 같은 오류가 된다. 읽지 못한 경로가 조용히 프롬프트 글이 되는 것보다 오류가 낫다.

사용자 프로필은 `model-harness/profiles/`에 둔다. id가 같으면 번들 프로필을 **파일 단위로 대체**한다. 값을 합치지 않는다.
그래서 번들 파일을 복사한 다음 고친다. 번들 프로필의 `prompt`는 `prompts/<프로필 id>.md`를 가리킨다. 그래서 프롬프트 파일도 같은 상대 위치에 복사한다.

```bash
mkdir -p ~/.pi/agent/model-harness/profiles/prompts
cp profiles/kimi-k3.1-pro.json ~/.pi/agent/model-harness/profiles/
cp profiles/prompts/kimi-k3.1-pro.md ~/.pi/agent/model-harness/profiles/prompts/
```

새 모델의 프로필은 새 파일로 추가한다. 가장 작은 프로필은 다음과 같다.

```json
{ "id": "my-model", "match": ["my-model"], "prompt": "Read a file before you edit it." }
```

프로필이나 프롬프트 파일을 고친 다음에는 pi를 다시 시작하거나 `/reload`를 실행한다.

## 번들 프로필

**번들 설정은 시작값이다. 사내 모델에서 측정한 값은 없다.** 근거는 각 파일의 `notes`에 있다.
프롬프트의 글은 `profiles/prompts/<프로필 id>.md`에 있다.

| 프로필 | `match` | 모델 필드 | 프롬프트의 요지 | 요청, 도구 | 턴 예산 (소프트/하드) | 복구 (텍스트/빈 응답) |
|---|---|---|---|---|---|---|
| `kimi-k3.1-pro` | `kimi-k3.1-pro`, `kimi-k3.1` | 컨텍스트 1,048,576. 글과 이미지. temperature 1.0, top_p 0.95. thinking `high` | 목표, 한계, 완료 확인으로 일한다. 단계는 모델이 정한다 | 없음 | 없음 | 1 / 2 |
| `deepseek-v4.1-flash-1017` | `deepseek-v4.1-flash-1017`, `deepseek-v4.1-flash` | 컨텍스트 1,000,000. 글. temperature 1.0, top_p 0.95. thinking `high` | 응답 1개에 도구 호출 1개. 독립된 호출은 `parallel_execute`로 묶는다. 완료 확인이 통과하면 멈춘다 | `parallel_tool_calls: false`. `parallel_execute` 켬 | 15 / 40 | 1 / 1 |
| `deepseek-v4.1-flash-1217` | `deepseek-v4.1-flash-1217` | 1017의 시작값을 복사했다. 실제 배포 한도는 확인이 필요하다 | 1017과 같은 내용의 별도 프롬프트 | `parallel_tool_calls: false`. `parallel_execute` 켬 | 15 / 40 | 1 / 1 |
| `qwen3.6-35b-a3b` | `qwen3.6-35b-a3b` | 컨텍스트 262,144. 글과 이미지. temperature 0.6, top_p 0.95, top_k 20. thinking `low`. `thinkingFormat: qwen-chat-template` | 한 번에 한 단계. 읽은 다음 고친다. 작게 고친다. 도구 호출을 글로 쓰지 않는다 | `tool_choice: auto`. `subagent` 도구 끔 | 10 / 25 | 2 / 1 |
| `qwen4-35b-a3b` | `qwen4-35b-a3b` | 컨텍스트 1,048,576. 글과 이미지. temperature 1.0, top_p 0.95, top_k 20. thinking `high` | Qwen3.6 프로필과 같다 | `tool_choice: auto` | 10 / 25 | 2 / 1 |
| `ergo` | `ergo` | 컨텍스트 1,048,576. 글. temperature 1.0, top_p 0.99 | 없음 | 없음 | 없음 | 1 / 1 |
| `embedding` | `qwen3-embedding`, `bge-`, `text-embedding` | `kind: embedding` | | | | |
| `reranker` | `bge-reranker` | `kind: reranker` | | | | |
| `_default` | 없음 | 변경 없음 | | | | |

모든 채팅 프로필의 출력 한도는 32,768이고 `HEXAHARNESS_PROFILE`은 `guided`다.

값을 정한 이유:

- **Kimi K3.1-Pro**: 이전 세대 모델이 pi에서 행동도 글도 없는 응답을 자주 냈다는 보고가 있다. 그래서 빈 응답 복구를 2회로 켰다. 프롬프트는 단계 목록 대신 목표, 한계, 완료 확인을 준다.
- **DeepSeek-V4.1-Flash-1017**: 병렬 도구 호출이 불안정하다는 보고가 있다. 그래서 `parallel_tool_calls`를 끄고 `parallel_execute`를 준다. 검증을 멈추지 않는다는 보고가 있다. 그래서 턴 예산을 둔다.
- **DeepSeek-V4.1-Flash-1217**은 1017과 독립적으로 조정한다. `npm run probe`로 한도와 도구 호출 형식을 확인하고 [프로필 평가](docs/evaluation.md)로 시작값을 검증한다.
- **Qwen3.6-35B-A3B**: 긴 실행에서 도구 호출 형식이 깨지고 추론이 반복된다는 보고가 있다. 그래서 텍스트 복구 2회, 짧은 턴 예산, 작은 도구 집합을 쓴다. 이 모델에는 오케스트레이터 역할을 주지 않는다.
- **Qwen4-35B-A3B, Ergo**: 2026년 12월에 나온 모델이다. 에이전트 사용 보고가 거의 없다. 모델 카드의 값만 넣었다. 주 역할을 주기 전에 평가한다.

## `/harness` 명령과 로그

`/harness`는 확장이 해석하고 적용한 상태를 보여준다: 역할, 설정 파일 경로, 모델 목록의 출처, 현재 모델 → 실제 모델 이름 → 프로필, 한계, 켜진 도구, 서빙 모델 표, 설정 문제.

로그는 한 줄에 JSON 1개다. 모든 줄에 `time`, `pid`, `role`이 있다.

| `event` | 필드 | 의미 |
|---|---|---|
| `startup` | `config`, `source`, `served`, `profiles`, `problems` | 확장 로드. `source`는 `endpoint`, `aliases.json`, `none` 중 하나다 |
| `apply` | `why`, `model`, `underlying`, `profile`, `tools` | 프로필 적용 |
| `drift` | `served`, `was`, `now`, `profile` | 세션 중에 별칭의 대상이 바뀌었다 |
| `repair_tool_call_as_text` | `repairs` | 텍스트로 온 도구 호출에 다시 요청했다 |
| `repair_empty_response` | `repairs` | 빈 응답에 다시 요청했다 |
| `repair_failed` | `profile`, `kind`, `reason`, `repairs`, `turns` | 최종 실패 유형과 해당 유형의 재시도 수. 원인은 `exhausted`(남은 횟수 없음), `hard_limit`(턴 한도), `error`(복구 미완료), `aborted`(사용자 중단) |
| `budget_soft` | `turns` | 소프트 턴 한도에 닿았다 |
| `budget_hard` | `turns` | 하드 턴 한도에 닿아 도구 호출을 막았다 |
| `parallel_execute` | `calls`, `errors`, `ms` | `parallel_execute` 실행 |

로그에는 프롬프트, 코드, 도구 출력이 없다. 모델 id, 프로필 id, 도구 이름, 횟수만 있다.

복구 요청 수와 최종 실패 수를 따로 확인한다.

```bash
grep -Ec '"event":"repair_(empty_response|tool_call_as_text)"' ~/.pi/agent/model-harness/harness.log
grep -c '"event":"repair_failed"' ~/.pi/agent/model-harness/harness.log
```

## 서브에이전트

pi의 `subagent` 예제 확장은 서브에이전트를 별도 pi 프로세스로 실행한다. 이 확장은 그 프로세스에서도 로드된다. 그래서 따로 연결할 것이 없다.

- 프로세스마다 자기 모델의 프로필을 적용한다. 예: 메인이 `big-latest`, 서브에이전트가 `vision-latest`.
- 역할은 환경 변수 `MODEL_HARNESS_DEPTH`로 구분한다. 위임은 한 단계만 한다.
- 프로필은 에이전트 정의의 도구 목록을 넓히지 않는다. HexaHarness 스킬은 서브에이전트에게 보이지 않는다.

설치, 에이전트 정의, 역할 표시, 지원하지 않는 패키지는 [docs/subagents.md](docs/subagents.md)에 있다.

메인 모델은 요청을 받아야 위임한다. 이 확장은 위임을 스스로 시작하지 않고, 모델을 고르지도 않는다.
구현용 `worker` 에이전트, 병렬 위임 프롬프트(`/fanout`), 그리고 사내에서 위임을 확인하는 테스트벤치(`npm run delegation`)는 [docs/delegation.md](docs/delegation.md)에 있다.

## HexaHarness 연결

[HexaHarness](https://github.com/seungbinshin/hexaharness)는 작업 절차를 관리하는 스킬이다. 1.1.0부터 환경 변수 `HEXAHARNESS_PROFILE`로 절차의 양을 정한다.

- 설치: `pi install git:github.com/seungbinshin/hexaharness`. Python 3.12 이상이 필요하다.
- 프로필의 `env.HEXAHARNESS_PROFILE` 값이 pi 프로세스의 환경에 들어간다. 모델이 바뀌면 값도 바뀐다. 서브에이전트 프로세스는 자기 모델의 값을 받는다.
- 값: `guided`(기본. 계획, 수정, 검증, 리뷰), `lean`, 또는 모듈 목록(예: `verify,review`). 번들 프로필은 모두 `guided`다.

폐쇄망의 첫 실행, 모듈을 빼는 순서, 작업 한도와 턴 예산, 실제 모델로 하는 확인은 [docs/hexaharness.md](docs/hexaharness.md)에 있다.

## 엔드포인트 조사 스크립트

```bash
node scripts/probe-endpoint.mjs [옵션]
```

| 옵션 | 내용 |
|---|---|
| `--config <파일>` | `config.json` 경로. 기본값은 `<pi 에이전트 폴더>/model-harness/config.json` |
| `--base-url <주소>` | 엔드포인트 주소. `config.json`의 값을 대신한다 |
| `--api-key <키>` | API 키 또는 `"$이름"`. `config.json`의 값을 대신한다 |
| `--models a,b` | 이 서빙 id만 조사한다. 기본값은 모델마다 서빙 id 1개다 |
| `--out <파일>` | 보고서 파일. 기본값은 `endpoint-facts.md` |
| `--timeout <ms>` | 요청 1개의 제한 시간. 기본값은 60000 |
| `--show-url` | 보고서에 엔드포인트 주소를 쓴다 |
| `--no-limit-check` | 매우 큰 출력 한도를 요청하는 검사를 하지 않는다 |

조사하는 것과 그 결과가 가는 곳:

| 검사 | 결과가 쓰이는 곳 |
|---|---|
| 모델 목록의 `root`, 응답의 `model` | 이름 해석. 없으면 `aliases.json`이 필요하다 |
| 모델 목록의 컨텍스트 한계 | 확장이 자동으로 쓴다 |
| 스트리밍과 `stream_options` | `compat.supportsUsageInStreaming` |
| `max_tokens`, `max_completion_tokens` | `compat.maxTokensField` |
| `store` | `compat.supportsStore` |
| `reasoning_effort` | `compat.supportsReasoningEffort` |
| `top_k`, `tool_choice`, `parallel_tool_calls` | 거부되면 `dropRequestFields` |
| `chat_template_kwargs` | `thinkingFormat: qwen-chat-template`을 쓸 수 있는지 |
| 도구 호출 | 구조화된 호출인지, 글로 오는지. 글로 오면 `repair.toolCallAsText`가 필요하다 |
| 병렬 도구 호출 | 응답 1개에 도구 호출이 몇 개 오는지 |
| 도구 결과 왕복 | `compat.requiresNonNullAssistantContent`, `compat.requiresToolResultName`. 네 형식이 모두 거부되면 assistant 메시지에 `reasoning_content`를 넣고 네 형식을 다시 보낸다 |
| reasoning 전달: 같은 왕복을 assistant 메시지에 `reasoning_content`가 있을 때와 없을 때 보낸다 | 있을 때만 받으면 `compat.requiresReasoningContentOnAssistantMessages`. 없을 때만 받으면 Notes에 그 모델이 나온다 |
| 매우 큰 출력 한도 | 오류 메시지의 컨텍스트 한계 → `models.<id>.contextWindow` |

같은 모델을 가리키는 서빙 id는 1개만 조사한다. 제안 값은 나머지 id에도 쓴다.
엔드포인트가 응답하지 않으면 종료 코드 1로 끝나고 보고서를 쓰지 않는다.
보고서의 마지막 절 `Checks to do by hand`는 스크립트가 찾을 수 없어서 손으로 확인할 항목이다([5단계](#5단계-엔드포인트-조사)).

## 프로필 평가

과제 묶음을 순정 pi로 실행해서 프로필 변경의 효과를 잰다. 자세한 절차는 [docs/evaluation.md](docs/evaluation.md)에 있다.

```bash
node eval/run.mjs --model <서빙 id> --variant default            # 기준선: 모든 모델이 _default
node eval/run.mjs --model <서빙 id> --variant <변형 프로필 폴더>  # 변경한 프로필
node eval/report.mjs eval/results                                # 표와 채택 판정
```

- 과제는 `prompt.md`, `setup.sh`, `check.sh`가 있는 폴더다. 판정은 `check.sh`의 종료 코드다. 예제 과제 2개가 `eval/tasks/`에 있다. 사내 과제는 저장소 밖에 두고 `--tasks-dir`로 준다.
- 실행마다 기록 1개를 `eval/results/`에 쓴다. 기록에는 수치만 있다. 프롬프트와 도구 출력은 없다.
- 채택 규칙: 성공률이 기준선보다 낮지 않고, 토큰 중앙값 또는 턴 중앙값이 낮다. 다음 항목은 앞에서 채택한 변형을 기준선으로 비교한다(`--baseline`).
- 모델 요청이 오류로 끝난 실행(엔드포인트의 요청 한도, 받지 않는 요청 필드)은 기록의 `errorTurns`와 보고서의 `Error runs` 열에 나온다. 이런 실행이 있으면 판정하지 않는다.
- 복구 실패는 `repairFailures`와 `Repair failures` 열에 나온다. 기준선이나 변형에 실패가 있으면 `check.sh` 점수는 그대로 두고 채택 판정을 보류한다.
- 같은 날 같은 모델과 변형으로 다시 실행하면 과제마다 이전 기록을 바꾼다.
- 채택한 값은 [docs/profile-decisions.md](docs/profile-decisions.md)에 쓴다.
- `setup.sh`와 `check.sh`는 bash로 실행한다. Windows에서는 Git Bash를 쓴다. 찾지 못하면 `--shell`로 경로를 준다.
- `check.sh`는 부분 점수(`통과/전체`)를 남길 수 있다. 보고서의 `Score` 열에 나온다.

### 벤치 팩

"하네스를 쓰면 같은 모델의 결과가 좋아지는가"를 재는 과제 묶음이 `eval/bench/`에 있다. 사내에서 재는 절차는 [docs/benchmark.md](docs/benchmark.md)에 있다.

```bash
node eval/validate.mjs                                                                       # 모델 없이: 이 컴퓨터에서 실행할 수 있는 과제
node eval/run.mjs --model <서빙 id> --variant default --tasks-dir eval/bench/tasks --tasks "t*"   # 하네스 없음
node eval/run.mjs --model <서빙 id> --variant current --tasks-dir eval/bench/tasks --tasks "t*"   # 하네스 있음
node eval/report.mjs eval/results --baseline default
```

- 과제 29개: 난이도 3단계 × 8개(JavaScript, Python, bash, Verilog)와 디자인 5개. 목록은 [eval/bench/README.md](eval/bench/README.md)에 있다.
- 채점은 숨은 테스트가 한다. 과제마다 기준 풀이가 있고, `eval/validate.mjs`가 풀이 없이는 실패하고 기준 풀이로는 만점인지 확인한다.
- Python이나 Icarus Verilog가 없으면 그 과제는 `no tool`로 나온다. 빼고 실행한다.
- 디자인 과제의 결과는 `--keep-artifacts`로 보관하고 `eval/compare.mjs`로 본다. 두 변형의 페이지가 좌우에 나오고, 어느 쪽이 어느 변형인지는 숨긴다. 고른 결과를 키 파일과 맞춰서 센다.
- 숨은 테스트를 모르는 Claude Haiku 5.5가 요청만 읽고 29개를 모두 1회에 통과했다([eval/bench/REFERENCE.md](eval/bench/REFERENCE.md)). 과제가 공정하다는 뜻이고, 강한 모델에게는 쉽다는 뜻이다.
- 사내 저장소의 커밋으로 과제를 만드는 방법도 [docs/benchmark.md](docs/benchmark.md)에 있다. 사내 과제와 사내 결과는 이 저장소에 올리지 않는다.

## 테스트

```bash
npm test                    # 단위 테스트 206개 + 통합 검사 79개
node tests/run.mjs T2 T5c   # 검사 일부만 실행
node tests/mutation.mjs     # 검사를 검사한다
npm run lint                # 구문 검사
```

통합 검사는 순정 pi, 이 패키지, 모의 엔드포인트(`tests/mock/server.mjs`)를 함께 실행한다. 실제 모델을 호출하지 않는다.
실행 중에 생기는 파일은 모두 임시 폴더에 둔다. 저장소의 파일을 바꾸지 않는다.
모의 엔드포인트는 시스템이 고른 빈 포트를 쓴다. pi는 `node`와 pi 스크립트로 시작한다. 셸을 쓰지 않으므로 Windows의 `pi.cmd`와 무관하다.
단위 테스트는 pi 없이 실행된다. 모의 엔드포인트의 시작도 단위 테스트가 확인한다.

환경 변수:

| 변수 | 내용 |
|---|---|
| `HEXA_SKILL_DIR` | `hexaharness/skills/hexaharness` 경로. `T6`과 `T8`의 스킬 부분을 실행한다 |
| `PI_PACKAGE_DIR` | 설치된 pi 패키지 폴더. 자동으로 찾지 못할 때 준다. 자동 탐색: `npm root -g`, `pi` 명령의 위치 |
| `PI_BIN` | 다른 pi를 검사할 때 준다: pi 스크립트(`.js`) 또는 실행 파일. Windows에서 `.cmd`는 쓸 수 없다 |
| `MOCK_PORT` | 모의 엔드포인트의 포트. 기본값은 빈 포트 자동 선택 |
| `PI_TEST_TIMEOUT_MS` | pi 실행 1회의 제한 시간. 기본값은 120000 |
| `KEEP_TEST_DIR=1` | 임시 폴더를 지우지 않고 경로를 출력한다 |

검사 목록:

| 검사 | 확인하는 것 |
|---|---|
| T1, T1b, T1c | 시작 모델에 프로필 적용. `config.json`의 compat 플래그가 요청에 반영. `"$이름"` API 키를 환경에서 읽음 |
| T2 | 다른 모델을 쓰는 서브에이전트가 자기 모델의 프로필을 받음 |
| T3 | 세션 중에 모델을 바꾸면 프로필이 바뀜 |
| T3b | 명령줄의 도구 플래그가 이김: 프로필이 도구를 더하지 않음. 명령줄이 고른 도구는 남음 (`--tools`, `--exclude-tools`) |
| T3c | 사람이 바꾼 thinking level은 다음 모델 선택까지 유지됨 |
| T3d | 프로필의 환경 변수가 bash 도구에 전달됨. 프로필이 없는 모델로 바꾸면 지워짐 |
| T4a, T4d, T4f | `parallel_execute`가 호출을 동시에 실행. 잘못된 항목은 오류, 나머지는 실행. 중첩된 `parallel_execute` 항목은 거부 |
| T4g | 프로필이 끈 도구는 `parallel_execute`로도 실행되지 않음. pi 1.8.0의 동작을 고정하는 검사다. 그래서 변이 항목이 없다 |
| T4b, T4c | 소프트 턴 한도. 하드 턴 한도 |
| T4e | 도구가 없는 요청에서 도구 전용 필드를 뺌 |
| T5a, T5c | 별칭의 대상이 시작 전에 바뀐 경우. 세션 중에 바뀐 경우 |
| T5b, T5d | 모델 목록이 없는 경우와 느린 경우: `aliases.json`으로 계속하고 원인을 남김 |
| T5e | 프로필이 없는 모델은 pi 기본 동작. UI가 없으면 stderr에 경고 1줄 |
| T5f, T5g | `aliases.json`에만 있는 id 등록. 엔드포인트 이름이 프로필과 맞지 않으면 `aliases.json`이 결정 |
| T5h | 복구 중 별칭이 1217로 바뀌어도 같은 실행에서 요청 필드가 섞이지 않음. 다음 입력부터 새 프로필 적용 |
| T6 | `HEXAHARNESS_PROFILE`이 메인과 서브에이전트에서 모델을 따라감 |
| T7, T7b, T7c | 텍스트 도구 호출 복구와 한도 소진. CLI와 부모 에이전트가 실패를 감지함 |
| T8 | 서브에이전트에는 `subagent` 도구와 HexaHarness 스킬이 없음 |
| T9, T19 | 복원한 세션에 프로필 적용. 같은 프로세스의 새 세션에서 역할과 도구가 유지됨 |
| T9b, T9c, T9d | 이어간 세션(`--continue`)에서 다른 모델이 자기 프로필의 도구를 받음. pi가 다시 켠 확장 도구(pi의 `reload-runtime.ts` 예제의 `reload_runtime`)가 있어도 같음. 명령줄 도구 플래그가 세션 기록보다 우선 |
| T19b, T19c | `/reload` 뒤와 트리 이동 뒤에 앞 프로필이 바꾼 도구가 남지 않음. 트리 이동 뒤에도 사람이 고른 thinking level이 남음. `T19b`는 `reload-runtime.ts` 예제를, `T19c`는 검사용 명령(`tests/fixtures/extensions/tree-back.ts`)을 쓴다 |
| T10, T10b, T10c, T10d | 빈 응답 복구, 1217의 한도 소진, 서버 거절, 턴 한도, 출력 잘림 |
| T11 | `/harness` 출력 |
| T12, T17 | `config.json`이 없는 경우. 오류가 있는 경우 |
| T13 | 임베딩과 리랭커는 pi 모델 목록에 없음 |
| T14, T15 | 엔드포인트의 컨텍스트 한계 반영. `config.json`의 `models` 값이 프로필 값을 대체 |
| T16 | 오류가 있는 프로필 파일은 쓰지 않고 문제를 보여줌 |
| T20 | BOM이 있거나 UTF-16인 설정 파일을 읽음 (Windows 도구가 만드는 파일) |
| T18 | 엔드포인트가 거부하는 요청 필드를 뺌 |
| T21 | 번들 프롬프트 파일의 글이 요청에 들어감 |
| T22, T23, T24 | 평가용 환경 변수: `MODEL_HARNESS_PROFILES_DIR`가 사용자 프로필 폴더를 대신함(없는 폴더면 번들 프로필만 쓰고 stderr에 원인). `MODEL_HARNESS_BASELINE`이면 모든 모델이 pi 기본 동작이고 경고가 없음. `MODEL_HARNESS_LOG`가 로그 파일을 정함(상대 경로 포함) |
| T24b | `/harness`가 설정한 평가용 환경 변수를 보여줌. `MODEL_HARNESS_BASELINE`이 `MODEL_HARNESS_PROFILES_DIR`보다 우선 |
| E1, E2 | 평가 실행기가 모든 실행을 기록하고 보고서의 모든 열에 값이 있음. 변형 폴더가 적용되고 보고서가 기준선과 비교해서 판정함 |
| E3 | 제한 시간을 넘은 pi 실행, 실패한 `setup.sh`, 엔드포인트가 거부한 모델 요청을 기록하고 다음 실행을 계속함. 멈춘 pi의 bash 명령이 남지 않음. 다시 실행하면 과제의 이전 기록을 바꿈. 과제 폴더 경로에 공백이 있음 |
| E3b | 결과물 검사가 통과해도 보고서가 응답 복구 실패를 누락하거나 중복 집계하지 않음 |
| E4 | `check.sh`가 쓴 점수가 기록과 보고서의 `Score` 열에 나옴. `--tasks`의 `s-*`가 과제를 고름. 맞는 과제가 없으면 멈춤 |
| E5 | `--keep-artifacts`: `artifacts.txt`의 파일을 복사함. 다시 실행하면 이전 것을 지움. 옵션이 없으면 복사하지 않음. 작업 폴더를 벗어나는 경로는 거부 |
| V1, V2 | 과제 묶음 검증: 올바른 과제는 `ok`(풀이 형식 3가지), 프로그램이 없는 과제는 `no tool`, 결함마다 `FAIL`과 이유. 고른 과제가 모두 `ok`면 종료 코드 0, 사용법 문제는 2 |
| C1 | 블라인드 비교: 페이지에 두 변형의 결과 파일과 요청이 있고 변형 이름이 없음. 키에 쌍마다 왼쪽 변형이 있음. 선택을 변형별로 셈. 파일을 쓰지 않은 실행은 `No file.`로 나옴. 같은 seed는 같은 키. 키에 없는 쌍과 실행 기록이 없는 변형은 거부 |
| B1 | 벤치 팩의 모든 과제가 풀이 없이는 실패하고 기준 풀이로는 통과함. 프로그램이 없는 과제는 건너뜀 |
| P1, P2, P3 | 조사 스크립트: 보고서 내용(reasoning 전달 행과 마지막 절 `Checks to do by hand` 포함), 거부된 필드에서 나온 제안 값, 응답 없는 엔드포인트 |
| P4, P5 | 조사 스크립트: assistant 메시지에 `reasoning_content`가 없으면 거부하고 tool 메시지에 이름을 요구하는 엔드포인트에서, 도구 결과 왕복의 형식을 찾고 `needs reasoning_content`를 보고하며 `requiresReasoningContentOnAssistantMessages`와 `requiresToolResultName`을 제안함. `reasoning_content`를 거부하는 엔드포인트에서 `rejects reasoning_content`와 그 모델의 Notes 줄 |
| D1, D2, D3, D4 | 환경 점검: 올바른 설정에서 필수 항목이 모두 `ok`이고 API 키와 엔드포인트 주소를 출력하지 않음. 오류가 있는 `config.json`이면 종료 코드 1이고 필드 이름을 출력함. 오류 메시지 안의 주소(사용자 정보 포함)와 키를 가림. 프로필 경고는 `ok`와 경고 수, 쓰지 않는 프로필 파일은 `FAIL` |
| M1, M2 | 위임 테스트벤치, 모델 요청이 없는 점검: 예제 에이전트와 프롬프트를 설치한 설정에서 모든 줄이 `ok`이고 모델 요청이 0개임. `subagent` 도구가 없는 경우, pi가 모르는 모델 id, 모든 에이전트가 메인 모델인 경우, 정의가 없는 경우, pi의 YAML 리더가 읽지 못하는 정의, pi가 모르는 메인 모델, 패키지가 설치되지 않은 경우는 각각 자기 줄이 `FAIL`. `model` 줄이 없는 에이전트, 프로필이 없는 메인 모델, 프롬프트 템플릿이 없는 경우는 `warn` |
| M3 | 위임 테스트벤치 `agents` 단계: 에이전트마다 자기 모델의 `subagent` 프로세스로 답함. 엔드포인트가 거부한 모델은 그 줄만 `FAIL`. 실패한 에이전트는 뒤 단계가 쓰지 않음 |
| M4 | 위임 테스트벤치 `single` 단계: 메인 모델이 `subagent` 도구만 가지고 에이전트를 호출하고, 에이전트가 자기 모델로 실행되고, 토큰이 돌아옴. 호출하지 않는 메인 모델, 없는 에이전트 이름, `subagent` 도구가 없는 경우는 통과하지 않음 |
| M5 | 위임 테스트벤치 `parallel` 단계: `/fanout` 프롬프트로 과제 3개가 한 번의 병렬 호출로 `worker` 프로세스 3개에 가고 데모 프로젝트의 테스트가 통과함. 단일 호출, 틀린 코드, 테스트 파일을 고친 경우, 호출하지 않은 경우, `worker`가 없는 경우는 `FAIL`. 에이전트 폴더의 프롬프트 템플릿을 씀 |
| M6 | 위임 테스트벤치: 옵션 없이 모든 단계가 실행되고 통과함. 사용법 오류는 종료 코드 2. 제한 시간을 넘은 실행은 `FAIL`. 엔드포인트 주소와 API 키를 출력하지 않음 |
| M7 | 위임 테스트벤치: SIGINT를 받으면 실행 중인 pi 프로세스를 멈추고 종료 코드 130으로 끝남. Windows에서는 건너뜀 |

`tests/mutation.mjs`는 확장과 위임 테스트벤치에서 동작 하나를 지운 다음 해당 검사가 실패하는지 확인한다. 항목은 66개다.
동작을 지워도 통과하는 검사는 그 동작을 검사하지 않는 것이다. 확장을 고칠 때 함께 실행한다.
건너뛴 검사(`SKIP`)는 세지 않는다. 항목에 적힌 검사 중 1개 이상이 실행되고, 실행된 검사가 모두 실패하면 감지(`CAUGHT`)다.
결과 줄은 건너뛴 검사를 적는다. 예: `T6 skipped, T3d failed`. 그래서 `HEXA_SKILL_DIR`이 없어도 모든 항목을 판정한다.

## 검증 범위

0.4.0은 Linux, Node.js 24.24.0, pi 1.8.0과 모의 엔드포인트로 검증했다.

| 항목 | 결과 |
|---|---|
| 단위 테스트 | 206개 통과 |
| 통합 검사 | 79개 통과 (`HEXA_SKILL_DIR` 설정). 설정하지 않으면 `T6`을 건너뜀 |
| 변이 검사 | 66개 항목 모두 감지 (`HEXA_SKILL_DIR` 설정) |
| 타입 검사 | pi 1.8.0의 타입 정의로 `tsc --strict` 오류 0 |
| HexaHarness | 1.1.0으로 `T6`, `T8` 실행 |
| 벤치 팩 | 과제 29개 모두 풀이 없이 실패하고 기준 풀이로 만점 (`B1`, Python 3.12, Icarus Verilog 11). 이전 버전의 블라인드 실행 1회에서 Claude Haiku 5.5가 29개 모두 통과 |
| 디자인 과제와 비교 페이지 | 이전 버전에서 기준 페이지 5개와 `eval/compare.mjs`의 페이지를 Chrome에서 확인 |
| 위임 예제와 테스트벤치 | 예제 에이전트 3개와 `/fanout` 프롬프트를 설치한 설정에서 테스트벤치의 모든 단계가 통과 (`M1`~`M7`). 모의 엔드포인트가 메인 모델, 에이전트, `worker`의 답을 냄. 데모 프로젝트는 풀이 없이 실패하고 기준 풀이로 통과 |

검증하지 않은 것:

- **실제 모델.** 모든 검사는 모의 엔드포인트의 정해진 응답을 쓴다. 프로필 값이 실제 모델의 성능을 올리는지는 측정하지 않았다. 평가 실행기와 벤치 팩은 있지만 pi와 사내 모델로 측정한 기록은 없다.
- 실제 모델의 위임 동작. `/fanout` 프롬프트와 `worker` 정의의 글이 사내 모델에서 의도대로 동작하는지는 위임 테스트벤치의 `single`과 `parallel` 단계가 사내에서 확인한다.
- 실제 사내 엔드포인트의 응답 형식. 조사 스크립트가 이 차이를 찾는다.
- macOS와 Windows에서의 실행. Windows용 동작(pi를 셸 없이 시작, pi 패키지 탐색, 설정 파일의 BOM과 UTF-16)은 Linux에서 단위 테스트와 `T20`으로 확인했다.
- pi의 `openai-responses` API. 검사는 `openai-completions`만 쓴다.
- 터미널 UI의 화면 표시. 알림과 상태줄은 RPC 프로토콜의 메시지로 확인했다.
- `/resume`과 `/fork` 뒤의 도구 복원. 이 경우를 실행하는 검사는 없다. `--continue`(`T9b`)와 같은 규칙으로 세션 브랜치의 가장 새 기록을 되돌린다.

## 한계

- 번들 프로필은 시작값이다. 공개 자료의 보고는 다른 배포, 다른 양자화, 다른 서버 설정에서 나온 것이다.
- 텍스트 도구 호출 판정에는 한계가 있다. 코드 블록 밖에서 줄이 `<tool_call>`, `<function=`, `<invoke `로 시작하거나 답 전체가 `name`과 객체형 `arguments`를 가진 호출 형식의 JSON이면 복구 대상이다. 호출 예시 자체만 답하면 오탐할 수 있고, 형식이 깨진 JSON은 놓칠 수 있다.
- 턴 예산은 실행 1회(사용자 입력 1개) 안의 턴 수를 센다. 토큰이나 시간을 세지 않는다.
- 세션 중의 별칭 변경은 엔드포인트가 응답의 `model`에 실제 모델 이름을 줄 때만 찾는다. 주지 않으면 다음 확장 로드 때 모델 목록에서 찾는다. 그것도 없으면 `aliases.json`을 손으로 고친다.
- 모델을 자동으로 고르지 않는다. 요청마다 모델을 고르는 라우팅이 없고, 메인 모델에게 위임을 지시하는 글도 프로필에 없다. 다른 모델은 사용자가 모델을 바꾸거나 메인 모델에 위임을 요청할 때만 일한다([docs/delegation.md](docs/delegation.md)).
- 서브에이전트 지원은 pi의 `subagent` 예제(별도 프로세스) 기준이다. 한 프로세스 안에서 서브에이전트를 실행하는 확장은 대상이 아니다.
- `parallel_execute`는 호출 8개까지 받는다. 중첩할 수 없다.
- 모델 목록은 확장을 로드할 때마다 요청한다. 엔드포인트가 응답하지 않으면 `/new`가 `discoveryTimeoutMs`만큼 늦어진다.
- 프로필은 pi의 스킬이나 `AGENTS.md`를 바꾸지 않는다. 시스템 프롬프트에 섹션 1개를 더할 뿐이다.

## 문제 해결

| 증상 | 원인 | 조치 |
|---|---|---|
| `The mock endpoint did not start: port N is in use` | `MOCK_PORT`로 준 포트를 다른 프로그램이 쓴다 | `MOCK_PORT`를 지운다. 빈 포트를 자동으로 고른다 |
| `The mock endpoint stopped at start` 또는 `stopped at its first request` | 모의 엔드포인트 프로세스가 끝났다 | 메시지 아래의 프로세스 출력이 원인이다 |
| `The mock endpoint listens on port N, but a request ... failed` | 이 컴퓨터의 보안 프로그램이나 프록시 설정이 `127.0.0.1` 연결을 막는다 | 괄호 안의 오류를 본다. 보안 프로그램의 차단 기록을 확인한다 |
| `The pi package was not found` 또는 `pi did not start` | 검사 실행기가 pi 패키지를 찾지 못했다 | `PI_PACKAGE_DIR`에 pi 패키지 폴더를 준다 |
| `npm test`에서 `T2`, `T8`, `T9c`, `T19b`가 `SKIP`이다 | pi 패키지의 예제(`subagent`, `reload-runtime.ts`)를 찾지 못했다 | `PI_PACKAGE_DIR=<pi 패키지 폴더>`를 준다 |
| `pi --list-models internal`에 아무것도 없다 | `config.json`이 없거나 오류가 있다 | `pi -p --model internal/x hi`를 실행한다. 오류가 있으면 stderr에 `model-harness:` 줄이 나온다. 줄이 없으면 파일 위치를 확인한다 |
| 일부 별칭이 모델 목록에 없다 | 엔드포인트가 그 별칭을 목록에 주지 않는다 | `aliases.json`에 그 id를 쓴다 |
| 상태줄이 `harness: _default`다. 또는 stderr에 `model-harness: no profile for`가 나온다 | 이름이 어느 프로필과도 맞지 않는다 | `/harness`에서 `model:` 줄을 본다. `aliases.json`에 id를 쓰거나 프로필의 `match`에 접두사를 더한다 |
| 요청이 400으로 실패하고 메시지에 필드 이름이 있다 | 엔드포인트가 그 요청 필드를 받지 않는다 | 조사 스크립트를 실행한다. 제안 값을 `config.json`에 합친다. 또는 `dropRequestFields`에 그 필드를 쓴다 |
| 요청이 400으로 실패하고 메시지에 `maximum context length`가 있다 | 등록된 컨텍스트 한계가 배포의 한계보다 크다 | `config.json`의 `models.<id>.contextWindow`에 배포의 한계를 쓴다 |
| `HARNESS-REPAIR-FAILED:`가 나온다 | 남은 복구 횟수가 없거나 턴 한도에 닿았다 | `repair_failed`의 `kind`와 `reason`을 본다. 빈 응답이면 출력 한도와 서버 응답을, 텍스트 도구 호출이면 서버의 tool call parser를 확인한다 |
| 모델이 도구를 쓰지 않고 `<tool_call>` 같은 글을 낸다 | 서버가 도구 호출을 구조화하지 않는다 | 프로필의 `repair.toolCallAsText`를 켠다. 서버의 tool call parser 설정을 요청한다 |
| `problems`에 `model list request failed (fetch failed: ...)`가 있다 | 네트워크 또는 TLS 문제 | 괄호 안의 코드를 본다. 사설 인증서는 `NODE_EXTRA_CA_CERTS`로 지정한다. 주소와 프록시 환경 변수를 확인한다 |
| `problems`에 `model list request failed (HTTP 401)`이 있다 | 키가 없거나 틀렸다 | `apiKey`와 환경 변수를 확인한다 |
| `npm run doctor`의 `endpoint` 줄에 `aborted due to timeout`이 있다 | 모델 목록 요청이 `discoveryTimeoutMs`(기본값 3000) 안에 끝나지 않는다. 확장도 시작할 때마다 이 시간만 기다리고 `aliases.json`으로 계속한다 | 엔드포인트 상태를 확인한다. 느린 것이 정상이면 `config.json`의 `discoveryTimeoutMs`를 늘린다 |
| 프로필을 고쳤는데 그대로다 | 프로필은 확장을 로드할 때 읽는다 | pi를 다시 시작하거나 `/reload`를 실행한다 |
| 서브에이전트가 `subagent` 도구를 쓰지 못한다 | 의도한 동작이다 | 위임은 한 단계만 한다 |
| 메인 모델만 일한다. 다른 모델이 쓰이지 않는다 | 이 확장은 모델을 고르지 않는다. 위임의 조건 중 하나가 맞지 않는다: `subagent` 확장, 에이전트 정의(YAML 포함), `model` 줄, 위임 요청 | `node scripts/delegation.mjs --static`을 실행하고 `FAIL` 줄을 위에서부터 고친다. 그다음 옵션 없이 실행한다. 설정이 정상이면 `/fanout`처럼 위임을 직접 요청한다 |
| 위임했는데 서브에이전트도 메인 모델로 실행된다 | 에이전트 정의에 `model` 줄이 없다 | `model` 줄에 다른 모델의 id를 쓴다. 테스트벤치의 `agent <이름>` 줄이 `warn`으로 알려준다 |
| 턴 한도 때문에 긴 작업이 끊긴다 | `budget`이 작업에 비해 작다 | 사용자 프로필에서 `budget`을 키우거나 지운다 |

## 저장소 구조

```
extensions/model-harness/index.ts     확장 (pi 이벤트 처리)
extensions/model-harness/profile.ts   pi 없이 동작하는 함수: 이름 맞추기, 설정 점검, 프로필 읽기
extensions/model-harness/resolve.ts   pi 없이 동작하는 함수: 모델 목록 요청, 서빙 id → 실제 모델 이름 → 프로필
extensions/model-harness/guards.ts    pi 없이 동작하는 함수: 응답 복구, 턴 예산
extensions/model-harness/apply.ts     pi 없이 동작하는 함수: 프로세스 깊이, 도구 목록, 환경 변수
extensions/model-harness/parallel.ts  parallel_execute 도구
profiles/*.json                       번들 프로필
profiles/prompts/*.md                 번들 프로필의 프롬프트
examples/                             config.json, aliases.json의 예
examples/agents/                      에이전트 정의의 예: scout, vision, worker
examples/prompts/fanout.md            프롬프트 템플릿의 예: 독립된 과제를 worker 에이전트들에게 동시에 맡긴다
examples/delegation/                  위임 데모 프로젝트(과제 3개)와 기준 풀이
scripts/probe-endpoint.mjs            엔드포인트 조사
scripts/doctor.mjs                    환경 점검 (npm run doctor)
scripts/delegation.mjs                위임 테스트벤치 (npm run delegation)
scripts/lint.mjs                      구문 검사
scripts/lib/pi-command.mjs            pi 시작 방법: node와 pi 스크립트로 시작한다
scripts/lib/pi-run.mjs                pi 실행: 모델 요청 없는 시작, JSON 기록을 읽는 실행
scripts/lib/delegation.mjs            위임 테스트벤치의 판정: 에이전트 정의, pi 기록, 확장 로그
scripts/lib/pi-frontmatter.mjs        에이전트 정의의 YAML을 pi 패키지의 리더로 읽는다
scripts/lib/settings.mjs              설정 파일 읽기, 출력에서 가릴 글
scripts/lib/process-tree.mjs          pi와 그 자식 프로세스를 멈춘다
eval/run.mjs                          평가 실행기: 과제 묶음을 프로필 변형으로 실행하고 기록을 쓴다
eval/report.mjs                       평가 보고서: 표와 채택 판정
eval/validate.mjs                     과제 묶음 검증: 모델 없이 풀이 전과 기준 풀이를 실행한다
eval/compare.mjs                      블라인드 비교: 두 변형의 결과 파일을 사람이 고르고, 선택을 센다
eval/lib/                             평가 도구의 부품: bash 찾기, pi 출력 세기, 통계, 과제 고르기, 비교
eval/tasks/                           예제 평가 과제
eval/bench/                           벤치 팩: 과제 29개, 기준 풀이, 채점 도구, 기준 결과
docs/evaluation.md                    평가 도구의 옵션과 기록
docs/benchmark.md                     사내 벤치마크 절차
docs/profile-decisions.md             채택한 프로필 값의 기록
docs/subagents.md                     서브에이전트
docs/delegation.md                    여러 모델로 일하기: 위임 예제와 테스트벤치
docs/hexaharness.md                   HexaHarness 연결
CHANGELOG.md                          변경 기록
tests/unit/                           단위 테스트
tests/run.mjs                         통합 검사
tests/lib/                            검사 실행기의 부품: 모의 엔드포인트 시작
tests/mutation.mjs                    변이 검사
tests/mock/server.mjs                 모의 엔드포인트
tests/fixtures/agent/                 검사용 pi 에이전트 폴더
tests/fixtures/extensions/            검사용 pi 확장 (T19c의 /tree-back 명령)
tests/fixtures/eval-tasks/            검사용 평가 과제
tests/fixtures/eval-variant/          검사용 프로필 변형
.hexaharness/, AGENTS.md, CLAUDE.md   이 저장소를 HexaHarness로 작업할 때 쓰는 설정
```

## 라이선스

MIT. `LICENSE` 파일에 있다.
