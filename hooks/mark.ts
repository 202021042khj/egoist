// The egoist v7 marks, from Figma "Plugin · icon & dock bar" (page "v7 · Foundations & Components").
// assets/mark.png: the frontal Helios bust (marble and liquid chrome, UV key, acid rim), the same art as .claude-plugin/icon.png.
// assets/wordmark.png: the landing page logo (public/v7/logo.png), chrome and acid on black, set on the band's void ground.
// The band's Svg element is the only image it can draw, so each PNG is read from the plugin folder and wrapped in an SVG.
// Nothing is embedded in the code: the images stay plain files anyone can open.

type Read = (path: string, options: { as: 'bytes' }) => Promise<{ base64: string }>

export type Marks = { mark: string; wordmark: string }

const wrap = (base64: string, w: number, h: number) => {
  const href = `data:image/png;base64,${base64}`
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${w} ${h}"><image width="${w}" height="${h}" href="${href}" xlink:href="${href}"/></svg>`
}

let cached: Promise<Marks | undefined> | undefined

// Reads both images once per load; undefined when they cannot be read, and the band then draws the wordmark in type.
export const loadMarks = (read: Read, root: string): Promise<Marks | undefined> => {
  cached ??= Promise.all([
    read(`${root}/assets/mark.png`, { as: 'bytes' }),
    read(`${root}/assets/wordmark.png`, { as: 'bytes' }),
  ]).then(
    ([m, w]) => ({ mark: wrap(m.base64, 64, 64), wordmark: wrap(w.base64, 168, 72) }),
    () => {
      cached = undefined
      return undefined
    },
  )
  return cached
}
