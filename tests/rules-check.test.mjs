// node --test tests/rules-check.test.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import { applyBaseline, checkText, givenFiles, globToRegExp, makeBaseline, missingDocs, ruleMatchesPath, runRules, validateConfig } from '../skills/regulate/scripts/rules-check.mjs'

const SCRIPT = fileURLToPath(new URL('../skills/regulate/scripts/rules-check.mjs', import.meta.url))

describe('globToRegExp', () => {
  const ok = (g, p) => assert.ok(globToRegExp(g).test(p), `${g} should match ${p}`)
  const no = (g, p) => assert.ok(!globToRegExp(g).test(p), `${g} should not match ${p}`)
  it('** spans folders, * stays in one', () => {
    ok('src/**/*.tsx', 'src/a/b/C.tsx')
    ok('src/**/*.tsx', 'src/C.tsx')
    no('src/*.tsx', 'src/a/C.tsx')
    ok('src/**', 'src/a/b.ts')
    no('src/**/*.tsx', 'lib/C.tsx')
  })
  it('a pattern without a slash matches the file name only', () => {
    ok('*.css', 'src/a/b.module.css')
    no('*.css', 'src/a/b.ts')
  })
  it('{a,b}, ? and escaped dots', () => {
    ok('src/**/*.{ts,tsx}', 'src/x.ts')
    ok('src/**/*.{ts,tsx}', 'src/x.tsx')
    no('src/**/*.{ts,tsx}', 'src/x.js')
    ok('a?.ts', 'ab.ts')
    no('a.ts', 'abts')
  })
  it('? inside braces is one character; leading and trailing slashes', () => {
    no('{a?,b}.ts', '.ts')
    ok('{a?,b}.ts', 'ax.ts')
    ok('/src/**', 'src/a.ts')
    ok('src/pages/', 'src/pages/a/b.tsx')
  })
})

describe('ruleMatchesPath', () => {
  it('files and exclude', () => {
    const rule = { files: ['src/**/*.tsx'], exclude: ['**/Parts.tsx'] }
    assert.equal(ruleMatchesPath(rule, 'src/a/X.tsx'), true)
    assert.equal(ruleMatchesPath(rule, 'src/a/Parts.tsx'), false)
    assert.equal(ruleMatchesPath(rule, 'src\\a\\X.tsx'), true)
  })
})

describe('checkText', () => {
  const hook = { id: 'no-hook', title: 't', files: ['**/*.tsx'], forbid: '^\\s*(?:export\\s+)?const\\s+use[A-Z]\\w*\\s*=' }
  it('counts violation line numbers', () => {
    const text = 'import x\n\nconst useFoo = () => 1\nexport const useBar = () => 2\nconst Box = () => null\n'
    assert.deepEqual(
      checkText(hook, text).map((v) => v.line),
      [3, 4],
    )
  })
  it('same-line and previous-line ignore comments, and file ignore', () => {
    const text = 'const useA = 1 // rules-ignore no-hook\n// rules-ignore-next-line no-hook\nconst useB = 2\nconst useC = 3\n'
    assert.deepEqual(
      checkText(hook, text).map((v) => v.line),
      [4],
    )
    assert.deepEqual(checkText(hook, '// rules-ignore-file no-hook\nconst useA = 1\n'), [])
    assert.equal(checkText(hook, '// rules-ignore-file other\nconst useA = 1\n').length, 1)
  })
  it('an ignore comment at the end of a code line does not leak to the next line', () => {
    assert.deepEqual(
      checkText(hook, 'const useA = 1 // rules-ignore no-hook\nconst useB = 2\n').map((v) => v.line),
      [2],
    )
    assert.deepEqual(checkText(hook, '// rules-ignore no-hook\nconst useB = 2\n'), [])
  })
  it('file ignore needs the exact id on a single line', () => {
    const r = (id) => ({ ...hook, id })
    assert.equal(checkText(r('hook'), '// rules-ignore-file no-hook\nconst useA = 1\n').length, 1)
    assert.equal(checkText(r('no-hook'), '// rules-ignore-file no-hook-x\nconst useA = 1\n').length, 1)
    assert.equal(checkText(r('c'), '// rules-ignore-file a.b, c\nconst useA = 1\n').length, 0)
    assert.equal(checkText(r('a.b'), '// rules-ignore-file aXb\nconst useA = 1\n').length, 1)
    const fetchRule = { id: 'fetch', title: 't', files: ['*'], forbid: 'fetch\\(' }
    assert.equal(checkText(fetchRule, '// rules-ignore-file other\nfetch(x)\n').length, 1)
  })
  it('a pattern matching the empty string does not report a line past the end of file', () => {
    const rule = { id: 'r', title: 't', files: ['*'], forbid: '^(?!x)' }
    assert.deepEqual(
      checkText(rule, 'a\nx\nb\n').map((v) => v.line),
      [1, 3],
    )
  })
  it('multi-line patterns report their starting line', () => {
    const rule = { id: 'r', title: 't', files: ['*'], forbid: 'foo\\nbar' }
    assert.deepEqual(
      checkText(rule, 'a\nfoo\nbar\n').map((v) => v.line),
      [2],
    )
  })
  it('flags enable case-insensitive matching', () => {
    const rule = { id: 'r', title: 't', files: ['*'], forbid: '#fff\\b', flags: 'i' }
    assert.equal(checkText(rule, 'color: #FFF;').length, 1)
  })
  it('require fails only when missing', () => {
    const rule = { id: 'r', title: 't', files: ['*'], require: ['^// role'] }
    assert.equal(checkText(rule, '// role: x\n').length, 0)
    assert.equal(checkText(rule, 'x\n').length, 1)
  })
  it('maxLines does not count the trailing empty line', () => {
    const rule = { id: 'r', title: 't', files: ['*'], maxLines: 2 }
    assert.equal(checkText(rule, 'a\nb\n').length, 0)
    assert.equal(checkText(rule, 'a\nb\nc\n').length, 1)
  })
})

