// src/cli.ts
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";

// src/core.ts
var modes = [",", ";", "	", "|"];
function sniff(head) {
  let quoted = false;
  const scores = modes.map(() => 0);
  for (const ch of head) {
    if (ch === '"') {
      quoted = !quoted;
      continue;
    }
    if (quoted) continue;
    if (ch === "\r" || ch === "\n") break;
    const p = modes.indexOf(ch);
    if (p >= 0) scores[p]++;
  }
  return modes[scores.indexOf(Math.max(...scores))];
}
var Csv = class {
  state = "plain";
  field = "";
  row = [];
  skipLF = false;
  first = true;
  record = 1;
  delimiter;
  emit;
  constructor(delimiter, emit) {
    if (!modes.includes(delimiter)) throw Error("\u65E0\u6548\u5206\u9694\u7B26");
    this.delimiter = delimiter;
    this.emit = emit;
  }
  flush(end) {
    this.row.push(this.field);
    this.field = "";
    this.state = "plain";
    if (this.row.length > 256) throw Error("\u5355\u884C\u8D85\u8FC7 256 \u5217");
    if (end) {
      this.emit(this.row);
      this.row = [];
      this.record++;
    }
  }
  push(chunk) {
    for (const ch of chunk) {
      if (this.first) {
        this.first = false;
        if (ch === "\uFEFF") continue;
      }
      if (this.skipLF) {
        this.skipLF = false;
        if (ch === "\n") continue;
      }
      if (this.state === "quote") {
        if (ch === '"') this.state = "after";
        else this.field += ch;
      } else if (ch === this.delimiter) this.flush(false);
      else if (ch === "\n" || ch === "\r") {
        this.flush(true);
        this.skipLF = ch === "\r";
      } else if (ch === '"' && this.state === "after") {
        this.field += '"';
        this.state = "quote";
      } else if (ch === '"' && this.field === "") this.state = "quote";
      else if (this.state === "after" || ch === '"')
        throw Error("\u7B2C " + this.record + " \u6761\u8BB0\u5F55\u7684\u5F15\u53F7\u683C\u5F0F\u9519\u8BEF");
      else this.field += ch;
      if (this.field.length > 65536) throw Error("\u5355\u5143\u683C\u8D85\u8FC7 65536 \u5B57\u7B26");
    }
  }
  finish() {
    if (this.state === "quote") throw Error("\u7B2C " + this.record + " \u6761\u8BB0\u5F55\u4E2D\u6709\u672A\u95ED\u5408\u7684\u5F15\u53F7");
    if (this.row.length || this.field !== "" || this.state === "after") this.flush(true);
  }
};
var families = ["\u6570\u503C", "\u65E5\u671F", "\u5E03\u5C14", "\u6587\u672C"];
function kind(v) {
  if (/^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(v) && Math.abs(Number(v)) < 1e100) return 0;
  if (/^\d{4}-\d\d-\d\d$/.test(v) && !isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v)
    return 1;
  if (/^(true|false)$/i.test(v)) return 2;
  return 3;
}
var Column = class {
  name;
  missing = 0;
  pad = 0;
  limited = false;
  counts = [0, 0, 0, 0];
  min = Infinity;
  max = -Infinity;
  mean = 0;
  m2 = 0;
  distinct = /* @__PURE__ */ new Map();
  examples = [[], [], [], [], []];
  constructor(name) {
    this.name = name;
  }
  add(raw, row) {
    const v = raw.trim();
    if (raw !== v) this.pad++;
    const i = v ? kind(v) : 4;
    if (this.examples[i].length < 4) this.examples[i].push({ row, val: raw.slice(0, 85) });
    if (!v) {
      this.missing++;
      return;
    }
    const n = ++this.counts[i];
    if (i === 0) {
      const x = Number(v), diff = x - this.mean;
      this.mean += diff / n;
      this.m2 += diff * (x - this.mean);
      this.min = Math.min(this.min, x);
      this.max = Math.max(this.max, x);
    }
    if (this.distinct.has(v)) this.distinct.set(v, this.distinct.get(v) + 1);
    else if (this.distinct.size < 512 && v.length <= 100) this.distinct.set(v, 1);
    else this.limited = true;
  }
  result() {
    const main = this.counts.indexOf(Math.max(...this.counts)), n = this.counts[0], valid = this.counts.reduce((a, b) => a + b, 0);
    return {
      name: this.name,
      missing: this.missing,
      pad: this.pad,
      types: families.map((name, i) => ({ name, n: this.counts[i] })),
      main: valid ? families[main] : "\u7A7A\u5217",
      mixed: valid - this.counts[main],
      numeric: n ? { min: this.min, max: this.max, mean: this.mean, sd: Math.sqrt(Math.max(0, this.m2 / n)) } : null,
      examples: this.examples.flatMap(
        (rows, i) => i === main ? [] : rows.map((r) => ({ ...r, type: families[i] ?? "\u7A7A\u503C" }))
      ),
      distinct: this.distinct.size,
      limited: this.limited,
      top: [...this.distinct].sort((a, b) => b[1] - a[1]).slice(0, 5)
    };
  }
};
var Profile = class {
  columns = [];
  rows = 0;
  bad = 0;
  otherWidths = [];
  warnings = [];
  read(row) {
    if (!this.columns.length) {
      const used = /* @__PURE__ */ new Set();
      this.columns = row.map((v, i) => {
        const name = v.trim();
        if (!name || used.has(name))
          this.warnings.push("\u7B2C " + (i + 1) + " \u5217" + (!name ? "\u6CA1\u6709\u5217\u540D" : "\u5217\u540D\u91CD\u590D"));
        used.add(name);
        return new Column(name.slice(0, 120) || "Column " + (i + 1));
      });
      return;
    }
    this.rows++;
    if (row.length !== this.columns.length) {
      this.bad++;
      if (this.otherWidths.length < 10) this.otherWidths.push({ row: this.rows + 1, width: row.length });
      return;
    }
    row.forEach((v, i) => this.columns[i].add(v, this.rows + 1));
  }
  result() {
    if (!this.columns.length) throw Error("\u6587\u4EF6\u4E3A\u7A7A\uFF0C\u8BF7\u68C0\u67E5\u5185\u5BB9");
    return {
      rows: this.rows,
      bad: this.bad,
      otherWidths: this.otherWidths,
      warnings: this.warnings,
      columns: this.columns.map((c) => c.result())
    };
  }
};

