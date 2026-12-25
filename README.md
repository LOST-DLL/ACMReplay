# ACMReplay

把写算法题的过程回放成 VS Code 动画：逐字输入、候选弹窗、CPH 测试、在终端里编译运行，都按录制时的节奏重演。

[![演示：写代码，跑 CPH 测试点，再在终端里运行](docs/images/demo.gif)](https://lost-dll.github.io/ACMReplay/web/)

**[在线试玩](https://lost-dll.github.io/ACMReplay/web/)**，或者下载仓库后双击 `web/index.html`，不需要安装依赖，也不需要服务器。

动图取自自带录制 dec23 的后半段，打字部分加速，停顿快进。

## 能回放什么

- **编辑过程**：输入、删除、撤销、选中、移动光标，时间精确到毫秒。
- **候选弹窗**：弹出、切换、接受、关闭。
- **CPH**：编译、逐个跑测试点、显示结果。
- **Code Runner**：在 Linux 终端里编译、敲输入、看输出。文件路径和 C++ 版本可以改。
- **任意跳转**：拖动时间轴、逐个事件前进或后退、0.5 到 4 倍速、跳过停顿。

| Dark Modern 外观 | 编译错误 |
|---|---|
| ![Dark Modern 外观下的候选弹窗](docs/images/dark-modern.png) | ![终端里的 g++ 报错](docs/images/compile-error.png) |

录制只记下执行了哪个命令，不含运行结果和程序的输入输出。这些在网页的“演出设置”里选择或填写。

## 回放自己的代码

1. 用 **[ACMRecorder](https://github.com/LOST-DLL/ACMRecorder)** 录制。它是配套的 VS Code 扩展，安装和录制方法见它的说明。
2. 导出 `.signals.json`，或直接使用原始的 `.jsonl`。
3. 把文件拖进网页。文件只在浏览器里读取，不会上传。

录制文件包含完整源码，也包含后来删掉的文字，公开之前先检查一遍。

快捷键、地址栏参数，以及怎样把录制固定放进下拉框，见 [web/README.md](web/README.md)。

## 目录

| 位置 | 内容 |
|---|---|
| [`web/`](web/) | 网页播放器 |
| [`web/js/engine/`](web/js/engine/) | 回放引擎，不依赖界面 |
| [`Examples/`](Examples/) | 录制示例 |
| [`docs/format.md`](docs/format.md) | `.signals.json` 数据格式规范 |
| [`tests/`](tests/) | 引擎测试 |
| [`tools/embed.mjs`](tools/embed.mjs) | 把录制打包进网页 |

运行测试需要 Node.js：

```
node --test tests/engine.test.mjs
```

## 后续

网页版用来确定效果，之后会在 Unity 6 里重做。各模块在 Unity 里的对应关系见 [web/README.md](web/README.md#移植到-unity-6)。

## 说明

本项目与 Microsoft、CPH、Code Runner 没有关联。界面为重新绘制，图标字体的来源和授权见 [web/assets/NOTICE.txt](web/assets/NOTICE.txt)。
