// 引擎测试，不需要浏览器。在项目根目录运行：node --test tests/engine.test.mjs
// 移植到 Unity 后，这些用例可以逐条照搬，两边结果应当一致。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'

for (const name of ['recording', 'playback', 'highlight', 'editor-model', 'staging', 'terminal']) await import(`../web/js/engine/${name}.js`)
const { parse, merge, Playback, reduce, initialState } = globalThis.ACM

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const sha256 = text => createHash('sha256').update(text).digest('hex')
const examples = readdirSync(new URL('../Examples', import.meta.url)).filter(f => f.endsWith('.jsonl')).map(f => 'Examples/' + f)
const dec23 = 'web/samples/dec23.signals.json'
const recordings = [...examples, dec23].map(path => ({ path, recording: parse(read(path)) }))

// 从头逐个事件走一遍得到的全部状态，作为比对的基准
const statesOf = playback => {
  const states = [initialState(playback.recording)]
  for (const e of playback.timeline) states.push(reduce(states.at(-1), e))
  return states
}

test('示例回放到结尾，与录制器写下的结束标记一致', () => {
  for (const path of examples) {
    const raw = read(path), { finalText, warnings, partial } = parse(raw), playback = new Playback(parse(raw))
    const end = JSON.parse(raw.trimEnd().split('\n').at(-1))[4]
    playback.seek(playback.duration)
    assert.equal(playback.state.text, finalText)
    assert.equal(finalText.length, end.length)
    assert.equal(sha256(finalText), end.sha256)
    assert.equal(playback.state.caret, end.ranges[0].head)
    assert.deepEqual([partial, warnings], [false, []])
  }
})

test('README 第 7 节的验收值', () => {
  const raw = read(dec23), data = JSON.parse(raw), { actions, signals, finalText } = parse(raw), timeline = merge({ actions, signals })
  assert.equal(Buffer.byteLength(raw), 11403)
  assert.equal(data.ops.length, 135)
  assert.equal(actions.length, 330)
  assert.equal(actions.filter(a => a.kind !== 'cursor').length, 298)
  assert.equal(actions.filter(a => a.kind === 'cursor').length, 32)
  assert.deepEqual([data.signals.labels.length, data.signals.lists.length, signals.length], [181, 55, 138])
  assert.equal(timeline.length, 468)
  assert.deepEqual([finalText.length, actions.at(-1).anchor, actions.at(-1).caret], [373, 373, 373])
  assert.equal(sha256(finalText), 'fdfe3aa289a8d926f86cb91f4bfcab1dc2755ae8dba0fbc43b4eef20a4523b4f')
})

test('README 第 5 节的合并示例，时间倒退时只推迟播放时刻', () => {
  const file = (...events) => JSON.stringify({
    v: 1, lang: 'cpp', eol: 'LF', text: '',
    ops: [['run', 100, 'abc', [0, 100, 200]], ['edit', 400, 0, 3, 'abcd', 4, 4]],
    signals: { source: 'native', labels: ['abcd'], lists: [[0]], events },
  })
  const brief = raw => merge(parse(raw)).map(e => [e.at, e.eventAt, e.kind])
  assert.deepEqual(brief(file([150, 1, 'list', 0, 0], [350, 3, 'accept', 0, 0], [400, 4, 'close'])), [
    [100, 100, 'edit'], [150, 150, 'list'], [200, 200, 'edit'], [300, 300, 'edit'], [350, 350, 'accept'], [400, 400, 'edit'], [400, 400, 'close'],
  ])
  assert.deepEqual(brief(file([195, 2, 'list', 0, 0])).slice(1, 4), [[200, 200, 'edit'], [200, 195, 'list'], [300, 300, 'edit']])
})

