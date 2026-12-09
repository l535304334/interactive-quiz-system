# 路线图

## 历史计划警示（P1 文档治理，2026-11-13）

**本文件保留旧私人版路线图，不再是当前商业版开发计划，也不构成开发、提交或发布授权。** 以下“近期/中期/远期”“维护模式”和“明确不做”均是旧语境，原任务保留追溯，不能按勾选框自动恢复。

当前商业需求以 [10 冻结决策](../commercialization/10-frozen-decision-register.md)为权威；[11 PRD](../commercialization/11-prd-v1.0.md)仍为待产品负责人正式定稿的初稿，[12](../commercialization/12-requirements-traceability.md)记录实现差距，[13](../commercialization/13-open-issues-risks-conflicts.md)记录历史冲突和未决项。三题型是冻结首版范围，原生源码模块化与构建已被允许，不能被下文旧远期清单或禁构建表述覆盖。

第二阶段已实现数据契约见 [08](../commercialization/08-data-contract.md)，历史验证见 [09](../commercialization/09-stage-two-results.md)。功能开发暂停，旧第三阶段和 V9 计划不得自动恢复；本轮只执行 P0/P1 文件治理，不启动 PRD RC2、技术选型或商业功能开发。

## 以下为旧路线图原文

> 项目处于**维护模式**：核心功能已完整，以下均为可选方向，无时间承诺。
> 想推动某项？先开 Issue 讨论（见[贡献指南](../../.github/CONTRIBUTING.md)）。
> 任何方向都必须遵守 [ADR-9 单文件约束](../architecture/decisions.md#adr-9-工程形态回归单文件源码即产物-️-修订-adr-3578-的实现方式)。

## 近期（有价值、低风险）

- [ ] README 补充 v2 界面截图（亮 / 暗主题、报告、考试）
- [ ] 无头回归脚本扩充断言面（数据管理增删改名、导入合并回环、复习模式到期逻辑）
- [ ] GitHub Release 发布 v2.0.0（单文件即 Release Asset）

## 中期（按需）

- [ ] 答对自动跳转的时长 / 开关做成设置项
- [ ] 错题按科目分组视图
- [ ] 导出格式版本化（`version` 字段驱动的迁移函数），为未来结构演进留缝

## 远期（仅当需求真实出现）

- [ ] 多题型支持（多选 / 判断 / 填空）——涉及题目模型与判分扩展，属重大变更
- [ ] PWA 化（manifest + Service Worker）——需权衡与 file:// 双击形态的关系
- [ ] 英文界面与文档（i18n）

## 明确不做

- 云端同步 / 账号体系——与"本地、隐私、零依赖"定位冲突（[ADR-1](../architecture/decisions.md#adr-1-单文件-html-交付形态-)）
- 引入前端框架或构建工具链——[ADR-2](../architecture/decisions.md#adr-2-不引入前端框架-) / [ADR-9](../architecture/decisions.md#adr-9-工程形态回归单文件源码即产物-️-修订-adr-3578-的实现方式) 已论证
- 任何形式的遥测 / 统计上报
