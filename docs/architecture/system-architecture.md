# 系统架构

> 交互式刷题系统 v2.0 —— 单文件 HTML 应用：一个文件即完整源码与产物。
> 关联阅读：[数据流](data-flow.md) · [分区关系](module-relationship.md) · [设计决策](decisions.md)

## 1. 单文件总体结构

```mermaid
flowchart TB
    subgraph FILE["[题库]交互式刷题页面.html（2.31 MB）"]
        STYLE["style 区<br/>设计系统七段：tokens / base / layout /<br/>components / quiz / dialogs / features"]
        BODY["body 区<br/>顶栏·工具栏·三视图容器·底栏<br/>11 个 dialog · SVG 图标库×22"]
        DATA["script ① 数据<br/>const ALL_QUESTIONS（5909 题）"]
        CHART["script ② Chart.js v4.4.4 UMD"]
        APP["script ③ 应用代码 §1–§22"]
    end
    APP --> LS[("localStorage<br/>前缀 tiku_v8_")]
```

## 2. 应用代码分层（§分区）

```mermaid
flowchart TB
    subgraph PURE["纯函数核心 §1–§8（零 DOM 依赖）"]
        S1["§1 常量与工具<br/>dates / dom 工具 / escapeHtml"]
        S2["§2 存储层 lsGet/lsSet<br/>配额兜底"]
        S3["§3 SM-2 算法"]
        S5["§5 筛选管线"]
        S6["§6 搜索/统计/判分"]
        S7["§7 快照系统"]
        S8["§8 导入导出/孤儿清理"]
    end
    S4["§4 应用状态 state<br/>唯一数据源 + save* 持久化方法"]
    subgraph UI["UI 与功能 §9–§21"]
        S9["§9 Toast/Dialog/主题"]
        S10["§10 头部渲染"]
        S11["§11 筛选调度 applyFilter"]
        S12["§12 答题"]
        S13S21["§13–§21 模式/鼓励/浏览/考试/<br/>搜索/报告/数据管理/计时/键盘触摸"]
    end
    S22["§22 事件路由 ACTIONS + 启动 initApp"]

    S22 --> UI
    UI --> S4
    UI --> PURE
    S4 --> S2
    S4 --> S3
    S11 --> S5
```

分层约定（可维护性的底线）：

- **§1–§8 保持纯函数 / 无 DOM**：算法与数据变换不触碰界面，行为可独立推理与无头验证。
- **改数据必须走 §4 的 `save*` 方法**：统一持久化、自动快照（2s 防抖）、配额兜底。
- **交互统一走 §22 的 `data-action` 路由表**：元素声明动作名，路由表映射处理函数；动态生成的列表天然免绑定。
- **筛选相关变化统一经 §11 `applyFilter()`** 重算重绘，杜绝局部手改计数造成的不一致。

## 3. 交付与运行

| 项 | 说明 |
|----|------|
| 交付物 | 单个 HTML 文件，即源码即产物 |
| 运行 | 双击（file://）或任意静态托管；运行期零网络请求 |
| 依赖 | 仅内联的 Chart.js v4.4.4（MIT）；无运行时下载 |
| 浏览器基线 | 2022+ 主流浏览器（ES2020、`<dialog>`、CSS color-mix） |

## 4. 测试策略

| 层 | 手段 | 范围 |
|----|------|------|
| 回归 | 无头 DOM（jsdom）冒烟 30 断言 | 启动渲染、答题判定与持久化、撤销、科目筛选计数、浏览分页、#题号搜索跳转、考试全流程、快照写入 |
| 人工 | [开发指南 · 自测清单](../guides/development.md#自测清单提交前逐项过) | 图表可视、动效、双主题、移动端等无头覆盖不到的面 |