test('拖到任意时刻，状态都与从头播放相同', () => {
  for (const { recording } of recordings) {
    const playback = new Playback(recording), states = statesOf(playback)
    for (let i = 0; i < 400; i++) {
      const time = (i * 7919) % (playback.duration + 1) // 来回跳跃的时刻
      playback.seek(time)
      assert.equal(playback.index, playback.timeline.filter(e => e.at <= time).length)
      assert.deepEqual(playback.state, states[playback.index])
    }
  }
})

test('按不同速度逐帧播放，不漏事件；跳过停顿只缩短空档', () => {
  for (const { recording } of recordings) {
    for (const [speed, skip] of [[0.5, false], [1, false], [4, false], [1, true], [4, true]]) {
      const playback = new Playback(recording)
      playback.seek(playback.duration / 2)
      playback.insertCall('code-runner.run')
      playback.seek(0)
      const states = statesOf(playback)
      // 应花的时间：总时长减去各段停顿里被快进掉的部分（14 倍速带过）
      const idle = Array.from(states, (_, i) => playback.idleSpan(i)).reduce((sum, span) => sum + (span ? span.to - span.from : 0), 0)
      const expected = playback.duration - (skip ? idle * (1 - 1 / 14) : 0)
      let spent = 0
      while (!playback.ended) {
        const before = playback.index
        playback.advance((1000 / 60) * speed, skip)
        spent += 1000 / 60
        assert.ok(playback.index >= before)
        assert.equal(playback.state.text, states[playback.index].text)
        assert.ok(spent < playback.duration / speed + 100, '播放没有结束')
      }
      assert.equal(playback.index, playback.timeline.length)
      assert.ok(idle > 0 && Math.abs(spent * speed - expected) < 1000 / 60 * speed + 1)
    }
  }
})

test('逐个事件前进再后退，经过同样的位置', () => {
  for (const { recording } of recordings) {
    const playback = new Playback(recording), path = [0]
    while (playback.index < playback.timeline.length) { playback.step(1); path.push(playback.index) }
    for (const index of path.toReversed().slice(1)) { playback.step(-1); assert.equal(playback.index, index) }
    playback.step(-1)
    assert.equal(playback.index, 0)
  }
})

test('插入的命令排在当前时刻，不影响文本', () => {
  const playback = new Playback(parse(read(examples[0])))
  playback.seek(30000.6)
  const { text } = playback.state, { length } = playback.timeline, { finalText } = playback.recording
  playback.insertCall('cph.runTestCases')
  assert.equal(playback.timeline.length, length + 1)
  assert.equal(playback.state.text, text)
  assert.equal(playback.state.saved, text) // CPH 运行前会保存文件
  assert.deepEqual(playback.state.calls.map(c => c.command), ['cph.runTestCases'])
  assert.ok(playback.timeline.every((e, i, all) => !i || e.at >= all[i - 1].at))
  playback.advance(playback.duration, false)
  assert.equal(playback.state.text, finalText)
  assert.equal(playback.caretRoute().length, length + 2)
})

test('着色覆盖每个可见字符，切成行之后内容不变', () => {
  for (const { recording } of recordings) for (const { text } of statesOf(new Playback(recording))) {
    const { tokens } = ACM.highlight(text, 'cpp'), lines = ACM.splitLines(text)
    let at = 0
    for (const t of tokens) {
      assert.ok(t.from >= at && t.to > t.from)
      assert.equal(text.slice(at, t.from).trim(), '', '有字符没有着色')
      at = t.to
    }
    assert.equal(text.slice(at).trim(), '')
    ACM.colorLines(text, lines, tokens).forEach((runs, i) => assert.equal(runs.map(r => r.text).join(''), lines[i].text))
  }
})

