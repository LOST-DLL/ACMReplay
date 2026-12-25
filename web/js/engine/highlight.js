// C / C++ 着色：一遍扫描切词，一遍根据前后文分类。
// 分类结果对照 VS Code 自带的 C++ 语法，再加上 C++ 扩展的语义着色（函数、类型、参数、流操作符）。
// 其他语言只区分注释、字符串和数字。
;(ACM => {
  const words = s => new Set(s.split(' '))
  const CONTROL = words('return if else for while do switch case default break continue goto using throw try catch new delete operator co_await co_return co_yield')
  const STORAGE = words('int long short char bool float double void auto unsigned signed wchar_t char8_t char16_t char32_t struct class union enum namespace typedef template typename public private protected')
  const MODIFIER = words('const constexpr consteval constinit static inline extern volatile mutable thread_local virtual explicit friend override final noexcept decltype sizeof alignof static_cast dynamic_cast const_cast reinterpret_cast typeid static_assert concept requires')
  const CONSTANT = words('true false nullptr NULL this')
  const PRIMITIVE = words('int long short char bool float double void auto unsigned signed wchar_t char8_t char16_t char32_t')
  const STD_TYPE = words('string string_view wstring vector map set multiset multimap unordered_map unordered_set unordered_multiset unordered_multimap pair tuple queue priority_queue stack deque list forward_list array bitset complex valarray optional variant any span function istream ostream iostream stringstream istringstream ostringstream ifstream ofstream fstream ios ios_base size_t ssize_t ptrdiff_t int8_t int16_t int32_t int64_t uint8_t uint16_t uint32_t uint64_t intptr_t uintptr_t __int128 greater less greater_equal less_equal equal_to plus minus multiplies hash allocator numeric_limits initializer_list mt19937 mt19937_64 random_device uniform_int_distribution uniform_real_distribution')
  const STREAM = words('cin cout cerr clog')
  const STD_FUNCTION = words('endl flush ws setprecision setw setfill fixed scientific')
  const STD_MACRO = words('INT_MAX INT_MIN UINT_MAX LONG_MAX LONG_MIN LLONG_MAX LLONG_MIN ULLONG_MAX CHAR_BIT EOF M_PI DBL_MAX DBL_MIN')

  // 捕获组：1 注释  2 字符串或字符  4 数字  5 标识符  6 空白  7 运算符  8 括号  9 其他
  const TOKEN = /(\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$))|(R"([^(\s\\]{0,16})\([\s\S]*?(?:\)\3"|$)|"(?:[^"\\]|\\[\s\S])*"?|'(?:[^'\\]|\\[\s\S])*'?)|((?:\d|\.\d)(?:[eEpP][+-]|[\w.]|'\d)*)|([A-Za-z_$][\w$]*)|(\s+)|(::|->|\+\+|--|<<=?|>>=?|&&|\|\||[-+*/%&|^=!<>]=?|[?:~.])|([()[\]{}])|([\s\S])/gy
  const GENERIC = /(#[^\r\n]*|\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$))|("""[\s\S]*?(?:"""|$)|(')?"(?:[^"\\\r\n]|\\.)*"?|'(?:[^'\\\r\n]|\\.)*'?)|(\d[\w.]*)|([A-Za-z_$][\w$]*)|(\s+)|([-+*/%&|^=!<>?:~.]+)|([()[\]{}])|([\s\S])/gy
  const GROUPS = { 1: 'comment', 2: 'string', 4: 'number', 5: 'word', 6: 'space', 7: 'operator', 8: 'bracket', 9: 'punct' }

  function scan(text, pattern) {
    const tokens = []
    pattern.lastIndex = 0
    for (let m; pattern.lastIndex < text.length && (m = pattern.exec(text));) {
      const group = [1, 2, 4, 5, 6, 7, 8, 9].find(g => m[g] !== undefined)
      tokens.push({ from: m.index, to: m.index + m[0].length, text: m[0], type: GROUPS[group] })
    }
    return tokens
  }

  // 返回 { tokens, brackets, functions }
  //   tokens     [{ from, to, type, level? }]，已去掉空白，按位置排序
  //   brackets   [{ offset, level, mate }]，mate 是配对括号的下标，没有则为 -1
  //   functions  [{ name, from, to }]，函数体范围，面包屑用
  function highlight(text, lang) {
    const isCpp = /^(c|cpp|cuda-cpp)$/.test(lang)
    const all = scan(text, isCpp ? TOKEN : GENERIC).filter(t => t.type !== 'space')
    const functions = isCpp ? classify(text, all.filter(t => t.type !== 'comment')) : []
    if (!isCpp) all.forEach(t => { if (t.type === 'word') t.type = 'variable' })
    return { tokens: splitEscapes(all), brackets: pairBrackets(all), functions }
  }

  function classify(text, toks) {
    const types = new Set(), macros = new Set(), enumerators = new Set()
    let params = new Set(), stream = false, directive = '', lineEnd = -1
    let depth = 0, enumDepth = -1, signature = null
    const functions = []

    for (let i = 0; i < toks.length; i++) {
      const t = toks[i], prev = toks[i - 1], next = toks[i + 1]

      // 预处理行：指令名、<头文件>、宏名
      if (t.from >= lineEnd) directive = ''
      if (t.text === '#' && /(^|\n)[ \t]*$/.test(text.slice(0, t.from))) {
        const end = text.slice(t.from).search(/(?<!\\)\r?\n/)
        lineEnd = end < 0 ? text.length : t.from + end
        const name = next?.type === 'word' && next.to <= lineEnd ? next : null
        directive = name?.text ?? '#'
        const target = toks[name ? i + 2 : i + 1]
        const known = /^(include|include_next|define|undef|ifdef|ifndef|if|elif|else|endif|pragma|error|warning|line)$/.test(directive)
          && !(/^(define|undef|ifdef|ifndef)$/.test(directive) && !(target?.from < lineEnd))
        t.type = known ? 'control' : name ? 'variable' : 'punct'
        if (name) { name.type = t.type; i++ }
        if (/^include/.test(directive) && target && target.from < lineEnd && /^[<"]/.test(target.text)) {
          // 尖括号里的内容整体算一个字符串，包括还没打完的部分
          const close = target.text[0] === '<' ? text.slice(target.from, lineEnd).indexOf('>') : -1
          const to = close >= 0 ? target.from + close + 1 : lineEnd
          let j = i + 1
          while (toks[j] && toks[j].from < to) toks[j++].type = 'string'
          i = j - 1
        } else if (/^(define|undef|ifdef|ifndef)$/.test(directive) && target?.type === 'word' && target.from < lineEnd) {
          target.type = 'macro'
          if (directive === 'define') macros.add(target.text)
          i++
        }
        continue
      }

      if (t.type === 'bracket') {
        if (t.text === '{') {
          if (signature?.closed) { functions.push({ name: signature.name, from: signature.from, to: text.length, depth }); signature = null }
          depth++
        } else if (t.text === '}') {
          depth--
          if (depth <= enumDepth) enumDepth = -1
          const open = functions.at(-1)
          if (open && open.depth === depth && open.to === text.length) { open.to = t.to; params = new Set() }
        } else if (signature && t.text === '(') signature.parens++
        else if (signature && t.text === ')' && --signature.parens === 0) signature.closed = true
        if ('{}'.includes(t.text)) stream = false
        continue
      }
      if (t.text === ';') { stream = false; signature = null; continue }
      if (directive === 'define' && (t.type === 'operator' || t.type === 'punct')) { t.type = 'macro'; continue }
      if (t.type === 'operator') {
        // cin >> x、cout << x 的操作符是重载函数，按函数着色
        if (stream && (t.text === '<<' || t.text === '>>') && next && next.text !== ';') t.type = 'function'
        else if ((t.text === '&' || t.text === '*') && signature && isTypeName(typeBefore(toks, i - 1))) t.type = 'modifier'
        else if (t.text === '.' || t.text === ':' || t.text === '::' || t.text === '->') t.type = 'punct'
        continue
      }
      if (t.type === 'number' && /^\d[\d.']*[eE][+-]?$/.test(t.text)) t.type = 'invalid' // 1e5 只打到 1e
      if (t.type !== 'word') continue

      const sameLine = (a, b) => !/[\r\n]/.test(text.slice(a.to, b.from))
      const w = t.text, member = (prev?.text === '.' || prev?.text === '->') && sameLine(prev, t)
      if (!member) {
        // using namespace 后面还没写名字时，using 暂时是普通单词的颜色
        if (w === 'using' && next?.text === 'namespace' && !isPlainWord(toks[i + 2])) { t.type = 'variable'; continue }
        if (CONTROL.has(w)) { t.type = 'control'; continue }
        if (STORAGE.has(w)) { t.type = 'storage'; if (w === 'enum') enumDepth = depth; continue }
        if (MODIFIER.has(w)) { t.type = 'modifier'; continue }
        if (CONSTANT.has(w)) { t.type = 'constant'; continue }
      }
      if (macros.has(w) || STD_MACRO.has(w)) { t.type = 'macro'; continue }
      if (STREAM.has(w)) stream = true

      const before = prev?.text, call = next?.text === '('
      if (/^(struct|class|union|enum|typename|namespace|concept)$/.test(before)) { t.type = 'type'; types.add(w); continue }
      if (before === 'using' && next?.text === '=') { t.type = 'type'; types.add(w); continue }
      if (next?.text === '::') { t.type = 'type'; continue }
      if (next?.text === ';' && lineHasTypedef(toks, i)) { t.type = 'type'; types.add(w); continue }
      if (enumDepth >= 0 && depth > enumDepth && /^[{,]$/.test(before)) { t.type = 'enumMember'; enumerators.add(w); continue }
      if (enumerators.has(w)) { t.type = 'enumMember'; continue }

      if (next?.text === ':' && depth > 0 && /^[;{}]$/.test(before)) { t.type = 'label'; continue }
      const declared = isTypeName(prev) || (/^[&*>]$/.test(before) && isTypeName(typeBefore(toks, i - 1)))
      if (!member && !declared && (types.has(w) || STD_TYPE.has(w))) { t.type = 'type'; continue }
      if (!member && !call && isPlainWord(next) && sameLine(t, next)) { t.type = 'type'; continue }
      if (signature && !signature.closed && declared) { t.type = 'param'; params.add(w); continue }
      if (call && !(declared && depth > 0)) {
        t.type = 'function'
        if (declared && depth === 0) { signature = { name: w, from: t.from, parens: 0, closed: false }; params = new Set() }
        continue
      }
      if (STD_FUNCTION.has(w) && !member) { t.type = 'function'; continue }
      t.type = params.has(w) && !member ? 'param' : 'variable'
    }
    return functions
  }

  const isPlainWord = t => t?.type === 'word' && ![CONTROL, STORAGE, MODIFIER, CONSTANT].some(set => set.has(t.text))

  const isTypeName = t => !!t && (t.type === 'type' || (t.type === 'storage' && PRIMITIVE.has(t.text)))

  // 从 & * > 往回找它修饰的类型：vector<int>& a 里的 vector
  function typeBefore(toks, i) {
    while (i >= 0 && /^[&*]$/.test(toks[i].text)) i--
    if (!/^>>?$/.test(toks[i]?.text ?? '')) return toks[i]
    for (let angle = 0; i >= 0 && !/^[;{}]$/.test(toks[i].text); i--) {
      if (/^>>?$/.test(toks[i].text)) angle += toks[i].text.length
      else if (toks[i].text === '<' && --angle === 0) return toks[i - 1]
    }
    return undefined
  }

  function lineHasTypedef(toks, i) {
    while (i > 0 && !/^[;{}]$/.test(toks[i - 1].text)) i--
    return toks[i].text === 'typedef'
  }

  // 字符串里的转义序列单独着色
  function splitEscapes(tokens) {
    return tokens.flatMap(t => {
      if (t.type !== 'string' || !t.text.includes('\\') || t.text.startsWith('R"')) return [t]
      const parts = []
      let at = 0
      for (const m of t.text.matchAll(/\\(?:x[\da-fA-F]{1,2}|[0-7]{1,3}|u[\da-fA-F]{4}|.)/g)) {
        if (m.index > at) parts.push({ from: t.from + at, to: t.from + m.index, type: 'string' })
        parts.push({ from: t.from + m.index, to: t.from + m.index + m[0].length, type: 'escape' })
        at = m.index + m[0].length
      }
      if (at < t.text.length) parts.push({ from: t.from + at, to: t.to, type: 'string' })
      return parts
    })
  }

  // 括号对着色：按嵌套深度循环三种颜色，多余的右括号标为不匹配
  function pairBrackets(tokens) {
    const brackets = [], stack = []
    for (const t of tokens) {
      if (t.type !== 'bracket') continue
      const b = { offset: t.from, level: stack.length, mate: -1 }, me = brackets.push(b) - 1
      if ('([{'.includes(t.text)) stack.push({ me, close: { '(': ')', '[': ']', '{': '}' }[t.text] })
      else {
        // 找到最近的同类左括号；中间没闭合的视为残缺，直接丢弃
        let k = stack.length - 1
        while (k >= 0 && stack[k].close !== t.text) k--
        if (k < 0) b.level = -1
        else {
          b.mate = stack[k].me
          b.level = brackets[b.mate].level
          brackets[b.mate].mate = me
          stack.length = k
        }
      }
      t.level = b.level
    }
    return brackets
  }

  Object.assign(ACM, { highlight })
})((globalThis.ACM ??= {}))
