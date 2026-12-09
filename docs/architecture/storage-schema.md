# 存储设计

## 当前适用范围（P1 文档治理，2026-11-13）

**下文是第二阶段之前的存储设计快照，不是当前完整数据契约。** 当前已实现规则以 [08 数据契约](../commercialization/08-data-contract.md)及代码为准；背景和历史验证分别见 [07](../commercialization/07-data-foundation-decision.md)、[09](../commercialization/09-stage-two-results.md)。

当前权威本地文档键是 `tiku_data_v1`，快照正文使用 `tiku_foundation_snap_<ts>`；旧 `tiku_v8_*` 是明确确认后的迁移来源。下文旧键表、“完全兼容”、配额淘汰、覆盖缺失字段及合并说明均按历史语境阅读，不得覆盖 08 的校验、事务和失败处理边界。

商业化需求查阅 [10](../commercialization/10-frozen-decision-register.md)与 [11 PRD 初稿](../commercialization/11-prd-v1.0.md)。PRD 尚未正式定稿，未来商业数据设计尚未在本文实现，本次不改写历史模型或启动开发。

## 以下为历史说明

> v2.0 —— localStorage 即"数据库"。数据结构以单文件应用代码 §1–§8 的实现为唯一事实来源；本文为其阅读版（以 TS 风格标注类型便于阅读，实现为 Vanilla JS）。
> 关联阅读：[数据流](../architecture/data-flow.md) · [ADR-6 存储前缀](../architecture/decisions.md#adr-6-沿用-v1-存储前缀-tiku_v8_-)

## 1. 核心实体

```ts
interface Question {
  id: number;          // 内置题 0..N；自定义题 ≥ 1_000_000（nextCustomId 游标分配）
  source: string;      // 科目
  qnum: string; subnum: string;
  question: string;
  options: string[];   // 最多 9 项（A–I）
  answer: string;      // 'A'-'I'
  answerText: string;
}

interface SrsRecord {  // SM-2
  ef: number;          // 难度因子，下限 1.3
  interval: number;    // 天
  rep: number;         // 连续答对次数
  next: string;        // 下次复习 YYYY-MM-DD
  last: string;
}

interface SnapshotData {   // 快照 / 导出格式（导出时附带 questions）
  wrong: number[]; done: number[]; fav: number[];
  wrongCount: Record<string, number>;
  srs: Record<string, SrsRecord>;
  sources: string[];
  studySec: number; todayStudySec: number;
  dailyGoal: number; dailyCount: number; dailyDate: string;
  nextCustomId: number;
  questions?: Question[];
  version: string;
}
```

## 2. 键位表（前缀 `tiku_v8_`，与 v1 完全兼容）

| 键 | 内容 |
|----|------|
| `questions` | 运行时题库（首启动从内置数据初始化） |
| `wrong` / `done` / `fav` | 进度集合（数组存储） |
| `wrongCount` | 错次统计 `{id: n}` |
| `srs` | SM-2 记录 `{id: SrsRecord}` |
| `sources` | 科目列表 |
| `dailyHistory` | 近 90 天 `{date: {done, correct, wrong}}` |
| `studySec` / `todayStudySec` | 累计 / 今日学习秒数 |
| `goal` / `dailyCount` / `dailyDate` | 每日目标与计数（跨天自动归零） |
| `streakDays` / `lastStudyDate` | 连续学习天数（v2 起真实统计） |
| `kMode` / `shuffle` / `theme` | 界面偏好 |
| `alarmEnabled` / `alarmMinutes` / `alarmLoop` / `alarmNextAt` | 闹钟 |
| `nextCustomId` | 自定义题 id 游标（≥ 1000000） |
| `snapIndex` + `snap_<ts>` | 快照索引与数据（上限 10 份） |
| `lastBackup`（无前缀） | 上次快照时间戳（沿用 v1） |

## 3. 设计要点

- **进度与题库分离存储**：快照默认不含题库（轻量，10 份也占不了多少空间）；导出备份才携带完整题库。
- **id 是进度数据的外键**：wrong / done / fav / wrongCount / srs 全部以题目 id 关联；删除题目时执行孤儿清理（`pruneOrphanProgress`）。
- **配额策略**：写满 → 淘汰最旧快照重试 → 仍失败显性 toast；`navigator.storage.estimate()` 超 10MB 预警。
- **每日数据**：`dailyDate` 与今日不符时自动归零 `dailyCount` / `todayStudySec`；`dailyHistory` 只保留 90 天。
- **兼容性**：导入接受 v1 / v2 完整备份或裸题目数组；未知字段忽略；覆盖模式下缺失字段保持现状，合并模式下只增不减。
