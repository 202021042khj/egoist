#!/usr/bin/env node
// 프로젝트 규칙 검사기. 외부 패키지 없이 Node 18 이상에서 돈다.
// 규칙 파일(.claude/rules.json)의 규칙을 저장소 파일에 돌려 위반 줄을 알린다.
// 한 파일로 두어 다른 저장소의 scripts/ 로 그대로 복사해 pre-push 에 걸 수 있게 했다.
//
//   node rules-check.mjs                  전체 파일 검사
//   node rules-check.mjs --changed        올리지 않은 커밋 + 작업 중 변경 + 새 파일만
//   node rules-check.mjs --changed main   main 과 갈라진 뒤 바뀐 파일만(--changed=main 도 됨)
//   node rules-check.mjs --rule <id>      규칙 하나만
//   node rules-check.mjs --list           규칙 목록과 검사 여부
//   node rules-check.mjs --json           기계용 출력
//   node rules-check.mjs --config <경로>   규칙 파일 위치(기본 .claude/rules.json)
//
// 종료 코드: 0 통과(경고만 있어도 0), 1 오류 수준 위반, 2 규칙 파일 · 실행 문제

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// ---------- 순수 함수 (tests 가 직접 부른다) ----------

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const globPart = (s) => s.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]')

const globCache = new Map()
/** glob → RegExp. `**` 는 폴더 여러 단계, `*` 는 한 단계 안, `?` 한 글자, `{a,b}` 고르기. 빗금이 없는 패턴은 파일 이름에만 맞춘다. 끝 빗금은 그 폴더 전체. */
export const globToRegExp = (glob) => {
  const hit = globCache.get(glob)
  if (hit) return hit
  let g = glob.replace(/\\/g, '/').replace(/^\.?\//, '')
  if (g.endsWith('/')) g += '**'
  const baseOnly = !g.includes('/')
  let re = ''
  for (let i = 0; i < g.length; i++) {
    const c = g[i]
    if (c === '*') {
      if (g[i + 1] === '*') {
        const slashAfter = g[i + 2] === '/'
        re += slashAfter ? '(?:.*/)?' : '.*'
        i += slashAfter ? 2 : 1
      } else re += '[^/]*'
    } else if (c === '?') re += '[^/]'
    else if (c === '{' && g.indexOf('}', i) > 0) {
      const end = g.indexOf('}', i)
      re += '(?:' + g.slice(i + 1, end).split(',').map(globPart).join('|') + ')'
      i = end
    } else re += escapeRe(c)
  }
  const out = new RegExp(baseOnly ? `(?:^|/)${re}$` : `^${re}$`)
  globCache.set(glob, out)
  return out
}

const toList = (v) => (v == null ? [] : Array.isArray(v) ? v : [v])

/** 규칙의 files · exclude 에 이 경로가 걸리는지 */
export const ruleMatchesPath = (rule, file) => {
  const p = file.replace(/\\/g, '/')
  const inc = toList(rule.files)
  if (inc.length && !inc.some((g) => globToRegExp(g).test(p))) return false
  return !toList(rule.exclude).some((g) => globToRegExp(g).test(p))
}

/** 검사 종류. 아무것도 없으면 사람이 확인하는 규칙(manual) */
export const ruleKind = (rule) =>
  rule.forbid != null ? 'forbid' : rule.require != null ? 'require' : rule.forbidFile ? 'forbidFile' : rule.maxLines != null ? 'maxLines' : 'manual'

const compile = (src, flags = '') => new RegExp(src, [...new Set(('gm' + flags).split(''))].join(''))
const compiled = new WeakMap()
const regexesOf = (rule, key) => {
  let c = compiled.get(rule)
  if (!c) compiled.set(rule, (c = {}))
  return (c[key] ??= toList(rule[key]).map((src) => compile(src, rule.flags)))
}

// 무시 주석. 같은 줄: `rules-ignore <id>` 또는 `rules-ignore-next-line` 이 아닌 것. 윗줄: `rules-ignore-next-line <id>`, 또는 주석만 있는 줄의 `rules-ignore <id>`.
const idsAfter = (line, word) => {
  const m = line && line.match(new RegExp(`${word}[ \\t]+([\\w.,\\t -]+)`))
  return m ? m[1].split(/[\s,]+/).filter(Boolean) : []
}
const COMMENT_ONLY = /^\s*(?:\/\/|#|\/\*|\*|<!--|\{\s*\/\*|--)/
const lineIgnores = (lines, idx, id) => {
  const same = lines[idx]
  if (idsAfter(same?.replace(/rules-ignore-next-line[^\n]*/, ''), 'rules-ignore(?!-)').includes(id)) return true
  const prev = lines[idx - 1]
  if (idsAfter(prev, 'rules-ignore-next-line').includes(id)) return true
  return COMMENT_ONLY.test(prev || '') && idsAfter(prev?.replace(/rules-ignore-next-line[^\n]*/, ''), 'rules-ignore(?!-)').includes(id)
}
const fileIgnores = (lines, id) => lines.some((l) => l.includes('rules-ignore-file') && idsAfter(l, 'rules-ignore-file').includes(id))

/**
 * 파일 하나에 규칙 하나를 돌려 위반 목록을 돌려준다: [{ line, text }]
 * 줄 무시: 같은 줄 `rules-ignore <id>`, 윗줄 `rules-ignore-next-line <id>`(또는 주석뿐인 윗줄의 `rules-ignore <id>`). 파일 무시: 어느 줄이든 `rules-ignore-file <id>`.
 * 줄 나누기 · 줄 번호 계산은 위반이 나왔을 때만 한다(대부분 파일은 위반이 없어서).
 */
export const checkText = (rule, text) => {
  const kind = ruleKind(rule)
  if (kind === 'manual' || kind === 'forbidFile') return []
  let lines
  const getLines = () => (lines ??= text.split(/\r?\n/))
  const fileIgnored = () => text.includes('rules-ignore-file') && fileIgnores(getLines(), rule.id)

  if (kind === 'maxLines') {
    const n = getLines().length - (text.endsWith('\n') ? 1 : 0)
    return n > rule.maxLines && !fileIgnored() ? [{ line: rule.maxLines + 1, text: `${n}줄 (최대 ${rule.maxLines}줄)` }] : []
  }
  if (kind === 'require') {
    const ok = regexesOf(rule, 'require').every((re) => {
      re.lastIndex = 0
      return re.test(text)
    })
    return ok || fileIgnored() ? [] : [{ line: 1, text: '필요한 내용이 없음' }]
  }

  let starts
  const lineOf = (idx) => {
    if (!starts) {
      starts = [0]
      for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1)
    }
    let lo = 0
    let hi = starts.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (starts[mid] <= idx) lo = mid
      else hi = mid - 1
    }
    return lo + 1
  }
  const realLines = () => getLines().length - (text.endsWith('\n') ? 1 : 0)
  const seen = new Set()
  const hits = []
  for (const re of regexesOf(rule, 'forbid')) {
    re.lastIndex = 0
    for (const m of text.matchAll(re)) {
      // `^\s*` 처럼 앞쪽 공백이 줄바꿈까지 먹으면 윗줄이 잡히므로, 공백이 아닌 첫 글자의 줄로 센다
      const lead = m[0].length - m[0].trimStart().length
      const line = lineOf(m.index + (lead < m[0].length ? lead : 0))
      if (line > realLines() || seen.has(line)) continue
      seen.add(line)
      if (lineIgnores(getLines(), line - 1, rule.id)) continue
      hits.push({ line, text: getLines()[line - 1].trim().slice(0, 160) })
    }
  }
  if (hits.length && fileIgnored()) return []
  return hits.sort((a, b) => a.line - b.line)
}

