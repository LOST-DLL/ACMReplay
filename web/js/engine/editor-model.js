// 编辑器的几何与规则：行列换算、缩进参考线、括号匹配、候选图标与高亮。
// 输入文本，输出数据，不依赖界面。
;(ACM => {
  const TAB = 4

  // CRLF 算一个换行，偏移仍按原文计（\r\n 占 2 个位置）
  function splitLines(text) {
    const lines = [], breaks = /\r\n|\r|\n/g
    let from = 0
    for (let m; (m = breaks.exec(text)); from = m.index + m[0].length) lines.push({ from, text: text.slice(from, m.index) })
    lines.push({ from, text: text.slice(from) })
    return lines
  }

  function locate(lines, offset) {
    let lo = 0, hi = lines.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (lines[mid].from <= offset) lo = mid
      else hi = mid - 1
    }
    return { line: lo, column: Math.min(offset - lines[lo].from, lines[lo].text.length) }
  }

  // 列号换算成显示宽度（制表符对齐到 4 的倍数）
  function visualColumn(text, column) {
    let v = 0
    for (let i = 0; i < column; i++) v = text[i] === '\t' ? v - (v % TAB) + TAB : v + 1
    return v
  }

  // 把着色结果按行切开，每行是若干段 { text, style }，style 为空表示空白。
  // 移植到 Unity 时，一段对应 TextMeshPro 富文本里的一个 <color>。
  function colorLines(text, lines, tokens) {
    const styleOf = t => (t.type !== 'bracket' ? t.type : t.level < 0 ? 'bracketBad' : 'bracket' + (t.level % 3))
    let next = 0
    return lines.map(line => {
      const runs = [], end = line.from + line.text.length
      let at = line.from
      const push = (to, style) => {
        if (to > at) runs.push({ text: text.slice(at, to), style })
        at = Math.max(at, to)
      }
      while (next < tokens.length && tokens[next].to <= line.from) next++
      for (let k = next; k < tokens.length && tokens[k].from < end; k++) {
        push(tokens[k].from, null)
        push(Math.min(tokens[k].to, end), styleOf(tokens[k]))
      }
      push(end, null)
      return runs
    })
  }

  // 每行的缩进层级。空行取决于上下最近的非空行，规则与 VS Code 相同。
  function indentLevels(lines) {
    const own = lines.map(l => {
      const blank = /^\s*/.exec(l.text)[0].length
      return blank === l.text.length ? -1 : visualColumn(l.text, blank)
    })
    const below = Array(lines.length).fill(-1)
    for (let i = lines.length - 1, seen = -1; i >= 0; i--) {
      if (own[i] >= 0) seen = own[i]
      below[i] = seen
    }
    let above = -1
    return own.map((indent, i) => {
      if (indent >= 0) { above = indent; return Math.ceil(indent / TAB) }
      const a = above, b = below[i]
      if (a < 0 || b < 0) return 0
      return a === b ? Math.ceil(b / TAB) : 1 + Math.floor(Math.min(a, b) / TAB)
    })
  }

  // 光标所在代码块的那条参考线会变亮
  function activeGuide(levels, line) {
    const at = i => levels[i] ?? -1
    let from = line, to = line, level = at(line)
    if (at(line + 1) === level + 1) from = to = line + 1, level++
    else if (at(line - 1) === level + 1) from = to = line - 1, level++
    if (level <= 0) return null
    while (at(from - 1) >= level) from--
    while (at(to + 1) >= level) to++
    return { from, to, level }
  }

  // 光标贴着括号时高亮这一对，两侧都有时取右边那个；没贴着就高亮包住光标的最内层一对。
  function matchBracket(brackets, offset) {
    const near = at => brackets.find(b => b.offset === at && b.mate >= 0)
    const around = () => brackets.findLast((b, i) => b.offset < offset && b.mate > i && brackets[b.mate].offset >= offset)
    const b = near(offset) ?? near(offset - 1) ?? around()
    return b ? [b.offset, brackets[b.mate].offset] : null
  }

  // 光标停在变量或函数名上时，同名单词会被标出来
  function sameWords(text, tokens, offset) {
    const named = new Set(['variable', 'param', 'function', 'type', 'macro', 'enumMember'])
    const here = tokens.find(t => named.has(t.type) && t.from <= offset && offset <= t.to && /^[A-Za-z_]/.test(text[t.from]))
    if (!here) return []
    const word = text.slice(here.from, here.to)
    return tokens.filter(t => named.has(t.type) && text.slice(t.from, t.to) === word)
  }

  // 滚动位置由光标走过的路线决定：离上下边缘不足 5 行时，滚到刚好留出 5 行。
  // 每个事件都对应一个确定的滚动位置，拖动进度条时画面才不会乱跳。
  // view: { width, height, lineHeight, charWidth }，返回像素值
  function scrollTrack(route, { width, height, lineHeight, charWidth }) {
    const reveal = (start, size, from, to) => to - from >= size || from < start ? from : Math.max(start, to - size)
    const margin = Math.min(height / lineHeight / 2, 5) * lineHeight
    let top = 0, left = 0
    return route.map(({ line, column, lines }) => {
      const y = line * lineHeight, x = column * charWidth
      top = reveal(top, height, y - margin, y + lineHeight + margin)
      top = Math.min(Math.max(top, 0), (lines - 1) * lineHeight)
      left = Math.max(reveal(left, width, x - 30, x + 15), 0)
      return { top, left }
    })
  }

  // ---- 候选弹窗 ----------------------------------------------------------------

  // 候选里与已输入单词匹配的字符：优先整段匹配，其次按顺序逐字匹配
  function matchLabel(query, label) {
    if (!query) return []
    const q = query.toLowerCase(), s = label.toLowerCase(), at = s.indexOf(q)
    if (at >= 0) return [[at, at + q.length]]
    const ranges = []
    let i = 0
    for (const ch of q) {
      const hit = s.indexOf(ch, i)
      if (hit < 0) return []
      if (ranges.at(-1)?.[1] === hit) ranges.at(-1)[1]++
      else ranges.push([hit, hit + 1])
      i = hit + 1
    }
    return ranges
  }

  // 录制格式没有记录候选的类型，图标只能按名字推断。
  const words = s => new Set(s.split(' '))
  const KEYWORD = words('if else for while do switch case default break continue goto return using namespace throw try catch new delete operator co_await co_return co_yield int long short char bool float double void auto unsigned signed struct class union enum typedef template typename public private protected const constexpr static inline extern volatile mutable virtual explicit friend sizeof static_cast dynamic_cast const_cast reinterpret_cast true false nullptr this include ifdef ifndef define endif pragma undef import __has_include')
  const FOLDER = words('bits backward ext debug parallel tr1 experimental pstl sys')
  const VARIABLE = words('cin cout cerr clog wcin wcout wcerr wclog nullopt daylight timezone data')
  const FIELD = words('adjustfield basefield floatfield app ate badbit eofbit failbit goodbit scientific showbase')
  const CLASS = /_t$|_iterator$|_error$|_mutex$|_lock$|^is_|^__is_|^bad_.*(alloc|cast|length|call|typeid)|^(ios|ios_base|iostream|istream|ostream|string|vector|map|set|pair|tuple|queue|stack|deque|bitset|result_of|regular|regular_invocable|same_as|sortable|counting_semaphore|source_location|false_type|true_type|float_denorm_style|codecvt|codecvt_base|wbuffer_convert|identity|u16string|u32string|u16string_view|u32string_view|u16streampos|u32streampos)$/

  function labelKind(label, inInclude, documentKinds) {
    if (inInclude) return FOLDER.has(label) ? 'folder' : /\.h(pp)?$/.test(label) ? 'header' : 'file'
    if (KEYWORD.has(label) || label.startsWith('#')) return 'keyword'
    if (/[;\s]/.test(label)) return label.startsWith('operator') ? 'function' : 'snippet'
    const local = documentKinds.get(label)
    if (local) return local
    if (VARIABLE.has(label) || /_v$/.test(label)) return 'variable'
    if (FIELD.has(label)) return 'field'
    if (/^_*[A-Z][A-Z\d_]*$|^__cpp_|^_[A-Z]/.test(label)) return 'constant'
    return CLASS.test(label) ? 'class' : 'function'
  }

  // 当前文档里出现过的名字及其类型，供 labelKind 参考。光标处正在输入的单词还没写完，不算。
  function documentKinds(text, tokens, caret) {
    const map = new Map(), kind = { variable: 'variable', param: 'variable', function: 'function', type: 'class', macro: 'constant', enumMember: 'constant' }
    for (const t of tokens) if (kind[t.type] && t.to !== caret) {
      const name = text.slice(t.from, t.to)
      if (/^[A-Za-z_]/.test(name)) map.set(name, kind[t.type])
    }
    return map
  }

  function suggestRows(text, popup, kinds) {
    const lineStart = Math.max(text.lastIndexOf('\n', popup.caret - 1), text.lastIndexOf('\r', popup.caret - 1)) + 1
    const inInclude = /^\s*#\s*include\s*[<"]/.test(text.slice(lineStart, popup.caret))
    return popup.items.map((label, i) => {
      const repeated = popup.items.indexOf(label) < i // 同名的后几项是代码片段
      return { label, kind: repeated ? 'snippet' : labelKind(label, inInclude, kinds), marks: matchLabel(popup.query, label) }
    })
  }

  Object.assign(ACM, { splitLines, locate, visualColumn, colorLines, indentLevels, activeGuide, matchBracket, sameWords, scrollTrack, matchLabel, labelKind, documentKinds, suggestRows })
})((globalThis.ACM ??= {}))
