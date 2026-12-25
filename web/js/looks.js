// 两套 VS Code 外观。颜色取自 VS Code 1.151.1 自带的主题，尺寸取自它的样式表。
// 这里只有数据：移植到 Unity 时，把整张表换成 ScriptableObject 或 USS 变量即可。
;(ACM => {
  // 编辑器排版，两套外观相同
  const EDITOR = {
    fontFamily: "Consolas, 'Courier New', monospace",
    fontSize: 14,
    lineHeight: 19,
    codeLeft: 68, // 代码起点
    numberRight: 42, // 行号右边缘
    caretWidth: 2,
    caretBlink: 500, // 光标亮、灭各持续的毫秒数，有动作后重新从亮开始
    minimapColumns: 120,
    rulerWidth: 14,
    suggestWidth: 430,
  }

  // 集成终端排版。字体字号与编辑器相同，但每个字格是整数个物理像素，所以字距更紧
  const TERMINAL = {
    left: 20, // 文字起点，左边留给运行状态图标
    ruler: 14, // 右侧标尺的宽度
    lineHeight: 1.1, // Linux 上的默认值，Windows 和 macOS 上是 1
  }

  // 两套主题里相同的语法颜色
  const SYNTAX = {
    escape: '#D7BA7D', number: '#B5CEA8', control: '#C586C0', modifier: '#569CD6', constant: '#569CD6',
    type: '#4EC9B0', macro: '#569CD6', operator: '#D4D4D4', invalid: '#F44747', label: '#C8C8C8',
    bracket0: '#FFD700', bracket1: '#DA70D6', bracket2: '#179FFF', bracketBad: '#FF1212CC',
  }

  // 候选图标的颜色，两套主题相同
  const SYMBOLS = { symbolFunction: '#B180D7', symbolClass: '#EE9D28', symbolVariable: '#75BEFF' }

  // 终端里相同的颜色：提示符、编译信息（都是 ANSI 亮色）、每条命令的运行状态
  const ANSI = {
    user: '#23D18B', path: '#3B8EEA', failure: '#F14C4C', warning: '#D670D6', notice: '#29B8DB',
    open: '#FFFFFF40', passed: '#1B81A8', failed: '#F14C4C',
  }

  const LOOKS = {
    // VS Code 1.151 的默认外观
    'dark-2026': {
      name: 'Dark 2026（默认）',
      floating: true, // 侧边栏、编辑器、面板是带圆角的浮动卡片
      metrics: { title: 35, activity: 44, side: 300, sideTitle: 32, tabs: 28, breadcrumbs: 22, panelTitle: 32, status: 22, gap: 4, radius: 8, widgetRadius: 8, terminalPad: 8 },
      colors: {
        shell: '#191A1B', side: '#191A1B', panel: '#191A1B', border: '#2A2B2C', cardBorder: '#242526',
        text: '#BFBFBF', muted: '#8C8C8C', icon: '#8C8C8C', titleText: '#8C8C8C', statusText: '#8C8C8C',
        activityOn: '#BFBFBF', activityOff: '#8C8C8C', activityMark: '#FFFFFF22',
        badge: '#307E9F', remote: '#307E9F', accent: '#3994BC',
        commandCenter: '#191A1B', commandCenterBorder: '#2E3031',
        rowSelected: '#2C2D2E', rowSelectedText: '#EDEDED',
        tabStrip: '#202122', tabOn: '#121314', tabOnText: '#BFBFBF', tabBorder: '#2A2B2C', breadcrumb: '#8C8C8C',
        editor: '#121314', code: '#BBBEBF', lineNumber: '#858889', lineNumberOn: '#BBBEBF', caret: '#BBBEBF',
        lineFill: '#242526', lineEdge: 'transparent', selection: '#276782DD', selectionOff: '#27678260', wordMark: '#27678250',
        guide: '#8384854D', guideOn: '#838485', bracketFill: '#3994BC55', bracketEdge: '#2A2B2C', rulerEdge: '#2A2B2C',
        widget: '#202122', widgetEdge: '#2A2B2C', widgetText: '#BFBFBF', widgetOn: '#FFFFFF26', widgetOnText: '#FFFFFF',
        widgetOutline: '#3994BCB3', match: '#BFBFBF', matchOn: '#48A0C7',
        input: '#191A1B', inputEdge: '#333536',
      },
      terminal: { ...ANSI, text: '#CCCCCC', cursor: '#BFBFBF', rulerEdge: '#2A2B2C', shadow: '#191B1D4D' },
      syntax: { ...SYNTAX, comment: '#8B949E', string: '#A5D6FF', storage: '#FF7B72', function: '#D2A8FF', variable: '#C9D1D9', param: '#FFA657', enumMember: '#79C0FF', punct: '#BBBEBF' },
    },
    // 之前几年的默认外观
    'dark-modern': {
      name: 'Dark Modern',
      floating: false,
      metrics: { title: 35, activity: 48, side: 300, sideTitle: 35, tabs: 35, breadcrumbs: 22, panelTitle: 35, status: 22, gap: 0, radius: 0, widgetRadius: 3, terminalPad: 0 },
      colors: {
        shell: '#181818', side: '#181818', panel: '#181818', border: '#2B2B2B', cardBorder: '#2B2B2B',
        text: '#CCCCCC', muted: '#9D9D9D', icon: '#CCCCCC', titleText: '#CCCCCC', statusText: '#CCCCCC',
        activityOn: '#D7D7D7', activityOff: '#868686', activityMark: 'transparent',
        badge: '#0078D4', remote: '#0078D4', accent: '#0078D4',
        commandCenter: '#FFFFFF0D', commandCenterBorder: '#CCCCCC33',
        rowSelected: '#37373D', rowSelectedText: '#CCCCCC',
        tabStrip: '#181818', tabOn: '#1F1F1F', tabOnText: '#FFFFFF', tabBorder: '#2B2B2B', breadcrumb: '#A9A9A9',
        editor: '#1F1F1F', code: '#CCCCCC', lineNumber: '#6E7681', lineNumberOn: '#CCCCCC', caret: '#AEAFAD',
        lineFill: 'transparent', lineEdge: '#282828', selection: '#264F78', selectionOff: '#3A3D41', wordMark: '#575757B8',
        guide: '#404040', guideOn: '#707070', bracketFill: '#0064001A', bracketEdge: '#888888', rulerEdge: '#2B2B2B',
        widget: '#202020', widgetEdge: '#454545', widgetText: '#CCCCCC', widgetOn: '#04395E', widgetOnText: '#FFFFFF',
        widgetOutline: 'transparent', match: '#2AAAFF', matchOn: '#2AAAFF',
        input: '#313131', inputEdge: '#3C3C3C',
      },
      terminal: { ...ANSI, text: '#CCCCCC', cursor: '#CCCCCC', rulerEdge: '#010409', shadow: '#000000' },
      syntax: { ...SYNTAX, comment: '#6A9955', string: '#CE9178', storage: '#569CD6', function: '#DCDCAA', variable: '#9CDCFE', param: '#9CDCFE', enumMember: '#4FC1FF', punct: '#CCCCCC' },
    },
  }

  // 把一套外观写成 CSS 变量：--c- 颜色，--s- 语法颜色，--t- 终端颜色，--m- 尺寸
  function applyLook(element, id) {
    const look = LOOKS[id], kebab = s => s.replace(/[A-Z]/g, c => '-' + c.toLowerCase())
    const set = (prefix, table, unit = '') => { for (const [k, v] of Object.entries(table)) element.style.setProperty(`--${prefix}-${kebab(k)}`, v + unit) }
    set('c', { ...look.colors, ...SYMBOLS })
    set('s', look.syntax)
    set('t', look.terminal)
    set('m', look.metrics, 'px')
    set('m', { codeLeft: EDITOR.codeLeft, numberRight: EDITOR.numberRight, line: EDITOR.lineHeight, font: EDITOR.fontSize, caret: EDITOR.caretWidth, ruler: EDITOR.rulerWidth, suggest: EDITOR.suggestWidth, terminalLeft: TERMINAL.left, terminalRuler: TERMINAL.ruler }, 'px')
    element.style.setProperty('--font-code', EDITOR.fontFamily)
    element.classList.toggle('floating', look.floating)
    return look
  }

  Object.assign(ACM, { EDITOR, TERMINAL, LOOKS, applyLook })
})((globalThis.ACM ??= {}))
