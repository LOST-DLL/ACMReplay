// 集成终端里的 Code Runner：执行命令、编译、等待输入、输出结果。
// 录制只记下“运行了”，终端里发生的事由这里编排。编排的结果是一串定好时刻的写入，
// 某一刻的内容就是此前全部写入的总和，因此可以随意拖动。
;(ACM => {
  const TIMING = {
    shell: 300, // 第一次运行要先打开终端
    compile: 1100,
    react: 450, // 从程序开始等输入，到按下第一个键
    keys: [120, 95, 150, 110, 175, 90, 135], // 输入时各次按键的间隔，循环使用
    enter: 260, // 按回车之前的停顿
    paste: 40, // 输入超过这么多字符时当作粘贴，一次出现
    program: 20,
  }

  // 各语言的占位文件名、图标、状态栏文字，以及 Code Runner 执行的命令。
  // 命令里的 $ 变量与插件设置的写法相同，$std 换成演出设置里的 C++ 版本。
  const LANGUAGES = {
    cpp: { file: 'A.cpp', also: ['.cc', '.cxx', '.c++'], icon: 'cpp', name: 'C++', run: 'cd $dir && g++ -std=$std $fileName -o $fileNameWithoutExt && $dir$fileNameWithoutExt' },
    c: { file: 'A.c', icon: 'c', name: 'C', run: 'cd $dir && gcc $fileName -o $fileNameWithoutExt && $dir$fileNameWithoutExt' },
    java: { file: 'Main.java', icon: 'java', name: 'Java', run: 'cd $dir && javac $fileName && java $fileNameWithoutExt' },
    python: { file: 'A.py', icon: 'python', name: 'Python', run: 'python3 -u $fullFileName' },
    rust: { file: 'a.rs', icon: 'rust', name: 'Rust', run: 'cd $dir && rustc $fileName && $dir$fileNameWithoutExt' },
    go: { file: 'a.go', icon: 'go', name: 'Go', run: 'go run $fullFileName' },
    javascript: { file: 'a.js', icon: 'javascript', name: 'JavaScript', run: 'node $fullFileName' },
  }
  const languageOf = id => LANGUAGES[id] ?? { file: 'A.txt', icon: 'default', name: id || 'Plain Text', run: '$fullFileName' }

  // 由文件路径得到画面里要用的名字、提示符和命令。路径不是 Linux 的绝对路径时返回 null
  function sceneOf({ path, std, user, host }, lang) {
    const language = languageOf(lang), extensionOf = name => /\.[^.]+$/.exec(name)[0]
    const full = path.trim().replace(/^~(?=\/|$)/, '/home/' + user).replace(/\/+/g, '/')
    if (!full.startsWith('/') || full.includes('\\')) return null
    // 最后一段带扩展名就是文件，否则整个路径都是文件夹。扩展名与录制的语言不符时换成对的
    const [, folder, given] = /^(.*\/)([^/]+\.[^/.]+)$/.exec(full) ?? [null, full.replace(/\/?$/, '/'), language.file]
    const own = extensionOf(language.file), kept = [own, ...(language.also ?? [])].includes(extensionOf(given))
    const stem = given.slice(0, -extensionOf(given).length), file = kept ? given : stem + own

    const dir = folder.slice(0, -1) || '/', home = /^\/(home\/[^/]+|root)(?=\/)/.exec(folder)?.[0]
    const owner = home ? home.split('/').at(-1) : user
    const values = { dir: `"${folder}"`, fullFileName: `"${folder}${file}"`, fileName: file, fileNameWithoutExt: stem, std }
    return {
      language, file, stem,
      workspace: dir.split('/').at(-1) || '/',
      binary: language.run.endsWith('$dir$fileNameWithoutExt') ? stem : null, // 编译后多出来的可执行文件
      // Ubuntu 默认的 bash 提示符
      prompt: [{ text: `${owner}@${host}`, style: 'user' }, { text: ':' }, { text: home ? '~' + dir.slice(home.length) : dir, style: 'path' }, { text: owner === 'root' ? '# ' : '$ ' }],
      command: language.run.replace(/\$(\w+)/g, (_, name) => values[name]),
    }
  }

  const isRun = e => /^code-runner\.run/.test(e.command)

  // 一次运行写进终端的全部内容。时刻都从执行命令算起：built 编译完成（失败时为 null），end 重新出现提示符。
  // text 是运行时的代码，first 表示这个终端是第一次用
  function runScript(stage, scene, text, first) {
    const writes = [], failed = stage.result === 'compile-error'
    let at = first ? TIMING.shell : 0
    const write = (runs, kind) => writes.push({ at, runs, kind })
    if (first) write(scene.prompt, 'prompt')
    write([{ text: scene.command + '\n' }], 'command')
    at += TIMING.compile
    const built = failed ? null : at
    if (failed) write(compilerRuns(stage.compileError(scene.file, text)))
    else {
      const input = stage.input.trimEnd(), keys = input.length > TIMING.paste ? [input] : [...input]
      keys.forEach((key, i) => {
        at += i === 0 ? TIMING.react : key === '\n' ? TIMING.enter : TIMING.keys[i % TIMING.keys.length]
        write([{ text: key }])
      })
      if (input) {
        at += TIMING.enter
        write([{ text: '\n' }])
      }
      at += TIMING.program
      if (stage.output) write([{ text: stage.output.replace(/\n?$/, '\n') }])
    }
    write(scene.prompt, 'prompt')
    return { writes, built, end: at, failed }
  }

  // g++ 的配色：文件位置和引号里的内容加粗，error、note 和它们的指示符各有颜色
  const SEVERITY = { error: 'failure', 'fatal error': 'failure', warning: 'warning', note: 'notice' }
  function compilerRuns(message) {
    const runs = [], lines = message.trimEnd().split('\n'), pointer = line => /^( *\| *)([~^]+)/.exec(line ?? '')
    const add = (text, style) => { if (text) runs.push({ text, style }) }
    let severity = 'failure'
    lines.forEach((line, i) => {
      const mark = pointer(line) ?? pointer(lines[i + 1]) // 指示符，以及它上面那行源码里被指着的部分
      const place = /^(\S+?:(?:\d+:)*)(?: (fatal error|error|warning|note): )?(.*)$/.exec(line)
      if (mark) {
        const from = mark[1].length, to = mark[0].length
        add(line.slice(0, from))
        add(line.slice(from, to), severity)
        add(line.slice(to))
      } else if (place) {
        const [, where, kind, rest] = place
        add(where, 'bold')
        if (kind) {
          severity = SEVERITY[kind]
          add(' ')
          add(kind + ': ', severity)
        }
        rest.split(/(?<=‘)([^’]*)(?=’)/).forEach((part, k) => add(part, k % 2 ? 'bold' : undefined))
      } else add(line)
      add('\n')
    })
    return runs
  }

  // 终端此刻的内容，还没有运行过时返回 null。status 依次是每条命令的状态，built 表示已经编译出程序
  function terminalAt(calls, time) {
    const runs = calls.filter(call => call.script)
    if (!runs.length) return null
    return {
      writes: runs.flatMap(({ at, script }) => script.writes.filter(w => at + w.at <= time)),
      status: runs.map(({ at, script }) => (time < at + script.end ? 'open' : script.failed ? 'failed' : 'passed')),
      built: runs.some(({ at, script }) => script.built !== null && at + script.built <= time),
    }
  }

  // 占两格的字符：中日韩文字、全角符号、表情
  const WIDE = /[\u1100-\u115f\u2e80-\u303e\u3041-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{1f300}-\u{1f64f}\u{1f900}-\u{1f9ff}\u{20000}-\u{3fffd}]/u

  // 按列数折成一行行字格。每行是若干段 { text, style, wide }；prompts 是每个提示符所在的行，
  // 以及它连同命令一共占几行（命令还没执行时为 0）
  function wrapTerminal(writes, columns) {
    const rows = [[]], prompts = []
    let column = 0
    const breakRow = () => { rows.push([]); column = 0 }
    const put = (ch, style) => {
      const wide = WIDE.test(ch), cells = wide ? 2 : 1
      if (column + cells > columns) breakRow()
      const row = rows.at(-1), last = row.at(-1)
      if (last && last.style === style && last.wide === wide) last.text += ch
      else row.push({ text: ch, style, wide })
      column += cells
    }
    for (const { runs, kind } of writes) {
      if (kind === 'prompt') prompts.push({ row: rows.length - 1, height: 0 })
      for (const { text, style } of runs) for (const ch of text) {
        if (ch === '\n') breakRow()
        else if (ch !== '\t') put(ch, style)
        else for (let n = Math.min(8 - column % 8, columns - 1 - column); n > 0; n--) put(' ', style)
      }
      if (kind === 'command') prompts.at(-1).height = rows.length - 1 - prompts.at(-1).row
    }
    return { rows, prompts, cursor: { row: rows.length - 1, column: Math.min(column, columns - 1) } }
  }

  // 命令滚出画面以后，终端把它固定在顶端，直到下一条命令顶上来。top 是最上面的一行，height 是可见行数。
  // 返回要固定的行、是否截断、向上让出几行；不需要固定时返回 null
  function stickyCommand({ prompts }, top, height) {
    const k = prompts.findLastIndex(p => p.row <= top), command = prompts[k], next = prompts[k + 1]
    const count = Math.min(command?.height ?? 0, 5, Math.floor(height * .4))
    if (!count || command.row === top) return null
    return { from: command.row, count, cut: count < command.height, up: next ? Math.max(0, top + count - next.row) : 0 }
  }

  Object.assign(ACM, { languageOf, sceneOf, isRun, runScript, terminalAt, wrapTerminal, stickyCommand })
})((globalThis.ACM ??= {}))
