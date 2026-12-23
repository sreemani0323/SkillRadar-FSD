import { findSkills } from '../../shared/extract'

/** Reads a résumé in the browser. The file itself is never uploaded; only the skill names found are used. */
export async function skillsFromFile(file: File): Promise<string[]> {
  if (file.size > 10 * 1024 * 1024) throw new Error('That file is over 10 MB. Export a smaller PDF and try again.')
  let text: string
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default
    const task = pdfjs.getDocument({ data: await file.arrayBuffer() })
    try {
      const doc = await task.promise
      const pages: string[] = []
      for (let i = 1; i <= Math.min(doc.numPages, 10); i++) {
        const { items } = await (await doc.getPage(i)).getTextContent()
        pages.push(items.map((it) => ('str' in it ? it.str + (it.hasEOL ? '\n' : ' ') : '')).join(''))
      }
      text = pages.join('\n')
    } catch { throw new Error('That PDF couldn’t be opened. If it has a password, remove it and try again.') } finally { await task.destroy() }
    if (text.trim().length < 40) throw new Error('That PDF is a scanned image, so it has no text to read. Export it from your editor instead.')
  } else if (/^text\//.test(file.type) || /\.(txt|md)$/i.test(file.name)) text = await file.text()
  else throw new Error('Choose a PDF or a text file.')
  const found = findSkills(text)
  if (!found.length) throw new Error('No skills we recognise were found in that file. Add them by name instead.')
  return found
}
