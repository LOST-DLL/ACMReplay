# ACM Recorder 演出数据格式规范 v1

目标文件：`.signals.json`

编码：UTF-8，单个 JSON 对象。

## 1. 根对象

```typescript
interface Recording {
    v: 1;
    lang: string;
    eol: "LF" | "CRLF";
    text: string;
    sel?: [number, number];
    ops: Operation[];
    signals?: Signals;
    partial?: true;
}
```

| 字段 | 含义 |
|---|---|
| `v` | 格式版本 |
| `lang` | 编程语言，如 `cpp` |
| `eol` | 原始换行方式 |
| `text` | 初始完整文本 |
| `sel` | 初始选区 `[anchor, caret]`，缺省时均为文本长度 |
| `ops` | 编辑操作数组 |
| `signals` | 附加事件轨道，可选 |
| `partial` | 是否为不完整录制，缺省为 false |

## 2. 通用约定

- 时间单位为整数毫秒，从录制开始起算。
- 所有数组下标从 0 开始。
- 文本偏移单位为 UTF-16 Code Unit，与 C# `string.Length` 一致。
- `\r\n` 占 2 个位置。
- `anchor` 为选区固定端。
- `caret` 为选区活动端，即光标位置。
- `anchor > caret` 表示反向选择。
- 所有编辑坐标基于操作执行前的文本。
- 所有编辑附带的选区坐标基于操作执行后的文本。

## 3. 编辑轨道 ops

```typescript
type Operation =
    | ["run", number, string, number[]]
    | ["edit", number, number, number, string, number, number]
    | ["undo", number, number, number, string, number, number]
    | ["redo", number, number, number, string, number, number]
    | ["cursor", number, number, number];
```

### 3.1 run

连续单字符插入。

```json
["run",1000,"abc",[0,120,350]]
```

| 下标 | 类型 | 含义 |
|---:|---|---|
| 0 | string | `"run"` |
| 1 | int | 起始时间 |
| 2 | string | 插入字符串 |
| 3 | int[] | 每个字符相对于起始时间的偏移 |

展开算法：

```csharp
int startOffset = caret;

for (int i = 0; i < content.Length; i++)
{
    int at = startTime + times[i];
    int offset = startOffset + i;

    AddEdit(
        at,
        offset,
        0,
        content[i].ToString(),
        offset + 1,
        offset + 1
    );
}
```

展开结果：

```json
["edit",1000,0,0,"a",1,1]
["edit",1120,1,0,"b",2,2]
["edit",1350,2,0,"c",3,3]
```

约束：

- 执行前必须满足 `anchor == caret`。
- 字符范围为 ASCII `0x20~0x7E`。
- `content.Length == times.Length`。
- `times[0] == 0`。
- 时间偏移直接加到起始时间，禁止累加偏移数组。

### 3.2 edit / undo / redo

三者使用完全相同的数据结构与文本应用算法。

```json
["edit",3854,10,4,"iostream>",19,19]
```

| 下标 | 类型 | 含义 |
|---:|---|---|
| 0 | string | 操作类型 |
| 1 | int | 时间 |
| 2 | int | offset，修改起点 |
| 3 | int | remove，删除长度 |
| 4 | string | insert，插入内容 |
| 5 | int | 操作后的 anchor |
| 6 | int | 操作后的 caret |

应用算法：

```csharp
text = text.Remove(offset, remove)
           .Insert(offset, insert);

anchor = newAnchor;
caret = newCaret;
```

操作分类：

| 条件 | 含义 |
|---|---|
| `remove == 0` | 插入 |
| `insert.Length == 0` 且 `remove > 0` | 删除 |
| `remove > 0 && insert.Length > 0` | 替换 |

`undo`、`redo` 已经包含实际文本增量，解析器无需维护撤销栈。

即使替换前后文本相同，也应保留该事件。

### 3.3 cursor

```json
["cursor",5000,10,20]
```

| 下标 | 类型 | 含义 |
|---:|---|---|
| 0 | string | `"cursor"` |
| 1 | int | 时间 |
| 2 | int | anchor |
| 3 | int | caret |

```csharp
anchor = newAnchor;
caret = newCaret;
```

不修改文本。

## 4. 附加轨道 signals

```typescript
interface Signals {
    source: "native" | "practice" | "off";
    labels: string[];
    lists: number[][];
    events: SignalEvent[];
}
```

### 4.1 labels

候选字符串字典。

```json
["if","ifdef","ifndef","import","include"]
```

### 4.2 lists

候选列表字典，每个元素是 `labels` 的下标数组。

```json
[
    [0,1,2,3,4],
    [4,2],
    [4]
]
```

获取候选文本：

```csharp
string label = labels[lists[listId][index]];
```

当前版本默认每个列表最多 5 项。兼容旧文件时允许更多项。

### 4.3 events

```typescript
type SignalEvent =
    | [number, number, "list", number, number | null]
    | [number, number, "focus", number | null]
    | [number, number, "accept", number | null, number]
    | [number, number, "close"]
    | [number, number, "call", string];
```

所有事件共享前三个字段。

| 下标 | 类型 | 含义 |
|---:|---|---|
| 0 | int | at，绝对毫秒 |
| 1 | int | n，此事件之前已经发生的展开后编辑轨道事件数量 |
| 2 | string | 事件类型 |

