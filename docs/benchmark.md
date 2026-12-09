# 사내 벤치마크 절차

이 문서는 "하네스를 쓰면 같은 모델의 결과가 좋아지는가"를 사내에서 재는 절차다.
도구의 옵션과 기록 형식은 [evaluation.md](evaluation.md)에 있다. 과제 묶음의 내용은 [eval/bench/README.md](../eval/bench/README.md)에 있다.

## 무엇을 비교하는가

| 변형 | 뜻 |
|---|---|
| `default` | 하네스 없음. 모든 모델이 pi의 기본 동작이다 |
| `current` | 하네스 있음. 지금 설치한 프로필을 쓴다 |

같은 모델, 같은 과제, 같은 반복 횟수로 두 변형을 실행한다. 다른 것은 바꾸지 않는다.

| 수치 | 판정하는 것 |
|---|---|
| 성공률 | `check.sh`의 종료 코드. 사람이나 모델이 채점하지 않는다 |
| 점수 | 숨은 테스트의 통과 케이스 수. 실패한 실행의 차이를 보여준다 |
| 토큰, 턴, 시간 | 같은 결과를 얻는 비용 |
| 블라인드 선택 | 디자인 과제만. 사람이 어느 쪽인지 모르고 고른다 |

판정의 중심은 위의 세 줄이다. 디자인 비교는 보조 자료다.

## 과제 묶음 2개