test('着色分类', () => {
  const text = '#include <map>\n// 注释\nstruct P { int x; };\nint add(int a, const P& p) { return a + p.x; }\nint main() { cout << "a\\n" << add(1, {}); }'
  const { tokens, functions } = ACM.highlight(text, 'cpp')
  const type = (word, nth = 0) => tokens.filter(t => text.slice(t.from, t.to) === word)[nth]?.type
  assert.deepEqual(['#', 'include', '// 注释', 'struct', 'P', 'int', 'return', 'cout', '"a', '\\n', '1'].map(w => type(w)),
    ['control', 'control', 'comment', 'storage', 'type', 'storage', 'control', 'variable', 'string', 'escape', 'number'])
  assert.deepEqual([type('add'), type('a'), type('a', 1), type('p'), type('x', 1), type('<<')], ['function', 'param', 'param', 'param', 'variable', 'function'])
  assert.deepEqual(functions.map(f => f.name), ['add', 'main'])
})

test('CRLF 的行列换算', () => {
  const lines = ACM.splitLines('ab\r\n\r\n\tc')
  assert.deepEqual(lines, [{ from: 0, text: 'ab' }, { from: 4, text: '' }, { from: 6, text: '\tc' }])
  assert.deepEqual([0, 2, 3, 4, 6, 8].map(offset => ACM.locate(lines, offset)).map(p => [p.line, p.column]), [[0, 0], [0, 2], [0, 2], [1, 0], [2, 0], [2, 2]])
  assert.equal(ACM.visualColumn('\tc', 2), 5)
  assert.equal(ACM.visualColumn('ab\tc', 4), 5)
})

test('缩进参考线与括号匹配', () => {
  const text = 'int f() {\n    if (x) {\n        y();\n\n    }\n}', lines = ACM.splitLines(text)
  const levels = ACM.indentLevels(lines)
  assert.deepEqual(levels, [0, 1, 2, 2, 1, 0])
  assert.deepEqual(ACM.activeGuide(levels, 2), { from: 2, to: 3, level: 2 })
  assert.deepEqual(ACM.activeGuide(levels, 0), { from: 1, to: 4, level: 1 })
  assert.equal(ACM.activeGuide([0, 0], 0), null)

  const { brackets } = ACM.highlight(text, 'cpp'), pair = offset => ACM.matchBracket(brackets, offset)?.toSorted((a, b) => a - b).map(i => text[i]).join('')
  const open = text.indexOf('{'), close = text.lastIndexOf('}')
  assert.deepEqual(ACM.matchBracket(brackets, open), [open, close])
  assert.deepEqual(ACM.matchBracket(brackets, close + 1), [close, open])
  assert.equal(pair(text.indexOf('y()') + 2), '()')
  assert.deepEqual(ACM.matchBracket(brackets, text.indexOf('y')), [text.indexOf('{', open + 1), text.indexOf('}')]) // 没贴着括号时取最内层
  assert.equal(ACM.matchBracket(brackets, 1), null)
})

test('候选的匹配字符与图标', () => {
  assert.deepEqual(ACM.matchLabel('syn', 'sync_with_stdio'), [[0, 3]])
  assert.deepEqual(ACM.matchLabel('nptr', 'nullptr'), [[0, 1], [4, 7]])
  assert.deepEqual(ACM.matchLabel('xyz', 'cout'), [])
  const rows = (text, items) => ACM.suggestRows(text, { items, focus: 0, caret: text.length, query: /\w*$/.exec(text)[0] }, new Map()).map(r => r.kind)
  assert.deepEqual(rows('#include <bi', ['bits', 'bits.h', 'bit']), ['folder', 'header', 'file'])
  assert.deepEqual(rows('  re', ['return', 'result_of', 'return']), ['keyword', 'class', 'snippet'])

  // 文档里定义过的函数，打完整个名字之后图标也不变
  const text = 'void solve() {}\nint main() { int cnt; solve', { tokens } = ACM.highlight(text, 'cpp'), kinds = ACM.documentKinds(text, tokens, text.length)
  assert.deepEqual([kinds.get('solve'), kinds.get('cnt')], ['function', 'variable'])
})

