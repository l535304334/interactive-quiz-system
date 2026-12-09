# 25 — 首售前裁定落地与真机验收清单

更新时间：2026-12-09（Asia/Singapore）  
适用分支：`codex/commercial-data-foundation` · 干净私有文档备份分支：`private-backup/codex/commercial-v1-docs`  
隔离内测工作区：`<LOCALAPPDATA>/TikuCommercialPrivate\v1-internal\`

> [!IMPORTANT]
> 1. 项目所有者已于 2026-12-08 全权授权落地全部 7 项首售前裁定（[决策登记](PROGRAM-CONTROL/02_DECISION_REGISTER.md)），并于 2026-12-09 授予最高授权完成最终验收发现的**全部 5 项 High + 6 项 Medium 代码/安全/构建缺陷修复**、**双端完整 HTML 逐字节同核（`wholeDocumentEqual: true`）**、**Android 移除 `ANDROID-TEST-ONLY` 全面切入独立离线许可**、**全量 5,909 题私库隔离审计**、**100 题满作答万题压测**及 **r24 核心 12 项 Windows 原生恢复向量全量重跑**。
> 2. **本地软件工程已全面封板（交付 Windows r24 与 Android r33）；正式首售前仅剩依赖外部真机、独立盲测语料、`.NET 10 LTS` 工具链与正式商业私钥、真实配额卷及人工合规审核的外部硬门禁。**

---

## 一、当前最新可体验构件与实测证据矩阵（2026-12-09）

### 1.1 双端最新内测交付件（旧版 r23 / r32 已移入系统回收站）

| 平台 | 最新交付件路径 | 大小（字节） | SHA-256 | 核心摘要 / 版本属性 | 核心回归与包检查 |
|---|---|---:|---|---|---|
| **Windows 11 x64** | `%LOCALAPPDATA%\TikuCommercialPrivate\v1-internal\windows-step1\deliverables\Windows-内部测试版-r24.zip`（含展开目录 `Windows-内部测试版-r24\` 与新版 `使用说明.md`） | `1,089,777` | `3be1bfee5cf5cf815b903a41c4e706542e1b047d530a33870c063431a0a946ee` | **双端统一核心**：`5597e3c9497eb69c974f88c86f5fdeddd7d2cb2d6bb63e6e8b89a949081ae637`<br>20 条目白名单（`windows-r24-package-final.json`），ZIP 与展开目录 20/20 逐字节一致 | `dotnet build` 0 警告 0 错误；`security-fixes-regression.cjs` 5/5 PASS；`report-clock-replay.cjs` PASS（`D09_OPTION_A_HIGH_WATER_LOCKED`）；`locked-activation.cjs`（`storageCalls: 0`）、`source-remove.cjs` 13 项、`exam-workspace.cjs`、`report-workspace.cjs`、`original-snapshots.cjs`、`office-rich.cjs` 全通过；**原生 12 项故障恢复向量**（`r24-native-restore-12-vectors.json`：F03/04/05/06/08/09/10/12/13/15/16/MUTEX）**12/12 PASS**；交付版 `TikuInternal.exe` 原生 WebView2 锁定态 `PASS`（`windows-r24-delivered-native.json`：`exitCode: 0`、`databasesWhileLocked: []`） |
| **Android 12+** | `%LOCALAPPDATA%\TikuCommercialPrivate\v1-internal\android-step2\deliverables\Tiku-Android-Internal-r33.apk`（配套指南 `使用说明-r33.md`） | `746,080` | `a1620b5eb401f1bd9997bee777de50066b866650e36800f6262f3bd7300a32f4` | `applicationId: local.tiku.internal`<br>`versionCode: 33`、`minSdk: 31`、`targetSdk: 32`<br>`signatureV3: true`、零清单权限（`permissions: []`）、已配置 `data_extraction_rules.xml`<br>`assets/core.html`：**`5597e3c9497eb69c974f88c86f5fdeddd7d2cb2d6bb63e6e8b89a949081ae637`** | 9 条目白名单与证书指纹连续性 `40bb12bd...` 通过（`apk-verify-capacity-upgrade-r33.json`）；**彻底移除 `ANDROID-TEST-ONLY` 自激活通道**，统一采用独立离线许可；`SignatureTest`（128 P-256 签名）+ `BackupUploadTest`（9 MB 分块流）+ `license-candidate-tool.cjs` 对实包签发及核心离线验签 PASS；临时 `.p12` 自动销毁且历史 48 份残留已清零；**Android 真机仍为 `NOT_TESTED`** |

- **双端整文件逐字节同核验证**：Windows r24 `TikuInternal.dll` 内嵌核心与 Android r33 `assets/core.html` 整文件 SHA-256 均为 `5597e3c9497eb69c974f88c86f5fdeddd7d2cb2d6bb63e6e8b89a949081ae637`（**`wholeDocumentEqual: true`**，已通过 `verify-apk.py --match-core` 与 `release-isolation-audit.cjs` 双重校验）。
- **卖家虚拟订单工具与演练客户端验证**：`seller-step7` 已升级 DPAPI 加密密钥环（零明文 `BEGIN PRIVATE KEY`）、库级全局单调时钟高水位、CLI 透传 U-10 付费补发、禁止静默忽略付费参数与演练端正整数 `reissueIndex >= 3` 验签；`node --test seller-step7/tests/virtual-seller.test.cjs` **14/14 PASS（0 失败）**。
- **旧版清理**：r23（ZIP 与展开目录）及 r32（APK 与说明）已移入系统回收站（`windows-step1\evidence\r24-r33-recycle-previous-deliverables.json`）。

### 1.2 全量 5,909 题发行隔离与零外联审计（`r24-r33-release-isolation-audit.json`）

通过升级后的 `windows-step1\tests\release-isolation-audit.cjs` 对最终 r24 ZIP 与 r33 APK 复验通过（`result: PASS`、`wholeDocumentEqual: true`）：
- **全量私库指纹扫描**：从私人基线 `5,909` 题提取全部 ≥16 字题干指纹及 `7` 项私人标记，在 Windows 20 条目（含 5 份嵌套 `.xlsx`/`.docx`）与 Android 9 条目中命中均为 **0**；卖家私钥/SIM 订单/QA 夹具/`ANDROID-TEST-ONLY` 命中均为 **0**；`externalScriptTags: 0`、`externalLinkTags: 0`、`cspDefaultSrcNone: true`、`customCodeExternalUrls: []`。
- 动态无头 Edge 离线全链路操作（带图 Excel → PDF 触发本地 Blob Worker → 作答并渲染 4 张图表 → 题源下移移除 → 备份打包）全程 **`httpRequestsCount: 0`**、**`blobWorkerRequestsCount: 1`**、**`chartsRendered: 4`**、控制台错误 `[]`。

### 1.3 万题性能基准实测（r24 满作答 100 题交卷 + 真实堆峰，`r24-perf-benchmark-10k.json`）

在 Windows x64 + headless Edge 使用万题夹具 `flow-O59p78\returned-large.json`（`11,289,276` 字节，`10,000` 题，`5` 题源，`1,003` 事件，`10` 场考试）实测（**100 题模拟考真实作答全部 100 题后交卷，得分 `65 / 100`，事件增至 `1,108`**）：

| 实测指标 | r24 实测值 | 已裁定 U-04 正式 P95 目标 |
|---|---:|---:|
| 恢复总耗时（预览 `1,724.4` + 写入 `627.8`） | **`2,352.2 ms`** | `<= 5,000 ms` |
| 万题冷重载就绪（`Page.reload`） | **`212.3 ms`** | `<= 1,500 ms` |
| 全局搜索定位末题（#10000） | **`15.6 ms`** | `<= 200 ms` |
| 按题源筛选切换（10,000 → 2,000） | **`21.2 ms`** | `<= 200 ms` |
| 连续 5 次单题作答保存均值（最大） | **`693.6 ms`**（`768.1`） | `<= 1,000 ms` |
| 100 题随机组卷与首屏呈现 | **`74.5 ms`** | `<= 500 ms` |
| **100 题满作答交卷保存至出分（100 条新事件）** | **`737.1 ms`** | `<= 1,000 ms` |
| 学习报告弹出 + 4 张 Chart.js 图表 | **`56.7 ms`** | `<= 300 ms` |
| 全量备份导出打包（紧凑 `8.33 MB`） | **`225.5 ms`** | `<= 1,000 ms` |
| **真实观测堆峰值 `peakObserved`**（末尾 `102.72 MB`） | **`124.43 MB`** | `<= 350 MB` |

> [!NOTE]
> 本表为开发机单轮无头浏览器摸底证据，**不替代 `U-04` 正式批准设备及每场景 ≥200 样本的真机 P95 验收**（Android 真机仍为 `NOT_TESTED`）。

### 1.4 私有基线核验状态

- `node --test tests/data-foundation.test.cjs`：`48 pass / 0 fail / 1 TODO`。
- `node tests/browser-data-foundation.cjs`：`14 pass / 0 fail`（`Edg/158.0.4370.61` 隔离离线 profile）。
- 根目录 `[题库]交互式刷题页面.html` SHA-256 保持 `71cf3fbb3623da0a7f5cefb43f61787057495f57224887c0ec7c4e1e8c14f177`，零修改。

---

## 二、2026-12-09 最终验收缺陷全量整改闭环汇总

| 缺陷编号 | 严重度 | 修复内容 | 验证证据 |
|---|---|---|---|
| **H-01** | High | 备份序号上界（`<= 1,000,000,000`）与 `finalize` `$learning-sequence` 上界保护 + 回执 `exactInternalFields` 白名单 | `security-fixes-regression.cjs` PASS（构造 `MAX_SAFE_INTEGER` 与额外回执字段均被拒） |
| **H-02** | High | `C4-B.html:160` 与 `order-rehearsal-core.cjs` 放开 `reissue` 正整数 `reissueIndex`（支持 U-10 第 3 次及以上付费补发） | `security-fixes-regression.cjs` PASS（`reissueIndex="3"` 验签通过） |
| **H-03** | High | `seller-cli.cjs` 的 `issue` 命令透传 `paidReissueCents` / `paymentRef` | `virtual-seller.test.cjs` 14/14 PASS（含 CLI 付费补发用例） |
| **H-04** | High | `seller-cli.cjs` 改用 Windows DPAPI `CurrentUser` 加密私钥落盘（`format: "dpapi-v2"`），淘汰明文 PEM | `virtual-seller.test.cjs` PASS（断言密钥环不含 `BEGIN PRIVATE KEY`） |
| **H-05** | High | 双端统一单核心实现 **`wholeDocumentEqual: true`**；Android r33 彻底删除 `ANDROID-TEST-ONLY` 与 `enrolled` 自激活，全面切入独立离线许可 | `verify-apk.py --match-core` + `release-isolation-audit.cjs` + `license-candidate-tool.cjs` 实包签发验签 PASS |
| **M-01** | Medium | `internal-text-import.js` 答案正则替换为无回溯线性校验 | `security-fixes-regression.cjs` PASS（80 字节对抗输入 `0.15 ms`） |
| **M-02 / M-03** | Medium | `virtual-seller.cjs` 新增库级全局单调高水位 `highWaterMs`（含老库兼容迁移）并禁止免费期/幂等/同环境静默忽略付费参数 | `virtual-seller.test.cjs` 14/14 PASS |
| **M-04** | Medium | `internal-snapshots.js` 与 `internal.js` 恢复预览统一按活跃题集过滤 `learning.favorites` | `security-fixes-regression.cjs` PASS + `source-remove.cjs` 13/13 PASS |
| **M-05** | Medium | `build-apk.py` 临时 `.p12` 移至 `TemporaryDirectory` 自动销毁，历史 48 份残留副本清零 | 构建后 `LEAKED_P12_COUNT=0` |
| **M-06 / Low** | Medium / Low | 修正 `verify-apk.py` 拼写与 `release-isolation-audit.cjs` 夹具路径；`submit` `WeakSet` 边界隔离；`Program.cs` 禁快捷键+`nosniff`；Android 新增 `data_extraction_rules.xml`；随包指南补齐 FD-14/28/34/38 条款 | 全量回归 + 12 项原生恢复向量 PASS |

---

## 三、Android r33 10 分钟真机实测勾选单（`phoneStatus: NOT_TESTED`）

请在 **Android 12（基线）** 与 **常用新款 Android 真机** 上开启飞行模式/断网依次勾选（约 10 分钟）：

- [ ] **1. 覆盖安装与零权限核对**：开启飞行模式安装 `Tiku-Android-Internal-r33.apk`（若机上已有旧版，先导出备份再覆盖安装）；确认无额外敏感权限申请、覆盖后原学习库数据不丢失。
- [ ] **2. 锁定态检查与独立离线激活**：未激活时展开「检查学习备份」分别测试合法备份与损坏样本，确认仅提示格式状态、零内容泄露；点击「导出测试申请」保存申请文件，经本机 `node source/license-candidate-tool.cjs issue Tiku-Android-Internal-r33.apk REQUEST.json LICENSE.json` 签发后导入手机完成独立离线激活。
- [ ] **3. 六格式真实文件选择器导入**：在「数据 → 批量导入题库」通过 Android 系统文件选择器单选与长按多选 `JSON / CSV / XLSX / Excel-带题图样本.xlsx / Word-带题图和公式样本.docx / Word-段落题库样本.docx / 文本 PDF`，以及「粘贴文本题库」；核对审核界面题图清晰、上下标可辨识、入库并冷重开后题目完整保留。
- [ ] **4. 学习、排序与安全移除/还原**：作答客观/自评各 1 题、撤销 1 次；在「题源管理」对两个题源执行**上移/下移**排序与**改名**，验证顺序生效且对错/收藏不变；移除 1 个题源后从「自动快照」点击保护快照**一键还原**。
- [ ] **5. 模拟考、4 张图表与跨端往返**：开 10 题模拟考交卷；打开「学习报告」核对 4 张图表无裁切溢出；「导出学习备份」到手机存储，传至电脑用 Windows r24（`Windows-内部测试版-r24.zip`）导入并做一题再导回手机恢复，验证双向数据与题图完整。

---

## 四、首售前剩余外部硬门禁汇总（本地工程已全面封板）

| 类别 | 剩余事项 | 当前状态 | 解除条件 |
|---|---|---|---|
| **真机实测** | Android 12 基线机与主流新机实测（上述 10 分钟勾选单 + 跨端往返 + 真机 Keystore 生命周期） | **`NOT_TESTED`** | 上真机运行 `Tiku-Android-Internal-r33.apk` |
| **独立盲测** | 六格式独立盲测 `TV-03`（每格式 ≥200 规范 / 30 异常 / 10 独立来源，人工标注+冻结分母） | **`NOT_RUN`** | 准备独立盲测语料并执行首轮机器快照裁决 |
| **正式首售构建** | 受控环境安装 `.NET 10 LTS` 重编正式 Windows 包 + 离线生成商业 P-256 私钥/公钥（双介质加密分离备份）、切换正式应用身份并剔除内测许可文件 | **`PENDING_BUILD_ENV`** | 正式发售前一次性切换工具链与信任根并复跑隔离审计 |
| **真机性能与配额卷** | `U-04` 双端批准真机每场景 ≥200 样本正式 P95 + 真实受控配额/满盘卷 `F14` | **`NOT_RUN`** | 正式候选包上批准设备与受控卷实测 |
| **合规与上架** | `U-12` 闲鱼等首发平台当期规则/类目人工核查 + 第三方库传递许可审计（T08-5）+ 所有者 `G4/G5` 最终放行签认 | **`PENDING_OWNER_REVIEW`** | 上架前核查留证并签署放行 |
