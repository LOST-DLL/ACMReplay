// 把回放器、画面和控制栏接在一起。
;(ACM => {
  const $ = id => document.getElementById(id)
  const { body } = document
  const workbench = new ACM.Workbench($('workbench'))
  const track = new ACM.Track($('track'), { seek, dragging })

  // 地址栏参数，方便停在同一帧对照：#rec=1&t=34300&look=dark-modern&zoom=1.5&std=17&path=/home/acm/A.cpp&pause
  // 地址里的 + 会被当成空格，所以版本只写数字
  const params = new URLSearchParams(location.hash.slice(1))

  // 路径和 C++ 版本记在浏览器里，下次打开还在。浏览器不允许存取时，每次都从默认值开始
  const remembered = (() => { try { return JSON.parse(localStorage.getItem('acm-stage')) } catch { return null } })()
  function remember({ path, std }) { try { localStorage.setItem('acm-stage', JSON.stringify({ path, std })) } catch {} }

  function firstStage() {
    const chosen = { ...remembered }
    if (params.has('path')) chosen.path = params.get('path')
    if (params.has('std')) chosen.std = 'c++' + params.get('std')
    const stage = { ...ACM.STAGE_DEFAULTS }
    if (typeof chosen.path === 'string' && ACM.sceneOf({ ...stage, path: chosen.path })) stage.path = chosen.path
    if ([...$('std').options].some(option => option.value === chosen.std)) stage.std = chosen.std
    return stage
  }

  const app = {
    playback: null,
    playing: false,
    resume: false, // 拖动结束后是否接着播放
    speed: 1,
    skip: false,
    smooth: false,
    zoom: Number(params.get('zoom')) || 0, // 0 表示按窗口大小自动选择
    stage: firstStage(),
    recording: null, // 正在播放的是 ACM.recordings 里的哪一项
  }

  // ---- 录制 ----

  // entry 是 { name, raw, input, output }，后两项是这次运行时程序的输入和输出，可以没有。
  // 打不开时返回 false，原来的录制照常可用
  function open(entry) {
    let recording
    try { recording = ACM.parse(entry.raw) } catch (error) {
      report(`打不开“${entry.name}”：${error.message}`)
      return false
    }
    report('')
    app.recording = entry
    app.stage = { ...app.stage, input: entry.input ?? '', output: entry.output ?? '' }
    $('input').value = app.stage.input
    $('output').value = app.stage.output
    $('std').disabled = recording.lang !== 'cpp'
    load(new ACM.Playback(recording, app.stage))
    $('partial').hidden = !recording.partial
    $('partial').title = recording.warnings.join('\n') || '录制没有正常结束，只能预览'
    return true
  }

  // 换录制、改设置、插入命令之后都要刷新
  function load(playback) {
    app.playback = playback
    workbench.open(playback)
    track.show(playback)
    $('total').textContent = '/ ' + ACM.clock(playback.duration)
    $('clearCommands').hidden = !playback.timeline.some(e => e.manual)
  }

  async function openFile(file) {
    if (!file) return
    if (file.size > 20e6) return report(`打不开“${file.name}”：文件超过 20 MB`)
    const entry = { name: file.name, raw: await file.text() }
    if (!open(entry)) return
    ACM.recordings.push(entry)
    listRecordings(ACM.recordings.length - 1)
    play(true)
  }

  function listRecordings(selected) {
    $('recording').replaceChildren(...ACM.recordings.map(({ name }, i) => new Option(name, i, false, i === selected)))
  }

  function report(message) {
    $('problem').textContent = message
    $('problem').hidden = !message
    layout()
  }

  // ---- 播放 ----

  function play(on) {
    if (on && app.playback.ended) app.playback.seek(0)
    app.playing = on
    $('play').classList.toggle('playing', on)
    $('play').setAttribute('aria-label', on ? '暂停' : '播放')
  }
  function seek(time) { app.playback.seek(time) }
  function dragging(on) {
    if (on) { app.resume = app.playing; play(false) }
    else if (app.resume && !app.playback.ended) play(true)
  }
  function step(direction) { play(false); app.playback.step(direction) }

  function setSpeed(speed) {
    app.speed = speed
    for (const b of $('speeds').children) b.setAttribute('aria-pressed', Number(b.dataset.speed) === speed)
  }

  // 运行命令需要时间推进才看得到，所以插入后直接播放
  function insertCommand(command) {
    app.playback.insertCall(command)
    load(app.playback)
    play(true)
  }
  function clearCommands() {
    app.playback.clearCalls()
    load(app.playback)
  }

  // ---- 演出设置 ----

  function setStage(change) {
    app.stage = { ...app.stage, ...change }
    app.playback.setStage(app.stage)
    load(app.playback)
  }
  function setPath(path) {
    const valid = !!ACM.sceneOf({ ...app.stage, path })
    $('pathHint').hidden = valid
    $('path').setAttribute('aria-invalid', !valid)
    if (!valid) return // 画面保持上一个有效的路径
    setStage({ path })
    remember(app.stage)
  }

  // ---- 画面大小 ----

  // 窗口越大画面越大，按 0.25 一档放大，保证文字和细线清晰；窄窗口整体缩小
  function autoZoom(width) {
    if (width >= 1440) return Math.floor(width / 1440 * 4) / 4
    return Math.min(1, Math.max(.5, width / 1000))
  }
  function layout() {
    const margin = body.classList.contains('immersive') ? 0 : innerWidth < 760 ? 8 : 16
    const width = $('stage').clientWidth - margin * 2, height = $('stage').clientHeight - margin * 2
    if (width > 0 && height > 0) workbench.resize(width, height, app.zoom || autoZoom(width))
  }

  let sleep
  function wake() {
    body.classList.add('awake')
    clearTimeout(sleep)
    sleep = setTimeout(() => body.classList.remove('awake'), 2000)
  }
  function setImmersive(on) {
    if (on === body.classList.contains('immersive')) return
    body.classList.toggle('immersive', on)
    if (on) document.documentElement.requestFullscreen?.().catch(() => {}) // 不允许全屏时，铺满窗口也可以
    else if (document.fullscreenElement) document.exitFullscreen()
    document.activeElement?.blur()
    layout()
  }

  // ---- 每帧 ----

  let last = performance.now()
  function frame(now) {
    // 切走标签页或卡顿之后不补播，从停下的地方继续
    const elapsed = Math.min(now - last, 100)
    last = now
    const { playback } = app
    if (app.playing) {
      playback.advance(elapsed * app.speed, app.skip)
      if (playback.ended) play(false)
    }
    workbench.render({ playback, smooth: app.smooth, now })
    track.update()
    text('now', ACM.clock(playback.time))
    text('count', `事件 ${playback.index} / ${playback.timeline.length}`)
    requestAnimationFrame(frame)
  }
  function text(id, value) { if ($(id).textContent !== value) $(id).textContent = value }

  // ---- 控件 ----

  $('play').onclick = () => play(!app.playing)
  $('restart').onclick = () => seek(0)
  $('previous').onclick = () => step(-1)
  $('next').onclick = () => step(1)
  $('speeds').onclick = e => { if (e.target.dataset.speed) setSpeed(Number(e.target.dataset.speed)) }
  $('skip').onchange = e => { app.skip = e.target.checked }
  $('smooth').onchange = e => { app.smooth = e.target.checked }
  $('result').onchange = e => setStage({ result: e.target.value })
  $('path').oninput = e => setPath(e.target.value)
  $('std').onchange = e => { setStage({ std: e.target.value }); remember(app.stage) }
  for (const name of ['input', 'output']) $(name).oninput = e => setStage({ [name]: app.recording[name] = e.target.value })
  $('commands').onclick = e => { if (e.target.dataset.command) insertCommand(e.target.dataset.command) }
  $('clearCommands').onclick = clearCommands
  $('recording').onchange = e => { if (open(ACM.recordings[e.target.value])) play(true) }
  $('look').onchange = e => workbench.setLook(e.target.value)
  $('zoom').onchange = e => { app.zoom = Number(e.target.value); layout() }
  $('open').onclick = () => $('file').click()
  $('file').onchange = e => { openFile(e.target.files[0]); e.target.value = '' }
  $('immersive').onclick = () => setImmersive(true)
  $('stage').onclick = () => play(!app.playing)

  addEventListener('keydown', e => {
    if (e.ctrlKey || e.altKey || e.metaKey) return
    const typing = e.target.closest('select, input, textarea'), button = e.target.closest('button')
    const keys = {
      ' ': () => play(!app.playing),
      ArrowLeft: () => (e.shiftKey ? seek(app.playback.time - 5000) : step(-1)),
      ArrowRight: () => (e.shiftKey ? seek(app.playback.time + 5000) : step(1)),
      Home: () => seek(0),
      End: () => { play(false); seek(app.playback.duration) },
      f: () => setImmersive(!body.classList.contains('immersive')),
      Escape: () => setImmersive(false),
    }
    const act = keys[e.key.length === 1 ? e.key.toLowerCase() : e.key]
    if (!act || typing || (button && e.key === ' ')) return
    if (e.key !== 'Escape') e.preventDefault()
    act()
  })
  addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) setImmersive(false) })
  addEventListener('pointermove', wake)
  new ResizeObserver(layout).observe($('stage'))

  addEventListener('dragover', e => { e.preventDefault(); body.classList.add('dropping') })
  addEventListener('dragleave', e => { if (!e.relatedTarget) body.classList.remove('dropping') })
  addEventListener('drop', e => {
    e.preventDefault()
    body.classList.remove('dropping')
    openFile(e.dataTransfer.files[0])
  })

  // ---- 启动 ----

  $('look').append(...Object.entries(ACM.LOOKS).map(([id, look]) => new Option(look.name, id)))
  if (ACM.LOOKS[params.get('look')]) $('look').value = params.get('look')
  if (app.zoom) $('zoom').value = String(app.zoom)
  $('path').value = app.stage.path
  $('std').value = app.stage.std
  const first = ACM.recordings[Number(params.get('rec')) - 1] ? Number(params.get('rec')) - 1 : 0
  listRecordings(first)
  open(ACM.recordings[first])
  workbench.setLook($('look').value)
  layout()
  seek(Number(params.get('t')) || 0)
  play(!params.has('pause'))
  // 字体加载完再量一次字宽，然后开始逐帧绘制
  document.fonts.ready.then(() => { workbench.measure(); requestAnimationFrame(frame) })
})(globalThis.ACM)