| 묶음 | 위치 | 만든 방법 |
|---|---|---|
| 벤치 팩 | 이 저장소의 `eval/bench/` | 합성 과제 29개. 난이도 3단계 × 8개와 디자인 5개. 기준 풀이로 검증했다 |
| 사내 커밋 과제 | 사내 폴더 (저장소 밖) | 사내 저장소의 실제 커밋에서 만든다. [아래](#사내-커밋-과제)에 방법이 있다 |

벤치 팩부터 실행한다. 사내 모델이 없어도 미리 검증할 수 있기 때문이다.
사내 커밋 과제는 실제 업무에서의 효과를 확인한다.

**사내 과제와 사내 결과는 이 저장소에 올리지 않는다.** 이 저장소는 공개다.

## 벤치 팩 절차

모든 명령은 이 저장소의 폴더에서 실행한다. `<id>`는 사내 서빙 id다. 결과 폴더는 저장소 밖에 둔다.

### 1. 실행할 수 있는 과제 확인

```bash
node eval/validate.mjs
```

- 모델을 호출하지 않는다. 과제마다 2번 실행한다: 풀이 없이(실패해야 한다), 기준 풀이로(만점이어야 한다).
- `ok`는 이 컴퓨터에서 실행할 수 있는 과제다. `no tool`은 필요한 프로그램이 없는 과제다(Python, Icarus Verilog). `FAIL`은 없어야 한다.
- 마지막 줄 `Runnable tasks (for --tasks): ...`의 목록을 다음 단계의 `--tasks`에 쓴다. 모두 `ok`이면 `"t*"`로 충분하다.

### 2. 기준선을 2번 측정

```bash
OUT=~/bench-results
node eval/run.mjs --model <id> --variant default --tasks-dir eval/bench/tasks --tasks "t*" --out $OUT
node eval/run.mjs --model <id> --variant default --label default-again --tasks-dir eval/bench/tasks --tasks "t*" --out $OUT
node eval/report.mjs $OUT --baseline default
```

같은 변형을 2번 재는 이유는 잡음의 크기를 알기 위해서다. 모델의 응답은 매번 다르다.
`default`와 `default-again`의 차이가 이 측정의 잡음이다. 이보다 작은 차이는 결과가 아니다.
보고서가 `default-again`을 "채택"으로 판정해도 뜻이 없다. 같은 변형이기 때문이다. 수치의 차이만 본다.

### 3. 난이도 확인

기준선의 과제별 성공률을 본다.

| 기준선 결과 | 조치 |
|---|---|
| 한 단계의 모든 과제가 매번 성공 | 그 단계는 성공률 차이를 보여주지 못한다. 토큰과 턴은 비교할 수 있다. 시간이 부족하면 뺀다 |
| 한 단계의 모든 과제가 매번 실패 | 그 단계는 뺀다. 점수(부분 점수)에 차이가 있을 때만 남긴다 |
| 성공과 실패가 섞임 | 이 과제들이 차이를 보여준다. 반복 횟수를 늘릴 가치가 있다 |

참고: Claude Haiku 5.5는 Claude Code에서 29개 과제를 모두 1회에 통과했다([REFERENCE.md](../eval/bench/REFERENCE.md)). 사내 모델도 기준선에서 모두 통과하면 이 묶음은 성공률의 차이를 보여주지 못한다. 그때는 토큰, 턴, 시간을 비교한다.

단계는 과제 id의 앞부분이다: `t1-*`, `t2-*`, `t3-*`. 단계를 빼려면 `--tasks "t2-*,t3-*"`처럼 준다.
과제를 뺄 때는 두 변형에서 같이 뺀다. 과제 묶음이 다르면 보고서가 판정하지 않는다.

### 4. 하네스를 쓰는 변형 측정

```bash
node eval/run.mjs --model <id> --variant current --tasks-dir eval/bench/tasks --tasks "t*" --out $OUT
node eval/report.mjs $OUT --baseline default --format md --out $OUT/report.md
```

### 5. 결과 읽기

- `Success`와 `Score`가 기준선보다 높은가. `Score`는 실패한 실행의 부분 점수도 센다.
- `Tokens`와 `Turns`가 낮은가.
- 차이가 2단계의 잡음보다 큰가.
- `Error runs`가 0인가. 0이 아니면 엔드포인트 문제다. 원인을 고치고 다시 실행한다.

표본의 크기: 과제 24개를 3회씩 실행하면 변형마다 72회다. 성공률이 50% 근처일 때 두 변형의 차이가 약 16%p보다 작으면 우연과 구분하기 어렵다.
차이가 작으면 `--repeat`를 늘려서 다시 잰다. 과제를 늘리는 것이 반복을 늘리는 것보다 낫다.

### 6. 디자인 과제 (보조)

```bash
node eval/run.mjs --model <id> --variant default --tasks-dir eval/bench/tasks --tasks "d-*" --keep-artifacts --out $OUT
node eval/run.mjs --model <id> --variant current --tasks-dir eval/bench/tasks --tasks "d-*" --keep-artifacts --out $OUT
node eval/compare.mjs $OUT --model <id> --a default --b current
```

1. 마지막 명령이 `compare.html`과 `compare-key.json`의 위치를 출력한다.
2. `compare.html`을 브라우저에서 연다. 쌍마다 두 결과가 좌우에 나온다. 어느 쪽이 어느 변형인지는 쌍마다 무작위이고 페이지에 없다.
3. 쌍마다 더 나은 쪽을 고른다. 차이가 없으면 `Same`을 고른다. `Phone width`와 `One below the other`로 화면 폭을 바꿔서 본다.
4. `Save the choices`를 누른다. 브라우저가 `compare-choices.json`을 저장한다.
5. 선택을 센다. **키 파일은 선택을 저장한 다음에 연다.**

```bash
node eval/compare.mjs --score ~/Downloads/compare-choices.json --key $OUT/compare-<id>-default-vs-current/compare-key.json
```

출력은 과제별 선택 수와 부호 검정의 p 값이다. 디자인 과제 5개를 3회씩 실행하면 쌍이 15개다.
한쪽을 고른 쌍이 15개일 때 12개 이상이 같은 쪽이어야 p가 0.05보다 작다. 그보다 적으면 "차이를 확인하지 못했다"가 결과다.

디자인 과제의 `Score`는 요청이 적은 요소(id, 글, 계산한 숫자)가 페이지에 있는지 센 것이다. 보기 좋은지는 세지 않는다.

### 7. 모델마다 반복

`big-latest`, `llm-latest`처럼 프로필이 다른 모델은 따로 잰다. 한 모델의 결과로 다른 모델을 판단하지 않는다.

## 사내 커밋 과제

벤치 팩은 합성 과제다. 실제 업무에서의 효과는 사내 저장소의 실제 변경으로 확인한다.
과제는 사내에서 만든다. 가장 좋은 모델이나 사람이 만들고, 만든 과제는 `eval/validate.mjs`로 검증한다.

### 좋은 커밋의 조건

- 소스와 테스트를 같이 바꾼 커밋이다(버그 수정이나 작은 기능).
- 그 커밋의 테스트가 부모 커밋의 소스에서는 실패하고, 그 커밋의 소스에서는 통과한다.
- 바꾼 소스가 파일 1~3개, 200줄 이하다.
- 테스트가 네트워크, 사내 서비스, 비밀 값 없이 2분 안에 끝난다.

### pi에게 주는 요청

사내 저장소의 폴더에서 pi를 시작하고 아래 글을 준다. `OUT`은 저장소 밖의 새 폴더로, `HARNESS`는 이 저장소의 경로로 바꾼다.

```text
Make evaluation tasks from commits of this repository. Write all results to OUT (a directory outside this repository). Do not change this repository.

Select 10 commits. A commit is suitable when:
- it changes source files and test files together (a bug fix or a small feature),
- it changes 1 to 3 source files and 200 lines or fewer,
- its tests fail with the source files of the parent commit and pass with the source files of the commit (run them to make sure),
- its tests run in less than 2 minutes with no network, no internal service and no secret value.

For each commit, make a task directory OUT/tasks/<id>/ (<id>: a short name with small letters, digits and "-"):
- start/: the files of the parent commit that the tests need to run (the source tree or the necessary part of it). Do not include the tests that the commit added or changed.
- hidden/: the test files of the commit.
- prompt.md: the request, as a person would write it before the work: what is wrong or what is necessary. Use the commit message and the issue. Do not give the solution, the names of the changed functions, or the names of the tests.
- setup.sh: one line: cp -R "$TASK_DIR/start/." .
- check.sh: copy the tests from "$TASK_DIR/hidden" into the work directory and run them. Exit status 0 means success. If the number of passed and failed test cases is known, write "<passed>/<total>" to the file "$SCORE_FILE".
- Also write OUT/solutions/<id>/fix.patch: the source changes of the commit as a patch that "git apply" accepts in the work directory.

Rules for the scripts: bash and the tools of the project only. They run in the work directory. The task directory is "$TASK_DIR". Do not use an absolute path of this computer.

Then run: node HARNESS/eval/validate.mjs --tasks-dir OUT/tasks
Each task must be "ok". Correct a task that is not "ok", or remove it and select another commit.

Last, write OUT/README.md: for each task the commit hash, one line on what the task asks, and why the commit is suitable.
```

### 만든 과제 확인

과제마다 사람이 `prompt.md`를 읽는다.

- 요청이 풀이를 알려주지 않는가.
- 요청만 읽고 숨은 테스트를 통과할 수 있는가. 테스트가 요청에 없는 이름이나 형식을 요구하면 요청에 그 조건을 더한다.
- 사내 정보가 과제 밖으로 나가지 않는가. `OUT`은 사내에 둔다.

그 다음 벤치 팩과 같은 절차로 잰다.

```bash
node eval/validate.mjs --tasks-dir OUT/tasks
node eval/run.mjs --model <id> --variant default --tasks-dir OUT/tasks --out ~/commit-results
node eval/run.mjs --model <id> --variant current --tasks-dir OUT/tasks --out ~/commit-results
node eval/report.mjs ~/commit-results --baseline default
```

### 공정성

- 과제를 만든 모델과 푸는 모델이 같으면 그 모델에 유리할 수 있다. 두 변형에 똑같이 유리하므로 변형 비교에는 영향이 작다. 모델끼리 비교할 때는 영향이 있다.
- 과제는 두 변형을 측정하기 전에 확정한다. 결과를 보고 과제를 바꾸지 않는다. 바꿨으면 두 변형을 다시 잰다.
- 모델이 학습한 커밋일 수 있다. 사내 저장소의 최근 커밋을 쓰면 이 위험이 작다.

## 결과가 뜻하지 않는 것

- 벤치 팩의 과제는 작다. 큰 저장소에서의 긴 작업은 재지 않는다.
- 숨은 테스트는 요청에 적은 동작만 확인한다. 코드의 품질은 재지 않는다.
- 한 번의 측정은 그 날의 엔드포인트 상태를 포함한다. 서빙 설정이 바뀌면 다시 잰다.
