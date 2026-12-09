# 开发指南

## 当前适用范围（P1 文档治理，2026-11-13）

本文保留旧 v2.0 单文件开发指南；根 HTML 仍是私人过渡版入口，不是可公开分发的商业版。功能开发暂停，本批仅授权 P0/P1 文档治理，旧第三阶段及 V9 计划不得自动恢复。

- 当前数据契约以 [08](../commercialization/08-data-contract.md)及代码为准；下文旧 `tiku_v8_` 前缀、配额兜底和写入约束不能代替第二阶段事务、校验与失败回滚规则。
- 产品范围以 [10 冻结决策](../commercialization/10-frozen-decision-register.md)为准；[11 PRD](../commercialization/11-prd-v1.0.md)仍为待正式定稿初稿。FD-03 允许模块化与构建，不表示已选型或已批准开工。
- 单 HTML 无产品构建步骤，不等于没有开发测试工具：[现有 Node 回归](../../tests/data-foundation.test.cjs)通过 `node --test tests/data-foundation.test.cjs` 运行；[浏览器脚本](../../tests/browser-data-foundation.cjs)会生成独立临时文件。[09](../commercialization/09-stage-two-results.md)仅记录第二阶段历史结果。
- 下文“无需环境”和“改完即发布”只保留旧背景，不适用于现有测试条件或当前商业交付；不得按此直接发布含私库的 HTML、提交代码或恢复功能开发。

## 以下为旧版指南

> v2.0 —— 单文件应用：`[题库]交互式刷题页面.html` 即完整源码与产物，无构建、无依赖、无工具链。
> 关联阅读：[系统架构](../architecture/system-architecture.md) · [设计决策](../architecture/decisions.md) · [贡献指南](../../.github/CONTRIBUTING.md)

## 环境

无需任何环境。用编辑器打开 HTML 文件修改，浏览器刷新即见效果。

```text
编辑  [题库]交互式刷题页面.html
预览  浏览器直接打开（file:// 即可），F12 看控制台
```

## 文件内部地图

| 区块 | 内容 |
|------|------|
| `<style>` | 设计系统 CSS，按 tokens → base → layout → components → quiz → dialogs → features 分段（各段有 `---- xxx.css ----` 注释） |
| `<body>` 前部 | 顶栏 / 工具栏 / 答题卡 / 底栏 / 三视图容器 |
| `<body>` 中部 | 11 个 `<dialog>`（确认 / 输入 / 考试 / 目标 / 计时 / 报告 / 搜索 / 鼓励 / 数据 / 关于 / 指南） |
| `<body>` 尾部 | SVG 图标库（22 个 symbol） |
| `<script>` ① | `const ALL_QUESTIONS` —— 题库数据（JSON 数组字面量） |
| `<script>` ② | Chart.js v4.4.4 UMD（MIT，全局 `Chart`） |
| `<script>` ③ | 应用代码 §1–§22 分区（文件头有分区目录注释） |

## 改代码去哪儿（应用代码 §分区）

| 想改什么 | 分区 |
|----------|------|
| 算法 / 数据规则（SM-2、筛选、判分、导入合并） | §3 §5 §6 §8 —— 纯函数区，改动最需谨慎 |
| 答题交互 | §12 |
| 浏览 / 考试 / 搜索 / 报告 / 数据管理 | §15–§19 |
| 新增一个按钮行为 | 元素加 `data-action="xx"` → §22 ACTIONS 表登记 |
| 视觉（颜色 / 圆角 / 间距 / 动效） | `<style>` 首段 tokens（CSS 变量优先）→ 对应组件段 |
| 弹窗结构 | `<body>` 中部对应 `<dialog>` |
| 题库数据 | 优先用应用内「数据管理」导入；直接改 `ALL_QUESTIONS` 仅影响首次初始化（运行数据在 localStorage） |

## 硬性约束

1. **交互一律走 `data-action` 事件委托**（§22 ACTIONS 表），禁止内联 `onclick` 与散落的 addEventListener。
2. **改进度数据必须走 §4 的 `save*` 方法**，保证持久化与自动快照钩子生效。
3. **筛选相关变化后调用 `applyFilter()`**（§11），不要手动局部改 DOM 计数。
4. **动态 HTML 里的用户数据一律 `escapeHtml()`**；优先 `textContent` / `el()` 构造。
5. **动画只用 transform / opacity**；时长走 CSS 变量（`--t-fast` / `--t-base` / `--t-pop`）。
6. **localStorage 读写必须经 §2 的 `lsGet` / `lsSet`**（统一前缀 `tiku_v8_` 与配额兜底）；新键在[存储设计](../reference/storage-schema.md)登记。
7. §1–§8 的核心函数保持**纯函数 / 无 DOM**，这是本项目可维护性的底线。

## 自测清单（提交前逐项过）

- [ ] 双击文件直接打开，控制台（F12）无报错
- [ ] 答题：答对自动跳 / 答错停留 / 重做（⌫）/ 撤销（Ctrl+Z）
- [ ] 模式：错题、复习、收藏单开与复合；错次筛选；空集自动退出
- [ ] 浏览：三种范围 + 分页 + 与模式叠加
- [ ] 考试：组卷 → 作答 → 限时 → 交卷判分 → 错题入本 → 重考
- [ ] 搜索：关键词 / #题号 / ↑↓ Enter 跳转
- [ ] 报告：四图表渲染、顽固错题跳转、关闭再开不叠加
- [ ] 数据：科目增删改名 / 添加题 / 批量删除 / 导出→清空→导入回环 / 快照恢复
- [ ] 主题三态切换；移动端宽度（DevTools 375px）布局正常

## 发布

改完即发布——本文件就是分发物。更新 [CHANGELOG](../archive/CHANGELOG.md) 后提交；分发方式见[部署指南](deployment.md)。