// src/cli.ts
var [file, ...opts] = process.argv.slice(2);
if (file === "--help")
  console.log("node dist/columnscope.mjs DATA.csv [--strict] [--delimiter=tab|comma|pipe|semi]");
else
  try {
    const seps = { tab: "	", comma: ",", pipe: "|", semi: ";" };
    if (!file || opts.some((x) => x !== "--strict" && !/^--delimiter=(tab|comma|pipe|semi)$/.test(x)))
      throw Error("\u8BF7\u4F7F\u7528 --help \u67E5\u770B\u53C2\u6570");
    const meta = await stat(file);
    if (!meta.isFile() || meta.size > 128 * 1024 * 1024) throw Error("\u8BF7\u4F7F\u7528\u4E0D\u8D85\u8FC7 128 MiB \u7684\u666E\u901A\u6587\u4EF6");
    const p = new Profile();
    const choice = opts.find((x) => x.startsWith("--delimiter="))?.slice(12);
    let csv;
    const decoder = new TextDecoder("utf-8", { fatal: true });
    for await (const chunk of createReadStream(file, { highWaterMark: 262144 })) {
      const s = decoder.decode(chunk, { stream: true });
      csv ??= new Csv(choice ? seps[choice] : sniff(s.slice(0, 65536)), (r2) => p.read(r2));
      csv.push(s);
    }
    csv?.push(decoder.decode());
    csv?.finish();
    const r = p.result();
    console.log(JSON.stringify(r, null, 2));
    if (opts.includes("--strict") && (r.bad || r.warnings.length || !r.rows || r.columns.some((c) => c.missing || c.mixed || c.pad)))
      process.exitCode = 2;
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
