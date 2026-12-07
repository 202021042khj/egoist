#!/usr/bin/env node
// Project rules checker. Runs on Node 18+ with no dependencies.
// Runs the rules in the rules file (.claude/rules.json) over the repository and reports violating lines.
// Kept as a single file so it can be copied into another repo's scripts/ and wired into pre-push.
//
//   node rules-check.mjs                  check every file
//   node rules-check.mjs --changed        only unpushed commits + working changes + new files
//   node rules-check.mjs --changed main   only files changed since branching from main (--changed=main also works)
//   node rules-check.mjs --files a.ts b.ts  only the files named (paths from the repository root, or absolute)
//   node rules-check.mjs --rule <id>      a single rule
//   node rules-check.mjs --list           list rules and whether each is automated
//   node rules-check.mjs --json           machine-readable output
//   node rules-check.mjs --config <path>  rules file location (default .claude/rules.json)
//   node rules-check.mjs --baseline       record every current violation in rules-baseline.json (next to the rules file);
//                                         later runs hide those and report only new ones
//
// Exit codes: 0 pass (warnings alone still 0), 1 error-level violations, 2 rules file or runtime problem

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// ---------- Pure functions (called directly by tests) ----------

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const globPart = (s) => s.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]')

const globCache = new Map()
/** glob → RegExp. `**` spans folders, `*` stays within one, `?` is one character, `{a,b}` is a choice. A pattern without a slash matches the file name only. A trailing slash means the whole folder. */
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

/** Whether the path matches the rule's files and not its exclude */
export const ruleMatchesPath = (rule, file) => {
  const p = file.replace(/\\/g, '/')
  const inc = toList(rule.files)
  if (inc.length && !inc.some((g) => globToRegExp(g).test(p))) return false
  return !toList(rule.exclude).some((g) => globToRegExp(g).test(p))
}

/** Kind of check. A rule with none is a manual (human-checked) rule */
export const ruleKind = (rule) =>
  rule.forbid != null ? 'forbid' : rule.require != null ? 'require' : rule.forbidFile ? 'forbidFile' : rule.maxLines != null ? 'maxLines' : 'manual'

const compile = (src, flags = '') => new RegExp(src, [...new Set(('gm' + flags).split(''))].join(''))
const compiled = new WeakMap()
const regexesOf = (rule, key) => {
  let c = compiled.get(rule)
  if (!c) compiled.set(rule, (c = {}))
  return (c[key] ??= toList(rule[key]).map((src) => compile(src, rule.flags)))
}

// Ignore comments. Same line: `rules-ignore <id>` (not `rules-ignore-next-line`). Line above: `rules-ignore-next-line <id>`, or `rules-ignore <id>` on a comment-only line.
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
 * Runs one rule over one file and returns the violations: [{ line, text }]
 * Line ignore: `rules-ignore <id>` on the same line, `rules-ignore-next-line <id>` on the line above (or `rules-ignore <id>` on a comment-only line above). File ignore: `rules-ignore-file <id>` on any line.
 * Lines and line numbers are only computed once a violation is found (most files have none).
 */
