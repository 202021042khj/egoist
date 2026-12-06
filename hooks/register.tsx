import { atom, read, update } from 'claude-code'
import type { Register, StateDollar } from 'claude-code'

import type { Switches } from '../types'
import { loadMarks } from './mark'

const ALL_ON: Switches = { egoist: true, report: true, regulate: true, regulateAuto: true }
const switches = atom({ plugin: 'egoist', key: 'switches' } as const, ALL_ON, {
  shape: 'switches-2',
})

// `git commit` in a Bash command; the report's own message file lets it through.
// Only a command position counts (start, or after && || ; | or a newline), and never text inside a heredoc.
const COMMIT = /(^|&&|\|\||[;|\n])\s*git\s+(-C\s+\S+\s+)?commit\b/
const isCommit = (cmd: string) => !cmd.includes('<<') && COMMIT.test(cmd)
const usesReportMessage = (cmd: string) => /COMMIT_MSG\.txt/.test(cmd)
// The band's report button runs every report output at once: commit message, issue, work log note and today's summary.
// A plugin may not submit a slash command as a prompt, so the button asks for the skill in words.
const REPORT_PROMPT = 'Run the egoist:report skill with "all": the commit message, issue, work log note and today\'s summary.'

// Report is always on: it is an action in the band, not a switch. Only regulate and its auto-check switch.
const ROWS = [
  { key: 'regulate', label: 'regulate', full: 'Regulate', short: 'Reg' },
  { key: 'regulateAuto', label: 'auto-check', full: 'Auto-check', short: 'Auto' },
] as const

// The band narrows with its column: full below FULL_COLS drops the mark, divider and long names,
// below WRAP_COLS the switches wrap onto a second row instead of being cut off.
const FULL_COLS = 56
const WRAP_COLS = 32

// The landing's v7 palette. Where the surface draws the band as a void capsule with a UV edge,
// acid marks "on" and bone carries the names. The terminal keeps its own ground, so it gets UV,
// which reads on light and dark themes alike.
const V7 = { void: '#07060b', uv: '#7a5cff', acid: '#c6ff00', bone: '#ecebe6' } as const

const onOff = (v: boolean) => (v ? 'on' : 'off')
const statusText = (s: Switches) =>
  s.egoist
    ? `egoist: regulate ${onOff(s.regulate)}${s.regulate && !s.regulateAuto ? ' (manual)' : ''}`
    : 'egoist: off'

// The store is shared across sessions and may hold anything: keep only booleans.
const fromStore = (raw: unknown): Switches => {
  const v = (raw ?? {}) as Record<string, unknown>
  const pick = (k: keyof Switches) => (typeof v[k] === 'boolean' ? (v[k] as boolean) : ALL_ON[k])
  return { egoist: pick('egoist'), report: pick('report'), regulate: pick('regulate'), regulateAuto: pick('regulateAuto') }
}

// Report follows egoist alone; with egoist off, both commands are off and regulate's switches stay for turning it back on.
const live = (s: Switches): Switches => (s.egoist ? { ...s, report: true } : { ...s, report: false, regulate: false })

// '/egoist:report' arrives as 'egoist:report'; accept the bare name too.
const which = (skill: string): 'report' | 'regulate' | undefined => {
  const name = skill.replace(/^egoist:/, '')
  return name === 'report' || name === 'regulate' ? name : undefined
}

const offText = (name: string, all: boolean) =>
  `The egoist ${all ? 'plugin' : `${name} command`} is turned off in the egoist switches. Do not do the task. ` +
  `Tell the user, in their language, in one line, that ${all ? 'egoist' : `/egoist:${name}`} is off and that they can turn it on with /egoist.`

// What flip needs from a hook's `$`: state, the store and the status line.
type FlipDollar = StateDollar & {
  store: { set: (key: string, value: Switches) => Promise<unknown> }
  ui: { status: (text: string) => unknown; toast: (text: string) => unknown }
}

