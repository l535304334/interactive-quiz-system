# 文档中心

本目录提供「通用离线刷题系统（Interactive Quiz System）」的完整架构设计、使用指南、商业化 v1.0 规范与验收基线文档。

## 一、快速导航

| 阅读目标 | 推荐文档 |
|---|---|
| 了解双形态（私人单文件版 & 商业化跨平台 v1.0）全景 | [项目 README](../README.md) |
| 查阅系统架构、数据流与存储契约 | [系统架构](architecture/system-architecture.md) · [数据流](architecture/data-flow.md) · [模块关系](architecture/module-relationship.md) · [页面流程](architecture/page-flow.md) · [架构决策 ADR](architecture/decisions.md) · [数据与恢复契约](architecture/data-contract.md) · [存储结构](architecture/storage-schema.md) |
| 使用或二次开发参考 | [使用指南](guides/user-guide.md) · [开发与自测指南](guides/development.md) · [部署说明](guides/deployment.md) · [常见问题](guides/faq.md) |
| 了解功能清单与技术栈 | [功能清单](reference/features.md) · [技术栈说明](reference/tech-stack.md) |
| 审阅商业化 v1.0 需求、安全规则与验收标准 | [49 条冻结需求](commercial/frozen-requirements.md) · [PRD v1.0](commercial/prd-v1.0.md) · [业务规则与单 HTML 边界](commercial/rules-and-boundaries.md) · [G0–G5 阶段门禁](commercial/gates-and-governance.md) · [TV-01～08 正式验证计划](commercial/validation-plan.md) · [事务与时间技术契约](commercial/technical-contracts.md) |
| 查看开发交付总纲与最新验收封板状态 | [开发与交付计划](commercial/delivery-plan.md) · [首售前裁定落地与真机验收清单](commercial/release-readiness.md) |
| 追溯历史版本演进 | [更新日志](archive/CHANGELOG.md) · [历史路线图](archive/legacy-roadmap.md) |

## 二、目录结构说明

- `docs/architecture/`：核心架构图、ADR 决策、数据持久层与备份恢复契约。
- `docs/commercial/`：商业化 v1.0 定稿文档（冻结需求、PRD、规则边界、门禁治理、验证矩阵、开发交付总纲与最新验收封板状态）。
- `docs/guides/`：用户使用指南、本地开发与测试说明、常见问题。
- `docs/reference/`：功能特性清单与技术栈说明。
- `docs/archive/`：历史版本演进记录。
