import { type Report, modes } from './core.ts'
import { $, esc as e, save } from './ui.ts'
declare const WORKER: string
const file = $<HTMLInputElement>('file'),
  filter = $<HTMLInputElement>('filter')
const src = URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' }))
let job: Worker | undefined,
  report: Report | undefined,
  index = 0
const number = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 3 })
const pct = (n: number, all: number) => (all ? Math.round((1000 * n) / all) / 10 : 0)
function render() {
  if (!report) return
  const { rows, bad, columns, warnings, otherWidths } = report,
    valid = rows - bad
  const missing = columns.reduce((s, c) => s + c.missing, 0)
  $('metrics').innerHTML = [
    ['记录总数', number(rows)],
    ['字段数', columns.length],
    ['空值比例', pct(missing, valid * columns.length) + '%'],
    ['列数异常', bad],
  ]
    .map(([l, n]) => `<div>${l}<b>${n}</b></div>`)
    .join('')
  const list = columns
    .map((c, i) => ({ ...c, i }))
    .filter((c) => !filter.checked || c.missing || c.mixed || c.pad)
  if (!list.some((c) => c.i === index)) index = list[0]?.i ?? -1
  $('list').innerHTML =
    '<div class="labels"><span>列名</span><span>主类型</span><span>完整率</span><span>异类值</span></div>' +
    list
      .map((c) => {
        const rate = pct(valid - c.missing, valid)
        return `<button class="data" data-id="${c.i}" aria-pressed="${index === c.i}"><b>${e(c.name)}</b><span>${c.main}</span><span class="bar"><em><i style="width:${rate}%"></i></em>${rate}%</span><span class="${c.mixed ? 'warn' : ''}">${c.mixed}</span></button>`
      })
      .join('')
  $('list')
    .querySelectorAll('button')
    .forEach(
      (b) =>
        (b.onclick = () => {
          index = Number(b.dataset.id)
          render()
          $('list')
            .querySelector<HTMLButtonElement>('[aria-pressed=true]')
            ?.focus({ preventScroll: true })
        }),
    )
  $('issues').innerHTML =
    warnings.map((w) => '<p>' + e(w) + '</p>').join('') +
    (bad
      ? `<b>${bad} 条记录未计入列统计</b><p>${otherWidths.map((x) => '第 ' + x.row + ' 条有 ' + x.width + ' 列').join('、')}${bad > 10 ? '…' : ''}</p>`
      : '所有记录列数一致')
  const c = columns[index]
  if (!c) {
    $('detail').innerHTML = '当前筛选没有匹配的列'
    return
  }
  const point = (n: string, v: string | number) => '<div>' + n + '<b>' + v + '</b></div>'
  const out = c.numeric
  $('detail').innerHTML =
    `<small>FIELD　/　${String(index + 1).padStart(2, '0')}</small><h2>${e(c.name)}</h2>
 <p>${c.types
   .filter((t) => t.n)
   .map((t) => t.name + ' ' + number(t.n))
   .join('　')}　空值 ${c.missing}</p>
 <div class="summary">${point('首尾空白', c.pad)}${point('非空不同值', c.distinct + (c.limited ? '+' : ''))}${out ? point('均值', number(out.mean)) + point('总体标准差', number(out.sd)) + point('最小值', number(out.min)) + point('最大值', number(out.max)) : ''}</div>
 <h3>${c.limited ? '采样值频次' : '高频值'}</h3>
 ${c.top.map(([k, v]) => `<div class="freq"><span>${e(k)}</span><em><i style="width:${(100 * v) / c.top[0][1]}%"></i></em><b>${v}</b></div>`).join('')}
 ${c.limited ? '<p>只追踪前 512 种不超过 100 字符的值。</p>' : ''}
 <h3>异常样本</h3>
 ${c.examples.map((x) => `<div class="sample"><span>#${x.row}　${x.type}</span><b>${e(x.val || '空白')}</b></div>`).join('') || '<p>未发现空值或异类值</p>'}
 <p>记录号从表头 1 起算。数值统计仅使用数值单元格。主类型按非空值中最多的一类推断。</p>`
}
function stop(msg: string) {
  job?.terminate()
  job = undefined
  $('cancel').hidden = true
  $('status').textContent = msg
}
function parse(f?: File) {
  stop('开始解析…')
  $('cancel').hidden = false
  const worker = (job = new Worker(src))
  const sep = $<HTMLSelectElement>('sep').value
  worker.onmessage = (ev) => {
    if (job !== worker) return
    const r = ev.data
    if (r.error) {
      stop('导入失败，保留原结果。' + r.error)
      return
    }
    if ('progress' in r) {
      $('status').textContent = '读取进度 ' + r.progress + '%'
      return
    }
    report = r.report
    $('name').textContent = f?.name ?? '海岸气象观测.csv'
    $('meta').textContent =
      (f ? '本地文件' : '合成示例') +
      '　 /　 UTF-8　 /　 ' +
      ['逗号', '分号', '制表符', '竖线'][modes.indexOf(r.delimiter)] +
      '分隔'
    filter.checked = false
    index = f ? 0 : 3
    render()
    stop('')
    $('export').removeAttribute('disabled')
  }
  worker.onerror = () => stop('解析进程中断，请缩小文件或换用较新浏览器。')
  worker.postMessage({ file: f, delimiter: f ? (sep === 'tab' ? '\t' : sep) : ',' })
}
$('load').onclick = () => file.click()
file.onchange = () => {
  const f = file.files?.[0]
  if (f) parse(f)
  file.value = ''
}
$('reset').onclick = () => parse()
$('cancel').onclick = () => stop('已取消。')
$('export').onclick = () => {
  if (report) save('columnscope.json', JSON.stringify(report, null, 2), 'application/json')
}
filter.onchange = render
document.ondragover = (e) => e.preventDefault()
document.ondrop = (e) => {
  e.preventDefault()
  if (e.dataTransfer?.files[0]) parse(e.dataTransfer.files[0])
}
parse()
