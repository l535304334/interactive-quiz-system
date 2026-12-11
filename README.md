# 通用离线刷题系统（Interactive Quiz System）

一个**完全离线、零外部服务器依赖、面向个人高频刷题与跨平台商业化发行**的刷题与题库管理系统。

## 项目背景

项目最初用于个人课程题库的离线刷题与复习，随后演进为两种形态：根目录的单文件 HTML 适合直接打开使用；`src/` 下的 v1.0 工程则面向 Windows / Android 离线分发。两者都不依赖服务端或数据库，学习数据保存在浏览器本地。

## 技术栈与系统结构

- **形态一（单文件）**：HTML + 原生 JavaScript/CSS + `localStorage`，内联 Chart.js 4.4.4；无构建步骤、无第三方运行时依赖。
- **形态二（v1.0）**：单一离线 HTML 核心 + Windows WinForms/WebView2 薄宿主 + Android WebView 薄宿主；Node.js 仅用于构建与测试工具。
- **数据流**：页面交互 → `localStorage` / IndexedDB → 导入/导出、快照与学习报告；所有数据处理均在本地完成，不上传服务器。

本项目演进为**两种形态**，分别满足「个人单文件极简离线刷题」与「跨平台商业化 v1.0 离线分发」两类场景：

| 维度 | 形态一：单文件私人离线版（Personal Single-File） | 形态二：商业化跨平台 v1.0（Commercial Cross-Platform） |
|---|---|---|
| **运行载体** | 单个独立 HTML 文件，双击浏览器即开即用 | **单一离线 HTML 核心（双端逐字节一致 `wholeDocumentEqual: true`）** + Windows 11 x64（WebView2）与 Android 12+（WebView）薄宿主 |
| **题库来源** | 根目录 `[题库]交互式刷题页面.html` 内置完整题库，也可通过本地 JSON 导入；题库内容已确认公开 | **默认零题空库**，由用户通过六格式离线解析与审核引擎自行导题 |
| **支持题型** | 单选题 | 单选、多选（严格全对）、判断、明确无标准答案的三级自评（独立统计） |
| **导入能力** | JSON 备份/题库导入 | **JSON / CSV / XLSX（含静态 PNG 与显示格式核验）/ DOCX（表格与段落、题图、上下标、简单公式）/ 单栏文本型 PDF（内嵌 PDF.js Blob Worker）/ 自由文本粘贴** |
| **存储与容错** | `localStorage` + 自动快照 + JSON 备份 | IndexedDB 分段存储（万题规模）+ 原子提交收据 + 恢复前强制保护快照验真 + 12 项原生故障恢复向量 |
| **离线授权与安全** | 本地开放使用 | ECDSA P-256 离线签名验签 + WeakMap 能力门禁 + 许可/学习双库隔离 + Windows CNG / Android KeyStore 环境证明 + 卖家侧 SQLite/DPAPI 签发工具 |

---

## 一、形态一：单文件离线版（v2.0 演进基线）

单文件离线版以**“零安装、零后端、开箱即用”**为设计哲学，将样式、交互逻辑、Chart.js 图表库、题库数据与本地持久化全部封装在单一 HTML 中：

- **高频刷题体验**：顺序/随机切题、题源/错题/收藏多维交集筛选、按累计错次筛选、数字跳题、浏览速记、全局搜索与全键盘快捷键支持。
- **科学复习与考试**：内置 **SM-2 间隔重复算法** 自动调度到期复习；支持自定义题量与倒计时的分页模拟考试，交卷自动判分与错题归集。
- **可视化学习报告**：离线内嵌 Chart.js 渲染近 30 天作答量、正确率趋势、各题源进度与错题分布 4 张图表；支持每日学习目标、学习计时器、休息闹钟与深浅色主题切换。
- **本地数据安全**：支持版本化 JSON 完整导出/恢复、最近 10 份防抖自动快照与单事务回滚保护。

> **题库说明**：根目录的 `[题库]交互式刷题页面.html` 是完整单文件应用，内含题库数据；该题库已确认可公开，不再作为私有资源排除。运行数据保存在浏览器 `localStorage`，不会写入仓库。

---

## 二、形态二：商业化跨平台 v1.0（核心工程成果）

商业化 v1.0 严格遵循 `ARCH-001` 架构约束——**业务内核保持纯离线单 HTML，原生壳仅提供最小平台文件/身份/安全沙箱能力**，已完成本地全量工程验收与安全封板：

