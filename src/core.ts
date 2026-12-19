export const modes = [',', ';', '\t', '|']
export function sniff(head: string) {
  let quoted = false
  const scores = modes.map(() => 0)
  for (const ch of head) {
    if (ch === '"') {
      quoted = !quoted
      continue
    }
    if (quoted) continue
    if (ch === '\r' || ch === '\n') break
    const p = modes.indexOf(ch)
    if (p >= 0) scores[p]++
  }
  return modes[scores.indexOf(Math.max(...scores))]
}
export class Csv {
  state: 'plain' | 'quote' | 'after' = 'plain'
  field = ''
  row: string[] = []
  skipLF = false
  first = true
  record = 1
  delimiter: string
  emit: (s: string[]) => void
  constructor(delimiter: string, emit: (s: string[]) => void) {
    if (!modes.includes(delimiter)) throw Error('无效分隔符')
    this.delimiter = delimiter
    this.emit = emit
  }
  flush(end: boolean) {
    this.row.push(this.field)
    this.field = ''
    this.state = 'plain'
    if (this.row.length > 256) throw Error('单行超过 256 列')
    if (end) {
      this.emit(this.row)
      this.row = []
      this.record++
    }
  }
  push(chunk: string) {
    for (const ch of chunk) {
      if (this.first) {
        this.first = false
        if (ch === '\uFEFF') continue
      }
      if (this.skipLF) {
        this.skipLF = false
        if (ch === '\n') continue
      }
      if (this.state === 'quote') {
        if (ch === '"') this.state = 'after'
        else this.field += ch
      } else if (ch === this.delimiter) this.flush(false)
      else if (ch === '\n' || ch === '\r') {
        this.flush(true)
        this.skipLF = ch === '\r'
      } else if (ch === '"' && this.state === 'after') {
        this.field += '"'
        this.state = 'quote'
      } else if (ch === '"' && this.field === '') this.state = 'quote'
      else if (this.state === 'after' || ch === '"')
        throw Error('第 ' + this.record + ' 条记录的引号格式错误')
      else this.field += ch
      if (this.field.length > 65536) throw Error('单元格超过 65536 字符')
    }
  }
  finish() {
    if (this.state === 'quote') throw Error('第 ' + this.record + ' 条记录中有未闭合的引号')
    if (this.row.length || this.field !== '' || this.state === 'after') this.flush(true)
  }
}
const families = ['数值', '日期', '布尔', '文本'] as const
function kind(v: string) {
  if (/^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(v) && Math.abs(Number(v)) < 1e100) return 0
  if (
    /^\d{4}-\d\d-\d\d$/.test(v) &&
    !isNaN(Date.parse(v)) &&
    new Date(v).toISOString().slice(0, 10) === v
  )
    return 1
  if (/^(true|false)$/i.test(v)) return 2
  return 3
}
class Column {
  name: string
  missing = 0
  pad = 0
  limited = false
  counts = [0, 0, 0, 0]
  min = Infinity
  max = -Infinity
  mean = 0
  m2 = 0
  distinct = new Map<string, number>()
  examples: { row: number; val: string }[][] = [[], [], [], [], []]
  constructor(name: string) {
    this.name = name
  }
  add(raw: string, row: number) {
    const v = raw.trim()
    if (raw !== v) this.pad++
    const i = v ? kind(v) : 4
    if (this.examples[i].length < 4) this.examples[i].push({ row, val: raw.slice(0, 85) })
    if (!v) {
      this.missing++
      return
    }
    const n = ++this.counts[i]
    if (i === 0) {
      const x = Number(v),
        diff = x - this.mean
      this.mean += diff / n
      this.m2 += diff * (x - this.mean)
      this.min = Math.min(this.min, x)
      this.max = Math.max(this.max, x)
    }
    if (this.distinct.has(v)) this.distinct.set(v, this.distinct.get(v)! + 1)
    else if (this.distinct.size < 512 && v.length <= 100) this.distinct.set(v, 1)
    else this.limited = true
  }
  result() {
    const main = this.counts.indexOf(Math.max(...this.counts)),
      n = this.counts[0],
      valid = this.counts.reduce((a, b) => a + b, 0)
    return {
      name: this.name,
      missing: this.missing,
      pad: this.pad,
      types: families.map((name, i) => ({ name, n: this.counts[i] })),
      main: valid ? families[main] : '空列',
      mixed: valid - this.counts[main],
      numeric: n
        ? { min: this.min, max: this.max, mean: this.mean, sd: Math.sqrt(Math.max(0, this.m2 / n)) }
        : null,
      examples: this.examples.flatMap((rows, i) =>
        i === main ? [] : rows.map((r) => ({ ...r, type: families[i] ?? '空值' })),
      ),
      distinct: this.distinct.size,
      limited: this.limited,
      top: [...this.distinct].sort((a, b) => b[1] - a[1]).slice(0, 5),
    }
  }
}
export class Profile {
  columns: Column[] = []
  rows = 0
  bad = 0
  otherWidths: { row: number; width: number }[] = []
  warnings: string[] = []
  read(row: string[]) {
    if (!this.columns.length) {
      const used = new Set<string>()
      this.columns = row.map((v, i) => {
        const name = v.trim()
        if (!name || used.has(name))
          this.warnings.push('第 ' + (i + 1) + ' 列' + (!name ? '没有列名' : '列名重复'))
        used.add(name)
        return new Column(name.slice(0, 120) || 'Column ' + (i + 1))
      })
      return
    }
    this.rows++
    if (row.length !== this.columns.length) {
      this.bad++
      if (this.otherWidths.length < 10) this.otherWidths.push({ row: this.rows + 1, width: row.length })
      return
    }
    row.forEach((v, i) => this.columns[i].add(v, this.rows + 1))
  }
  result() {
    if (!this.columns.length) throw Error('文件为空，请检查内容')
    return {
      rows: this.rows,
      bad: this.bad,
      otherWidths: this.otherWidths,
      warnings: this.warnings,
      columns: this.columns.map((c) => c.result()),
    }
  }
}
export type Report = ReturnType<Profile['result']>
export function fixture() {
  const values = ['码头北', '青石巷', '海岸灯塔', '玻璃房', '西堤']
  return [
    '传感器,采集日期,观测点,温度 °C,湿度 %,在线,备注',
    ...Array.from(
      { length: 2400 },
      (_, i) =>
        [
          'S-' + (101 + (i % 60)),
          '2026-04-' + String(1 + (i % 30)).padStart(2, '0'),
          values[i % 5],
          i % 12 === 0 ? '' : i % 53 === 0 ? '误读' : (21 + 7 * Math.sin(i / 19)).toFixed(2),
          i % 21 === 0 ? '' : Math.round(65 + 20 * Math.cos(i / 36)),
          i % 6 !== 0,
          i % 4 === 0 ? '"阵雨, 复测"' : i % 28 === 1 ? '  待确认 ' : i % 19 === 1 ? '' : '正常',
        ].join(',') + (i % 509 === 2 ? ',多余值' : ''),
    ),
  ].join('\r\n')
}
