# 技术栈

> v2.0 —— 单文件应用，源码即产物。选型动机详见[设计决策](../architecture/decisions.md)。

## 运行时（全部内联于单文件）

| 类别 | 选型 | 说明 |
|------|------|------|
| 语言 | Vanilla JavaScript（ES2020） | 单 IIFE 作用域，§1–§22 分区组织（[ADR-5](../architecture/decisions.md#adr-5-单作用域直调不做模块系统-)） |
| 框架 | 无 | 中央 state + `applyFilter()` 单向数据流 + `data-action` 事件委托（[ADR-2](../architecture/decisions.md#adr-2-不引入前端框架-)） |
| 图表 | Chart.js v4.4.4 UMD 内联 | 全局 `Chart`，MIT（[ADR-8](../architecture/decisions.md#adr-8-chartjs-以-umd-全量内联-)） |
| 存储 | localStorage（前缀 `tiku_v8_`） | 与 v1 数据完全兼容（[ADR-6](../architecture/decisions.md#adr-6-沿用-v1-存储前缀-tiku_v8_-)） |
| 样式 | 原生 CSS，设计 Token 双主题 | "纸面与墨"设计语言；动效仅 transform / opacity |
| 弹窗 | 原生 `<dialog>` | 焦点圈定 / Esc / 层叠免费获得（[ADR-4](../architecture/decisions.md#adr-4-原生-dialog-承载全部弹窗-)） |
| 图标 | 内联 SVG symbol × 22 | 描边风格，currentColor 随主题 |
| 数据 | JSON 数组字面量内联 | 5909 题；运行数据以 localStorage 为准（[ADR-7](../architecture/decisions.md#adr-7-题库数据以-json-数组字面量内联-)） |

## 工具链

**无。** 不使用 Node / npm / 打包器 / 转译器——这是硬性约束（[ADR-9](../architecture/decisions.md#adr-9-工程形态回归单文件源码即产物-️-修订-adr-3578-的实现方式)）。编辑器 + 浏览器即完整开发环境。

开发者本机可选的辅助（不属于项目、不随仓库分发）：无头 DOM 冒烟脚本（jsdom）用于发布前回归，见[系统架构 · 测试策略](../architecture/system-architecture.md#4-测试策略)。

## 浏览器基线

2022 年后的主流浏览器（需支持 ES2020、`<dialog>`、CSS `color-mix`）。移动端 Chrome / Safari 均可。
