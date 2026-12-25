// VS Code 画面：把一帧状态画到 index.html 的外框里。
// 画面只取决于传入的状态和时间，不记录历史，所以倒退、拖动、变速都不会画错。
;(ACM => {
  const { EDITOR, TERMINAL } = ACM
  const LINE = EDITOR.lineHeight

  const escapeHtml = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])
  const icon = name => `<i class="codicon codicon-${name}"></i>`
  const seti = name => `<i class="seti seti-${name}"></i>`
  const box = (cls, x, y, width, extra = '') => `<div class="${cls}" style="left:${x.toFixed(2)}px;top:${y}px;width:${width.toFixed(2)}px${extra}"></div>`

  // 文本变化后重新计算一次，其余帧直接复用
  function analyse(text, lang) {
    const lines = ACM.splitLines(text), { tokens, brackets, functions } = ACM.highlight(text, lang)
    return {
      text, lines, tokens, brackets, functions,
      runs: ACM.colorLines(text, lines, tokens),
      levels: ACM.indentLevels(lines),
    }
  }

  // node 左上角在 root 里的位置
  function offsetWithin(node, root) {
    let left = 0, top = 0
    for (let n = node; n !== root; n = n.offsetParent) {
      left += n.offsetLeft + (n === node ? 0 : n.clientLeft)
      top += n.offsetTop + (n === node ? 0 : n.clientTop)
    }
    return { left, top }
  }

  class Workbench {
    constructor(root) {
      this.root = root
      this.part = Object.fromEntries([...root.querySelectorAll('[data-part]')].map(n => [n.dataset.part, n]))
      this.activities = [...root.querySelectorAll('[data-activity]')]
      this.menus = [...root.querySelectorAll('.menu:not([data-part])')]
      this.painted = new Map()
      this.rows = []
      this.zoom = 1
    }

    // 值没变就不碰 DOM
    when(name, value, paint) {
      if (this.painted.get(name) === value) return
      this.painted.set(name, value)
      paint(this.part[name], value)
    }
    html(name, value) { this.when(name, value, node => { node.innerHTML = value }) }
    text(name, value) { this.when(name, value, node => { node.textContent = value }) }

    // ---- 换录制、换路径、换外观、换大小 ----

    open({ recording, scene }) {
      const { icon } = scene.language
      this.lang = recording.lang
      this.scene = scene
      this.doc = null
      this.text('workspace', scene.workspace)
      this.text('folder', scene.workspace)
      this.text('tabName', scene.file)
      this.text('language', scene.language.name)
      this.text('eol', recording.eol)
      this.when('tabIcon', icon, node => { node.className = 'seti seti-' + icon })
    }

    setLook(id) {
      this.look = ACM.applyLook(this.root, id)
      this.measure()
    }

    // width、height 是可用的屏幕像素，zoom 是画面放大倍数
    resize(width, height, zoom) {
      const w = Math.floor(width / zoom), h = Math.floor(height / zoom), { style } = this.root
      this.zoom = zoom
      this.size = { width: w, height: h }
      style.zoom = zoom
      style.width = w + 'px'
      style.height = h + 'px'
      style.setProperty('--side-limit', w / 4 + 'px')
      // 面板占三分之一高。窗口矮时多占一些，让命令、输入和输出都看得见
      this.part.panel.style.height = Math.round(Math.max(h / 3, Math.min(h * .45, 220))) + 'px'
      this.fitMenus()
      this.measure()
    }

    // 标题栏放不下的菜单收进“…”
    fitMenus() {
      const { moreMenus } = this.part, bar = moreMenus.parentNode
      for (const menu of [...this.menus, moreMenus]) menu.hidden = false
      const more = moreMenus.offsetWidth
      let room = bar.clientWidth - bar.firstElementChild.offsetWidth
      const widths = this.menus.map(menu => menu.offsetWidth)
      if (widths.reduce((a, b) => a + b) <= room) { moreMenus.hidden = true; return }
      room -= more
      this.menus.forEach((menu, i) => { menu.hidden = (room -= widths[i]) < 0 })
    }

    measure() {
      if (!this.size || !this.look) return
      const { content, probe, viewport, minimap } = this.part
      const widthOf = ch => { probe.textContent = ch.repeat(1000); return probe.offsetWidth / 1000 }
      const charWidth = widthOf('0')
      const code = viewport.offsetWidth + minimap.offsetWidth - EDITOR.codeLeft
      const map = Math.min(EDITOR.minimapColumns, Math.max(0, Math.floor((code - 2) / (charWidth + 1))) + 8)
      minimap.style.width = map + 'px'
      this.view = { width: content.clientWidth, height: content.clientHeight, lineHeight: LINE, charWidth }
      this.origin = offsetWithin(viewport, this.root)
      this.measureTerminal(charWidth, widthOf('中'))
      this.track = null
      this.painted.clear()
    }

    // 终端的字格：先换算成屏幕像素取整，再换算回来（xterm 的算法）
    measureTerminal(charWidth, wideWidth) {
      const { terminal, screen, minimap } = this.part, ratio = devicePixelRatio * this.zoom, ink = minimap.getContext('2d')
      ink.font = `${EDITOR.fontSize}px ${EDITOR.fontFamily}`
      const { fontBoundingBoxAscent, fontBoundingBoxDescent } = ink.measureText('W')
      const glyph = Math.ceil((fontBoundingBoxAscent + fontBoundingBoxDescent) * ratio), tall = Math.floor(glyph * TERMINAL.lineHeight)
      const cell = { width: Math.floor(charWidth * ratio) / ratio, height: tall / ratio }
      const sizes = {
        width: cell.width, height: cell.height, glyph: glyph / ratio, top: Math.round((tall - glyph) / 2) / ratio,
        gap: cell.width - charWidth, 'gap-wide': cell.width * 2 - wideWidth,
      }
      for (const [name, value] of Object.entries(sizes)) terminal.style.setProperty('--m-cell-' + name, value + 'px')
      const height = Math.max(1, Math.floor((terminal.clientHeight - this.look.metrics.terminalPad * 2) / cell.height))
      screen.style.height = height * cell.height + 'px'
      this.screen = { cell, height, columns: Math.max(2, Math.floor((terminal.clientWidth - TERMINAL.left - TERMINAL.ruler) / cell.width)) }
    }

    // ---- 每帧 ----

    // playback 回放器；smooth 平滑光标；now 真实时间，只用于光标闪烁
    render({ playback, smooth, now }) {
      const { state, index, time, stage } = playback
      if (this.index !== index || this.source !== playback) {
        this.index = index
        this.source = playback
        this.activeAt = now
      }
      if (this.doc?.text !== state.text) this.doc = analyse(state.text, this.lang)

      this.renderJudge(ACM.judgeView(state.calls, time, stage), stage)
      const terminal = ACM.terminalAt(state.calls, time)
      this.renderTerminal(terminal, state.focus === 'terminal')
      this.when('blurred', state.focus !== 'editor', (_, blurred) => { this.root.classList.toggle('blurred', blurred) })

      const route = playback.caretRoute()
      if (this.track?.route !== route) this.track = { route, positions: ACM.scrollTrack(route, this.view) }
      const scroll = this.track.positions[index]
      const caret = ACM.locate(this.doc.lines, state.caret)

      this.renderCode(state, caret, scroll)
      this.renderCaret(state, caret, smooth, now)
      this.renderSuggest(state, scroll)
      this.renderFrame(state, caret)
      this.html('tree', treeHtml(this.scene, terminal?.built))
    }

    // 第 line 行第 column 个字符左边缘的横坐标。中文等宽度不定的字符用真实排版测量。
    x({ line, column }) {
      const { text } = this.doc.lines[line], before = text.slice(0, column)
      if (/^[\t -~]*$/.test(before)) return ACM.visualColumn(text, column) * this.view.charWidth
      this.part.probe.textContent = before
      return this.part.probe.offsetWidth
    }

    renderCode(state, caret, scroll) {
      const { doc, view } = this
      const first = Math.floor(scroll.top / LINE), last = Math.min(doc.lines.length - 1, Math.ceil((scroll.top + view.height) / LINE))
      this.when('sheet', `translate(${-scroll.left}px, ${-scroll.top}px)`, (node, value) => { node.style.transform = value })

      // 代码：每行一个元素，内容没变的行保持原样
      for (let i = 0; i <= Math.max(last - first, this.rows.length - 1); i++) {
        const row = this.rows[i] ??= this.part.lines.appendChild(Object.assign(document.createElement('div'), { className: 'line' }))
        const line = first + i, html = line > last ? '' : doc.runs[line].map(r => (r.style ? `<span class="s-${r.style}">${escapeHtml(r.text)}</span>` : r.text)).join('')
        if (row.html !== html) row.innerHTML = row.html = html
        if (row.line !== line) row.style.top = (row.line = line) * LINE + 'px'
      }

      let numbers = ''
      for (let line = first; line <= last; line++) numbers += `<div class="number${line === caret.line ? ' on' : ''}" style="top:${line * LINE - scroll.top}px">${line + 1}</div>`
      this.html('numbers', numbers)

      const empty = state.anchor === state.caret
      this.when('currentLine', empty ? caret.line * LINE - scroll.top : null, (node, y) => {
        node.hidden = y === null
        node.style.transform = `translateY(${y}px)`
      })
      this.html('marks', this.marks(state, caret, first, last, empty))
      this.renderMinimap(scroll, caret)
    }

    // 文字下面的一层：选区、缩进参考线、同名单词、配对括号
    marks(state, caret, first, last, empty) {
      const { doc, view: { charWidth } } = this
      let html = empty ? '' : this.selection(state, first, last)

      const active = ACM.activeGuide(doc.levels, caret.line)
      const guide = (level, from, to, on) => box('guide' + (on ? ' on' : ''), (level - 1) * 4 * charWidth, from * LINE, 1, `;height:${(to - from + 1) * LINE}px`)
      for (let level = 1; level <= Math.max(...doc.levels); level++) {
        for (let from = first; from <= last; from++) {
          if (doc.levels[from] < level) continue
          let to = from
          while (to < last && doc.levels[to + 1] >= level) to++
          html += guide(level, from, to)
          from = to
        }
      }
      if (active) html += guide(active.level, active.from, active.to, true)
      if (!empty) return html

      const at = offset => ACM.locate(doc.lines, offset)
      if (state.placed) for (const t of ACM.sameWords(doc.text, doc.tokens, state.caret)) {
        const from = at(t.from), x = this.x(from)
        html += box('word', x, from.line * LINE, this.x({ line: from.line, column: from.column + t.to - t.from }) - x)
      }
      if (state.focus === 'editor') for (const offset of ACM.matchBracket(doc.brackets, state.caret) ?? []) {
        const p = at(offset)
        html += box('pair', this.x(p), p.line * LINE, charWidth)
      }
      return html
    }

    selection({ anchor, caret }, first, last) {
      const { doc, view: { charWidth } } = this
      const from = ACM.locate(doc.lines, Math.min(anchor, caret)), to = ACM.locate(doc.lines, Math.max(anchor, caret))
      const rows = []
      for (let line = from.line; line <= to.line; line++) rows.push({
        line,
        left: line === from.line ? this.x(from) : 0,
        // 选到下一行时，行尾多出一个字符宽，表示换行符也在选区里
        right: line === to.line ? this.x(to) : this.x({ line, column: doc.lines[line].text.length }) + charWidth,
      })
      const covers = (row, x) => row && row.left < row.right && row.left <= x && x <= row.right
      return rows.map((row, i) => {
        if (row.line < first || row.line > last || row.left === row.right) return ''
        const corner = (near, x) => (covers(rows[near], x) ? 0 : 3) + 'px'
        const radius = [corner(i - 1, row.left), corner(i - 1, row.right), corner(i + 1, row.right), corner(i + 1, row.left)].join(' ')
        return box('selection', row.left, row.line * LINE, row.right - row.left, ';border-radius:' + radius)
      }).join('')
    }

    renderCaret(state, caret, smooth, now) {
      const x = this.x(caret)
      this.when('caret', `translate(${x ? x - 1 : 0}px, ${caret.line * LINE}px)`, (node, value) => { node.style.transform = value })
      const { style, classList } = this.part.caret
      const on = state.focus === 'editor' && Math.floor((now - this.activeAt) / EDITOR.caretBlink) % 2 === 0
      style.visibility = on ? '' : 'hidden'
      classList.toggle('smooth', smooth)
    }

    renderSuggest(state, scroll) {
      const { popup } = state, node = this.part.suggest
      if (!popup) return this.when('suggest', '', () => { node.hidden = true })
      const p = ACM.locate(this.doc.lines, popup.caret), { width, height } = this.size
      const w = Math.min(EDITOR.suggestWidth, width - 20), h = popup.items.length * LINE + 2
      const lineTop = this.origin.top + p.line * LINE - scroll.top, below = height - (lineTop + LINE) - 22
      const left = Math.min(this.origin.left + EDITOR.codeLeft + this.x(p) - scroll.left, width - w - 10)
      const top = h <= below || below >= lineTop ? lineTop + LINE : lineTop - h
      const kinds = ACM.documentKinds(state.text, this.doc.tokens, state.caret)
      const html = ACM.suggestRows(state.text, popup, kinds).map((row, i) => {
        const symbol = row.kind === 'header' ? seti('header') : icon('symbol-' + row.kind)
        return `<div class="suggest-row${i === popup.focus ? ' on' : ''}">${symbol}<span>${markLabel(row)}</span></div>`
      }).join('')
      this.when('suggest', `${left} ${top} ${html}`, () => {
        node.hidden = false
        node.style.width = w + 'px'
        node.style.transform = `translate(${left}px, ${top}px)`
        node.innerHTML = html
      })
    }

    // 标签页、面包屑、状态栏
    renderFrame(state, caret) {
      const { doc } = this, dirty = state.text !== state.saved
      this.when('tabClose', dirty ? 'circle-filled' : 'close', (node, name) => { node.className = 'codicon tab-close codicon-' + name })
      this.when('unsaved', !dirty, (node, hidden) => { node.hidden = hidden })

      const inside = doc.functions.findLast(f => f.from <= state.caret && state.caret <= f.to)
      const symbol = inside ? `<i class="codicon codicon-symbol-function symbol"></i>${escapeHtml(doc.text.slice(inside.from, doc.text.indexOf(')', inside.from) + 1).replace(/\s+/g, ' '))}` : '…'
      this.html('breadcrumbs', seti(this.scene.language.icon) + escapeHtml(this.scene.file) + (inside || doc.functions.length ? icon('chevron-right') + symbol : ''))

      const column = ACM.visualColumn(doc.lines[caret.line].text, caret.column) + 1
      const selected = state.text.slice(Math.min(state.anchor, state.caret), Math.max(state.anchor, state.caret)).replace(/\r\n/g, '\n').length
      this.text('position', `Ln ${caret.line + 1}, Col ${column}${selected ? ` (${selected} selected)` : ''}`)
    }

    // 缩略图：每个字符 1×2 像素。右边的标尺标出光标所在行。
    renderMinimap(scroll, caret) {
      const { doc, view, look } = this, ratio = devicePixelRatio * this.zoom
      const total = doc.lines.length * 2, range = (doc.lines.length - 1) * LINE
      const shift = total > view.height ? Math.round((scroll.top / range) * (total - view.height)) : 0
      if (this.painted.get('minimapText') !== doc.text || this.painted.get('minimapShift') !== shift) {
        this.painted.set('minimapText', doc.text).set('minimapShift', shift)
        const canvas = this.part.minimap, width = canvas.offsetWidth, ink = canvas.getContext('2d')
        canvas.width = Math.round(width * ratio)
        canvas.height = Math.round(view.height * ratio)
        ink.scale(ratio, ratio)
        doc.runs.forEach((runs, line) => {
          let column = 0
          for (const run of runs) {
            ink.fillStyle = look.syntax[run.style] ?? look.colors.code
            for (const ch of run.text) {
              if (ch === '\t') { column += 4 - (column % 4); continue }
              if (ch > ' ') {
                ink.globalAlpha = /[A-Z\dbdfhklt()[\]{}#&%$@|/\\"']/.test(ch) ? .55 : .22
                ink.fillRect(8 + column, line * 2 - shift, 1, 1)
                ink.globalAlpha = /["'^`*-]/.test(ch) ? .1 : .5
                ink.fillRect(8 + column, line * 2 + 1 - shift, 1, 1)
              }
              column++
            }
          }
        })
      }
      const y = Math.round((caret.line * LINE / (range + view.height)) * view.height)
      this.when('rulerCaret', y, (node, top) => { node.style.transform = `translateY(${top}px)` })
    }

    // ---- CPH 面板与终端 ----

    renderJudge(view, stage) {
      const active = view ? 'judge' : 'explorer'
      this.when('judge', active, () => {
        this.part.judge.hidden = !view
        this.part.explorer.hidden = !!view
        for (const node of this.activities) node.classList.toggle('on', node.dataset.activity === active)
      })
      if (view) this.html('judgeBody', judgeHtml(view, stage, this.scene))
    }

    renderTerminal(view, focused) {
      const { panel } = this.part
      if (panel.hidden !== !view) {
        panel.hidden = !view
        this.measure()
      }
      this.when('panelToggle', view ? 'layout-panel' : 'layout-panel-off', (node, name) => { node.className = 'codicon codicon-' + name })
      if (!view) return
      const { cell, height, columns } = this.screen, { writes, status } = view, last = writes.at(-1)
      // 没有新的写入、列数也没变时，沿用上次折好的行
      if (this.wrapped?.last !== last || this.wrapped?.count !== writes.length || this.wrapped.columns !== columns) {
        this.wrapped = { last, count: writes.length, columns, ...ACM.wrapTerminal(writes, columns) }
      }
      const { rows, prompts, cursor } = this.wrapped, top = Math.max(0, rows.length - height), y = row => (row - top) * cell.height
      this.html('terminalRows', rows.slice(top).map(rowHtml).join(''))

      this.when('terminalCursor', `translate(${TERMINAL.left + cursor.column * cell.width}px, ${y(cursor.row)}px)`, (node, value) => { node.style.transform = value })
      this.when('terminalFocus', focused, () => { this.part.terminalCursor.classList.toggle('hollow', !focused) })

      // 每个提示符左边的状态图标，以及右侧标尺上对应的色块
      const marks = prompts.map((p, i) => ({ row: p.row, status: status[i] ?? 'open' }))
      this.html('terminalMarks', marks.filter(m => m.row >= top).map(m => `<i class="codicon codicon-${STATUS_ICON[m.status]} terminal-mark ${m.status}" style="top:${y(m.row)}px"></i>`).join(''))
      const total = Math.max(rows.length, height), full = height * cell.height, thick = Math.min(12, Math.max(6, full / total))
      this.html('terminalRuler', marks.map(m => `<i class="${m.status}" style="top:${Math.round((full - 1) * m.row / total - thick / 2) - 1}px;height:${thick}px"></i>`).join(''))

      const sticky = ACM.stickyCommand(this.wrapped, top, height)
      this.when('sticky', sticky ? rows.slice(sticky.from, sticky.from + sticky.count).map(rowHtml).join('') + (sticky.cut ? '…' : '') + sticky.up : '', node => {
        node.hidden = !sticky
        if (!sticky) return
        node.innerHTML = rows.slice(sticky.from, sticky.from + sticky.count).map(rowHtml).join('')
        if (sticky.cut) node.lastElementChild.append(' …')
        node.style.transform = `translateY(${-sticky.up * cell.height}px)`
      })
    }
  }

  const STATUS_ICON = { open: 'circle-outline', passed: 'circle-filled', failed: 'error-small' }

  const rowHtml = row => `<div>${row.map(({ text, style, wide }) => {
    const names = [style && 't-' + style, wide && 'wide'].filter(Boolean).join(' ')
    return names ? `<span class="${names}">${escapeHtml(text)}</span>` : escapeHtml(text)
  }).join('')}</div>`

  // 资源管理器里的文件。编译出的程序和源文件放在一起
  function treeHtml({ file, binary, language }, built) {
    const extension = /\.[^.]+$/.exec(file)[0], files = new Set([file, ...['A', 'B', 'C', 'D'].map(name => name + extension)])
    if (built && binary) files.add(binary)
    const rows = [...files].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
      .map(name => `<div class="tree-row${name === file ? ' on' : ''}">${seti(name === binary ? 'default' : language.icon)}${escapeHtml(name)}</div>`)
    return `<div class="tree-row">${icon('chevron-right')}.cph</div>${rows.join('')}`
  }

  function markLabel({ label, marks }) {
    let html = '', at = 0
    for (const [from, to] of marks) {
      html += `${escapeHtml(label.slice(at, from))}<b>${escapeHtml(label.slice(from, to))}</b>`
      at = to
    }
    return html + escapeHtml(label.slice(at))
  }

  const VERDICT = { idle: '', running: 'Running', passed: 'Passed', failed: 'Failed' }

  function judgeHtml({ phase, cases, passed, text }, stage, { file, stem }) {
    const field = (name, value) => `<div class="case-field"><span>${name}</span><pre>${escapeHtml(value)}</pre></div>`
    const rows = cases.map(({ status, ms }, i) => {
      const open = status === 'failed'
      return `<div class="case ${status}"><div class="case-row">${icon(open ? 'chevron-down' : 'chevron-right')}<b>TC ${i + 1}</b>`
        + `<span class="verdict">${VERDICT[status]}</span>${ms ? `<time>${ms}ms</time>` : ''}<span class="case-gap"></span>`
        + `<i class="codicon codicon-play case-button run"></i><i class="codicon codicon-trash case-button remove"></i></div>`
        + (open ? field('Input:', stage.failure.input) + field('Expected Output:', stage.failure.expected) + field('Received Output:', stage.failure.received) : '')
        + '</div>'
    }).join('')
    const note = phase === 'compiling' ? `<div class="judge-note">${icon('loading')}Compiling...</div>`
      : phase === 'compile-error' ? `<pre class="judge-error">${escapeHtml(stage.compileError(file, text))}</pre>` : ''
    return `<div class="judge-head"><b>Local: ${escapeHtml(stem)}</b><span>${passed} / ${cases.length} passed</span></div>${note}${rows}`
      + '<div class="judge-links"><span>New Testcase</span><span>Submit</span><span>Custom Checker</span></div><div class="judge-gap"></div>'
      + `<div class="judge-bar"><span class="all">${icon('play')}Run All</span><span class="new">${icon('add')}New</span><span class="plain">${icon('settings-gear')}Settings</span><span class="remove">${icon('trash')}Delete</span></div>`
  }

  Object.assign(ACM, { Workbench })
})((globalThis.ACM ??= {}))
