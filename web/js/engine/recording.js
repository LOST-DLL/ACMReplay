// 读取录制文件，得到统一的内存结构，再把编辑轨和附加轨合并成一条时间线。
// 纯数据处理，不依赖界面。移植到 Unity 时对应一个 C# 静态类。
//
// 支持两种文件：
//   .signals.json / .compact.json   根目录 README 描述的演出格式
//   .jsonl                          录制器写出的原始 v2 日志，即 Examples 里的文件
;(ACM => {
  const LIMITS = { events: 10000, text: 65536, time: 86400000, inserted: 524288 }
  const COMMANDS = new Set([
    'cph.runTestCases', 'cph.compileWithoutRunning', 'cph.judgeView.focus', 'cph.submitToCodeForces',
    'code-runner.run', 'code-runner.stop', 'code-runner.runCustomCommand', 'code-runner.runByLanguage',
  ])

  const isIndex = n => Number.isSafeInteger(n) && n >= 0
  const need = (ok, message) => { if (!ok) throw Error(message) }
  const splice = (text, e) => text.slice(0, e.offset) + e.insert + text.slice(e.offset + e.remove)
  const samePoint = (a, b) => a.anchor === b.anchor && a.caret === b.caret

  function parse(raw) {
    const body = raw.replace(/^\uFEFF/, '').trim()
    need(body, '文件是空的')
    let rec
    if (body.startsWith('[')) rec = fromJournal(body)
    else {
      let data
      try { data = JSON.parse(body) } catch {
        need(!/^\{"seq":0,/.test(body), '这是旧版 JSONL。请先用录制器转换：node tools/take.cjs 旧文件 shrink 新文件')
        throw Error('不是有效的 JSON')
      }
      rec = fromSignals(data)
    }
    verify(rec)
    return rec
  }

  // ---- 演出格式 .signals.json（README 第 1~4 节）------------------------------

  function fromSignals(data) {
    need(data?.v === 1 && typeof data.text === 'string' && Array.isArray(data.ops), '需要 v 为 1 的演出数据')
    need(['LF', 'CRLF'].includes(data.eol), 'eol 只能是 LF 或 CRLF')
    const [anchor, caret] = data.sel ?? [data.text.length, data.text.length]
    return {
      lang: data.lang, eol: data.eol, partial: !!data.partial, warnings: [],
      initial: { text: data.text, anchor, caret },
      actions: expandOps(data.ops, anchor, caret),
      signals: data.signals ? expandSignals(data.signals) : [],
    }
  }

  // run 展开成逐字插入，其余操作原样搬过来（README 3.1）
  function expandOps(ops, anchor, caret) {
    const actions = []
    ops.forEach((op, i) => {
      const [kind, at] = op
      if (kind === 'run') {
        const [, , content, times] = op
        need(anchor === caret, `ops[${i}]：run 开始前不能有选区`)
        need(/^[ -~]+$/.test(content) && times?.length === content.length && times[0] === 0, `ops[${i}]：run 的内容与时间数组不匹配`)
        for (let k = 0; k < content.length; k++) {
          const offset = caret + k
          actions.push({ at: at + times[k], kind: 'edit', offset, remove: 0, insert: content[k], anchor: offset + 1, caret: offset + 1 })
        }
      } else if (kind === 'cursor') {
        actions.push({ at, kind, anchor: op[2], caret: op[3] })
      } else {
        need(['edit', 'undo', 'redo'].includes(kind), `ops[${i}]：未知操作 ${kind}`)
        actions.push({ at, kind, offset: op[2], remove: op[3], insert: op[4], anchor: op[5], caret: op[6] })
      }
      ;({ anchor, caret } = actions.at(-1))
    })
    return actions
  }

  // 把字典下标换成候选文字（README 第 4 节）
  function expandSignals({ labels, lists, events }) {
    const label = id => { need(typeof labels[id] === 'string', `signals.labels 没有第 ${id} 项`); return labels[id] }
    return events.map(([at, n, kind, a, b], i) => {
      if (kind === 'list') {
        need(Array.isArray(lists[a]), `signals.lists 没有第 ${a} 项`)
        return { at, n, kind, items: lists[a].map(label), focus: b ?? null }
      }
      if (kind === 'focus') return { at, n, kind, focus: a ?? null }
      if (kind === 'accept') return { at, n, kind, focus: a ?? null, label: label(b) }
      if (kind === 'close') return { at, n, kind }
      if (kind === 'call') return { at, n, kind, command: a }
      throw Error(`signals.events[${i}]：未知事件 ${kind}`)
    })
  }

  // ---- 原始日志 .jsonl v2 ------------------------------------------------------
  // 规则与录制器 src/take.ts 的 convert() 和 pack() 一致，只多保留了一种事件：保存。
  // 每行的 SHA-256 不在这里复查，需要时用录制器的 tools/verify.cjs。

  function fromJournal(raw) {
    const warnings = [], rows = readRows(raw, warnings), head = rows[0][3]
    const toPoint = d => {
      const r = d.ranges[d.mainIndex ?? 0]
      return { anchor: r.anchor, caret: r.head }
    }
    const initial = { text: head.text, ...toPoint(head) }
    const actions = [], signals = []
    let text = initial.text, clock = 0, pending = null, menu = null, ended = false

    const last = () => actions.at(-1) ?? initial
    const stamp = t => (clock = Math.max(t, clock + 1)) // 编辑轨时间严格递增
    const signal = (t, kind, data) => signals.push({ at: t, n: actions.length, kind, ...data })

    // 选区事件：要么是刚才那次编辑的落点，要么是一次独立的光标移动
    const land = (t, p, version, origin, final) => {
      if (pending) {
        const { action, before } = pending
        const near = pending.pair && t - pending.t <= 100 && (version === undefined || version === pending.version)
        if (final || samePoint(action, p) || (near && isAutoClose(before, action, origin, p))) Object.assign(action, p)
        pending = null
      }
      if (!samePoint(p, last())) actions.push({ at: stamp(t), kind: 'cursor', ...p })
    }

    for (const [t, code, ...args] of rows.slice(1)) {
      if (ended) { warnings.push('结束标记之后还有内容，已忽略'); break }
      const d = isObject(args[0]) ? args[0] : unpack(code, args)
      if (code === 'x') { warnings.push('录制中途发生过全文同步，只保留同步之前的部分'); break }
      else if (code === 'e') {
        const before = last(), many = d.changes.length > 1
        const { after, ...change } = mergeChanges(text, d.changes, before.caret)
        text = after
        const action = { at: stamp(t), kind: ['undo', 'redo'].includes(d.origin) ? d.origin : 'edit', ...change }
        if (d.ranges) Object.assign(action, toPoint(d))
        actions.push(action)
        pending = d.ranges ? null : { action, before, t, version: d.version, pair: !many && !/paste|drop|complete/.test(d.origin ?? '') }
      }
      else if (code === 's') land(t, toPoint(d), d.version, d.origin)
      else if ('lha'.includes(code)) {
        if (d.items) {
          menu = { id: d.listId, items: d.items }
          signal(t, 'list', { items: d.items, focus: d.index })
        }
        const live = menu?.id === d.listId
        if (code === 'a') signal(t, 'accept', { focus: live && menu.items[d.index] === d.label ? d.index : null, label: d.label })
        else if (code === 'h' && live) signal(t, 'focus', { focus: d.index })
      }
      else if (code === 'c') { if (menu?.id === d.listId) { signal(t, 'close'); menu = null } }
      else if (code === 'i') { if (COMMANDS.has(d.command)) signal(t, 'call', { command: d.command }) }
      else if (code === 'z') {
        ended = true
        if (d.ranges) land(t, toPoint(d), undefined, undefined, true)
        need(d.length === text.length, `回放后的文本长度是 ${text.length}，录制记录的是 ${d.length}`)
      }
      else if (!'vu'.includes(code)) {
        if (pending) pending.pair = false
        if (code === 'p') signal(t, 'save')
      }
    }
    if (!ended) warnings.push('没有读到结束标记，只能预览')
    return { lang: head.language, eol: head.eol === 'CRLF' ? 'CRLF' : 'LF', partial: warnings.length > 0, warnings, initial, actions, signals }
  }

  const isObject = x => x && typeof x === 'object' && !Array.isArray(x)

  function readRows(raw, warnings) {
    const rows = []
    for (const [i, line] of raw.split(/\r?\n/).entries()) {
      let row
      try { row = JSON.parse(line) } catch { warnings.push(`第 ${i + 1} 行损坏或截断，只保留此前的内容`); break }
      need(Array.isArray(row) && isIndex(row[0]) && typeof row[1] === 'string', `第 ${i + 1} 行不是有效的录制事件`)
      if (row[1] === 'z') need(row[2] === i + 1, `录制缺行：结束标记记录了 ${row[2]} 行，实际是 ${i + 1} 行`)
      rows.push(row)
    }
    need(rows[0]?.[1] === 'b' && rows[0][2] === 2, '缺少录制开头，不是 v2 的 JSONL')
    return rows
  }

  const ORIGINS = ['unknown', 'Keyboard', 'Mouse', 'Command', 'undo', 'redo']
  const origin = x => (typeof x === 'number' ? ORIGINS[x] : x)
  function unpack(code, a) {
    if (code === 'e') return {
      changes: [{ from: a[0], to: a[1], text: a[2] }], version: a[3], origin: origin(a[4]),
      ranges: a[5]?.map(([anchor, head]) => ({ anchor, head })),
    }
    if (code === 's') return { ranges: [{ anchor: a[0], head: a[1] }], version: a[2], origin: origin(a[3]) }
    if (code === 'l' || code === 'h') return { listId: a[0], index: a[1] ?? null, items: a[2] ?? undefined }
    if (code === 'a') return { listId: a[0], index: a[1] ?? null, label: a[2], items: a[5] ?? undefined }
    if (code === 'c') return { listId: a[0] }
    if (code === 'z') return a[2]
    return {}
  }

  // 一次事务里的多处修改按偏移从大到小给出，合并成覆盖整段范围的一次替换
  function mergeChanges(text, changes, caret) {
    let after = text
    for (const c of changes) after = after.slice(0, c.from) + c.text + after.slice(c.to)
    const offset = changes.at(-1).from, right = changes[0].to
    const insert = after.slice(offset, right + after.length - text.length)
    if (changes.length === 1) caret = offset + insert.length
    else for (const c of changes) {
      if (caret >= c.to) caret += c.from - c.to + c.text.length
      else if (caret >= c.from) caret = c.from + c.text.length
    }
    return { after, offset, remove: right - offset, insert, anchor: caret, caret }
  }

  // 自动补全的括号、引号和花括号换行，编辑器会把光标放在中间
  function isAutoClose(before, action, from, p) {
    if (before.anchor !== action.offset || before.caret !== action.offset || action.remove || action.kind !== 'edit') return false
    if (p.anchor !== p.caret || !['Keyboard', 'unknown', undefined].includes(from)) return false
    if (['()', '[]', '{}', '""', "''", '``'].includes(action.insert)) return p.caret === action.offset + 1
    const block = action.insert.match(/^(\r?\n[ \t]+)\r?\n[ \t]*$/)
    return !!block && p.caret === action.offset + block[1].length
  }

  // ---- 校验与合并 --------------------------------------------------------------

  // README 第 6 节的限制。顺便算出最终文本，供测试比对。
  function verify(rec) {
    need(rec.actions.length <= LIMITS.events, `编辑事件超过 ${LIMITS.events} 个，请分段`)
    let { text } = rec.initial, clock = 0, inserted = 0
    const checkPoint = (p, where) => need(isIndex(p.anchor) && isIndex(p.caret) && Math.max(p.anchor, p.caret) <= text.length, `${where}：光标超出文本`)
    checkPoint(rec.initial, '初始选区')
    rec.actions.forEach((a, i) => {
      const where = `第 ${i + 1} 个编辑事件`
      need(isIndex(a.at) && a.at > clock && a.at <= LIMITS.time, `${where}：时间必须严格递增，且不超过 24 小时`)
      clock = a.at
      if (a.kind !== 'cursor') {
        need(isIndex(a.offset) && isIndex(a.remove) && a.offset + a.remove <= text.length && typeof a.insert === 'string', `${where}：修改范围超出文本`)
        text = splice(text, a)
        inserted += a.insert.length
        need(text.length <= LIMITS.text && inserted <= LIMITS.inserted, `${where}：文本太长，请分段`)
      }
      checkPoint(a, where)
    })
    rec.finalText = text
  }

  // README 第 5 节：附加事件只按 n 归位，不按时间排序。时间倒退时只推迟播放时刻，eventAt 保留原值。
  function merge({ actions, signals }) {
    const timeline = []
    let s = 0, clock = 0
    const push = e => timeline.push({ ...e, at: (clock = Math.max(clock, e.at)), eventAt: e.at })
    for (let n = 0; n <= actions.length; n++) {
      while (s < signals.length && signals[s].n === n) push(signals[s++])
      if (n < actions.length) push(actions[n])
    }
    need(s === signals.length, `signals.events[${s}]：n 越界或乱序`)
    return timeline
  }

  Object.assign(ACM, { parse, merge, splice })
})((globalThis.ACM ??= {}))
