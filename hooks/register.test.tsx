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

test('while egoist is on, the band shows the logo, the report and regulate buttons, the auto-check switch and × on every surface', async ($, on) => {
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

test('the regulate button runs a full rules check', async ($, on) => {
  let submitted: unknown
  on('prompt.submit', (_, e) => ((submitted = e.text), { text: e.text }))
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ key: 'regulate' }))?.props.label).toBe('Run regulate')
  await ui.press({ key: 'regulate' })
  expect(String(submitted)).toContain('egoist:regulate skill with "check"')
  await ui.unmount()
})

test('egoist off refuses both commands', async ($, on) => {
  on('store.set', () => ({ value: { isSet: true, version: 1 } }) as never)
  await $.command.run(RUN)
  for (const skill of ['egoist:report', 'egoist:regulate']) {
    const out = await $.skill.prompt({ skill, ...SKILL })
    expect(out.text).toContain('egoist plugin is turned off')
  }
})

const TURN = { answer: 'done', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' } as const
const FOUND = { summary: {}, failures: [{ id: 'no-hook', title: 'No hooks in components', level: 'error', violations: [{ file: 'src/A.tsx', line: 3, text: 'const useA = 1' }] }] }

test('auto-check: a turn that wrote files ends with a check of those files, shown and handed to the next prompt', async ($, on) => {
  let argv: readonly string[] = []
  const logs: string[] = []
  let context: readonly string[] | undefined
  on('tool.call', () => ({ result: {} }))
  on('process.run', (_, e) => ((argv = e.argv), { value: { exitCode: 1, stdout: JSON.stringify(FOUND), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }) as never)
  on('ui.log', (_, e) => (logs.push(e.text), { value: undefined }) as never)
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('prompt.submit', (_, e) => ((context = e.context), { text: e.text }))
  await $.tool.call({ tool: 'Edit', file_path: '/repo/src/A.tsx', old_string: 'a', new_string: 'b' } as never)
  await $.tool.call({ tool: 'Write', file_path: '/repo/src/B.tsx', content: 'x' } as never)
  await $.turn.complete(TURN as never)
  expect(argv.slice(2)).toEqual(['--files', '/repo/src/A.tsx', '/repo/src/B.tsx', '--json'])
  expect(logs.join(' | ')).toContain('src/A.tsx:3 [no-hook]')
  await $.prompt.submit({ text: 'next' } as never)
  expect((context ?? []).join(' | ')).toContain('src/A.tsx:3 [no-hook]')

  // Checked once: the next turn with no writes runs nothing.
  argv = []
  await $.turn.complete(TURN as never)
  expect(argv).toEqual([])
})

test('auto-check off, or a turn that wrote nothing, runs no check', async ($, on) => {
  let runs = 0
  on('tool.call', () => ({ result: {} }))
  on('store.set', () => ({ value: { isSet: true, version: 1 } }) as never)
  on('process.run', () => (runs++, { value: { exitCode: 0, stdout: '{"failures":[]}', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }) as never)
  on('turn.complete', (_, e) => ({ text: e.answer }))
  await $.turn.complete(TURN as never)
  expect(runs).toBe(0)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'regulateAuto' })
  expect((await ui.find({ key: 'regulateAuto' }))?.props.label).toBe('auto-check off')
  await ui.unmount()
  await $.tool.call({ tool: 'Edit', file_path: '/repo/src/A.tsx', old_string: 'a', new_string: 'b' } as never)
  await $.turn.complete(TURN as never)
  expect(runs).toBe(0)
})

test('a stored value from an earlier session is read at start', async ($, on) => {
  on('store.get', () => ({ value: { report: true, regulate: 'junk', regulateAuto: false } }))
  on('command.register', () => ({ value: { command: 'egoist' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ key: 'regulateAuto' }))?.props.label).toBe('auto-check off')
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