export const checkText = (rule, text) => {
  const kind = ruleKind(rule)
  if (kind === 'manual' || kind === 'forbidFile') return []
  let lines
  const getLines = () => (lines ??= text.split(/\r?\n/))
  const fileIgnored = () => text.includes('rules-ignore-file') && fileIgnores(getLines(), rule.id)

  if (kind === 'maxLines') {
    const n = getLines().length - (text.endsWith('\n') ? 1 : 0)
    return n > rule.maxLines && !fileIgnored() ? [{ line: rule.maxLines + 1, text: `${n} lines (max ${rule.maxLines})` }] : []
  }
  if (kind === 'require') {
    const ok = regexesOf(rule, 'require').every((re) => {
      re.lastIndex = 0
      return re.test(text)
    })
    return ok || fileIgnored() ? [] : [{ line: 1, text: 'required content missing' }]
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
      // A leading `^\s*` can swallow a newline and point at the line above, so count from the first non-space character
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

/** Whether each rule's doc sentence is still in the docs. If not, the docs may have drifted from the rule */
export const missingDocs = (rules, docsText) => {
  const all = squash(docsText)
  return rules.filter((r) => r.doc && !all.includes(squash(r.doc))).map((r) => r.id)
}

const isStrList = (v) => v == null || (Array.isArray(v) ? v.every((x) => typeof x === 'string') : typeof v === 'string')

/** Validates the rules file shape. Returns a list of problems (empty means valid) */
export const validateConfig = (cfg) => {
  const errs = []
  if (!cfg || !Array.isArray(cfg.rules)) return ['rules array is missing']
  if (!isStrList(cfg.docs)) errs.push('docs must be a list of strings')
  const ids = new Set()
  cfg.rules.forEach((r, i) => {
    if (!r || typeof r !== 'object') return errs.push(`rules[${i}]: not an object`)
    const at = typeof r.id === 'string' ? `rule ${r.id}` : `rules[${i}]`
    if (typeof r.id !== 'string' || !/^[\w.-]+$/.test(r.id)) errs.push(`${at}: id may only use letters, digits, -, _ and .`)
    else if (ids.has(r.id)) errs.push(`${at}: duplicate id`)
    else ids.add(r.id)
    if (!r.title || typeof r.title !== 'string') errs.push(`${at}: title is missing`)
    if (r.doc != null && typeof r.doc !== 'string') errs.push(`${at}: doc must be a string`)
    if (r.level && !['error', 'warn'].includes(r.level)) errs.push(`${at}: level must be error or warn`)
    for (const k of ['files', 'exclude', 'forbid', 'require']) if (!isStrList(r[k])) errs.push(`${at}: ${k} must be a string or a list of strings`)
    for (const g of [...toList(r.files), ...toList(r.exclude)]) {
      if (typeof g === 'string' && (g.startsWith('!') || g.includes('['))) errs.push(`${at}: globs cannot use ! or [ ] (${g}). Use exclude to leave files out`)
    }
    if (r.forbidFile != null && r.forbidFile !== true && r.forbidFile !== false) errs.push(`${at}: forbidFile must be true`)
    if (r.maxLines != null && !(Number.isInteger(r.maxLines) && r.maxLines > 0)) errs.push(`${at}: maxLines must be an integer of 1 or more`)
    const kinds = ['forbid', 'require', 'forbidFile', 'maxLines'].filter((k) => r[k] != null && r[k] !== false)
    if (kinds.length > 1) errs.push(`${at}: use only one kind of check (${kinds.join(', ')})`)
    if (kinds.length && !toList(r.files).length) errs.push(`${at}: files is missing`)
    if (r.flags != null && (typeof r.flags !== 'string' || /[^imsu]/.test(r.flags))) errs.push(`${at}: flags may only use i, m, s, u`)
    if (isStrList(r.forbid) && isStrList(r.require)) {
      for (const src of [...toList(r.forbid), ...toList(r.require)]) {
        try {
          compile(src, typeof r.flags === 'string' ? r.flags : '')
        } catch (e) {
          errs.push(`${at}: invalid regex ${e.message}`)
        }
      }
    }
  })
  return errs
}

/** Builds results from rules, a file list and a read function. Each file is read once */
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
    if (kind === 'forbidFile') return { rule, kind, level, violations: targets.map((file) => ({ file, line: 1, text: 'file must not exist' })) }
    const violations = targets.flatMap((file) => {
      const text = once(file)
      return text == null ? [] : checkText(rule, text).map((v) => ({ file, ...v }))
    })
    return { rule, kind, level, violations }
  })
}

// A baseline entry is rule + file + line text, without the line number, so edits elsewhere in the file keep it matching.
// maxLines leaves out the text too, since it holds the line count.
const baseText = (kind, v) => (kind === 'maxLines' ? '' : v.text)
const baseKey = (id, file, text) => `${id}\0${file}\0${text}`

/** Records every current violation, to be ignored by later runs */
export const makeBaseline = (results) => {
  const violations = {}
  for (const r of results) for (const v of r.violations) ((violations[r.rule.id] ??= {})[v.file] ??= []).push(baseText(r.kind, v))
  return { note: 'Known violations recorded by rules-check.mjs --baseline. Only violations not listed here are reported.', violations }
}