### 1. 双端同核与原生安全沙箱
- **整文件逐字节同核（`wholeDocumentEqual: true`）**：`src/core/` 构建产出的同一份离线 HTML 核心同时嵌入 Windows `TikuInternal.dll` 与 Android `assets/core.html`，运行时依据宿主传输层（Windows `chrome.webview` vs Android `WebMessagePort`）自动锁定平台通道与对应信任策略。
- **Windows 11 x64 薄壳（`src/windows-host/`）**：.NET WinForms + Evergreen WebView2，固定离线本地源、专用用户数据目录（UDF）、不可导出 Windows CNG P-256 密钥、拦截全部外部资源请求（403）、禁用 DevTools/HostObjects/默认快捷键并附加 `X-Content-Type-Options: nosniff`。
- **Android 12+ 薄壳（`src/android-host/`）**：`minSdk 31` / `targetSdk 32`、APK v3 签名、**零清单权限（`permissions: []`）**、`setBlockNetworkLoads(true)`、`data_extraction_rules.xml` 禁用云备份与换机设备传输、Android KeyStore P-256 环境证明、SAF 系统文件选择器及超 512 KiB 大备份 96 KiB 分块流导出。

### 2. 纵深安全防线与数据一致性
- **前端零危险 Sink**：活跃源码**零处** `innerHTML` / `outerHTML` / `insertAdjacentHTML` / `eval` / `new Function`，离线 CSP 强制 `default-src 'none'`，动态无头浏览器全流程实测 **`httpRequestsCount: 0`**。
- **解析器安全边界**：ZIP Slip 路径白名单、压缩炸弹流式截断（单条 ≤2 MB / 总解压 ≤8 MB）、XXE/实体炸弹拦截、Office 宏/外链/隐藏显示格式拦截、答案解析线性防 ReDoS（80 字节对抗样本实测 `0.15 ms`）、备份序号上界防变砖 DoS（`<= 1,000,000,000`）与回执字段严格白名单。
- **存储事务与故障恢复**：基于 WeakMap 能力门禁控制全部 IndexedDB 访问；题源管理支持改名、排序与保护快照前置验真安全移除（历史统计与冻结试卷零丢失）；**12 项 Windows 原生故障恢复向量（F03/04/05/06/08/09/10/12/13/15/16/MUTEX）实测 12/12 PASS**。
- **D09 确定性时钟与 SM-2 调度**：采用高水位不回退策略（`D09_OPTION_A_HIGH_WATER_LOCKED`），抗时钟回拨并兼容历史备份投影。

### 3. 万题规模与卖家离线签发工具
- **万题性能摸底（开发机单轮无头 Edge，10,000 题 / 1,108 事件 / 100 题满作答交卷）**：万题冷重载 `212.3 ms`、末题全局搜索 `15.6 ms`、单题保存均值 `693.6 ms`、**100 题满作答交卷 `737.1 ms`**、真实观测堆峰 `124.43 MB`（全部低于 `U-04` 目标阈值）。
- **卖家离线签发与台账工具（`src/seller-tools/`）**：Node 原生 `node:sqlite` + `BEGIN IMMEDIATE` 事务幂等防重发、Windows DPAPI 加密密钥环（零明文 PEM）、库级全局单调时钟高水位防跨单回拨、自然年（`Asia/Singapore`）含 `2/29 → 3/1` 闰日顺延的 2 次免费补发与 ¥10 付费补发台账（**14/14 单元测试 PASS**）。

---

## 三、仓库目录结构

```text
interactive-quiz-system/
├── README.md                          # 项目双形态总览与审阅指南
├── [题库]交互式刷题页面.html           # 形态一：完整单文件应用（含题库）
├── LICENSE                            # MIT 开源许可证
├── .gitignore                         # 隐私与构建产物忽略规则
├── .github/                           # 贡献指南与安全报告说明
│   ├── CONTRIBUTING.md
│   └── SECURITY.md
├── src/                               # 商业化 v1.0 洁净源码（零私钥/零私库）
│   ├── core/                          # 统一跨平台单 HTML 核心（C4-B.html + 模块化 JS/CSS/HTML + vendor-pdfjs + 构建脚本）
│   ├── windows-host/                  # Windows 11 x64 WebView2 宿主源码（Host.csproj + Program.cs）
│   ├── android-host/                  # Android 12+ WebView 宿主源码（TikuActivity.java + BackupUpload.java + Manifest + 打包脚本）
│   └── seller-tools/                  # 离线 ECDSA P-256 签发工具与 SQLite 台账源码
├── tests/                             # 自动化测试套件
│   ├── seller/                        # 卖家工具单元测试（14 项，clone 后可直接运行）
│   ├── core/                          # 商业核心安全、时钟、题源管理、快照、隔离审计与万题压测脚本
│   ├── android/                       # Android 签名转换、分块上传与 APK 白名单校验测试
│   └── legacy/                        # 单文件版数据基础回归（使用根目录题库 HTML）
├── samples/                           # 纯文本脱敏合成题库示例（JSON / CSV / 自由文本）
└── docs/                              # 精简规范化项目文档
    ├── index.md                       # 文档导航中心
    ├── architecture/                  # 架构图、ADR、数据与恢复契约、存储结构
    ├── commercial/                    # 49 条冻结需求、PRD v1.0、规则边界、门禁、验证计划、交付计划与验收清单
    ├── guides/                        # 使用指南、开发自测与 FAQ
    ├── reference/                     # 功能清单与技术栈说明
    ├── assets/screenshots/            # 运行截图（主界面）
    └── archive/                       # 历史版本更新记录与旧路线图
```

