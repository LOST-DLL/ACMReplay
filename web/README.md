# 编码回放（网页版）

双击 `index.html` 就能播放，不需要服务器。

## 打开别的录制

- 临时看一份：点“打开文件”，或把文件拖进窗口。支持 `.signals.json`（格式见 [docs/format.md](../docs/format.md)）和[录制器](https://github.com/LOST-DLL/ACMRecorder)写出的原始 `.jsonl`（即 `Examples` 里的文件）。
- 固定放进下拉框：把文件放到 `Examples` 或 `web/samples`，在项目根目录运行 `node tools/embed.mjs`。

## Code Runner 的路径、C++ 版本、输入和输出

点“演出设置”修改，画面马上跟着变，路径和版本会记住。

- **文件路径**写 Linux 路径，如 `/home/acm/contest/A.cpp` 或 `~/cf/1900/B.cpp`。终端的命令和提示符、标签页、资源管理器、CPH 面板都跟着它走。
- **程序输入和输出**录制里没有，要自己填。固定放进下拉框的录制，可以在 `web/samples` 里写同名的 `.in` 和 `.out`（如 `dec23.in`、`dec23.out`），再运行上面的命令。

程序运行时键盘归终端用。如果录制里下一次编辑来得太早，会等程序结束再继续，后面的节奏不变。

## 快捷键

| 按键 | 作用 |
|---|---|
| 空格 | 播放、暂停 |
| ← → | 上一个、下一个事件 |
| Shift + ← → | 后退、前进 5 秒 |
| Home、End | 开头、结尾 |
| F、Esc | 进入、退出沉浸模式 |

## 停在同一帧对照

地址后面加参数可以直接打开某一帧，适合和 Unity 版并排比较：

```
index.html#rec=4&t=112000&look=dark-modern&zoom=1&std=17&path=/home/acm/contest/A.cpp&pause
```

`rec` 是下拉框里的第几份，`t` 是毫秒，`look` 是 `dark-2026` 或 `dark-modern`，`zoom` 是放大倍数，`std` 和 `path` 是 C++ 版本和文件路径，`pause` 表示不自动播放。

## 录制里没有、由网页补上的内容

- **运行过程和结果**：录制只记下执行了哪个命令。CPH 由 `js/engine/staging.js` 编排，Code Runner 在终端里编译、等待输入、输出结果，由 `js/engine/terminal.js` 编排。编译时间、敲键间隔都在文件开头。
- **候选图标**：录制只有候选文字，图标按名字推断。
- **文件名、文件夹、用户名**：由演出设置里的文件路径得出。默认值在 `js/engine/staging.js`。
- **保存**：`.signals.json` 不含保存事件，所以标签页上的未保存圆点只在 CPH 或 Code Runner 运行后消失。原始 `.jsonl` 有保存事件。

## 移植到 Unity 6

画面只由“时间 → 事件序号 → 状态”决定，不依赖上一帧，所以可以任意拖动、倒退和变速。移植时保留这一点。

| 网页 | 内容 | Unity 里对应 |
|---|---|---|
| `js/engine/recording.js` | 读取、展开、校验、合并 | C# 静态类，用 Newtonsoft.Json 解析 |
| `js/engine/playback.js` | 回放器和画面状态 | 普通 C# 类，由 `Update` 推进 |
| `js/engine/highlight.js` | C++ 着色 | C# 静态类 |
| `js/engine/editor-model.js` | 行列换算、滚动、缩进线、括号匹配、候选图标 | C# 静态类 |
| `js/engine/staging.js` | 演出设置的默认值，CPH 的演出 | C# 静态类，`result` 换成关卡判定 |
| `js/engine/terminal.js` | 路径与命令，Code Runner 在终端里的演出，终端折行 | C# 静态类，输入输出由关卡给出 |
| `js/looks.js` | 颜色、尺寸 | ScriptableObject |
| `js/workbench.js`、`css/workbench.css`、`index.html` | VS Code 画面 | UI Toolkit。布局只用了 flex 和绝对定位 |
| `js/deck.js`、`css/deck.css`、`js/main.js` | 预览用的播放控制 | 游戏里不需要 |
| `tests/engine.test.mjs` | 引擎测试 | 逐条照搬到 Unity Test Framework |

字体要注意两点：Consolas 不能随游戏分发，可以优先用玩家系统里的，再附带一款开源等宽字体（如 JetBrains Mono、Cascadia Code）备用；`assets/seti.woff` 要先转成 TTF，Unity 不能导入 WOFF。

## 测试

```
node --test tests/engine.test.mjs
```

图标字体的来源和授权见 `assets/NOTICE.txt`。
