# 分区关系

> v2.0 —— 单文件内 §1–§22 分区的职责与调用关系。分区目录见文件头注释。

## 调用关系

```mermaid
flowchart TB
    INIT["§22 initApp 启动<br/>loadAll → initTheme → 委托绑定 → applyFilter → startTimer"]
    ACTIONS["§22 ACTIONS 事件路由表<br/>(document 级 data-action 委托)"]

    ACTIONS --> QUIZ["§12 答题"]
    ACTIONS --> MODES["§13 模式开关"]
    ACTIONS --> BROWSE["§15 浏览"]
    ACTIONS --> EXAM["§16 考试"]
    ACTIONS --> SEARCH["§17 搜索界面"]
    ACTIONS --> REPORT["§18 报告"]
    ACTIONS --> DM["§19 数据管理"]
    ACTIONS --> TIMER["§20 计时/目标"]

    QUIZ --> AF["§11 applyFilter / refreshMainView"]
    MODES --> AF
    BROWSE --> AF
    EXAM --> AF
    SEARCH --> AF
    DM --> AF
    AF --> HEADER["§10 头部渲染"]
    AF --> PIPE["§5 筛选管线(纯)"]
    AF --> QUIZ
    AF --> BROWSE

    QUIZ --> STATE["§4 state + save*"]
    EXAM --> CORE6["§6 判分(纯)"]
    SEARCH --> CORE6S["§6 搜索(纯)"]
    REPORT --> CORE6T["§6 统计(纯)"]
    DM --> IE["§8 导入导出(纯)"]
    DM --> SNAP["§7 快照"]
    STATE --> SRS["§3 SM-2(纯)"]
    STATE --> LS["§2 存储层"]
    SNAP --> LS
    QUIZ --> ENC["§14 鼓励系统"]
    TIMER --> ENC
```

## 分区职责表

| 分区 | 职责 |
|------|------|
| §2 存储层 | localStorage 唯一入口（前缀 / JSON / 配额兜底） |
| §4 应用状态 | 唯一可变状态 + 全部持久化方法（改数据必须经它） |
| §5 筛选管线 | 把"当前模式组合"翻译成题目列表（纯函数） |
| §11 筛选调度 | `applyFilter()` 全局重算重绘入口；单模式空集自动退出 |
| §10 头部渲染 | 一切"顶部可见状态"（按钮态 / 计数 / 横幅 / 进度条 / 底栏） |
| §12 答题 | 单题渲染与作答生命周期（undo / redo / 收藏 / 移出错题） |
| §22 事件路由 | data-action → 处理函数唯一映射表；新增交互只登记这里 |

## 为什么没有"模块系统"也不乱

- 全部代码在一个 IIFE 作用域内，函数声明天然提升——分区之间直接按名调用，无需 import / 注入 / 注册样板。
- 约束靠**分区纪律**维持：纯函数区不摸 DOM、写数据走 save*、交互走路由表。三条约束在[开发指南](../guides/development.md#硬性约束)与代码注释中均有声明。
