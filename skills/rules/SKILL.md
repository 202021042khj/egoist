---
name: rules
description: 프로젝트 규칙 파일(.claude/rules.json)로 코드가 CLAUDE.md 규칙을 지키는지 자동 검사하고, CLAUDE.md 에 새로 적힌 규칙을 검사로 옮긴다. 사용자가 규칙 · 컨벤션 위반 검사, 구조 점검을 부탁하거나, 저장소에 .claude/rules.json 이 있는데 여러 파일을 고친 작업을 마칠 때 쓴다.
argument-hint: "[check|sync|init|hook] [--changed]"
---

# rules: CLAUDE.md 규칙을 자동 검사로

검사기는 `${CLAUDE_SKILL_DIR}/scripts/rules-check.mjs` 하나다(Node 18 이상, 외부 패키지 없음). 규칙 파일은 저장소의 `.claude/rules.json`.

인자 `$ARGUMENTS` 의 첫 낱말: `check`(기본) · `sync` · `init` · `hook`.

## check: 검사하기

1. 저장소 최상위에서 실행한다:
   `node "${CLAUDE_SKILL_DIR}/scripts/rules-check.mjs" --changed` (작업 중 변경이 있거나 사용자가 바뀐 곳만 원할 때)
   `node "${CLAUDE_SKILL_DIR}/scripts/rules-check.mjs"` (전체 점검을 부탁받았을 때)
   규칙 하나만: `--rule <id>`. 기준을 정해 바뀐 곳만: `--changed main`. 종료 코드 0 통과 · 1 위반 · 2 규칙 파일 · 실행 문제.
   `--changed` 는 upstream, 없으면 origin 기본 브랜치 · main · master 와 갈라진 뒤 커밋 + 작업 중 변경 + 새 파일을 본다. 기준을 못 찾으면 2 로 멈춘다(조용히 좁혀 보지 않는다).
2. 결과를 짧게 알린다: "자동 검사 N개 중 M개 통과", 위반은 규칙별로 `파일:줄`. 근거 문장을 찾지 못한 규칙이 있으면 `sync` 를 권한다.
3. **사람 확인 규칙**(검사가 없는 규칙, `--list` 에서 `·` 표시)은 검사기가 보지 못한다. 이 부분이 판단이 들어가는 유일한 곳이다.
   - `--changed` 검사였으면: 바뀐 파일에 해당하는 사람 확인 규칙만 그 파일을 읽어 확인한다.
   - 전체 점검이었으면: 규칙마다 `files` 에 맞는 파일 몇 개를 골라 본다. 저장소 전체를 다 읽어야 할 만큼 크면 범위를 사용자에게 묻는다.
4. 고치는 것은 사용자가 시킬 때만. 위반이 검사 규칙의 잘못(오탐)이면 코드를 고치지 말고 규칙의 정규식 · `exclude` 를 고치자고 말한다.

## sync: 문서에 새로 적힌 규칙을 검사로 옮기기

1. 규칙 파일의 `docs`(기본 `CLAUDE.md`) 문서들을 읽는다. 문서가 다른 CLAUDE.md 를 가리키면(예: 하위 폴더 규칙) 그것도 `docs` 에 넣자고 제안한다.
2. 문서에서 "~한다 / ~하지 않는다 / ~만 쓴다 / ~에 둔다" 처럼 코드가 지켜야 하는 규칙 문장을 뽑는다. 설명 · 배경 · 이력은 규칙이 아니다.
3. 각 문장을 규칙 파일과 맞춘다:
   - 이미 있는 규칙: 그대로.
   - 근거 문장이 사라진 규칙(검사기가 경고): 문서가 바뀐 것인지, 규칙을 지울 것인지 판단해 고친다.
   - 새 규칙: 아래 '규칙 쓰는 법'으로 항목을 더한다. 정규식으로 확실히 잡히면 검사를, 판단이 필요하면 검사 없이(사람 확인) 넣는다. **억지 정규식보다 사람 확인이 낫다.**
4. 새 검사는 반드시 `--rule <id>` 로 돌려 본다. 위반이 나오면 하나씩 열어 진짜 위반인지 본다. 오탐이면 정규식 · `exclude` · 줄 무시 주석으로 고친다. 오탐이 남은 규칙은 넣지 않는다.
5. 끝에 바뀐 규칙 목록(더함 · 고침 · 지움)과 `--list` 요약을 보여 준다.

## init: 규칙 파일이 없을 때

