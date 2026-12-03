# egoist

Claude Code 플러그인. 작업을 마무리할 때 반복하는 두 가지를 맡는다.

| 명령 | 하는 일 |
|---|---|
| `/egoist:wrap [all\|commit\|issue\|note\|today]` | 마지막 커밋 이후 작업으로 커밋 메시지 · 이슈 제목과 본문 · 작업 기록 노트 · 오늘 한 일 한 줄을 **같은 사실에서** 한 번에 쓴다 |
| `/egoist:rules [check\|sync\|init\|hook]` | `CLAUDE.md` 에 적은 규칙을 `.claude/rules.json` 검사로 옮기고, 코드가 지키는지 몇 초 만에 검사한다 |

커밋 · 푸시 · 이슈 등록은 하지 않는다. 글과 명령만 만든다.

## 설치

```powershell
claude plugin marketplace add <이 저장소 주소 또는 폴더 경로>
claude plugin install egoist@egoist
```

- GitHub: `claude plugin marketplace add <owner>/egoist`
- 사내 GitLab: `claude plugin marketplace add https://<호스트>/<그룹>/egoist.git` (`https://` 를 꼭 붙인다. 비공개 저장소는 내 git 인증으로 받는다)
- 내 PC 폴더: `claude plugin marketplace add C:\경로\egoist`
- 업데이트: `claude plugin marketplace update egoist` 후 `claude plugin update egoist@egoist`

## wrap 설정

설정 없이도 돈다. 형식을 맞추려면 `templates/wrap.example.md` 를 복사해 고친다.

- `~/.claude/wrap.md`: 개인 설정(언어 · 말투 · 기록 볼트 위치)
- `<저장소>/.claude/wrap.md`: 팀 설정(브랜치 이름 · 이슈 틀 · 커밋 형식). 저장소에 커밋해 팀이 같이 쓴다.

같은 절(`## 커밋` 등)은 저장소 설정이 개인 설정을 덮는다. 커밋 메시지는 `.git/WRAP_COMMIT_MSG` 에 저장하고 `git commit -F` 명령을 보여 준다.

## rules: 규칙 파일

`<저장소>/.claude/rules.json`. 처음에는 `/egoist:rules init` 이 `CLAUDE.md` 를 읽어 만들어 준다. 형식은 `skills/rules/SKILL.md` 의 '규칙 쓰는 법'.

```json
{
  "docs": ["CLAUDE.md"],
  "rules": [
    {
      "id": "no-hook-in-component",
      "title": "부품 파일(.tsx)에 훅을 정의하지 않는다",
      "doc": "부품 파일(`.tsx` 컴포넌트)에는 훅을 정의하지 않는다",
      "files": ["src/**/*.tsx"],
      "forbid": ["^[ \\t]*(?:export[ \\t]+)?const[ \\t]+use[A-Z]\\w*[ \\t]*="]
    },
    { "id": "review-naming", "title": "화면 영역 컴포넌트는 …Section 접미사", "doc": "…Section 접미사를 쓰고" }
  ]
}
```

- 검사가 있는 규칙(`forbid` · `require` · `forbidFile` · `maxLines`)은 검사기가, 검사가 없는 규칙은 Claude 가 확인한다.
- `doc` 은 문서의 근거 문장이다. 문서에서 그 문장이 사라지면 검사기가 경고해서, 문서와 검사가 어긋나는 것을 잡는다.
- 예외 한 줄: 그 줄 끝에 `rules-ignore <id>`, 또는 윗줄에 `rules-ignore-next-line <id>`. 파일 전체: `rules-ignore-file <id>`.

### 공통 규칙 묶음으로 시작하기

새 프로젝트는 `templates/rules.common.json`(React + TypeScript 공통 규칙 32개 = 자동 검사 19 + 사람 확인 13, 스타일 방식 · Vite/Next 상관없음)으로 시작할 수 있다.

1. `templates/rules.common.json` → 저장소의 `.claude/rules.json` 으로 복사
2. `templates/rules.common.md` 내용을 저장소 `CLAUDE.md` 에 붙이기(규칙의 근거 문장이라 붙이지 않으면 근거 경고가 난다)
3. 맞지 않는 규칙은 지우고, 그 프로젝트만의 규칙은 `/egoist:rules sync` 로 더하기

`/egoist:rules init` 이 이 과정을 안내한다. 습관이 다른 저장소(shadcn 식 kebab-case 파일 이름, `export default function`)에서는 `component-file-pascal` · `no-function-declaration` · `export-default-after-const` 가 많이 걸린다. 받아들일지, `level: "warn"` 으로 낮출지, 지울지 정한다.

### 검사기만 따로 쓰기

검사기는 외부 패키지 없는 파일 하나(`skills/rules/scripts/rules-check.mjs`, Node 18 이상)다. 저장소에 복사해 pre-push 나 CI 에 걸 수 있다.

```powershell
node scripts/rules-check.mjs --changed
```

| 옵션 | 뜻 |
|---|---|
| (없음) | 전체 파일 |
| `--changed` | 올리지 않은 커밋 + 작업 중 변경 + 새 파일 |
| `--changed main` | `main` 과 갈라진 뒤 바뀐 파일(upstream 이 없으면 `--changed` 도 origin 기본 브랜치 · main · master 를 기준으로 삼는다) |
| `--rule <id>` | 규칙 하나만 |
| `--list` | 규칙 목록(✓ 자동 · · 사람 확인) |
| `--json` | 기계용 출력 |
| `--config <경로>` | 규칙 파일 위치(기본 `.claude/rules.json`) |

종료 코드: 0 통과(경고만 있어도) · 1 오류 수준 위반 · 2 규칙 파일 문제.

## 개발

```powershell
node --test "tests/*.test.mjs"
claude plugin validate .
```
