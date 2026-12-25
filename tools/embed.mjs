// 把录制文件打包进网页，这样双击 index.html 就能播放，不需要启动服务器。
// 用法：把录制放进 Examples 或 web/samples，然后在项目根目录运行 node tools/embed.mjs
// 程序的输入和输出写成 web/samples 下的 .in 和 .out，文件名与录制相同（去掉 .jsonl 或 .signals.json）。
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import '../web/js/engine/recording.js'

const root = fileURLToPath(new URL('..', import.meta.url))
const files = ['Examples', 'web/samples'].flatMap(dir => readdirSync(root + dir).filter(f => /\.jsonl?$/.test(f)).sort().map(name => ({ dir, name })))
const read = path => (existsSync(root + path) ? readFileSync(root + path, 'utf8').replace(/\r\n/g, '\n') : undefined)

const recordings = files.map(({ dir, name }, i) => {
  const raw = readFileSync(`${root}${dir}/${name}`, 'utf8'), base = name.replace(/(\.signals|\.compact)?\.jsonl?$/, '')
  const { actions, signals } = ACM.parse(raw) // 打不开的录制在这里就报错
  // 录制器的文件名以 UTC 时间开头，后面是一串 ID，下拉框里换成本地的日期和时间
  const [, ...utc] = /^(\d{4})-(\d\d)-(\d\d)T(\d\d)-(\d\d)/.exec(name)?.map(Number) ?? []
  const calls = signals.filter(s => s.kind === 'call').length
  const label = utc.length ? `示例 ${i + 1}（${localTime(utc)}）` : base + (calls ? '（含运行命令）' : '')
  console.log(`${label}  ${dir}/${name}  ${actions.length} 个编辑事件，${signals.length} 个附加事件`)
  return { name: label, raw, input: read(`web/samples/${base}.in`), output: read(`web/samples/${base}.out`) }
})

function localTime([year, month, day, hour, minute]) {
  const t = new Date(Date.UTC(year, month - 1, day, hour, minute)), two = n => String(n).padStart(2, '0')
  return `${two(t.getMonth() + 1)}-${two(t.getDate())} ${two(t.getHours())}:${two(t.getMinutes())}`
}

writeFileSync(root + 'web/js/recordings.js', `// 由 tools/embed.mjs 生成，不要手改\nACM.recordings = ${JSON.stringify(recordings, null, 2)}\n`)
