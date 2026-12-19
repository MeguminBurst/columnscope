import { Profile, Csv, sniff, fixture } from './core.ts'
self.onmessage = async (ev) => {
  try {
    const file: File | Blob = ev.data.file ?? new Blob([fixture()])
    if (file.size > 128 * 1024 * 1024) throw Error('文件超过 128 MiB')
    const delimiter = ev.data.delimiter || sniff(await file.slice(0, 65536).text())
    const model = new Profile(),
      parser = new Csv(delimiter, (row) => model.read(row))
    const decoder = new TextDecoder('utf-8', { fatal: true })
    const block = 256 * 1024
    for (let pos = 0; pos < file.size; pos += block) {
      parser.push(decoder.decode(await file.slice(pos, pos + block).arrayBuffer(), { stream: true }))
      self.postMessage({ progress: Math.min(100, Math.floor(((pos + block) / file.size) * 100)) })
    }
    parser.push(decoder.decode())
    parser.finish()
    self.postMessage({ report: model.result(), delimiter })
  } catch (error) {
    self.postMessage({ error: (error as Error).message })
  }
}
