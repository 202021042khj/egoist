import { atom, read, update } from 'claude-code'
import type { Register, StateDollar } from 'claude-code'

import type { Switches } from '../types'
import { MARK_SVG, WORDMARK_SVG } from './mark'

const ALL_ON: Switches = { egoist: true, report: true, regulate: true, regulateAuto: true }
const switches = atom({ plugin: 'egoist', key: 'switches' } as const, ALL_ON, {
  shape: 'switches-2',
})

const ROWS = [
  { key: 'report', label: 'report', full: 'Report', short: 'Rep' },
  { key: 'regulate', label: 'regulate', full: 'Regulate', short: 'Reg' },
  { key: 'regulateAuto', label: 'auto-check', full: 'Auto-check', short: 'Auto' },
] as const

// The band narrows with its column: full below FULL_COLS drops the mark, divider and long names,
// below WRAP_COLS the switches wrap onto a second row instead of being cut off.
const FULL_COLS = 56
const WRAP_COLS = 32

// brand-accent (primary/500): the on-dot reads on light and dark themes. Lime only marks "on", never fills a control.
const ACCENT = '#b8d424'

const onOff = (v: boolean) => (v ? 'on' : 'off')
const statusText = (s: Switches) =>
  s.egoist
    ? `egoist: report ${onOff(s.report)} · regulate ${onOff(s.regulate)}${s.regulate && !s.regulateAuto ? ' (manual)' : ''}`
    : 'egoist: off'

// The store is shared across sessions and may hold anything: keep only booleans.
const fromStore = (raw: unknown): Switches => {
  const v = (raw ?? {}) as Record<string, unknown>
  const pick = (k: keyof Switches) => (typeof v[k] === 'boolean' ? (v[k] as boolean) : ALL_ON[k])
  return { egoist: pick('egoist'), report: pick('report'), regulate: pick('regulate'), regulateAuto: pick('regulateAuto') }
}

// With egoist off, both commands are off; their own switches stay as they were for turning it back on.
const live = (s: Switches): Switches => (s.egoist ? s : { ...s, report: false, regulate: false })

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
      description: 'Turn egoist on or off; while on, its switches (report, regulate, auto-check) show above the prompt',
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

    // A pill switch: filled accent dot + bold name when on, hollow dot + dim name when off,
    // so the state never rests on color alone. The label keeps the full name for screen readers and tests.
    const toggle = (key: keyof Switches, name: string, shown: string) => {
      const isOn = s[key]
      return (
        <Button key={key} label={`${name} ${onOff(isOn)}`} plain dimColor={!isOn} onPress={() => flip($, key)}>
          <Text color={isOn ? ACCENT : undefined} dimColor={!isOn}>{isOn ? '●' : '○'}</Text>
          <Text bold={isOn}>{' ' + shown}</Text>
        </Button>
      )
    }

    // The logo: the cat mark (where the surface draws SVG) and the wordmark, bold italic "egoist" with the lime cursor.
    // × turns egoist off, which also takes the band away; /egoist turns it back on.
    return (
      <Box gap={1} alignItems="center" flexWrap={cols < WRAP_COLS ? 'wrap' : 'nowrap'}>
        {e.surface !== 'terminal' && 'Svg' in els ? (
          <Box key="logo" gap={1} alignItems="center">
            {full && <els.Svg source={MARK_SVG} alt="" width={20} height={16} />}
            <els.Svg source={WORDMARK_SVG} alt="egoist" width={47} height={14} />
          </Box>
        ) : (
          // The terminal draws no images: the wordmark in type, bold italic with the lime cursor.
          <Box key="logo">
            <Text bold italic>egoist</Text>
            <Text bold color={ACCENT}>_</Text>
          </Box>
        )}
        {full && <Text dimColor>│</Text>}
        {ROWS.map(row => toggle(row.key, row.label, full ? row.full : row.short))}
        <Button key="egoist" label="Turn egoist off" role="dismiss" plain dimColor onPress={() => flip($, 'egoist')}>
          ×
        </Button>
      </Box>
    )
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
