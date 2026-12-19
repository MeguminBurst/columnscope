# ColumnScope

[下载 v0.1.0](https://github.com/MeguminBurst/columnscope/releases/tag/v0.1.0)　·　下载单个 HTML 后可在本地浏览器离线打开。源码与预构建版本包含在 ZIP 文件中。

Offline CSV profiler with a streaming parser, a cancellable browser worker and a Node.js quality gate.

![示例数据质量报告](docs/preview.jpg)

双击 `dist/ColumnScope.html`。从海岸气象示例的 2,400 条记录开始，查看异常列宽、数值离散程度、缺失比例和异类样本。可拖入自己的 UTF-8 文本。浏览器在本地读取，取消或失败保留上一份成功的报告。可导出 JSON，分享前注意报告含列名、观测值和原始片段。

## 自动检查

使用 Node.js 24.14 或更高版本。预构建 CLI 不需要安装依赖。

```sh
node dist/columnscope.mjs examples/valid.tsv --strict --delimiter=tab
node dist/columnscope.mjs examples/harbour.csv --strict
```

第一条命令返回 0，第二条返回 2。默认只要成功分析就返回 0。启用 `--strict` 后，只有表头、空白或重复列名、列数异常、缺失值、首尾空白或混合类型都将使检查返回 2。参数、编码或解析错误返回 1。`--delimiter` 接受 tab、comma、pipe、semi。

## 处理模型

- 以 256 KiB 块解码。状态机跨块保留引号、双引号转义、CRLF 和字段内容。允许被引号包围的多行字段。首行总是表头，自动识别仅使用文件开头约 64 KiB 的第一条记录，必要时手动指定。
- 仅分析列宽等于表头宽度的记录。其余记录单独计数并展示前 10 个位置。记录号含表头，遇到多行字段时不同于物理行号。去除首尾空白后再判断空值与类型，空白差异也单独计数。
- 类型按数值、ISO 日期、布尔、文本的出现次数选择，多数相同时按上述顺序。前导零标识符视为文本。数值以浮点数计算，用 Welford 在线算法计算总体标准差。绝对值达到 1e100 的值按文本处理。文本与数字并存并不一定是错误。
- 每列仅追踪先遇到的 512 种长度不超过 100 字符的值。达到限制后不同值数量是下界，频次列表只涵盖已追踪值。每种异常类型最多保留 4 个样本。文件上限 128 MiB、单条记录最多 256 列、每个字段最多 65,536 个 UTF-16 单元。解析器对不规范引号直接报错。

## 开发

```sh
npm ci
npm run verify
npm run format:check
```

测试含 320 组固定种子的随机 CSV 往返、分块边界、异常记录、CLI 退出码和离线浏览器用例。需要本机 Chrome 或兼容 Chromium，可通过 `CHROME_PATH` 指定浏览器路径。

MIT · v0.1.0
