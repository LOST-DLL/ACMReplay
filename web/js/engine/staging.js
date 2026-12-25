// 运行类命令的演出：录制只记录“调用了什么命令”，画面和结果由设置和编排决定。
// 这里是全部设置的默认值和 CPH 面板；Code Runner 在终端里的过程见 terminal.js。
// 输入是命令列表和当前时间，输出是面板此刻该显示的内容，因此也能随意拖动。
;(ACM => {
  const TIMING = { compile: 1100, firstCase: 250, perCase: 330 }

  // 接入游戏后，这些都由关卡给出
  const DEFAULTS = {
    result: 'pass', // 'pass' 全部通过 | 'wrong' 最后一组答案错误 | 'compile-error' 编译失败
    cases: [15, 14, 31], // 各组测试点的用时（毫秒）
    failure: { input: '3\n1 2 3', expected: 'YES', received: 'NO' }, // 答案错误时展开显示的内容
    compileError: missingBrace,

    // Code Runner：源文件路径、C++ 版本、在终端里敲的输入、程序的输出
    path: '/home/acm/contest/A.cpp',
    std: 'c++20',
    input: '',
    output: '',
    user: 'acm', // 提示符里的用户名。路径在 /home/某人 下时用路径里的
    host: 'ubuntu',
  }

  // 占位的编译错误，格式与 g++ 一致，位置取自运行时的代码
  function missingBrace(file, text) {
    const lines = text.trimEnd().split(/\r?\n/), open = []
    let brace = null
    lines.forEach((line, row) => {
      for (let column = 0; column < line.length; column++) {
        if (line[column] === '{') open.push({ row, column })
        if (line[column] === '}') brace = open.pop() ?? brace
      }
    })
    brace = open.at(-1) ?? brace // 没配上的左括号；都配上了就用最后一个函数的
    const excerpt = (row, column) => [`${String(row + 1).padStart(5)} | ${lines[row]}`, `      | ${' '.repeat(column)}^`]
    const inside = brace && lines.slice(0, brace.row + 1).findLast(line => /^\w.*\)\s*\{?$/.test(line))
    const end = lines.length - 1
    return [
      ...(inside ? [`${file}: In function ‘${inside.replace(/\s*\{?$/, '')}’:`] : []),
      `${file}:${end + 1}:${lines[end].length + 1}: error: expected ‘}’ at end of input`, ...excerpt(end, lines[end].length),
      ...(brace ? [`${file}:${brace.row + 1}:${brace.column + 1}: note: to match this ‘{’`, ...excerpt(brace.row, brace.column)] : []),
    ].join('\n')
  }

  // CPH 面板。没有被打开过时返回 null。
  function judgeView(calls, time, { result, cases } = DEFAULTS) {
    const shown = calls.some(c => c.command.startsWith('cph.'))
    if (!shown) return null
    const run = calls.findLast(c => /^cph\.(runTestCases|compileWithoutRunning)$/.test(c.command))
    const idle = cases.map(() => ({ status: 'idle' }))
    if (!run) return { phase: 'idle', cases: idle, passed: 0 }
    const t = time - run.at
    if (t < TIMING.compile) return { phase: 'compiling', cases: idle, passed: 0 }
    if (result === 'compile-error') return { phase: 'compile-error', cases: idle, passed: 0, text: run.text }
    if (run.command === 'cph.compileWithoutRunning') return { phase: 'idle', cases: idle, passed: 0 }
    const rows = cases.map((ms, i) => {
      const from = TIMING.compile + i * TIMING.perCase, to = from + TIMING.firstCase + ms
      if (t < to) return { status: 'running' }
      return { status: result === 'wrong' && i === cases.length - 1 ? 'failed' : 'passed', ms }
    })
    const done = rows.every(r => r.ms)
    return { phase: done ? 'done' : 'running', cases: rows, passed: rows.filter(r => r.status === 'passed').length }
  }

  Object.assign(ACM, { judgeView, STAGE_DEFAULTS: DEFAULTS })
})((globalThis.ACM ??= {}))