describe('runRules', () => {
  it('forbidFile, manual rules and file filtering', () => {
    const rules = [
      { id: 'no-pages', title: 't', files: ['src/pages/**'], forbidFile: true },
      { id: 'note', title: 'manual' },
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

describe('baseline', () => {
  const rules = [
    { id: 'hook', title: 't', files: ['**/*.tsx'], forbid: 'const use[A-Z]\\w*' },
    { id: 'long', title: 't', files: ['**/*.tsx'], maxLines: 1 },
  ]
  const run = (texts) => runRules(rules, Object.keys(texts), (f) => texts[f])

  it('hides recorded violations even after their lines move, and reports only new ones', () => {
    const base = makeBaseline(run({ 'a.tsx': 'const useA = 1\nconst useA = 1\n' }))
    assert.deepEqual(base.violations.hook, { 'a.tsx': ['const useA = 1', 'const useA = 1'] })
    assert.deepEqual(base.violations.long, { 'a.tsx': [''] })

    // Same two lines pushed down, one new hook, file grew longer: only the new hook is reported
    const now = applyBaseline(run({ 'a.tsx': 'x\nconst useA = 1\nconst useA = 1\nconst useB = 1\n' }), base)
    assert.deepEqual(
      now.results.flatMap((r) => r.violations.map((v) => `${r.rule.id}:${v.line}`)),
      ['hook:4'],
    )
    assert.equal(now.hidden, 3)
    assert.equal(now.fixed, 0)
  })

  it('a third copy of a recorded line is new; fixed counts entries no longer found', () => {
    const base = makeBaseline(run({ 'a.tsx': 'const useA = 1\n', 'b.tsx': 'const useB = 1\n' }))
    const now = applyBaseline(run({ 'a.tsx': 'const useA = 1\nconst useA = 1\n', 'b.tsx': '' }), base)
    assert.equal(now.results[0].violations.length, 1)
    assert.equal(now.hidden, 1)
    assert.equal(now.fixed, 1)
  })
})

describe('givenFiles', () => {
  it('keeps existing files under the root, once each, with forward slashes', () => {
    const root = path.dirname(fileURLToPath(import.meta.url))
    const me = path.basename(fileURLToPath(import.meta.url))
    assert.deepEqual(givenFiles(root, [me, path.join(root, me), 'nope.ts', '../x.ts', '.']), [me])
  })
})

describe('missingDocs', () => {
  it('ignores whitespace and backtick differences, reports a vanished sentence', () => {
    const docs = '- Do not use the `\'use client\'` or  `\'use server\'`\ndirectives'
    const rules = [
      { id: 'a', doc: "Do not use the 'use client' or 'use server' directives" },
      { id: 'b', doc: 'a sentence that is gone' },
      { id: 'c' },
    ]
    assert.deepEqual(missingDocs(rules, docs), ['b'])
  })
})

describe('validateConfig', () => {
  it('reports every invalid rule', () => {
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
  it('value formats (glob strings, no !, integer maxLines)', () => {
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
  it('a valid rule passes', () => {
    assert.deepEqual(validateConfig({ rules: [{ id: 'a', title: 't', files: ['*'], forbid: 'x' }] }), [])
  })
})

describe('CLI', () => {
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
    fs.writeFileSync(path.join(dir, 'CLAUDE.md'), 'Do not define hooks in component files.\n')
    return dir
  }

  it('1 with violations, 0 once fixed, --changed checks changed files only', () => {
    const dir = repo()
    const rule = { id: 'no-hook', title: 'no hooks in component files', doc: 'Do not define hooks in component files', files: ['src/**/*.tsx'], forbid: 'const use[A-Z]' }
    fs.writeFileSync(path.join(dir, '.claude/rules.json'), JSON.stringify({ docs: ['CLAUDE.md'], rules: [rule, { id: 'm', title: 'manual' }] }))
    fs.writeFileSync(path.join(dir, 'src/A.tsx'), 'const useX = 1\n')
    let r = run(dir)
    assert.equal(r.code, 1)
    assert.match(r.out, /src\/A\.tsx:1/)
    assert.match(r.out, /1 automated \+ 1 manual/)

    execFileSync('git', ['add', '-A'], { cwd: dir })
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'x'], { cwd: dir })
    r = run(dir, ['--changed'])
    assert.equal(r.code, 0, r.out)
    assert.match(r.out, /changed since main: 0 files/)

    fs.writeFileSync(path.join(dir, 'src/A.tsx'), 'const X = 1\n')
    r = run(dir)
    assert.equal(r.code, 0, r.out)
  })

  it('a vanished doc sentence only warns and exits 0', () => {
    const dir = repo()
    fs.writeFileSync(path.join(dir, '.claude/rules.json'), JSON.stringify({ rules: [{ id: 'gone', title: 't', doc: 'a deleted sentence' }] }))
    const r = run(dir)
    assert.equal(r.code, 0)
    assert.match(r.out, /1 rules whose doc sentence.*gone/)
  })

  const hookRule = { id: 'no-hook', title: 't', files: ['src/**'], forbid: 'const use[A-Z]' }
  const writeRules = (dir, rules) => fs.writeFileSync(path.join(dir, '.claude/rules.json'), JSON.stringify({ docs: [], rules }))

  it('checks non-ASCII file names with spaces (full and --changed)', () => {
    const dir = repo()
    writeRules(dir, [hookRule])
    // Korean on purpose: git quotes non-ASCII names unless core.quotepath=off
    fs.writeFileSync(path.join(dir, 'src/한글 이름.ts'), 'const useX = 1\n')
    assert.match(run(dir).out, /src\/한글 이름\.ts:1/)
    assert.match(run(dir, ['--changed']).out, /src\/한글 이름\.ts:1/)
  })

  it('skips files deleted from the working tree', () => {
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

  it('--files checks only the files named; missing and outside paths drop out', () => {
    const dir = repo()
    writeRules(dir, [hookRule])
    fs.writeFileSync(path.join(dir, 'src/A.ts'), 'const useA = 1\n')
    fs.writeFileSync(path.join(dir, 'src/B.ts'), 'const useB = 1\n')
    const r = run(dir, ['--files', 'src/B.ts', path.join(dir, 'src', 'B.ts'), 'src/gone.ts', '../elsewhere.ts', '--json'])
    assert.equal(r.code, 1, r.out)
    const out = JSON.parse(r.out)
    assert.equal(out.summary.scope, 'given files')
    assert.equal(out.summary.files, 1)
    assert.deepEqual(out.failures[0].violations.map((v) => v.file), ['src/B.ts'])
    assert.equal(run(dir, ['--files', 'src/gone.ts']).code, 0)
    assert.equal(run(dir, ['--files']).code, 2)
    assert.equal(run(dir, ['--files', 'src/A.ts', '--changed']).code, 2)
  })

  it('without upstream, includes commits since branching from main; an unknown base exits 2', () => {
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
    assert.match(bad.out, /base not found/)
  })

  it('unknown arguments and --rule without a value exit 2', () => {
    const dir = repo()
    writeRules(dir, [hookRule])
    assert.equal(run(dir, ['--chaged']).code, 2)
    assert.equal(run(dir, ['--rule']).code, 2)
  })

  it('runs when invoked through a link', () => {
    const dir = repo()
    writeRules(dir, [hookRule])
    fs.writeFileSync(path.join(dir, 'src/A.ts'), 'const useA = 1\n')
    const linkDir = path.join(dir, 'linked')
    fs.symlinkSync(path.dirname(SCRIPT), linkDir, 'junction')
    const r = run(dir, [], path.join(linkDir, 'rules-check.mjs'))
    assert.equal(r.code, 1, r.out)
  })

  it('reads a rules file and source file with a BOM and still matches ^ on the first line', () => {
    const dir = repo()
    const BOM = String.fromCharCode(0xfeff)
    fs.writeFileSync(path.join(dir, '.claude/rules.json'), BOM + JSON.stringify({ rules: [hookRule] }))
    fs.writeFileSync(path.join(dir, 'src/A.ts'), BOM + 'const useA = 1\n')
    const r = run(dir)
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, /src\/A\.ts:1/)
  })

  it('reports files skipped for being over 2MB', () => {
    const dir = repo()
    writeRules(dir, [hookRule])
    fs.writeFileSync(path.join(dir, 'src/Big.ts'), 'const useA = 1\n' + 'x'.repeat(2 * 1024 * 1024))
    const r = run(dir)
    assert.equal(r.code, 0, r.out)
    assert.match(r.out, /Skipped 1 files over 2MB: src\/Big\.ts/)
  })

  it('a linked folder does not list the same file twice; reports the automated target count', () => {
    const dir = repo()
    writeRules(dir, [hookRule])
    fs.mkdirSync(path.join(dir, 'src/real'))
    fs.writeFileSync(path.join(dir, 'src/real/A.ts'), 'const useA = 1\n')
    fs.writeFileSync(path.join(dir, 'README.txt'), 'x\n')
    fs.symlinkSync(path.join(dir, 'src/real'), path.join(dir, 'src/link'), 'junction')
    const r = run(dir)
    assert.equal(r.code, 1, r.out)
    assert.equal(r.out.match(/A\.ts:1/g).length, 1, r.out)
    assert.match(r.out, /1 covered by automated rules/)
  })

  it('--baseline records today, later runs report only new violations', () => {
    const dir = repo()
    writeRules(dir, [hookRule])
    fs.writeFileSync(path.join(dir, 'src/A.ts'), 'const useA = 1\n')
    let r = run(dir, ['--baseline'])
    assert.equal(r.code, 0, r.out)
    assert.match(r.out, /1 violations in 1 rules recorded/)
    assert.equal(run(dir, ['--baseline', '--changed']).code, 2)

    r = run(dir)
    assert.equal(r.code, 0, r.out)
    assert.match(r.out, /1 known violations hidden/)

    fs.writeFileSync(path.join(dir, 'src/B.ts'), 'const useB = 1\n')
    fs.writeFileSync(path.join(dir, 'src/A.ts'), 'const A = 1\n')
    r = run(dir)
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, /src\/B\.ts:1/)
    assert.doesNotMatch(r.out, /rules-baseline\.json:\d/)
    assert.match(r.out, /1 fixed since/)
  })

  it('rules file problems exit 2', () => {
    const dir = repo()
    const missing = run(dir)
    assert.equal(missing.code, 2)
    assert.match(missing.out, /regulate init/)
    fs.writeFileSync(path.join(dir, '.claude/rules.json'), '{"rules":[{"id":"x"}]}')
    const r = run(dir)
    assert.equal(r.code, 2)
    assert.match(r.out, /title/)
  })
})