1. 공통 묶음부터 제안한다: 플러그인의 `${CLAUDE_SKILL_DIR}/../../templates/rules.common.json`(React + TypeScript 공통 규칙)과 짝 문서 `rules.common.md`. 사용자가 받으면 json 을 `.claude/rules.json` 으로 복사하고, md 내용을 `CLAUDE.md` 에 붙인다(규칙의 근거 문장이 그 글이라 붙이지 않으면 근거 경고가 난다). 맞지 않는 규칙은 지운다.
2. 그다음 `sync` 와 같은 절차로 그 저장소 `CLAUDE.md` 만의 규칙을 더한다. 처음에는 확실한 검사 10~30개로 시작하고, 나머지는 사람 확인 규칙으로 둔다.

## hook: pre-push 에 걸기 (사용자가 요청할 때만)

검사기는 파일 하나라 저장소에 복사해 쓸 수 있다: `scripts/rules-check.mjs` 로 복사하고, 저장소의 pre-push(또는 `npm run check`)에 `node scripts/rules-check.mjs --changed` 를 더한다. 저장소에 이미 훅 방식(`.githooks` · husky 등)이 있으면 그 방식을 따른다. 팀 저장소를 바꾸는 일이므로 무엇을 바꾸는지 먼저 말한다.

## 규칙 쓰는 법 (.claude/rules.json)

```json
{
  "docs": ["CLAUDE.md"],
  "rules": [
    {
      "id": "no-hook-in-component",
      "title": "부품 파일(.tsx)에 훅을 정의하지 않는다",
      "doc": "부품 파일(`.tsx` 컴포넌트)에는 훅을 정의하지 않는다",
      "level": "error",
      "files": ["src/**/*.tsx"],
      "exclude": ["src/**/use*.tsx"],
      "forbid": "^[ \\t]*(?:export[ \\t]+)?const[ \\t]+use[A-Z]\\w*[ \\t]*=",
      "message": "훅은 같은 폴더의 use*.ts 로 뺀다"
    }
  ]
}
```

- `id`: 영문 · 숫자 · `-` · `_` · `.`. 위반 알림과 무시 주석에 쓴다.
- `title`: 사람이 읽는 규칙 한 줄. `message`: 고치는 방법 한 줄(선택).
- `doc`: 문서에서 **그대로 옮긴** 근거 문장 일부(공백 · 백틱 · `*` 차이는 무시). 문서에서 이 문장이 사라지면 검사기가 경고해서, 문서와 검사가 어긋나는 것을 잡는다. 짧고 잘 안 바뀌는 부분을 고른다.
- `level`: `error`(기본, 종료 코드 1) · `warn`(알리기만).
- `files` · `exclude`: glob. `**` 여러 단계, `*` 한 단계, `{a,b}`, 빗금 없는 패턴은 파일 이름에만 맞춘다.
- 검사 종류(하나만, 없으면 사람 확인 규칙):
  - `forbid`: 정규식(또는 목록). 맞는 곳이 위반. 파일 전체에 `gm` 으로 돌리므로 줄 시작은 `^`. 줄을 넘지 않게 공백은 `\s` 대신 `[ \t]` 를 쓴다.
  - `require`: 정규식(또는 목록). 파일에 없으면 위반.
  - `forbidFile: true`: `files` 에 맞는 파일이 있기만 해도 위반(예: `src/pages/**`).
  - `maxLines`: 줄 수 상한.
  - `flags`: 정규식 추가 플래그(`i`, `s`, `u`).
- 예외 한 곳: 그 줄 끝에 `rules-ignore <id>` 주석, 또는 바로 윗줄에 `rules-ignore-next-line <id>`(주석만 있는 윗줄이면 `rules-ignore <id>` 도 된다). 파일 전체: 어느 줄이든 `rules-ignore-file <id>`. id 는 쉼표로 여러 개, 이유를 같은 주석에 적게 한다.
- glob 에 `!` · `[ ]` 는 쓰지 않는다(빼는 것은 `exclude`). `/src/**` 처럼 앞 빗금, `src/pages/` 처럼 끝 빗금(그 폴더 전체)은 된다.
- 정규식으로 못 하는 규칙(파일 자신의 위치에 따라 import 가능 범위가 달라지는 경계 규칙 등)은 ESLint 같은 전용 도구가 이미 하고 있으면 사람 확인 규칙으로 두고 `title` 에 "ESLint 가 검사" 라고 적는다.
