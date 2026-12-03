// node --test tests/
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import { checkText, globToRegExp, missingDocs, ruleMatchesPath, runRules, validateConfig } from '../skills/rules/scripts/rules-check.mjs'

const SCRIPT = fileURLToPath(new URL('../skills/rules/scripts/rules-check.mjs', import.meta.url))

describe('globToRegExp', () => {
  const ok = (g, p) => assert.ok(globToRegExp(g).test(p), `${g} 가 ${p} 에 맞아야 함`)
  const no = (g, p) => assert.ok(!globToRegExp(g).test(p), `${g} 가 ${p} 에 맞으면 안 됨`)
  it('** 는 여러 단계, * 는 한 단계', () => {
    ok('src/**/*.tsx', 'src/a/b/C.tsx')
    ok('src/**/*.tsx', 'src/C.tsx')
    no('src/*.tsx', 'src/a/C.tsx')
    ok('src/**', 'src/a/b.ts')
    no('src/**/*.tsx', 'lib/C.tsx')
  })
  it('빗금 없는 패턴은 파일 이름에만', () => {
    ok('*.css', 'src/a/b.module.css')
    no('*.css', 'src/a/b.ts')
  })
  it('{a,b} 와 ? 와 점 이스케이프', () => {
    ok('src/**/*.{ts,tsx}', 'src/x.ts')
    ok('src/**/*.{ts,tsx}', 'src/x.tsx')
    no('src/**/*.{ts,tsx}', 'src/x.js')
    ok('a?.ts', 'ab.ts')
    no('a.ts', 'abts')
  })
  it('중괄호 안 ? 도 한 글자, 앞 빗금 · 끝 빗금', () => {
    no('{a?,b}.ts', '.ts')
    ok('{a?,b}.ts', 'ax.ts')
    ok('/src/**', 'src/a.ts')
    ok('src/pages/', 'src/pages/a/b.tsx')
  })
})

describe('ruleMatchesPath', () => {
  it('files 와 exclude', () => {
    const rule = { files: ['src/**/*.tsx'], exclude: ['**/Parts.tsx'] }
    assert.equal(ruleMatchesPath(rule, 'src/a/X.tsx'), true)
    assert.equal(ruleMatchesPath(rule, 'src/a/Parts.tsx'), false)
    assert.equal(ruleMatchesPath(rule, 'src\\a\\X.tsx'), true)
  })
})

describe('checkText', () => {
  const hook = { id: 'no-hook', title: 't', files: ['**/*.tsx'], forbid: '^\\s*(?:export\\s+)?const\\s+use[A-Z]\\w*\\s*=' }
  it('위반 줄 번호를 센다', () => {
    const text = 'import x\n\nconst useFoo = () => 1\nexport const useBar = () => 2\nconst Box = () => null\n'
    assert.deepEqual(
      checkText(hook, text).map((v) => v.line),
      [3, 4],
    )
  })
  it('같은 줄 · 윗줄 무시 주석과 파일 무시', () => {
    const text = 'const useA = 1 // rules-ignore no-hook\n// rules-ignore-next-line no-hook\nconst useB = 2\nconst useC = 3\n'
    assert.deepEqual(
      checkText(hook, text).map((v) => v.line),
      [4],
    )
    assert.deepEqual(checkText(hook, '// rules-ignore-file no-hook\nconst useA = 1\n'), [])
    assert.equal(checkText(hook, '// rules-ignore-file other\nconst useA = 1\n').length, 1)
  })
  it('코드 줄 끝의 무시 주석은 다음 줄까지 번지지 않는다', () => {
    assert.deepEqual(
      checkText(hook, 'const useA = 1 // rules-ignore no-hook\nconst useB = 2\n').map((v) => v.line),
      [2],
    )
    assert.deepEqual(checkText(hook, '// rules-ignore no-hook\nconst useB = 2\n'), [])
  })
  it('파일 무시는 id 가 정확히 같을 때만, 한 줄 안에서만', () => {
    const r = (id) => ({ ...hook, id })
    assert.equal(checkText(r('hook'), '// rules-ignore-file no-hook\nconst useA = 1\n').length, 1)
    assert.equal(checkText(r('no-hook'), '// rules-ignore-file no-hook-x\nconst useA = 1\n').length, 1)
    assert.equal(checkText(r('c'), '// rules-ignore-file a.b, c\nconst useA = 1\n').length, 0)
    assert.equal(checkText(r('a.b'), '// rules-ignore-file aXb\nconst useA = 1\n').length, 1)
    const fetchRule = { id: 'fetch', title: 't', files: ['*'], forbid: 'fetch\\(' }
    assert.equal(checkText(fetchRule, '// rules-ignore-file other\nfetch(x)\n').length, 1)
  })
  it('빈 문자열에 맞는 패턴이 파일 끝 너머 줄을 알리지 않는다', () => {
    const rule = { id: 'r', title: 't', files: ['*'], forbid: '^(?!x)' }
    assert.deepEqual(
      checkText(rule, 'a\nx\nb\n').map((v) => v.line),
      [1, 3],
    )
  })
  it('여러 줄 패턴도 시작 줄로 알린다', () => {
    const rule = { id: 'r', title: 't', files: ['*'], forbid: 'foo\\nbar' }
    assert.deepEqual(
      checkText(rule, 'a\nfoo\nbar\n').map((v) => v.line),
      [2],
    )
  })
  it('flags 로 대소문자 무시', () => {
    const rule = { id: 'r', title: 't', files: ['*'], forbid: '#fff\\b', flags: 'i' }
    assert.equal(checkText(rule, 'color: #FFF;').length, 1)
  })
  it('require 는 없을 때만 위반', () => {
    const rule = { id: 'r', title: 't', files: ['*'], require: ['^// 역할'] }
    assert.equal(checkText(rule, '// 역할: x\n').length, 0)
    assert.equal(checkText(rule, 'x\n').length, 1)
  })
  it('maxLines 는 마지막 빈 줄을 세지 않는다', () => {
    const rule = { id: 'r', title: 't', files: ['*'], maxLines: 2 }
    assert.equal(checkText(rule, 'a\nb\n').length, 0)
    assert.equal(checkText(rule, 'a\nb\nc\n').length, 1)
  })
})