test('任何窗口大小下，滚动后光标都看得见', () => {
  for (const { recording } of recordings) for (const [width, height] of [[900, 500], [300, 190], [200, 60]]) {
    const route = new Playback(recording).caretRoute(), view = { width, height, lineHeight: 19, charWidth: 7.7 }
    ACM.scrollTrack(route, view).forEach(({ top, left }, i) => {
      const y = route[i].line * 19, x = route[i].column * 7.7
      assert.ok(top >= 0 && left >= 0)
      assert.ok(y >= top && y + 19 <= top + height + .001, `第 ${i} 个事件之后光标在画面外`)
      assert.ok(x >= left && x <= left + width)
    })
  }
})

test('CPH 的演出阶段', () => {
  const stage = { ...ACM.STAGE_DEFAULTS }, run = [{ command: 'cph.runTestCases', at: 1000 }], phase = (time, result) => ACM.judgeView(run, time, { ...stage, result }).phase
  assert.equal(ACM.judgeView([], 0, stage), null)
  assert.equal(ACM.judgeView([{ command: 'cph.judgeView.focus', at: 0 }], 10, stage).phase, 'idle')
  assert.deepEqual([1000, 2099, 2100, 9000].map(t => phase(t, 'pass')), ['compiling', 'compiling', 'running', 'done'])
  assert.equal(phase(9000, 'compile-error'), 'compile-error')
  assert.deepEqual(ACM.judgeView(run, 9000, { ...stage, result: 'wrong' }).cases.map(c => c.status), ['passed', 'passed', 'failed'])
  assert.equal(ACM.judgeView(run, 9000, stage).passed, 3)
})

test('由路径得到文件名、提示符和 Code Runner 的命令', () => {
  const scene = (path, change, lang = 'cpp') => ACM.sceneOf({ ...ACM.STAGE_DEFAULTS, path, ...change }, lang)
  const prompt = (...args) => scene(...args).prompt.map(r => r.text).join('')

  assert.equal(scene('/home/acm/contest/A.cpp').command, 'cd "/home/acm/contest/" && g++ -std=c++20 A.cpp -o A && "/home/acm/contest/"A')
  assert.equal(scene('/home/li/cf/1900/B.cc', { std: 'c++17' }).command, 'cd "/home/li/cf/1900/" && g++ -std=c++17 B.cc -o B && "/home/li/cf/1900/"B')
  const { file, stem, workspace, binary } = scene('/home/li/cf/1900/B.cc')
  assert.deepEqual([file, stem, workspace, binary], ['B.cc', 'B', '1900', 'B'])

  assert.deepEqual(['/home/li/cf/A.cpp', '~/cf/A.cpp', '/home/li/A.cpp', '/root/A.cpp', '/mnt/d/code/A.cpp', '/A.cpp'].map(p => prompt(p)),
    ['li@ubuntu:~/cf$ ', 'acm@ubuntu:~/cf$ ', 'li@ubuntu:~$ ', 'root@ubuntu:~# ', 'acm@ubuntu:/mnt/d/code$ ', 'acm@ubuntu:/$ '])
  // 只写文件夹时用默认文件名，扩展名与录制的语言不符时换成对的
  assert.deepEqual(['/home/li/cf', '/home/li/cf/', '~', '//home//li/x.py'].map(p => scene(p).command.match(/"(.*?)" .* (\S+) -o/).slice(1).join('')),
    ['/home/li/cf/A.cpp', '/home/li/cf/A.cpp', '/home/acm/A.cpp', '/home/li/x.cpp'])
  assert.equal(scene('/home/li/A.cpp', {}, 'python').command, 'python3 -u "/home/li/A.py"')
  for (const bad of ['', '  ', 'A.cpp', 'contest/A.cpp', 'd:\\contest\\A.cpp', 'D:/contest/A.cpp', '~li/A.cpp']) assert.equal(scene(bad), null, bad)
})

