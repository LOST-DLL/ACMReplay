// 时间轴：把一次录制画成打字节奏。竖线越高打字越快，向下的是删除，底部蓝条是候选弹窗打开的时段。
;(ACM => {
  const INK = { insert: '#F1F3F4', accept: '#6FD08C', remove: '#FF7A66', popup: '#7FA9D6', cursor: '#AEB4B7', flag: '#FFFFFF', base: '#5B5F62', scale: '#A9AFB2' }
  const LAYOUT = { height: 84, flag: 12, top: 20, base: 54, popup: 64, scale: 80 }
  const COMMAND_NAMES = {
    'cph.runTestCases': 'CPH 运行测试点', 'cph.compileWithoutRunning': 'CPH 编译', 'cph.judgeView.focus': '打开 CPH 面板', 'cph.submitToCodeForces': 'CPH 提交到 Codeforces',
    'code-runner.run': 'Code Runner 运行', 'code-runner.stop': 'Code Runner 停止', 'code-runner.runCustomCommand': 'Code Runner 自定义命令', 'code-runner.runByLanguage': 'Code Runner 按语言运行',
  }

  // 时间轴上地方小，标记只写是谁运行的，悬停时再显示全名
  const flagName = e => (e.kind === 'save' ? '保存' : e.command.startsWith('cph.') ? 'CPH' : 'Code Runner')

  // 1:02.3，分:秒.十分之一秒
  function clock(ms) {
    const tenths = Math.floor(ms / 100), seconds = ((tenths % 600) / 10).toFixed(1)
    return `${Math.floor(tenths / 600)}:${seconds.padStart(4, '0')}`
  }

  function describe(e) {
    const quote = s => {
      const one = s.replace(/\s+/g, ' ').trim()
      return `“${one.length > 24 ? one.slice(0, 24) + '…' : one}”`
    }
    switch (e.kind) {
      case 'undo': return '撤销'
      case 'redo': return '重做'
      case 'edit': {
        if (!e.insert) return `删除 ${e.remove} 个字符`
        if (!e.insert.trim()) return /[\r\n]/.test(e.insert) ? '换行' : '输入空格'
        return (e.remove ? '替换为 ' : '输入 ') + quote(e.insert)
      }
      case 'cursor': return e.anchor === e.caret ? '移动光标' : `选中 ${Math.abs(e.anchor - e.caret)} 个字符`
      case 'list': return `候选：${e.items.slice(0, 3).join('，')}${e.items.length > 3 ? ' …' : ''}`
      case 'focus': return '切换候选'
      case 'accept': return `接受候选 ${quote(e.label)}`
      case 'close': return '关闭候选'
      case 'save': return '保存'
      case 'call': return COMMAND_NAMES[e.command] ?? e.command
    }
  }

  // 把事件换算成要画的图形，不涉及画布
  function rhythm(timeline, duration) {
    const bars = [], spans = [], flags = [], dots = []
    let last = -Infinity, open = null, accepted = -1
    timeline.forEach((e, i) => {
      if (e.kind === 'accept') accepted = i
      if (e.kind === 'edit' || e.kind === 'undo' || e.kind === 'redo') {
        // 每秒 12 个字符画满高度；一次插入一长串（接受候选、粘贴）也画满
        const speed = Math.min(1, 1000 / Math.max(e.at - last, 1) / 12)
        if (e.insert) bars.push({ at: e.at, up: e.insert.trim().length > 2 ? 1 : .22 + .78 * speed, kind: i - accepted <= 2 && accepted >= 0 ? 'accept' : 'insert' })
        if (e.remove && !(i - accepted <= 2 && accepted >= 0)) bars.push({ at: e.at, down: Math.min(1, .45 + e.remove / 20), kind: 'remove' })
        last = e.at
      }
      if (e.kind === 'cursor') dots.push(e.at)
      if (e.kind === 'list') open ??= e.at
      if ((e.kind === 'close' || e.script) && open !== null) { spans.push([open, e.at]); open = null } // 运行时键盘交给终端，候选随之关闭
      if (e.kind === 'call' || e.kind === 'save') flags.push({ at: e.at, text: flagName(e) })
    })
    if (open !== null) spans.push([open, duration])
    return { bars, spans, flags, dots }
  }

  class Track {
    // seek(ms, dragging)：用户拖动或点击时间轴
    constructor(root, { seek, dragging }) {
      this.root = root
      this.canvases = [...root.querySelectorAll('canvas')]
      this.playhead = root.querySelector('.playhead')
      this.ghost = root.querySelector('.ghost')
      this.tip = root.querySelector('.tip')
      const timeAt = e => {
        const box = root.getBoundingClientRect()
        return Math.min(Math.max((e.clientX - box.left) / box.width, 0), 1) * this.playback.duration
      }
      root.addEventListener('pointerdown', e => {
        if (e.button) return
        root.setPointerCapture(e.pointerId)
        dragging(true)
        seek(timeAt(e))
      })
      root.addEventListener('pointermove', e => {
        if (root.hasPointerCapture(e.pointerId)) seek(timeAt(e))
        this.hover(timeAt(e))
      })
      root.addEventListener('lostpointercapture', () => dragging(false))
      root.addEventListener('pointerleave', () => { this.tip.hidden = this.ghost.hidden = true })
      new ResizeObserver(() => this.draw()).observe(root)
    }

    show(playback) {
      this.playback = playback
      this.root.setAttribute('aria-valuemax', Math.round(playback.duration))
      this.draw()
    }

    draw() {
      if (!this.playback) return
      const { timeline, duration } = this.playback, width = this.root.clientWidth, shapes = rhythm(timeline, duration)
      const x = at => (at / duration) * width
      this.canvases.forEach((canvas, played) => {
        const ink = canvas.getContext('2d')
        canvas.width = Math.round(width * devicePixelRatio)
        canvas.height = Math.round(LAYOUT.height * devicePixelRatio)
        ink.scale(devicePixelRatio, devicePixelRatio)
        ink.globalAlpha = played ? 1 : .42
        const rect = (color, left, top, w, h) => { ink.fillStyle = INK[color]; ink.fillRect(Math.round(left), top, w, h) }

        rect('base', 0, LAYOUT.base, width, 1)
        for (const [from, to] of shapes.spans) rect('popup', x(from), LAYOUT.popup, Math.max(1, x(to) - x(from)), 3)
        for (const at of shapes.dots) rect('cursor', x(at) - 1, LAYOUT.base - 1, 3, 3)
        const thick = width / duration > 1 / 90 ? 2 : 1
        for (const { at, up, down, kind } of shapes.bars) {
          if (up) { const h = Math.round(up * (LAYOUT.base - LAYOUT.top)); rect(kind, x(at), LAYOUT.base - h, thick, h) }
          else rect(kind, x(at), LAYOUT.base + 1, thick, Math.round(down * 8))
        }

        ink.font = '11px "Microsoft YaHei UI", "Segoe UI", sans-serif'
        // 从右往左排：名字默认写在标记右边，右边放不下就写到左边，会碰到相邻的标记就只画线
        let limit = width
        for (let i = shapes.flags.length - 1; i >= 0; i--) {
          const { at, text } = shapes.flags[i], left = x(at), size = ink.measureText(text).width, before = i ? x(shapes.flags[i - 1].at) + 4 : 0
          rect('flag', left, 2, 1, LAYOUT.base - 2)
          const from = left + size + 9 <= limit ? left + 5 : left - size - 5 >= before ? left - size - 5 : null
          if (from !== null) ink.fillText(text, from, LAYOUT.flag)
          limit = Math.min(left, from ?? left)
        }

        ink.font = '10.5px Bahnschrift, "Segoe UI", sans-serif'
        ink.fillStyle = INK.scale
        const step = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600].find(s => x(s * 1000) >= 64) ?? 7200
        for (let s = 0; s * 1000 < duration; s += step) {
          const text = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
          if (x(s * 1000) + ink.measureText(text).width < width) ink.fillText(text, x(s * 1000) + (s ? 0 : 2), LAYOUT.scale)
        }
      })
      this.position = null
    }

    // 播放位置：亮的一层裁到当前时间，未播放的部分保持暗色
    update() {
      const { time, duration, index, timeline } = this.playback, position = time / duration
      if (position === this.position) return
      this.position = position
      this.canvases[1].style.clipPath = `inset(0 ${(1 - position) * 100}% 0 0)`
      this.playhead.style.left = position * 100 + '%'
      this.root.setAttribute('aria-valuenow', Math.round(time))
      this.root.setAttribute('aria-valuetext', `${clock(time)}，第 ${index} 个事件，共 ${timeline.length} 个`)
    }

    // 悬停时显示最近的一个事件
    hover(at) {
      const { timeline, duration } = this.playback, width = this.root.clientWidth
      const near = timeline.reduce((best, e) => (!best || Math.abs(e.at - at) < Math.abs(best.at - at) ? e : best), null)
      const close = near && (Math.abs(near.at - at) / duration) * width < 6
      this.tip.textContent = close ? `${clock(near.at)}　${describe(near)}` : clock(at)
      this.tip.hidden = this.ghost.hidden = false
      const left = ((close ? near.at : at) / duration) * width, half = this.tip.offsetWidth / 2
      this.ghost.style.left = left + 'px'
      this.tip.style.left = Math.min(Math.max(left, half), width - half) + 'px'
    }
  }

  Object.assign(ACM, { Track, clock, describe })
})((globalThis.ACM ??= {}))
