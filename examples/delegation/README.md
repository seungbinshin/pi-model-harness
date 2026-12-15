# 위임 데모 프로젝트

여러 모델로 일하는 것(위임)을 확인하는 작은 프로젝트다. 서로 의존하지 않는 과제가 3개 있다.
위임 테스트벤치(`scripts/delegation.mjs`)의 `parallel` 단계가 이 프로젝트를 쓴다. 준비 방법과 테스트벤치는 [docs/delegation.md](../../docs/delegation.md)에 있다.

| 경로 | 내용 |
|---|---|
| `project/` | 시작 상태다. `TASKS.md`에 과제 3개가 있다. `src/`의 함수는 오류를 낸다. `test/`에 과제마다 테스트 파일이 1개 있다 |
| `solution/` | 기준 풀이다. `project/`에 덮어쓰면 테스트 파일 3개가 모두 통과한다 |

- 과제는 이 예제를 위해 새로 만든 것이다. 사내 코드와 사내 정보가 없다.
- Node.js만 있으면 된다. 다른 패키지를 쓰지 않는다.
- 단위 테스트(`tests/unit/delegation-examples.test.ts`)가 두 가지를 확인한다. 시작 상태에서는 테스트 파일이 모두 실패한다. 기준 풀이를 넣으면 모두 통과한다.

## 손으로 해 보기

먼저 [docs/delegation.md](../../docs/delegation.md)의 준비 단계를 끝낸다. `worker` 에이전트와 `/fanout` 프롬프트가 있어야 한다.

```bash
cp -R examples/delegation/project /tmp/delegation-demo
cd /tmp/delegation-demo
pi
```

pi 안에서 입력한다.

```
/fanout Do the three tasks in TASKS.md.
```

기대 결과:

- 메인 모델이 `subagent` 도구를 병렬 모드로 1번 호출한다. 과제 3개가 `worker` 에이전트에게 간다.
- `worker` 프로세스 3개가 같은 시간에 실행된다. 화면에 3개의 진행 상황이 함께 나온다.
- 끝난 뒤 테스트가 통과한다.

```bash
node test/slug.test.js && node test/clamp.test.js && node test/chunk.test.js
```