describe('runRules', () => {
  it('forbidFile · manual · 파일 걸러내기', () => {
    const rules = [
      { id: 'no-pages', title: 't', files: ['src/pages/**'], forbidFile: true },
      { id: 'note', title: '사람 확인' },
      { id: 'css', title: 't', files: ['**/*.css'], forbid: '1280px' },
    ]
    const files = ['src/pages/a.tsx', 'src/a.css', 'src/b.ts']
    const texts = { 'src/a.css': 'width: 1280px;', 'src/b.ts': '1280px' }
    const res = runRules(rules, files, (f) => texts[f] ?? '')
    assert.deepEqual(
      res.map((r) => [r.rule.id, r.kind, r.violations.length]),
      [
        ['no-pages', 'forbidFile', 1],
        ['note', 'manual', 0],
        ['css', 'forbid', 1],
      ],
    )
  })
})

describe('missingDocs', () => {
  it('공백 · 백틱 차이는 무시하고 문장이 사라지면 알린다', () => {
    const docs = '- `\'use client\'` ·  `\'use server\'` 지시어를\n쓰지 않는다'
    const rules = [
      { id: 'a', doc: "'use client' · 'use server' 지시어를 쓰지 않는다" },
      { id: 'b', doc: '없어진 문장' },
      { id: 'c' },
    ]
    assert.deepEqual(missingDocs(rules, docs), ['b'])
  })
})

describe('validateConfig', () => {
  it('잘못된 규칙을 모두 알린다', () => {
    const errs = validateConfig({
      rules: [
        { id: 'a', title: 't', files: ['*'], forbid: '(' },
        { id: 'a', title: 't' },
        { id: 'b c', title: 't' },
        { id: 'd', title: 't', forbid: 'x' },
        { id: 'e', title: 't', files: ['*'], forbid: 'x', maxLines: 3 },
        { id: 'f', title: 't', level: 'fatal' },
      ],
    })
    assert.equal(errs.length, 6)
  })
  it('값의 형식(glob 문자열 · ! 금지 · maxLines 정수)', () => {
    const errs = validateConfig({
      rules: [
        { id: 'a', title: 't', files: [3], forbid: 'x' },
        { id: 'b', title: 't', files: ['!src/**'], forbid: 'x' },
        { id: 'c', title: 't', files: ['*'], maxLines: 1.5 },
        { id: 'd', title: 't', doc: 5 },
      ],
    })
    assert.equal(errs.length, 4)
  })
  it('정상 규칙은 통과', () => {
    assert.deepEqual(validateConfig({ rules: [{ id: 'a', title: 't', files: ['*'], forbid: 'x' }] }), [])
  })
})