// Flips one switch, saves it and reports it in the status line and a toast.
const flip = async ($: FlipDollar, key: keyof Switches) => {
  const after = await update($, switches, cur => ({ ...cur, [key]: !cur[key] }))
  await $.store.set('switches', after)
  $.ui.status(statusText(after))
  const label = ROWS.find(r => r.key === key)?.label ?? 'egoist'
  $.ui.toast(key === 'egoist' && !after.egoist ? 'egoist off: run /egoist to turn it back on' : `egoist: ${label} ${onOff(after[key])}`)
  return after
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'egoist',
      description: 'Turn egoist on or off; while on, its band (report, regulate, auto-check) shows above the prompt',
    })
    const saved = fromStore(await $.store.get('switches'))
    await update($, switches, () => saved)
    $.ui.status(statusText(saved))
    return next(e)
  })

  // /egoist turns the whole plugin on or off; the band above the prompt shows exactly while it is on.
  on('command.run', { command: 'egoist' }, async $ => {
    const after = await flip($, 'egoist')
    return { text: after.egoist ? 'on. Its switches show above the prompt.' : 'off. Run /egoist to turn it back on.' }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const s = await read($, switches)
    if (e.props.hasSurvey || !s.egoist) return next(e)
    const els = $.ui.resolve(e)
    const { Box, Button, Text } = els

    const cols = e.props.bodyColumns
    const full = cols >= FULL_COLS

    const rich = e.surface !== 'terminal' && 'Svg' in els
    const onColor = rich ? V7.acid : V7.uv
    const ink = rich ? V7.bone : undefined

    // A switch: filled ◆ in the accent + bold name when on, hollow ◇ + dim name when off,
    // so the state never rests on color alone. The label keeps the full name for screen readers and tests.
    const toggle = (key: keyof Switches, name: string, shown: string) => {
      const isOn = s[key]
      return (
        <Button key={key} label={`${name} ${onOff(isOn)}`} plain dimColor={!isOn} onPress={() => flip($, key)}>
          <Text color={isOn ? onColor : ink} dimColor={!isOn}>{isOn ? '◆' : '◇'}</Text>
          <Text bold={isOn} color={ink} dimColor={!isOn}>{' ' + shown}</Text>
        </Button>
      )
    }

    // As drawn in Figma "Dock / Band": the Helios bust (wide bands only) and the landing wordmark where the surface draws SVG,
    // or the wordmark in type with a UV cursor in the terminal.
    // × turns egoist off, which also takes the band away; /egoist turns it back on.
    // The report button: one press writes the commit message, issue, work log note and today's summary.
    const report = (
      <Button key="report" label="Run report" plain onPress={() => void $.prompt.submit({ text: REPORT_PROMPT })}>
        <Text color={onColor} bold>▶</Text>
        <Text bold color={ink}>{' ' + (full ? 'Report' : 'Rep')}</Text>
      </Button>
    )
    // The images come from the plugin's assets folder; if they cannot be read the band falls back to type.
    const marks = rich ? await loadMarks((path, o) => $.fs.read(path, o) as never, $.plugin.root) : undefined
    const row = [
      marks && 'Svg' in els ? (
        <Box key="logo" gap={1} alignItems="center">
          {full && <els.Svg source={marks.mark} alt="" width={20} height={20} />}
          <els.Svg source={marks.wordmark} alt="egoist" width={56} height={24} />
        </Box>
      ) : (
        <Box key="logo">
          <Text bold italic>egoist</Text>
          <Text bold color={V7.uv}>_</Text>
        </Box>
      ),
      full && <Text key="div" color={V7.uv}>│</Text>,
      report,
      ...ROWS.map(r => toggle(r.key, r.label, full ? r.full : r.short)),
      <Button key="egoist" label="Turn egoist off" role="dismiss" plain dimColor onPress={() => flip($, 'egoist')}>
        <Text color={ink}>×</Text>
      </Button>,
    ]

    const wrap = cols < WRAP_COLS ? 'wrap' : 'nowrap'
    return rich ? (
      // The landing's void capsule: square corners, a hairline UV edge.
      <Box gap={1} alignItems="center" flexWrap={wrap} backgroundColor={V7.void} borderStyle="single" borderColor={V7.uv} paddingX={1}>
        {row}
      </Box>
    ) : (
      <Box gap={1} alignItems="center" flexWrap={wrap}>
        {row}
      </Box>
    )
  })

  // While egoist is on, a commit Claude makes uses the report's message: any other `git commit` is sent back once,
  // with the steps to write it and commit with `git commit -F <message file>`.
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const cmd = String((e as { command?: unknown }).command ?? '')
    if (!isCommit(cmd) || usesReportMessage(cmd) || /--amend\s+--no-edit/.test(cmd)) return next(e)
    const s = live(await read($, switches))
    if (!s.report) return next(e)
    return {
      deny:
        'egoist: commit messages come from /egoist:report. Run the egoist:report skill with "commit" ' +
        '(the Skill tool, skill "egoist:report", args "commit"), stage the files it names, then commit with the ' +
        '`git commit -F "<path to …-COMMIT_MSG.txt>"` command it prints. Do not write the message yourself.',
    }
  })

  on('skill.prompt', async ($, e, next) => {
    const name = which(e.skill)
    if (!name) return next(e)
    const raw = await read($, switches)
    const s = live(raw)
    if (!s[name]) return { text: offText(name, !raw.egoist) }
    const out = await next(e)
    if (name === 'report' && !s.regulate) {
      return { ...out, text: `${out.text}\n\nNote: regulate is turned off in the egoist switches. Skip the rules check step.` }
    }
    return out
  })

  on('tool.call', { tool: 'Skill' }, async ($, e, next) => {
    if (which(e.skill) !== 'regulate') return next(e)
    const s = live(await read($, switches))
    if (s.regulate && s.regulateAuto) return next(e)
    return {
      deny: s.regulate
        ? 'egoist: regulate auto-check is turned off in the egoist switches. The user can run /egoist:regulate themselves.'
        : 'egoist: regulate is turned off in the egoist switches.',
    }
  })
}