/** Hides violations recorded in the baseline: each entry hides one matching violation. fixed = entries no longer found */
export const applyBaseline = (results, baseline) => {
  const left = new Map()
  for (const [id, files] of Object.entries(baseline?.violations ?? {}))
    for (const [file, texts] of Object.entries(files ?? {}))
      for (const t of toList(texts)) left.set(baseKey(id, file, t), (left.get(baseKey(id, file, t)) ?? 0) + 1)
  let hidden = 0
  const kept = results.map((r) => ({
    ...r,
    violations: r.violations.filter((v) => {
      const k = baseKey(r.rule.id, v.file, baseText(r.kind, v))
      const n = left.get(k)
      if (!n) return true
      left.set(k, n - 1)
      hidden++
      return false
    }),
  }))
  const fixed = [...left.values()].reduce((a, n) => a + n, 0)
  return { results: kept, hidden, fixed }
}

// ---------- I/O ----------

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
// -z keeps file names with quotes, spaces and non-ASCII characters as they are
const zList = (s) => (s || '').split('\0').filter(Boolean)

const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'target', 'coverage', 'vendor'])
const walk = (root, dir = '') =>
  fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = dir ? `${dir}/${e.name}` : e.name
    if (e.isDirectory()) return SKIP_DIRS.has(e.name) || e.name.startsWith('.') ? [] : walk(root, rel)
    return e.isFile() ? [rel] : []
  })

const verifyRef = (ref, root) => tryGit(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], root) != null

