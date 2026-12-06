import { expect, test } from 'claude-code/testing'

const BAND = {
  plugin: 'egoist',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 3,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 3 },
    view: {},
  },
} as const

const RUN = {
  command: 'egoist',
  args: '',
  origin: { kind: 'composer' },
  presentation: { isFullscreen: false, columns: 80 },
} as const

const SKILL = { text: 'do the report task', frontmatter: {}, source: 'plugin' } as const

test('while egoist is on, the band shows the logo, the report button, two switches and × on every surface', async ($, on) => {
  on('fs.read', () => ({ value: { base64: 'AA==' } }) as never)
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect(await ui.findAll({ type: 'Button' })).toHaveLength(4)
    expect((await ui.find({ key: 'report' }))?.props.label).toBe('Run report')
    // The wordmark is an image where the surface draws SVG, type in the terminal.
    if (surface === 'terminal') expect((await ui.findAll({ type: 'Text' })).map(t => t.text)).toContain('_')
    else expect((await ui.findAll({ type: 'Svg' })).map(n => n.props.alt)).toContain('egoist')
    await ui.unmount()
  }
})

test('a narrow band shortens the names and drops the divider, keeping full labels', async ($, on) => {
  on('fs.read', () => ({ value: { base64: 'AA==' } }) as never)
  const texts = async (columns: number) => {
    const ui = await $.ui.mount({ ...BAND, surface: 'desktop', props: { ...BAND.props, bodyColumns: columns } })
    const all = (await ui.findAll({ type: 'Text' })).map(t => t.text)
    const images = (await ui.findAll({ type: 'Svg' })).length
    expect((await ui.find({ key: 'regulateAuto' }))?.props.label).toBe('auto-check on')
    expect(await ui.findAll({ type: 'Button' })).toHaveLength(4)
    await ui.unmount()
    return { all, images }
  }
  const wide = await texts(80)
  expect(wide.all).toContain(' Auto-check')
  expect(wide.all).toContain('│')
  expect(wide.images).toBe(2)
  const narrow = await texts(40)
  expect(narrow.all).toContain(' Auto')
  expect(narrow.all).not.toContain('│')
  expect(narrow.images).toBe(1)
})

test('× turns egoist off and takes the band away; /egoist turns it back on', async ($, on) => {
  let saved: unknown
  on('store.set', (_, e) => ((saved = e.value), { value: { isSet: true, version: 1 } }) as never)
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  let ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ key: 'egoist' }))?.props.label).toBe('Turn egoist off')
  await ui.press({ key: 'egoist' })
  expect(await ui.find({ key: 'report' })).toBeUndefined()
  expect(saved).toEqual({ egoist: false, report: true, regulate: true, regulateAuto: true })
  await ui.unmount()

  const run = await $.command.run(RUN)
  expect(JSON.stringify(run)).toContain('on.')
  ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ key: 'report' }))?.props.label).toBe('Run report')
  await ui.unmount()
})

test('the report button runs every report output; report is never refused while egoist is on', async ($, on) => {
  let submitted: unknown
  on('prompt.submit', (_, e) => ((submitted = e.text), { text: e.text }))
  on('skill.prompt', (_, e) => ({ text: e.text }))
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'report' })
  expect(String(submitted)).toContain('egoist:report skill with "all"')
  await ui.unmount()

  const report = await $.skill.prompt({ skill: 'egoist:report', ...SKILL })
  expect(report.text).toBe(SKILL.text)
})

test('pressing the regulate switch flips it, saves it and the skill is refused', async ($, on) => {
  let saved: unknown
  on('store.set', (_, e) => ((saved = e.value), { value: { isSet: true, version: 1 } }) as never)
  on('skill.prompt', (_, e) => ({ text: e.text }))
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'regulate' })
  expect((await ui.find({ key: 'regulate' }))?.props.label).toBe('regulate off')
  expect(saved).toEqual({ egoist: true, report: true, regulate: false, regulateAuto: true })
  await ui.unmount()

  const off = await $.skill.prompt({ skill: 'egoist:regulate', ...SKILL })
  expect(off.text).toContain('is off')
})

test('egoist off refuses both commands', async ($, on) => {
  on('store.set', () => ({ value: { isSet: true, version: 1 } }) as never)
  on('tool.call', () => ({ result: {} }))
  await $.command.run(RUN)

  const report = await $.skill.prompt({ skill: 'egoist:report', ...SKILL })
  expect(report.text).toContain('egoist plugin is turned off')
  const ran = await $.tool.call({ tool: 'Skill', skill: 'egoist:regulate' })
  expect(JSON.stringify(ran)).toContain('regulate is turned off')
})

test('regulate auto-check off denies the Skill tool call', async ($, on) => {
  on('tool.call', () => ({ result: {} }))
  on('store.set', () => ({ value: { isSet: true, version: 1 } }) as never)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'regulateAuto' })
  await ui.unmount()

  const ran = await $.tool.call({ tool: 'Skill', skill: 'egoist:regulate' })
  expect(JSON.stringify(ran)).toContain('auto-check is turned off')
})

test('a stored value from an earlier session is read at start', async ($, on) => {
  on('store.get', () => ({ value: { report: true, regulate: false, regulateAuto: 'junk' } }))
  on('command.register', () => ({ value: { command: 'egoist' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ key: 'regulate' }))?.props.label).toBe('regulate off')
  expect((await ui.find({ key: 'regulateAuto' }))?.props.label).toBe('auto-check on')
  await ui.unmount()
})

test('a stored egoist off keeps the band away at start', async ($, on) => {
  on('store.get', () => ({ value: { egoist: false } }))
  on('command.register', () => ({ value: { command: 'egoist' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ key: 'report' })).toBeUndefined()
  await ui.unmount()
})

test('while egoist is on, a git commit with its own message is sent back to /egoist:report', async $ => {
  const denied = await $.tool.call({ tool: 'Bash', command: 'git add -A && git commit -m "wip"' } as never)
  expect(JSON.stringify(denied)).toContain('egoist:report')
})

test('git commit text inside a heredoc is not a commit', async ($, on) => {
  let ran = false
  on('tool.call', () => ((ran = true), { result: {} }))
  await $.tool.call({ tool: 'Bash', command: "python3 - <<'EOF'\nprint('git commit -m x')\nEOF" } as never)
  expect(ran).toBe(true)
})

test('a commit with the report message file goes through', async ($, on) => {
  let ran = false
  on('tool.call', () => ((ran = true), { result: {} }))
  await $.tool.call({ tool: 'Bash', command: 'git commit -F "/tmp/egoist/egoist-COMMIT_MSG.txt"' } as never)
  expect(ran).toBe(true)
})