// 终端里的文字，一行一项
const screenOf = (playback, columns = 200) => {
  const view = ACM.terminalAt(playback.state.calls, playback.time)
  return view && ACM.wrapTerminal(view.writes, columns).rows.map(row => row.map(r => r.text).join(''))
}
const COMMAND = 'acm@ubuntu:~/contest$ cd "/home/acm/contest/" && g++ -std=c++20 A.cpp -o A && "/home/acm/contest/"A', PROMPT = 'acm@ubuntu:~/contest$ '
const ending = dec23 => new Playback(parse(read(dec23)), { ...ACM.STAGE_DEFAULTS, input: '3\n12 5\n', output: 'Hello\nWorld' })

test('终端里依次出现命令、输入和输出', () => {
  const playback = ending(dec23), { at, script } = playback.timeline.at(-1), after = ms => { playback.seek(at + ms); return screenOf(playback) }
  assert.equal(playback.timeline.at(-1).command, 'code-runner.run')
  playback.seek(at - 1)
  assert.deepEqual([screenOf(playback), playback.state.focus], [null, 'editor'])
  assert.deepEqual(after(0), ['']) // 终端刚打开
  assert.equal(playback.state.focus, 'terminal')
  assert.equal(playback.state.saved, playback.state.text) // 运行前会保存
  assert.deepEqual(after(300), [COMMAND, ''])
  assert.deepEqual(after(1849), [COMMAND, ''])
  assert.deepEqual(after(1850), [COMMAND, '3'])
  assert.deepEqual(after(script.end - 1).slice(0, 3), [COMMAND, '3', '12 5'])
  assert.deepEqual(after(script.end), [COMMAND, '3', '12 5', 'Hello', 'World', PROMPT])

  // 时刻只增不减，输入是一个字一个字敲的，长输入一次粘贴
  assert.ok(script.writes.every((w, i, all) => !i || w.at >= all[i - 1].at))
  const typed = input => ACM.runScript({ ...playback.stage, input }, playback.scene, '', true).writes.length
  assert.deepEqual([typed(''), typed('3'), typed('12 5\n3'), typed('9 '.repeat(50))], [4, 6, 11, 6])
  assert.ok(playback.duration >= at + script.end + 1500)
})

test('同一个终端里连续运行，之前的内容保留', () => {
  const playback = ending(dec23)
  playback.seek(playback.duration)
  playback.insertCall('code-runner.run')
  playback.seek(playback.duration)
  const once = [COMMAND, '3', '12 5', 'Hello', 'World']
  assert.deepEqual(screenOf(playback), [...once, ...once, PROMPT])
  assert.deepEqual(ACM.terminalAt(playback.state.calls, playback.time).status, ['passed', 'passed'])
  playback.setStage({ ...playback.stage, result: 'compile-error' })
  playback.seek(playback.duration)
  assert.deepEqual(ACM.terminalAt(playback.state.calls, playback.time), { ...ACM.terminalAt(playback.state.calls, playback.time), status: ['failed', 'failed'], built: false })
})

test('程序运行时，编辑器的事件等它结束，彼此的间隔不变', () => {
  for (const path of examples) {
    const playback = new Playback(parse(read(path)), { ...ACM.STAGE_DEFAULTS, input: '3' }), before = playback.timeline.map(e => e.at)
    playback.seek(20000.4)
    const { index } = playback, { text } = playback.state
    playback.insertCall('code-runner.run')
    const run = playback.timeline[index], rest = playback.timeline.slice(index + 1), end = run.at + run.script.end
    assert.deepEqual([run.at, run.manual, playback.time, playback.state.text], [20000, true, 20000, text])
    assert.deepEqual(playback.timeline.slice(0, index).map(e => e.at), before.slice(0, index))
    assert.ok(rest.filter(e => !['save', 'close'].includes(e.kind)).every(e => e.at >= end + 1500))
    const delays = rest.map((e, i) => e.at - before[index + i])
    assert.ok(delays.every((d, i) => !i || d >= delays[i - 1]) && new Set(delays.filter(Boolean)).size === 1)
    assert.equal(playback.idleSpan(index + 1), null) // 演出期间不快进

    // 改设置、移除命令，都停在原来的位置
    playback.seek(rest[60].at + 5)
    const spot = playback.state.text, place = playback.index, since = () => playback.time - playback.timeline[place - 1].at, waited = since()
    playback.setStage({ ...playback.stage, input: '1 2 3 4 5 6 7 8 9' })
    assert.deepEqual([playback.index, playback.state.text, since()], [place, spot, waited])
    playback.clearCalls()
    assert.deepEqual([playback.state.text, playback.timeline.map(e => e.at)], [spot, before])
  }
})

