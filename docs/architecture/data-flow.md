# 数据流

> v2.0 —— 单向数据流：交互 → 修改 state → applyFilter() 重算 → 渲染。
> 关联阅读：[系统架构](system-architecture.md) · [存储设计](../reference/storage-schema.md)

## 1. 主循环

```mermaid
flowchart LR
    EVT["用户交互<br/>(data-action 委托)"] --> ACT["§22 ACTIONS 路由表"]
    ACT --> MUT["修改 §4 state<br/>(saveWrong / saveDone / …立即持久化)"]
    MUT --> AF["§11 applyFilter()"]
    AF --> PIPE["§5 筛选管线<br/>科目→错题→收藏→复习→错次→未做优先(+乱序)"]
    PIPE --> ST["state.filtered / currentIndex"]
    ST --> R1["§10 updateHeaderUI<br/>计数·横幅·进度"]
    ST --> R2["§12 renderQuestion 或 §15 renderBrowse"]
```

## 2. 答题写路径

```mermaid
sequenceDiagram
    participant U as 用户
    participant Q as §12 handleOptionClick
    participant S as §4 state
    participant SRS as §3 SM-2
    participant LS as localStorage
    U->>Q: 点击选项 / 按 A-I
    Q->>Q: 记录 undoSlot（可 Ctrl+Z 回滚）
    Q->>S: doneSet.add / wrongSet.add / wrongCount++
    S->>LS: lsSet(...) 立即落盘
    Q->>SRS: sm2Next(prev, correct, today)
    SRS-->>S: 新 SrsRecord（首答对不入队）
    S->>LS: lsSet('srs')
    S-->>Q: save* → 2s 防抖自动快照（§7）
    Q->>U: 反馈条 + 对错动效（答对 0.8s 自动下一题）
```

## 3. 快照与恢复

- **自动**：任何进度写入后 2 秒防抖 → `saveSnapshot(buildSnapshotData())`（不含题库，轻量）。
- **配额**：写满时 `evictOldestSnapshot()` 淘汰最旧后重试，仍失败则显性 toast。
- **启动恢复**：进度全空但存在非空快照 → 弹窗询问是否恢复。
- **导出**：`buildSnapshotData(true)` 附带完整题库 → JSON 下载；导入支持合并（并集 / 累加 / 按 id 去重）与覆盖两种策略。

完整键位表见[存储设计](../reference/storage-schema.md)。