---

## 环境要求与运行方式

- **形态一**：现代浏览器（Chrome / Edge / Firefox）；无需安装、无需 Node.js。直接双击根目录 `[题库]交互式刷题页面.html` 即可离线运行。
- **形态二**：Windows 11 x64 或 Android 12+；构建与打包步骤见 [docs/guides/development.md](docs/guides/development.md) 与 `src/*/build-*` 脚本。
- **测试**：Node.js >= 22.19.0（使用内置 `node:test` 与 `node:sqlite`，无需安装第三方 npm 依赖）。

```bash
# 单文件版数据基础回归（直接使用根目录题库 HTML）
node --test tests/legacy/data-foundation.test.cjs

# 卖家离线签发与台账单元测试（Windows 支持 DPAPI 加密密钥测试）
node --test tests/seller/virtual-seller.test.cjs
```

---

## 题库内容与组织

- 题库、答案、解析与页面逻辑均内联在 `[题库]交互式刷题页面.html` 中；单文件即完整产物，便于离线分发。
- 应用内“数据管理”支持题库 JSON 导入/导出与进度备份；直接修改 `ALL_QUESTIONS` 仅影响首次初始化，已有学习数据仍保存在 `localStorage`。
- `samples/` 提供脱敏的 JSON / CSV / 自由文本示例，便于 v1.0 的六格式导入功能试用。

---

## 演示截图

![单文件刷题主界面](docs/assets/screenshots/main.png)

> 截图取自根目录 `[题库]交互式刷题页面.html`，当前题库共 5909 题。

---

## 配置说明

- 形态一与形态二均不需要服务端、数据库或 API Key 配置。
- 学习进度、错题与设置保存在浏览器 `localStorage` / IndexedDB 中，不会上传。
- 导入题库或备份时请使用应用内入口；不要手工修改浏览器存储。

---

## 四、快速验证与代码审阅

需要 `Node.js >= 22.19.0`（使用内置 `node:test` 与 `node:sqlite`，**零第三方 npm 依赖安装**）：

```bash
# 1. 运行卖家离线签发与台账单元测试（Windows 环境支持 DPAPI 加密密钥测试）
node --test tests/seller/virtual-seller.test.cjs

# 2. 单文件版数据基础回归（使用根目录题库 HTML）
node --test tests/legacy/data-foundation.test.cjs
```

审阅核心实现推荐入口：
- **核心存储事务与安全壳**：[src/core/C4-B.html](src/core/C4-B.html)、[src/core/build-core.cjs](src/core/build-core.cjs)、[src/core/internal.js](src/core/internal.js)
- **六格式离线解析防线**：[src/core/internal-office-zip.js](src/core/internal-office-zip.js)、[src/core/internal-office-import.js](src/core/internal-office-import.js)、[src/core/internal-pdf-import.js](src/core/internal-pdf-import.js)、[src/core/internal-text-import.js](src/core/internal-text-import.js)
- **双端薄宿主实现**：[src/windows-host/Program.cs](src/windows-host/Program.cs)、[src/android-host/TikuActivity.java](src/android-host/TikuActivity.java)
- **卖家离线签发与台账**：[src/seller-tools/virtual-seller.cjs](src/seller-tools/virtual-seller.cjs)、[src/seller-tools/seller-cli.cjs](src/seller-tools/seller-cli.cjs)

---

## 五、当前工程封板状态与已知边界

截至 **2026-12-09**，本项目本地软件研发、代码审查、安全审计与自动化复验已阶段性封板（0 Critical / 0 High / 0 Medium 开放缺陷）。以下依赖外部硬件、人力或正式环境的事项**如实保留为未执行/待办状态，未作任何越界宣称**：

- **Android 12+ 真机实测（`NOT_TESTED`）**：需在真实 Android 12 基线机与主流新机上完成安装、独立许可激活、SAF 多选与双端往返；
- **六格式独立盲测 `TV-03`（`NOT_RUN`）**：需独立标注真人准备每格式 ≥200 规范题 + 30 异常样本（总计 ≥1,200 规范 + 180 异常）隔离语料；
- **正式首售构建环境与信任根（`PENDING_BUILD_ENV`）**：需在受控环境切换 `.NET 10 LTS` 重建 Windows 正式包并离线生成商业 P-256 根私钥；
- **真机 P95、真实配额卷 `F14` 与上架合规**：详见 [docs/commercial/release-readiness.md](docs/commercial/release-readiness.md)。

---

## 六、文档导航与许可

- 完整文档入口：[docs/index.md](docs/index.md)
- 贡献与安全报告：[.github/CONTRIBUTING.md](.github/CONTRIBUTING.md) · [.github/SECURITY.md](.github/SECURITY.md)
- 开源协议：[MIT License](LICENSE)

第三方组件的许可与版权声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