describe('명령줄', () => {
  const run = (cwd, args = [], script = SCRIPT) => {
    try {
      return { code: 0, out: execFileSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }
    } catch (e) {
      return { code: e.status, out: String(e.stdout) + String(e.stderr) }
    }
  }
  const dirs = []
  after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })))
  const sh = (dir, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, stdio: 'ignore' })
  const repo = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-check-'))
    dirs.push(dir)
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir })
    fs.mkdirSync(path.join(dir, '.claude'))
    fs.mkdirSync(path.join(dir, 'src'))
    fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '부품 파일에는 훅을 정의하지 않는다.\n')
    return dir
  }

  it('위반이 있으면 1, 고치면 0, --changed 는 바뀐 파일만', () => {
    const dir = repo()
    const rule = { id: 'no-hook', title: '부품 파일에 훅 금지', doc: '부품 파일에는 훅을 정의하지 않는다', files: ['src/**/*.tsx'], forbid: 'const use[A-Z]' }
    fs.writeFileSync(path.join(dir, '.claude/rules.json'), JSON.stringify({ docs: ['CLAUDE.md'], rules: [rule, { id: 'm', title: '사람 확인' }] }))
    fs.writeFileSync(path.join(dir, 'src/A.tsx'), 'const useX = 1\n')
    let r = run(dir)
    assert.equal(r.code, 1)
    assert.match(r.out, /src\/A\.tsx:1/)
    assert.match(r.out, /자동 검사 1 \+ 사람 확인 1/)

    execFileSync('git', ['add', '-A'], { cwd: dir })
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'x'], { cwd: dir })
    r = run(dir, ['--changed'])
    assert.equal(r.code, 0, r.out)
    assert.match(r.out, /바뀐 파일 0개/)

    fs.writeFileSync(path.join(dir, 'src/A.tsx'), 'const X = 1\n')
    r = run(dir)
    assert.equal(r.code, 0, r.out)
  })

  it('근거 문장이 사라지면 경고만 하고 0', () => {
    const dir = repo()
    fs.writeFileSync(path.join(dir, '.claude/rules.json'), JSON.stringify({ rules: [{ id: 'gone', title: 't', doc: '지워진 문장' }] }))
    const r = run(dir)
    assert.equal(r.code, 0)
    assert.match(r.out, /근거 문장을 찾지 못한 규칙 1개.*gone/)
  })

  const hookRule = { id: 'no-hook', title: 't', files: ['src/**'], forbid: 'const use[A-Z]' }
  const writeRules = (dir, rules) => fs.writeFileSync(path.join(dir, '.claude/rules.json'), JSON.stringify({ docs: [], rules }))

  it('한글 · 띄어쓰기 파일 이름도 검사한다(전체 · --changed)', () => {
    const dir = repo()
    writeRules(dir, [hookRule])
    fs.writeFileSync(path.join(dir, 'src/한글 이름.ts'), 'const useX = 1\n')
    assert.match(run(dir).out, /src\/한글 이름\.ts:1/)
    assert.match(run(dir, ['--changed']).out, /src\/한글 이름\.ts:1/)
  })

  it('작업 폴더에서 지운 파일은 검사하지 않는다', () => {
    const dir = repo()
    writeRules(dir, [{ id: 'no-pages', title: 't', files: ['src/pages/**'], forbidFile: true }])
    fs.mkdirSync(path.join(dir, 'src/pages'))
    fs.writeFileSync(path.join(dir, 'src/pages/old.tsx'), 'x\n')
    sh(dir, 'add', '-A')
    sh(dir, 'commit', '-qm', 'x')
    assert.equal(run(dir).code, 1)
    fs.rmSync(path.join(dir, 'src/pages/old.tsx'))
    assert.equal(run(dir).code, 0)
  })

  it('upstream 이 없으면 main 과 갈라진 뒤 커밋까지 본다, 없는 기준은 2', () => {
    const dir = repo()
    writeRules(dir, [hookRule])
    sh(dir, 'add', '-A')
    sh(dir, 'commit', '-qm', 'base')
    sh(dir, 'switch', '-qc', 'feature')
    fs.writeFileSync(path.join(dir, 'src/B.ts'), 'const useB = 1\n')
    sh(dir, 'add', '-A')
    sh(dir, 'commit', '-qm', 'feature')
    const r = run(dir, ['--changed'])
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, /src\/B\.ts:1/)
    assert.equal(run(dir, ['--changed', 'main']).code, 1)
    const bad = run(dir, ['--changed=nope'])
    assert.equal(bad.code, 2)
    assert.match(bad.out, /기준을 찾을 수 없습니다/)
  })

  it('모르는 인자 · 값 없는 --rule 은 2', () => {
    const dir = repo()
    writeRules(dir, [hookRule])
    assert.equal(run(dir, ['--chaged']).code, 2)
    assert.equal(run(dir, ['--rule']).code, 2)
  })

  it('링크로 실행해도 검사한다', () => {
    const dir = repo()
    writeRules(dir, [hookRule])
    fs.writeFileSync(path.join(dir, 'src/A.ts'), 'const useA = 1\n')
    const linkDir = path.join(dir, 'linked')
    fs.symlinkSync(path.dirname(SCRIPT), linkDir, 'junction')
    const r = run(dir, [], path.join(linkDir, 'rules-check.mjs'))
    assert.equal(r.code, 1, r.out)
  })

  it('규칙 파일 문제는 2', () => {
    const dir = repo()
    assert.equal(run(dir).code, 2)
    fs.writeFileSync(path.join(dir, '.claude/rules.json'), '{"rules":[{"id":"x"}]}')
    const r = run(dir)
    assert.equal(r.code, 2)
    assert.match(r.out, /title/)
  })
})