const squash = (s) => s.replace(/[`*_]/g, '').replace(/\s+/g, ' ').trim()

/** 규칙의 doc 문장이 문서에 아직 있는지. 없으면 문서가 바뀌어 규칙과 어긋났을 수 있다 */
export const missingDocs = (rules, docsText) => {
  const all = squash(docsText)
  return rules.filter((r) => r.doc && !all.includes(squash(r.doc))).map((r) => r.id)
}

const isStrList = (v) => v == null || (Array.isArray(v) ? v.every((x) => typeof x === 'string') : typeof v === 'string')

/** 규칙 파일 모양 검사. 문제 문장 목록을 돌려준다(빈 목록이면 통과) */
export const validateConfig = (cfg) => {
  const errs = []
  if (!cfg || !Array.isArray(cfg.rules)) return ['rules 배열이 없습니다']
  if (!isStrList(cfg.docs)) errs.push('docs 는 문자열 목록입니다')
  const ids = new Set()
  cfg.rules.forEach((r, i) => {
    if (!r || typeof r !== 'object') return errs.push(`rules[${i}]: 객체가 아닙니다`)
    const at = typeof r.id === 'string' ? `규칙 ${r.id}` : `rules[${i}]`
    if (typeof r.id !== 'string' || !/^[\w.-]+$/.test(r.id)) errs.push(`${at}: id 는 영문 · 숫자 · - · _ · . 만 씁니다`)
    else if (ids.has(r.id)) errs.push(`${at}: id 가 겹칩니다`)
    else ids.add(r.id)
    if (!r.title || typeof r.title !== 'string') errs.push(`${at}: title 이 없습니다`)
    if (r.doc != null && typeof r.doc !== 'string') errs.push(`${at}: doc 은 문자열입니다`)
    if (r.level && !['error', 'warn'].includes(r.level)) errs.push(`${at}: level 은 error · warn 중 하나입니다`)
    for (const k of ['files', 'exclude', 'forbid', 'require']) if (!isStrList(r[k])) errs.push(`${at}: ${k} 는 문자열 목록입니다`)
    for (const g of [...toList(r.files), ...toList(r.exclude)]) {
      if (typeof g === 'string' && (g.startsWith('!') || g.includes('['))) errs.push(`${at}: glob 에 ! · [ ] 는 쓸 수 없습니다(${g}). 빼는 것은 exclude 로`)
    }
    if (r.forbidFile != null && r.forbidFile !== true && r.forbidFile !== false) errs.push(`${at}: forbidFile 은 true 입니다`)
    if (r.maxLines != null && !(Number.isInteger(r.maxLines) && r.maxLines > 0)) errs.push(`${at}: maxLines 는 1 이상의 정수입니다`)
    const kinds = ['forbid', 'require', 'forbidFile', 'maxLines'].filter((k) => r[k] != null && r[k] !== false)
    if (kinds.length > 1) errs.push(`${at}: 검사 종류는 하나만 씁니다(${kinds.join(', ')})`)
    if (kinds.length && !toList(r.files).length) errs.push(`${at}: files 가 없습니다`)
    if (r.flags != null && (typeof r.flags !== 'string' || /[^imsu]/.test(r.flags))) errs.push(`${at}: flags 는 i · m · s · u 만 씁니다`)
    if (isStrList(r.forbid) && isStrList(r.require)) {
      for (const src of [...toList(r.forbid), ...toList(r.require)]) {
        try {
          compile(src, typeof r.flags === 'string' ? r.flags : '')
        } catch (e) {
          errs.push(`${at}: 정규식 오류 ${e.message}`)
        }
      }
    }
  })
  return errs
}

/** 규칙 · 파일 목록 · 읽기 함수로 결과를 만든다. 같은 파일은 한 번만 읽는다 */
export const runRules = (rules, files, read) => {
  const cache = new Map()
  const once = (f) => {
    if (!cache.has(f)) cache.set(f, read(f))
    return cache.get(f)
  }
  return rules.map((rule) => {
    const kind = ruleKind(rule)
    const level = rule.level || 'error'
    if (kind === 'manual') return { rule, kind, level, violations: [] }
    const targets = files.filter((f) => ruleMatchesPath(rule, f))
    if (kind === 'forbidFile') return { rule, kind, level, violations: targets.map((file) => ({ file, line: 1, text: '있으면 안 되는 파일' })) }
    const violations = targets.flatMap((file) => {
      const text = once(file)
      return text == null ? [] : checkText(rule, text).map((v) => ({ file, ...v }))
    })
    return { rule, kind, level, violations }
  })
}

// ---------- 입출력 ----------

class Fail extends Error {}

const git = (args, cwd) =>
  execFileSync('git', ['-c', 'core.quotepath=off', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 30 })
const tryGit = (args, cwd) => {
  try {
    return git(args, cwd)
  } catch {
    return null
  }
}
// -z 로 받아 따옴표 · 공백 · 한글 파일 이름을 그대로 쓴다
const zList = (s) => (s || '').split('\0').filter(Boolean)

const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'target', 'coverage', 'vendor'])
const walk = (root, dir = '') =>
  fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = dir ? `${dir}/${e.name}` : e.name
    if (e.isDirectory()) return SKIP_DIRS.has(e.name) || e.name.startsWith('.') ? [] : walk(root, rel)
    return e.isFile() ? [rel] : []
  })

const verifyRef = (ref, root) => tryGit(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], root) != null

/** --changed 의 기준. 지정한 것 → upstream → origin 기본 브랜치 · main · master 와 갈라진 지점. 못 찾으면 실패 */
const changedBase = (root, want) => {
  if (want !== true) {
    if (!verifyRef(want, root)) throw new Fail(`--changed 기준을 찾을 수 없습니다: ${want}`)
    return want
  }
  const upstream = tryGit(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'], root)?.trim()
  if (upstream && verifyRef(upstream, root)) return upstream
  for (const ref of ['origin/HEAD', 'origin/main', 'origin/master', 'main', 'master']) {
    if (verifyRef(ref, root) && tryGit(['merge-base', ref, 'HEAD'], root)) return ref
  }
  if (!verifyRef('HEAD', root)) return null // 커밋이 하나도 없는 저장소: 작업 중 파일만
  throw new Fail('--changed 기준을 정할 수 없습니다(upstream · main · master 없음). --changed <기준> 으로 알려 주세요')
}

/** 검사할 파일과 설명. git 이 아는 파일(무시 목록 제외, 새 파일 포함, 지운 파일 제외). --changed 면 바뀐 파일만 */
const listFiles = (root, isRepo, changed) => {
  const exists = (f) => fs.existsSync(path.join(root, f))
  if (!isRepo) {
    if (changed !== undefined) throw new Fail('git 저장소가 아니라 --changed 를 쓸 수 없습니다')
    return { files: walk(root), scope: '전체(git 아님)' }
  }
  if (changed === undefined) return { files: zList(git(['ls-files', '-z', '-co', '--exclude-standard'], root)).filter(exists), scope: '전체' }
  const base = changedBase(root, changed)
  const set = new Set([
    ...(base ? zList(git(['diff', '-z', '--name-only', '--diff-filter=ACMR', `${base}...HEAD`], root)) : []),
    ...(base || verifyRef('HEAD', root) ? zList(git(['diff', '-z', '--name-only', '--diff-filter=ACMR', 'HEAD'], root)) : zList(git(['diff', '-z', '--name-only', '--cached'], root))),
    ...zList(git(['ls-files', '-z', '-o', '--exclude-standard'], root)),
  ])
  return { files: [...set].filter(exists), scope: base ? `${base} 이후 바뀐` : '바뀐' }
}

const BINARY = /\.(png|jpe?g|gif|webp|avif|ico|bmp|svgz|woff2?|ttf|otf|eot|mp[34]|mov|webm|zip|gz|tgz|pdf|jar|class|exe|dll|so|dylib|lock)$/i
const MAX_BYTES = 2 * 1024 * 1024
const reader = (root) => (file) => {
  if (BINARY.test(file)) return null
  try {
    const p = path.join(root, file)
    if (fs.statSync(p).size > MAX_BYTES) return null
    const buf = fs.readFileSync(p)
    return buf.includes(0) ? null : buf.toString('utf8')
  } catch {
    return null
  }
}

const USAGE = '사용법: node rules-check.mjs [--changed [기준]] [--rule <id>] [--list] [--json] [--config <경로>]'
export const parseArgs = (argv) => {
  const o = {}
  const value = (i, name) => {
    const v = argv[i + 1]
    if (v == null || v.startsWith('-')) throw new Fail(`${name} 뒤에 값이 필요합니다\n${USAGE}`)
    return v
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const eq = a.indexOf('=')
    const [k, v] = a.startsWith('--') && eq > 0 ? [a.slice(0, eq), a.slice(eq + 1)] : [a, undefined]
    if (k === '--json') o.json = true
    else if (k === '--list') o.list = true
    else if (k === '-h' || k === '--help') o.help = true
    else if (k === '--changed') {
      if (v !== undefined) o.changed = v
      else if (argv[i + 1] != null && !argv[i + 1].startsWith('-')) o.changed = argv[++i]
      else o.changed = true
    } else if (k === '--rule' || k === '--config') o[k.slice(2)] = v ?? value(i++, k)
    else throw new Fail(`알 수 없는 인자입니다: ${a}\n${USAGE}`)
  }
  return o
}

export const main = (argv = process.argv.slice(2)) => {
  const opt = parseArgs(argv)
  if (opt.help) {
    console.log(USAGE)
    return 0
  }
  const top = tryGit(['rev-parse', '--show-toplevel'], process.cwd())?.trim()
  const root = top || process.cwd()
  const cfgPath = path.resolve(root, opt.config || '.claude/rules.json')
  if (!fs.existsSync(cfgPath)) throw new Fail(`규칙 파일이 없습니다: ${path.relative(root, cfgPath) || cfgPath}`)
  let cfg
  try {
    cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
  } catch (e) {
    throw new Fail(`규칙 파일을 읽지 못했습니다: ${e.message}`)
  }
  const errs = validateConfig(cfg)
  if (errs.length) throw new Fail('규칙 파일 문제:\n' + errs.map((e) => `  - ${e}`).join('\n'))
  const rules = opt.rule ? cfg.rules.filter((r) => r.id === opt.rule) : cfg.rules
  if (opt.rule && !rules.length) throw new Fail(`없는 규칙입니다: ${opt.rule}`)
  if (opt.list) {
    for (const r of rules) console.log(`${ruleKind(r) === 'manual' ? '·' : '✓'} ${r.id}  ${r.title}${ruleKind(r) === 'manual' ? '  (사람 확인)' : ''}`)
    return 0
  }

  const read = reader(root)
  const docs = toList(cfg.docs ?? 'CLAUDE.md')
  const lost = docs.length ? missingDocs(rules, docs.map((d) => read(d) ?? '').join('\n')) : []
  const { files, scope } = listFiles(root, Boolean(top), opt.changed)
  const results = runRules(rules, files, read)

  const checked = results.filter((r) => r.kind !== 'manual')
  const failed = checked.filter((r) => r.violations.length)
  const errorCount = failed.filter((r) => r.level === 'error').length
  const summary = {
    scope,
    rules: rules.length,
    checked: checked.length,
    manual: results.length - checked.length,
    files: files.length,
    passed: checked.length - failed.length,
    errors: errorCount,
    warnings: failed.length - errorCount,
    docMissing: lost,
  }

  if (opt.json) {
    console.log(JSON.stringify({ summary, failures: failed.map((r) => ({ id: r.rule.id, title: r.rule.title, level: r.level, violations: r.violations })) }, null, 2))
    return errorCount ? 1 : 0
  }

  console.log(`규칙 검사(${scope} 파일 ${files.length}개): 규칙 ${rules.length}개 = 자동 검사 ${checked.length} + 사람 확인 ${summary.manual}`)
  for (const r of failed) {
    console.log(`\n${r.level === 'error' ? '✗' : '⚠'} [${r.rule.id}] ${r.rule.title}`)
    const shown = r.violations.slice(0, 30)
    for (const v of shown) console.log(`  ${v.file}:${v.line}  ${v.text}`)
    if (r.violations.length > shown.length) console.log(`  … 외 ${r.violations.length - shown.length}곳`)
    if (r.rule.message) console.log(`  → ${r.rule.message}`)
  }
  if (lost.length) console.log(`\n⚠ 문서에서 근거 문장을 찾지 못한 규칙 ${lost.length}개(문서가 바뀌었을 수 있음): ${lost.join(', ')}`)
  console.log(`\n결과: 자동 검사 ${checked.length}개 중 ${summary.passed}개 통과 · 오류 ${errorCount} · 경고 ${summary.warnings}`)
  return errorCount ? 1 : 0
}

// 링크(심볼릭 · 정션)로 실행해도 진입점으로 알아보도록 실제 경로끼리 비교한다
const isEntry = () => {
  try {
    return process.argv[1] && fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}

if (isEntry()) {
  try {
    process.exitCode = main()
  } catch (e) {
    console.error(e instanceof Fail ? e.message : `검사기 오류: ${e && e.stack ? e.stack : e}`)
    process.exitCode = 2
  }
}
