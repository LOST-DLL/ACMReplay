// 回放：时间只决定“走到第几个事件”，编辑器状态完全由事件序号决定。
// 因此任意拖动、倒退、变速都和从头播放得到同样的画面。
;(ACM => {
  const TAIL = 2500 // 最后一个事件之后留一段时间，让画面收住
  const KEYFRAME = 128 // 每隔这么多事件存一份状态，拖动时从最近的一份开始重放
  // 跳过停顿：画面停下来之后，到下一个事件之前 before 为止，用 fast 倍速带过。
  // 普通事件过 after 算停下来，CPH 过 judge，终端里的程序结束后留 read 看输出
  const IDLE = { after: 700, before: 350, fast: 14, judge: 3600, read: 1500 }
  const settling = e => (e.script ? e.script.end + IDLE.read : e.kind === 'call' ? IDLE.judge : IDLE.after)

  // 状态对象不可变，每个事件返回新的状态
  const initialState = rec => ({
    ...rec.initial,
    saved: rec.initial.text, // 上次保存时的全文，用来判断标签页的未保存圆点
    placed: false, // 光标是主动移动过来的，而不是打字带过来的；只有这时才标出同名单词
    popup: null, // 候选弹窗 { items, focus, caret, query }
    calls: [], // 已经触发的插件命令 { command, at, text, script }
    focus: 'editor', // 键盘归谁用：'editor' 或 'terminal'
  })

  function reduce(s, e) {
    switch (e.kind) {
      case 'edit': case 'undo': case 'redo': return { ...s, text: ACM.splice(s.text, e), anchor: e.anchor, caret: e.caret, placed: false, focus: 'editor' }
      case 'cursor': return { ...s, anchor: e.anchor, caret: e.caret, placed: true, focus: 'editor' }
      // 每次刷新列表，弹窗都重新定位到当时的光标处，与 VS Code 一致
      case 'list': return { ...s, popup: { items: e.items, focus: e.focus, caret: s.caret, query: /[\w$]*$/.exec(s.text.slice(0, s.caret))[0] }, focus: 'editor' }
      case 'focus': return s.popup ? { ...s, popup: { ...s.popup, focus: e.focus } } : s
      case 'close': return { ...s, popup: null }
      case 'save': return { ...s, saved: s.text }
      case 'call': {
        const calls = [...s.calls, { command: e.command, at: e.at, text: s.text, script: e.script }]
        // Code Runner 运行前保存文件，然后键盘交给终端
        if (e.script) return { ...s, calls, saved: s.text, popup: null, focus: 'terminal' }
        // CPH 编译前会先保存文件
        return { ...s, calls, saved: /^cph\.(runTestCases|compileWithoutRunning)$/.test(e.command) ? s.text : s.saved, focus: 'editor' }
      }
      default: return s // accept 不改文本，也不关闭列表
    }
  }

  class Playback {
    // stage 是演出设置，见 staging.js
    constructor(rec, stage = ACM.STAGE_DEFAULTS) {
      this.recording = rec
      this.source = ACM.merge(rec) // 录制里的事件和手动插入的命令，时刻没有顺延
      this.arrange(stage)
      this.time = 0
      this.index = 0 // 已经发生的事件数
      this.state = this.frames[0]
    }

    // 定下每个事件的播放时刻。程序在终端里运行时键盘归终端用，
    // 后面要用到编辑器的事件等它结束再继续，彼此的间隔不变。
    arrange(stage) {
      this.stage = stage
      this.scene = ACM.sceneOf(stage, this.recording.lang)
      this.timeline = []
      this.settled = [0] // 第 i 项：发生 i 个事件之后，画面从什么时刻起停下来
      this.route = null
      let s = initialState(this.recording), delay = 0, busy = 0, first = true
      this.frames = [s]
      for (const event of this.source) {
        if (event.kind !== 'save' && event.kind !== 'close') delay = Math.max(delay, busy - event.at)
        const e = { ...event, at: event.at + delay }
        if (ACM.isRun(e)) {
          e.script = ACM.runScript(stage, this.scene, s.text, first)
          first = false
          busy = e.at + settling(e)
        }
        this.timeline.push(e)
        this.settled.push(Math.max(this.settled.at(-1), e.at + settling(e)))
        s = reduce(s, e)
        if (this.timeline.length % KEYFRAME === 0) this.frames.push(s)
      }
      this.duration = Math.max((this.timeline.at(-1)?.at ?? 0) + TAIL, this.settled.at(-1))
    }

    get ended() { return this.time >= this.duration }

    seek(time) {
      this.time = Math.min(Math.max(time, 0), this.duration)
      let lo = 0, hi = this.timeline.length
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (this.timeline[mid].at <= this.time) lo = mid + 1
        else hi = mid
      }
      this.goto(lo)
    }

    goto(index) {
      const k = Math.floor(index / KEYFRAME)
      let s = this.frames[k]
      for (let i = k * KEYFRAME; i < index; i++) s = reduce(s, this.timeline[i])
      this.index = index
      this.state = s
    }

    // 播放时每帧调用。elapsed 是已经乘过播放速度的毫秒数。
    advance(elapsed, skipIdle) {
      while (elapsed > 0 && !this.ended) {
        const idle = skipIdle ? this.idleSpan() : null
        let rate = 1, limit = this.duration
        if (idle && this.time < idle.from) limit = idle.from
        else if (idle && this.time < idle.to) { rate = IDLE.fast; limit = idle.to }
        const step = Math.min(elapsed * rate, limit - this.time)
        this.time += step
        elapsed -= step / rate
        while (this.index < this.timeline.length && this.timeline[this.index].at <= this.time) this.state = reduce(this.state, this.timeline[this.index++])
        if (step === 0) break
      }
    }

    // 当前空档里可以快进的区间
    idleSpan(index = this.index) {
      const next = this.timeline[index], from = this.settled[index], to = next && next.at - IDLE.before
      return to > from ? { from, to } : null
    }

    // 逐个事件前进或后退。同一毫秒的事件一起走，避免停在中间状态。
    step(direction) {
      const line = this.timeline
      if (direction > 0) {
        if (this.index < line.length) this.seek(line[this.index].at)
        else this.seek(this.duration)
      } else {
        const now = line[this.index - 1]?.at
        let i = this.index - 1
        while (i >= 0 && line[i].at === now) i--
        this.seek(line[i]?.at ?? 0)
      }
    }

    // 光标路线：第 i 项是发生 i 个事件之后光标的行列和总行数，滚动位置由它推出
    caretRoute() {
      if (this.route) return this.route
      let s = this.frames[0]
      const at = ({ text, caret }) => {
        const lines = ACM.splitLines(text), { line, column } = ACM.locate(lines, caret)
        return { line, column: ACM.visualColumn(lines[line].text, column), lines: lines.length }
      }
      this.route = [at(s)]
      for (const e of this.timeline) {
        const next = reduce(s, e)
        this.route.push(next.text === s.text && next.caret === s.caret ? this.route.at(-1) : at(next))
        s = next
      }
      return this.route
    }

    // ---- 改设置、插入命令。之后的事件会重新排时间 ----

    setStage(stage) { this.rearrange(this.source, stage) }

    // 在当前时刻插入一次插件命令，用来预览录制里没有的演出。终端里有程序在运行时，排到它结束之后
    insertCall(command) {
      const i = this.index, delay = i ? this.timeline[i - 1].at - this.source[i - 1].at : 0
      const at = Math.min(Math.round(this.time - delay), this.source[i]?.at ?? Infinity)
      this.source = this.source.toSpliced(i, 0, { kind: 'call', command, at, eventAt: at, manual: true })
      this.arrange(this.stage)
      this.seek(this.timeline[i].at)
    }

    clearCalls() { this.rearrange(this.source.filter(e => !e.manual), this.stage) }

    // 重排之后停在原来的位置：同一个事件之后同样久，但不越过下一个事件
    rearrange(source, stage) {
      const i = this.source.findLastIndex((e, k) => k < this.index && source.includes(e)), event = this.source[i]
      const since = this.time - (this.timeline[i]?.at ?? 0)
      this.source = source
      this.arrange(stage)
      const index = source.indexOf(event) + 1
      this.seek(Math.min((this.timeline[index - 1]?.at ?? 0) + since, (this.timeline[index]?.at ?? Infinity) - 1))
    }
  }

  Object.assign(ACM, { Playback, reduce, initialState })
})((globalThis.ACM ??= {}))