/** Base for --changed: the given ref → upstream → the merge base with origin's default branch, main or master. Fails if none is found */
const changedBase = (root, want) => {
  if (want !== true) {
    if (!verifyRef(want, root)) throw new Fail(`--changed base not found: ${want}`)
    return want
  }
  const upstream = tryGit(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'], root)?.trim()
  if (upstream && verifyRef(upstream, root)) return upstream
  for (const ref of ['origin/HEAD', 'origin/main', 'origin/master', 'main', 'master']) {
    if (verifyRef(ref, root) && tryGit(['merge-base', ref, 'HEAD'], root)) return ref
  }
  if (!verifyRef('HEAD', root)) return null // repository with no commits: working files only
  throw new Fail('Cannot pick a --changed base (no upstream, main or master). Pass one with --changed <ref>')
}

/** Files to check and a scope label. Files git knows (ignored files out, new files in, deleted files out). Only changed files with --changed */
const listFiles = (root, isRepo, changed) => {
  // Keep only the first path when a linked (symlink or junction) folder lists the same file twice. Deleted files drop out here too,
  // and so does a link to a folder, which git lists as a single entry on macOS and Linux
  const unique = (list) => {
    const seen = new Set()
    return list.filter((f) => {
      let real
      try {
        real = fs.realpathSync.native(path.join(root, f))
        if (!fs.statSync(real).isFile()) return false
      } catch {
        return false
      }
      if (seen.has(real)) return false
      seen.add(real)
      return true
    })
  }
  if (!isRepo) {
    if (changed !== undefined) throw new Fail('--changed needs a git repository')
    return { files: unique(walk(root)), scope: 'all (not a git repo)' }
  }
  if (changed === undefined) return { files: unique(zList(git(['ls-files', '-z', '-co', '--exclude-standard'], root))), scope: 'all' }
  const base = changedBase(root, changed)
  const set = new Set([
    ...(base ? zList(git(['diff', '-z', '--name-only', '--diff-filter=ACMR', `${base}...HEAD`], root)) : []),
    ...(base || verifyRef('HEAD', root) ? zList(git(['diff', '-z', '--name-only', '--diff-filter=ACMR', 'HEAD'], root)) : zList(git(['diff', '-z', '--name-only', '--cached'], root))),
    ...zList(git(['ls-files', '-z', '-o', '--exclude-standard'], root)),
  ])
  return { files: unique([...set]), scope: base ? `changed since ${base}` : 'changed' }
}

/** The files named with --files, as paths from the root: outside the root, missing or not a file drops out, each once */
export const givenFiles = (root, paths) => {
  const seen = new Set()
  return paths
    .map((p) => path.relative(root, path.resolve(root, p)))
    .filter((rel) => rel && !rel.startsWith('..') && !path.isAbsolute(rel))
    .map((rel) => rel.split(path.sep).join('/'))
    .filter((rel) => {
      if (seen.has(rel)) return false
      seen.add(rel)
      try {
        return fs.statSync(path.join(root, rel)).isFile()
      } catch {
        return false
      }
    })
}

const BINARY = /\.(png|jpe?g|gif|webp|avif|ico|bmp|svgz|woff2?|ttf|otf|eot|mp[34]|mov|webm|zip|gz|tgz|pdf|jar|class|exe|dll|so|dylib|lock)$/i
const MAX_BYTES = 2 * 1024 * 1024
const stripBom = (s) => (s.charCodeAt(0) === 0xfeff ? s.slice(1) : s)
/** Reads a file. Binary or unreadable files give null; files skipped for size are collected in read.tooBig */
const reader = (root) => {
  const tooBig = new Set()
  const read = (file) => {
    if (BINARY.test(file)) return null
    try {
      const p = path.join(root, file)
      if (fs.statSync(p).size > MAX_BYTES) {
        tooBig.add(file)
        return null
      }
      const buf = fs.readFileSync(p)
      return buf.includes(0) ? null : stripBom(buf.toString('utf8'))
    } catch {
      return null
    }
  }
  read.tooBig = tooBig
  return read
}

const USAGE = 'Usage: node rules-check.mjs [--changed [ref] | --files <path>...] [--rule <id>] [--list] [--json] [--config <path>] [--baseline]'
export const parseArgs = (argv) => {
  const o = {}
  const value = (i, name) => {
    const v = argv[i + 1]
    if (v == null || v.startsWith('-')) throw new Fail(`${name} needs a value\n${USAGE}`)
    return v
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const eq = a.indexOf('=')
    const [k, v] = a.startsWith('--') && eq > 0 ? [a.slice(0, eq), a.slice(eq + 1)] : [a, undefined]
    if (k === '--json') o.json = true
    else if (k === '--list') o.list = true
    else if (k === '--baseline') o.baseline = true
    else if (k === '-h' || k === '--help') o.help = true
    else if (k === '--changed') {
      if (v !== undefined) o.changed = v
      else if (argv[i + 1] != null && !argv[i + 1].startsWith('-')) o.changed = argv[++i]
      else o.changed = true
    } else if (k === '--files') {
      // Every following argument up to the next option is a path
      o.files = v !== undefined ? [v] : []
      while (argv[i + 1] != null && !argv[i + 1].startsWith('--')) o.files.push(argv[++i])
      if (!o.files.length) throw new Fail(`--files needs at least one path\n${USAGE}`)
    } else if (k === '--rule' || k === '--config') o[k.slice(2)] = v ?? value(i++, k)
    else throw new Fail(`Unknown argument: ${a}\n${USAGE}`)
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
  if (!fs.existsSync(cfgPath))
    throw new Fail(`Rules file not found: ${path.relative(root, cfgPath) || cfgPath}. This repository has no rules yet; create them with /egoist:regulate init.`)
  if (opt.baseline && (opt.changed || opt.rule || opt.files)) throw new Fail('--baseline records every violation, so it cannot be combined with --changed, --files or --rule')
  if (opt.files && opt.changed) throw new Fail('--files and --changed each pick the files to check; use one')
  let cfg
  try {
    cfg = JSON.parse(stripBom(fs.readFileSync(cfgPath, 'utf8')))
  } catch (e) {
    throw new Fail(`Could not read the rules file: ${e.message}`)
  }
  const errs = validateConfig(cfg)
  if (errs.length) throw new Fail('Rules file problems:\n' + errs.map((e) => `  - ${e}`).join('\n'))
  const rules = opt.rule ? cfg.rules.filter((r) => r.id === opt.rule) : cfg.rules
  if (opt.rule && !rules.length) throw new Fail(`No such rule: ${opt.rule}`)
  if (opt.list) {
    for (const r of rules) console.log(`${ruleKind(r) === 'manual' ? '·' : '✓'} ${r.id}  ${r.title}${ruleKind(r) === 'manual' ? '  (manual)' : ''}`)
    return 0
  }

  const read = reader(root)
  const docs = toList(cfg.docs ?? 'CLAUDE.md')
  const lost = docs.length ? missingDocs(rules, docs.map((d) => read(d) ?? '').join('\n')) : []
  const basePath = path.join(path.dirname(cfgPath), 'rules-baseline.json')
  const baseRel = path.relative(root, basePath).split(path.sep).join('/')
  // The baseline holds violating lines verbatim, so it is never checked itself
  const listed = opt.files ? { files: givenFiles(root, opt.files), scope: 'given files' } : listFiles(root, Boolean(top), opt.changed)
  const { scope } = listed
  const files = listed.files.filter((f) => f !== baseRel)
  const raw = runRules(rules, files, read)

  if (opt.baseline) {
    const base = makeBaseline(raw)
    fs.writeFileSync(basePath, JSON.stringify(base, null, 2) + '\n')
    const count = raw.reduce((a, r) => a + r.violations.length, 0)
    console.log(`Baseline written to ${baseRel}: ${count} violations in ${Object.keys(base.violations).length} rules recorded. Later runs report only new violations.`)
    return 0
  }

  let results = raw
  let baseline = null
  if (fs.existsSync(basePath)) {
    let saved
    try {
      saved = JSON.parse(stripBom(fs.readFileSync(basePath, 'utf8')))
    } catch (e) {
      throw new Fail(`Could not read the baseline file ${baseRel}: ${e.message}`)
    }
    const applied = applyBaseline(raw, saved)
    results = applied.results
    // Entries outside a partial run's scope are not checked, so fixed is only known after a full run
    baseline = { file: baseRel, hidden: applied.hidden, fixed: opt.changed || opt.rule || opt.files ? null : applied.fixed }
  }

  const checked = results.filter((r) => r.kind !== 'manual')
  const targets = files.filter((f) => checked.some((r) => ruleMatchesPath(r.rule, f))).length
  const tooBig = [...read.tooBig]
  const failed = checked.filter((r) => r.violations.length)
  const errorCount = failed.filter((r) => r.level === 'error').length
  const summary = {
    scope,
    rules: rules.length,
    checked: checked.length,
    manual: results.length - checked.length,
    files: files.length,
    targets,
    tooBig,
    passed: checked.length - failed.length,
    errors: errorCount,
    warnings: failed.length - errorCount,
    docMissing: lost,
    baseline,
  }

  if (opt.json) {
    console.log(JSON.stringify({ summary, failures: failed.map((r) => ({ id: r.rule.id, title: r.rule.title, level: r.level, violations: r.violations })) }, null, 2))
    return errorCount ? 1 : 0
  }

  console.log(`Rules check (${scope}: ${files.length} files, ${targets} covered by automated rules): ${rules.length} rules = ${checked.length} automated + ${summary.manual} manual`)
  if (baseline)
    console.log(
      `Baseline ${baseline.file}: ${baseline.hidden} known violations hidden` +
        (baseline.fixed ? `, ${baseline.fixed} fixed since (run --baseline again to drop them)` : ''),
    )
  for (const r of failed) {
    console.log(`\n${r.level === 'error' ? '✗' : '⚠'} [${r.rule.id}] ${r.rule.title}`)
    const shown = r.violations.slice(0, 30)
    for (const v of shown) console.log(`  ${v.file}:${v.line}  ${v.text}`)
    if (r.violations.length > shown.length) console.log(`  … and ${r.violations.length - shown.length} more`)
    if (r.rule.message) console.log(`  → ${r.rule.message}`)
  }
  if (tooBig.length) console.log(`\n⚠ Skipped ${tooBig.length} files over ${MAX_BYTES / 1024 / 1024}MB: ${tooBig.join(', ')}`)
  if (lost.length) console.log(`\n⚠ ${lost.length} rules whose doc sentence is no longer in the docs (the docs may have changed): ${lost.join(', ')}`)
  console.log(`\nResult: ${summary.passed} of ${checked.length} automated rules passed · ${errorCount} errors · ${summary.warnings} warnings`)
  return errorCount ? 1 : 0
}

// Compare real paths so the entry point is recognized even when run through a symlink or junction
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
    console.error(e instanceof Fail ? e.message : `Checker error: ${e && e.stack ? e.stack : e}`)
    process.exitCode = 2
  }
}
