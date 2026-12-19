import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Profile, Csv, sniff } from './core.ts'
const [file, ...opts] = process.argv.slice(2)
if (file === '--help')
  console.log('node dist/columnscope.mjs DATA.csv [--strict] [--delimiter=tab|comma|pipe|semi]')
else
  try {
    const seps: Record<string, string> = { tab: '\t', comma: ',', pipe: '|', semi: ';' }
    if (!file || opts.some((x) => x !== '--strict' && !/^--delimiter=(tab|comma|pipe|semi)$/.test(x)))
      throw Error('请使用 --help 查看参数')
    const meta = await stat(file)
    if (!meta.isFile() || meta.size > 128 * 1024 * 1024) throw Error('请使用不超过 128 MiB 的普通文件')
    const p = new Profile()
    const choice = opts.find((x) => x.startsWith('--delimiter='))?.slice(12)
    let csv: Csv | undefined
    const decoder = new TextDecoder('utf-8', { fatal: true })
    for await (const chunk of createReadStream(file, { highWaterMark: 262144 })) {
      const s = decoder.decode(chunk, { stream: true })
      csv ??= new Csv(choice ? seps[choice] : sniff(s.slice(0, 65536)), (r) => p.read(r))
      csv.push(s)
    }
    csv?.push(decoder.decode())
    csv?.finish()
    const r = p.result()
    console.log(JSON.stringify(r, null, 2))
    if (
      opts.includes('--strict') &&
      (r.bad || r.warnings.length || !r.rows || r.columns.some((c) => c.missing || c.mixed || c.pad))
    )
      process.exitCode = 2
  } catch (err) {
    console.error((err as Error).message)
    process.exitCode = 1
  }
