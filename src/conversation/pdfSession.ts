import {
  getDocument,
  PDFWorker,
  AnnotationMode,
  type PDFDocumentProxy,
  type PDFDocumentLoadingTask,
  type PDFPageProxy,
  type RenderTask,
} from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { desktop, type SelectedPdf } from '../platform/desktop'

const maxPixels = 4_000_000
const maxText = 1_000_000
export type PageInfo = { page: number; label?: string; text: string }
export type PdfHit = { page: number; start: number; end: number }

// The worker URL is a packaged resource. The library receives bytes only,
// never a URL, a filesystem grant or a provider API.
export class PdfSession {
  private port?: Worker
  private parser?: PDFWorker
  private task?: PDFDocumentLoadingTask
  private rendering?: RenderTask
  private document?: PDFDocumentProxy
  private labels?: string[] | null
  private cache = new Map<number, string>()
  private size = 0
  private cancel?: () => void
  closed = false
  constructor(readonly file: SelectedPdf) {}
  close() {
    if (this.closed) return
    this.closed = true
    this.cancel?.()
    this.rendering?.cancel()
    void this.task?.destroy().catch(() => {})
    this.parser?.destroy()
    this.port?.terminate()
    this.cache.clear()
    this.document = undefined
  }
  private async bounded<T>(work: () => Promise<T>, limit = 10000) {
    if (this.closed) throw Error('Reader closed.')
    return new Promise<T>((resolve, reject) => {
      const timer = window.setTimeout(
        () => reject(Error('PDF time limit reached. Try a smaller document.')),
        limit,
      )
      const off = () => {
        clearTimeout(timer)
        this.cancel = undefined
      }
      this.cancel = () => {
        off()
        reject(Error('Reader closed.'))
      }
      work().then(
        (value) => {
          off()
          resolve(value)
        },
        (error) => {
          off()
          reject(error)
        },
      )
    }).catch((error) => {
      this.close()
      throw error
    })
  }
  async open() {
    return this.bounded(async () => {
      const data = new Uint8Array(await desktop.readPdf(this.file.token))
      if (this.closed) throw Error('Reader closed.')
      const port = (this.port = new Worker(workerUrl, { type: 'module', name: 'Local PDF reader' }))
      const worker = (this.parser = PDFWorker.create({ port, verbosity: 0 }))
      const task = (this.task = getDocument({
        data,
        worker,
        verbosity: 0,
        disableRange: true,
        disableStream: true,
        disableAutoFetch: true,
        useWorkerFetch: false,
        enableXfa: false,
        useWasm: false,
        disableFontFace: true,
        useSystemFonts: true,
        maxImageSize: maxPixels,
        canvasMaxAreaInBytes: maxPixels * 4,
        stopAtErrors: true,
      }))
      const doc = await Promise.race([
        task.promise,
        new Promise<never>((_, reject) => {
          task.onPassword = () => reject(Error('Encrypted PDFs are not supported.'))
          port.onerror = (e) => {
            e.preventDefault()
            reject(Error('The local PDF worker is unavailable.'))
          }
        }),
      ])
      if (this.closed || doc.isPureXfa || doc.numPages < 1 || doc.numPages > 200)
        throw Error('Only static PDFs with 1 to 200 pages are supported.')
      this.document = doc
      this.labels = await doc.getPageLabels()
      return doc.numPages
    })
  }
  private async extract(page: PDFPageProxy) {
    const number = page.pageNumber
    const saved = this.cache.get(number)
    if (saved !== undefined) return saved
    const reader = page.streamTextContent().getReader()
    let text = ''
    try {
      while (!this.closed) {
        const { value, done } = await reader.read()
        if (done) break
        for (const item of value.items) {
          if (!('str' in item)) continue
          text += item.str + (item.hasEOL ? '\n' : '')
          if (text.length > 100000 || text.length + this.size > maxText)
            throw Error('PDF exceeds the extraction limit. Paste a smaller passage.')
        }
      }
    } finally {
      void reader.cancel().catch(() => {})
    }
    if (this.closed) throw Error('Reader closed.')
    text = text.replace(/\r\n?/g, '\n')
    this.cache.set(number, text)
    this.size += text.length
    return text
  }
  async page(number: number, zoom: number, canvas: HTMLCanvasElement): Promise<PageInfo> {
    return this.bounded(async () => {
      await desktop.checkPdf(this.file.token)
      const page = await this.document!.getPage(number)
      try {
        const viewport = page.getViewport({ scale: zoom })
        const w = Math.ceil(viewport.width),
          h = Math.ceil(viewport.height)
        if (!(w > 0 && h > 0 && w * h <= maxPixels && w <= 8192 && h <= 8192))
          throw Error('Page too large for the local viewer.')
        canvas.width = w
        canvas.height = h
        const rendering = (this.rendering = page.render({
          canvas,
          viewport,
          annotationMode: AnnotationMode.DISABLE,
        }))
        await rendering.promise
        this.rendering = undefined
        const text = await this.extract(page)
        const label = this.labels?.[number - 1]
          ?.replace(/[\x00-\x1f\x7f]/g, ' ')
          .slice(0, 100)
          .trim()
        const info = { page: number, label, text }
        if (this.closed) throw Error('Reader closed.')
        await desktop.displayPdfPage(this.file.token, { ...info, count: this.document!.numPages })
        return info
      } finally {
        page.cleanup()
      }
    })
  }
  async find(query: string, progress: (page: number) => void) {
    return this.bounded(async () => {
      await desktop.checkPdf(this.file.token)
      const doc = this.document!
      const hits: PdfHit[] = []
      const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu')
      for (let i = 1; i <= doc.numPages; i++) {
        if (this.closed) throw Error('Reader closed.')
        progress(i)
        const page = await doc.getPage(i)
        let text = ''
        try {
          text = await this.extract(page)
        } finally {
          page.cleanup()
        }
        for (const match of text.matchAll(pattern)) {
          if (hits.length === 1000) return { hits, more: true }
          hits.push({ page: i, start: match.index!, end: match.index! + match[0].length })
        }
      }
      return { hits, more: false }
    }, 25000)
  }
}