**`n` 统计展开后的全部操作，包含 cursor、undo、redo。**

### list

```json
[2381,2,"list",0,0]
```

```text
[at, n, "list", listId, focusedIndex]
```

```csharp
visible = true;
currentList = lists[listId];
focusedIndex = index;
```

直接替换当前列表。

### focus

```json
[2500,3,"focus",1]
```

```text
[at, n, "focus", focusedIndex]
```

更新当前候选高亮位置。

### accept

```json
[2600,3,"accept",1,2]
```

```text
[at, n, "accept", selectedIndex, labelId]
```

```csharp
string acceptedLabel = labels[labelId];
```

- `selectedIndex` 是当前列表内下标，允许 null。
- `labelId` 是全局字符串字典下标。
- 不修改文本。
- 不自动关闭列表。
- 不推断确认按键。

### close

```json
[2601,3,"close"]
```

```csharp
visible = false;
currentList = null;
focusedIndex = null;
```

### call

```json
[102168,329,"call","cph.runTestCases"]
```

```text
[at, n, "call", commandId]
```

常用命令：

| commandId | 含义 |
|---|---|
| `cph.runTestCases` | CPH 运行测试 |
| `cph.judgeView.focus` | 打开 CPH 面板 |
| `code-runner.run` | 运行代码 |
| `code-runner.stop` | 停止运行 |

解析器仅将其分发为演出事件，不执行实际命令。

## 5. 双轨合并算法

**必须先展开全部 run，再合并 signals。**

设展开后的编辑事件数组为 `actions`，其长度为 `N`。

`signals.events[i][1] == n` 表示该事件应放在前 `n` 个编辑事件之后、第 `n+1` 个编辑事件之前。

```csharp
int signalIndex = 0;

for (int n = 0; n <= actions.Count; n++)
{
    while (signalIndex < signals.Count &&
           signals[signalIndex].N == n)
    {
        timeline.Add(signals[signalIndex]);
        signalIndex++;
    }

    if (n < actions.Count)
    {
        timeline.Add(actions[n]);
    }
}
```

例如：

```json
{
  "ops":[
    ["run",100,"abc",[0,100,200]],
    ["edit",400,0,3,"abcd",4,4]
  ],
  "signals":{
    "source":"native",
    "labels":["abcd"],
    "lists":[[0]],
    "events":[
      [150,1,"list",0,0],
      [350,3,"accept",0,0],
      [400,4,"close"]
    ]
  }
}
```

合并结果：

| 时间 | 事件 |
|---:|---|
| 100 | 插入 a |
| 150 | 显示候选 |
| 200 | 插入 b |
| 300 | 插入 c |
| 350 | 确认候选 |
| 400 | 替换 abc 为 abcd |
| 400 | 关闭候选 |

不要仅按时间排序。编辑轨道存在毫秒取整后的递增修正，附加轨道保留原始取整时间。

如果合并后出现时间倒退，建议只修正播放调度时间：

```csharp
scheduledAt = Math.Max(previousScheduledAt, eventAt);
```

保留原始 `eventAt` 供诊断。

## 6. 数据校验

| 项目 | 限制 |
|---|---|
| 格式版本 | `v == 1` |
| 展开后编辑事件数量 | ≤ 10000 |
| 文本最大长度 | 65536 UTF-16 单元 |
| 编辑轨道最长时间 | 86400000 ms |
| 累计插入长度 | ≤ 524288 |
| 展开后的 Take JSON 大小 | ≤ 8 MiB |
| 编辑时间 | 大于 0，严格递增 |
| 删除范围 | `offset >= 0 && offset + remove <= text.Length` |
| 操作后选区 | `0 <= anchor, caret <= text.Length` |
| 信号位置 | `0 <= n <= actions.Count` |
| 字典引用 | 下标必须有效 |

`partial == true` 时允许解析和预览，但不能认定为完整录制。

## 7. 现有测试样本

`web/samples/dec23.signals.json`

解析后的预期结果：

| 项目 | 预期值 |
|---|---:|
| 文件大小 | 11403 B |
| `ops.Length` | 135 |
| 展开后操作数量 | 330 |
| 编辑事件 | 298 |
| 光标事件 | 32 |
| `signals.labels.Length` | 181 |
| `signals.lists.Length` | 55 |
| `signals.events.Length` | 138 |
| 合并后事件总数 | 468 |
| 最终文本长度 | 373 |
| 最终 anchor | 373 |
| 最终 caret | 373 |

最终文本按 UTF-8 编码计算 SHA-256：

```text
fdfe3aa289a8d926f86cb91f4bfcab1dc2755ae8dba0fbc43b4eef20a4523b4f
```

## 8. 参考实现

参考实现位于[录制器项目](https://github.com/LOST-DLL/ACMRecorder)的 `src/take.ts`。

| 函数 | 用途 |
|---|---|
| `expand()` | 展开 run 和简写操作 |
| `apply()` | 应用单次编辑 |
| `replay()` | 完整回放与校验 |
| `pack()` | 生成 signals 字典与事件 |
| `display()` | CRLF 转 LF 并换算光标坐标 |

Unity C# 解析建议使用 `Newtonsoft.Json.Linq.JObject` 和 `JArray`，因为 `ops` 与 `signals.events` 均为异构数组，不适合直接使用 `JsonUtility` 反序列化。