test('运行途中插入的命令排到程序结束之后', () => {
  const playback = new Playback(parse(read(examples[0])))
  playback.seek(20000)
  playback.insertCall('code-runner.run')
  playback.advance(500, false)
  playback.insertCall('cph.runTestCases')
  const [run, judge] = playback.timeline.filter(e => e.kind === 'call')
  assert.ok(judge.at >= run.at + run.script.end)
  assert.deepEqual([playback.time, playback.state.focus], [judge.at, 'editor'])
  assert.ok(playback.timeline.every((e, i, all) => !i || e.at >= all[i - 1].at))
})

test('编译错误与 g++ 的格式、配色一致', () => {
  const text = '#include <bits/stdc++.h>\r\nusing namespace std;\r\n\r\nint main() {\r\n    while (true) {\r\n        return 0;'
  const message = ACM.STAGE_DEFAULTS.compileError('A.cpp', text)
  assert.deepEqual(message.split('\n'), [
    'A.cpp: In function ‘int main()’:',
    'A.cpp:6:18: error: expected ‘}’ at end of input',
    '    6 |         return 0;',
    '      |                  ^',
    'A.cpp:5:18: note: to match this ‘{’',
    '    5 |     while (true) {',
    '      |                  ^',
  ])
  const stage = { ...ACM.STAGE_DEFAULTS, result: 'compile-error' }, { writes, failed, built } = ACM.runScript(stage, ACM.sceneOf(stage, 'cpp'), text, false)
  const { runs } = writes[1], styled = style => runs.filter(r => r.style === style).map(r => r.text)
  assert.deepEqual([failed, built, runs.map(r => r.text).join('')], [true, null, message + '\n'])
  assert.deepEqual(styled('failure'), ['error: ', '^'])
  assert.deepEqual(styled('notice'), ['note: ', '{', '^'])
  assert.deepEqual(styled('bold'), ['A.cpp:', 'int main()', 'A.cpp:6:18:', '}', 'A.cpp:5:18:', '{'])
  // 没有代码、没有括号时也不出错
  for (const odd of ['', '\n', 'int x;', '}']) assert.match(ACM.STAGE_DEFAULTS.compileError('A.cpp', odd), /^A\.cpp:1:\d+: error: /)
})

test('终端折行：全角字符占两格，光标停在最后一格', () => {
  const wrap = (text, columns) => ACM.wrapTerminal([{ runs: [{ text }] }], columns), rows = (...args) => wrap(...args).rows.map(row => row.map(r => r.text).join(''))
  assert.deepEqual(rows('abcdefgh', 3), ['abc', 'def', 'gh'])
  assert.deepEqual(rows('a中文b', 4), ['a中', '文b'])
  assert.deepEqual(rows('ab\n\nc', 10), ['ab', '', 'c'])
  assert.deepEqual(rows('a\tb', 20), ['a       b'])
  assert.deepEqual([wrap('abc', 3).cursor, wrap('abcd', 3).cursor, wrap('中', 9).cursor, wrap('a\n', 9).cursor], [{ row: 0, column: 2 }, { row: 1, column: 1 }, { row: 0, column: 2 }, { row: 1, column: 0 }])
})

