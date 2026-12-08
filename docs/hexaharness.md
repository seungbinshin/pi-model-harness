# HexaHarness 연결

[HexaHarness](https://github.com/seungbinshin/hexaharness)는 작업 절차를 관리하는 스킬이다. 계획, 수정, 검증, 리뷰의 절차와 작업의 시작, 체크포인트, 완료를 맡는다.
이 확장은 모델마다 HexaHarness 절차의 양을 정한다. 이 문서의 HexaHarness 사실은 HexaHarness 1.1.0의 파일에서 확인했다.

| 계층 | 하는 일 |
|---|---|
| HexaHarness 스킬 | 작업 절차. 작업의 시작(`start`)과 완료(`complete`). 작업 한도 |
| 이 확장과 프로필 | 모델마다 프롬프트, 도구, 요청 필드, 턴 예산, 응답 복구. 그리고 `HEXAHARNESS_PROFILE` 값 |

## 설치

HexaHarness 1.1.0을 설치한다.

```bash
pi install git:github.com/seungbinshin/hexaharness
```

- pi가 저장소의 `skills/hexaharness`를 스킬로 읽는다.
- 설치한 버전은 `~/.pi/agent/git/github.com/seungbinshin/hexaharness/pyproject.toml`의 `version`이다.
- 설치한 다음 README의 8단계대로 `T6`을 포함해서 검사를 실행한다.

### 폐쇄망에서 처음 실행할 때

스킬은 launcher(`skills/hexaharness/scripts/hexa.py`)를 Python 3.12 이상으로 실행한다. launcher는 처음 실행할 때 전용 실행 환경을 만든다.

1. 가상 환경을 만든다.
2. `runtime-requirements.txt`의 패키지를 pip로 설치한다. 이 파일은 패키지의 버전과 해시를 고정한다. pip는 wheel 파일만 받는다(`--only-binary=:all:`).

다음 실행부터는 이 실행 환경을 쓴다. 그래서 폐쇄망의 첫 실행에는 두 가지가 필요하다.

- Python 3.12 이상. `npm run doctor`의 `Python` 줄이 확인한다.
- 고정된 패키지가 있는 패키지 색인 미러. 버전과 해시가 같은 wheel 파일이 있어야 한다.

launcher가 실행하는 pip는 `PIP_`로 시작하는 환경 변수를 받는다. 그래서 `PIP_INDEX_URL`로 미러를 지정한다.

```bash
export PIP_INDEX_URL=https://<미러 주소>/simple
```

## 프로필과 모듈

HexaHarness는 환경 변수 `HEXAHARNESS_PROFILE`로 절차 모듈을 고른다. 스킬의 `scripts/process_profile.py`가 이 변수만 읽는다.

| 값 | 모듈 |
|---|---|
| 없음, 또는 `guided` | `plan`, `repair`, `verify`, `review`. 기본값이다 |
| 목록. 예: `verify,review` | 목록의 모듈 |
| `lean` | 없음 |
| 그 밖의 값 | 모든 모듈 |

| 모듈 | 지시 |
|---|---|
| `plan` | 완료 기준을 쓴다. 작은 단계로 나눈다 |
| `repair` | 실패하면 원인을 분류한 다음 행동한다 |
| `verify` | 기준마다 증거를 댄다. 완료 전에 센서와 검사를 실행한다 |
| `review` | 결과물을 만들지 않은 리뷰어가 리뷰한다 |

이 확장은 프로필의 `env.HEXAHARNESS_PROFILE`을 pi 프로세스의 환경에 넣는다. 그 프로세스의 도구(예: bash)와 스킬의 스크립트가 이 값을 받는다. 모델을 바꾸면 값도 바뀐다. 서브에이전트 프로세스는 자기 모델의 값을 받는다.

- 모든 모델은 `guided`로 시작한다. 번들 채팅 프로필은 모두 `guided`를 쓴다. 측정하지 않은 모델의 모듈은 빼지 않는다.
- 값은 사용자 프로필의 `env`에 쓴다. 로그인 셸에 쓰지 않는다. 로그인 셸의 값은 그 셸에서 시작한 모든 프로세스가 받는다.
- 확인: 에이전트에게 `process_profile.py`를 실행하게 한다. 출력의 `modules`와 `source`(`default`, `environment`, `invalid-environment`)를 본다. 검사 `T6`이 같은 것을 모의 엔드포인트로 확인한다.

## 모듈을 빼는 순서

HexaHarness의 보정 절차(HexaHarness 저장소의 `docs/model-calibration.md`)를 따른다.

1. 기준선: `guided`로 실제 작업 10개 이상을 끝낸다. 그중 3개 이상은 설계가 많이 필요한 작업이다. 아래 표의 신호를 센다.
2. 모듈 1개를 뺀다. 순서는 `verify`, `repair`, `plan`, `review`다. 예: `verify`를 빼면 값은 `plan,repair,review`다. 같은 종류의 작업을 같은 수만큼 끝낸다.
3. 뺀 모듈의 신호가 기준선보다 많지 않고 모든 작업이 완료 기준을 맞추면, 뺀 상태를 유지한다. 그다음 모듈을 뺀다.
4. 뺀 모듈이 막는 실패가 처음 나오면 그 모듈을 되돌린다.

| 모듈 | 그 모듈이 필요하다는 신호 | 찾는 곳 |
|---|---|---|
| `verify` | 필수 센서가 실패한 상태에서 `complete`를 시도했다 | `trip-wire.fired` 이벤트, `"name":"sensor-regression"` |
| `repair` | 같은 명령이 연속 3번 실패했다 | `trip-wire.fired` 이벤트, `"name":"repeated-error"` |
| `plan` | 한도가 작업을 멈췄다. 또는 작업이 완료 전에 멈췄다 | `budget.exhausted` 이벤트. 상태가 `escalated` 또는 `stopped`인 작업 |
| `review` | `complete` 뒤에 결함이 나왔다 | 분류가 `quality-drift`인 `learn` 기록 |

- 이벤트는 작업한 프로젝트의 `.hexaharness/events/<UTC 날짜>.jsonl`에 있다.
- 평가 실행기는 `sensor-regression`과 `repeated-error`의 수를 기록의 `hexaharness` 필드에 쓴다([평가 절차](evaluation.md)).
- HexaHarness는 작업마다 프로필을 기록하지 않는다. 시험 기간마다 프로필 1개를 쓰고 그 날짜를 적는다.
- 모델이나 effort 설정이 바뀌면 절차를 다시 한다.
- 채택한 값은 [프로필 결정 기록](profile-decisions.md)에 쓴다.

## 작업 한도

HexaHarness 작업에는 기본 한도가 있다. HexaHarness 1.1.0의 `src/hexaharness/models.py`에서 확인했다.

| 한도 | 기본값 |
|---|---|
| 시간 | 1,800초 |
| 도구 호출 | 50회 |
| 토큰 | 100,000개 (호스트가 알려준 수) |
| 비용 | 5 USD |

- 시간은 작업 시작부터 지금까지다. 승인을 기다린 시간은 빼지만, 명령 사이에 모델이 추론하는 시간은 들어간다.
- 그래서 느린 모델은 같은 작업에서 시간 한도에 먼저 닿는다. 느린 모델에는 그 속도에 맞는 한도를 준다.
- 한도는 프로젝트의 `harness.yaml`에서 `budgets`를 고친다. 같은 지표의 trip wire(`tool-budget`, `cost-budget`)도 함께 고친다. HexaHarness의 `doctor`는 두 값이 달라도 알려주지 않는다.
- 모델과 effort 수준마다 한도를 다시 정한다.

## 두 예산

예산은 두 가지다. 서로 따로 동작한다.

| | HexaHarness 작업 한도 | 프로필의 턴 예산 |
|---|---|---|
| 범위 | 작업 1개. 시작부터 완료까지 | 실행 1회(사용자 입력 1개). pi 프로세스마다 따로 센다 |
| 세는 것 | 시간, 도구 호출, 토큰, 비용 | 턴 수 |
| 설정 | `harness.yaml`의 `budgets` | 프로필의 `budget.softTurns`, `budget.hardTurns` |
| 닿으면 | 작업이 멈춘다(`budget.exhausted` 이벤트) | 소프트 한도: 검증을 멈추라는 지시 1회. 하드 한도: 도구 호출을 막고 실행을 끝낸다 |

HexaHarness 한도는 작업 전체의 비용을 제한한다. 턴 예산은 실행 1회 안에서 검증을 끝없이 반복하는 모델을 멈춘다.

## 메인 세션이 작업을 맡는다

HexaHarness 스킬은 메인 세션에만 보인다(`hideSkillsInSubagents`, [서브에이전트](subagents.md)). 그래서 메인 세션이 작업을 시작하고 완료한다. 서브에이전트는 맡은 부분만 하고 결과를 돌려준다.

## 실제 모델로만 할 수 있는 확인

모의 엔드포인트의 검사(`T6`, `T8`)는 값의 전달과 스킬 숨김만 확인한다. HexaHarness의 절차는 실제 모델이 수행한다. 그래서 사내 모델로 다음 1개를 손으로 확인한다.

**`change` 작업 1개를 `complete`까지 끝낸다.**

1. 빌드나 테스트 명령이 있는 작은 시험 프로젝트를 준비한다.
2. 그 폴더에서 사내 모델로 pi를 시작한다: `pi --model internal/<서빙 id>`.
3. 작은 구현 변경을 요청한다. 예: "함수 하나의 버그를 고치고 테스트를 통과시켜라." 구현 변경이면 스킬이 `change` 작업을 만든다.
4. 작업이 `complete`까지 갔는지 확인한다.

```bash
grep -hc '"event_type":"task.completed"' .hexaharness/events/*.jsonl
```

`complete`까지 가지 못하면 같은 폴더의 이벤트에서 `trip-wire.fired`와 `budget.exhausted`를 찾는다. 시간 한도에 닿았으면 [작업 한도](#작업-한도)를 본다.