test('命令滚出画面后固定在顶端，下一条命令上来时让位', () => {
  const run = lines => [{ kind: 'prompt', runs: [{ text: '$ ' }] }, { kind: 'command', runs: [{ text: 'run\n' }] }, { runs: [{ text: 'x\n'.repeat(lines) }] }]
  const layout = ACM.wrapTerminal([...run(6), ...run(3), { kind: 'prompt', runs: [{ text: '$ ' }] }], 40) // 提示符在第 0、7、11 行
  assert.deepEqual(layout.prompts, [{ row: 0, height: 1 }, { row: 7, height: 1 }, { row: 11, height: 0 }])
  const sticky = top => ACM.stickyCommand(layout, top, 10)
  assert.deepEqual([0, 7, 11].map(sticky), [null, null, null])
  assert.deepEqual(sticky(3), { from: 0, count: 1, cut: false, up: 0 })
  assert.deepEqual(sticky(6), { from: 0, count: 1, cut: false, up: 0 })
  assert.deepEqual(sticky(8), { from: 7, count: 1, cut: false, up: 0 })
  // 折成多行的命令最多占四成高度，放不下的截断；下一条命令靠近时上移
  const long = ACM.wrapTerminal([{ kind: 'prompt', runs: [{ text: '$ ' }] }, { kind: 'command', runs: [{ text: 'c'.repeat(58) + '\n' }] }, { runs: [{ text: 'x\nx\n' }] }, { kind: 'prompt', runs: [{ text: '$ ' }] }], 10)
  assert.deepEqual(long.prompts, [{ row: 0, height: 6 }, { row: 8, height: 0 }])
  assert.deepEqual([ACM.stickyCommand(long, 1, 10), ACM.stickyCommand(long, 6, 10)], [{ from: 0, count: 4, cut: true, up: 0 }, { from: 0, count: 4, cut: true, up: 2 }])
  assert.equal(ACM.stickyCommand(long, 6, 2), null)
})

test('打不开的文件给出原因', () => {
  const file = data => JSON.stringify({ v: 1, lang: 'cpp', eol: 'LF', text: '', ops: [], ...data })
  const edit = (at, ...rest) => ['edit', at, ...rest]
  for (const [raw, reason] of [
    ['', /空的/],
    ['hello', /不是有效的 JSON/],
    ['{"seq":0,"type":"start"}\n{"seq":1}', /旧版 JSONL/],
    [file({ v: 2 }), /v 为 1/],
    [file({ eol: 'CR' }), /eol/],
    [file({ ops: [edit(5, 0, 0, 'a', 1, 1), edit(5, 1, 0, 'b', 2, 2)] }), /严格递增/],
    [file({ ops: [edit(5, 3, 0, 'a', 1, 1)] }), /超出文本/],
    [file({ ops: [edit(5, 0, 0, 'a', 9, 9)] }), /光标超出文本/],
    [file({ ops: [['run', 5, 'ab', [0]]] }), /run/],
    [file({ ops: [['jump', 5]] }), /未知操作 jump/],
    [file({ signals: { labels: [], lists: [], events: [[1, 0, 'list', 0]] } }), /lists 没有第 0 项/],
    ['[0,"b",1,{}]', /不是 v2/],
  ]) assert.throws(() => parse(raw), reason)
  assert.throws(() => merge(parse(file({ signals: { labels: [], lists: [], events: [[1, 4, 'close']] } }))), /n 越界/)
})

test('中断的原始录制可以预览，并标为不完整', () => {
  const lines = read(examples[0]).trimEnd().split('\n')
  const { partial, warnings, actions } = parse([...lines.slice(0, 80), lines[80].slice(0, 5)].join('\n'))
  assert.equal(partial, true)
  assert.equal(warnings.length, 2)
  assert.ok(actions.length > 10)
})
