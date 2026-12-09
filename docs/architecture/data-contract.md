# 数据契约 v1（第二阶段已实施）

本文件取代 03/05 中关于当前数据层的历史描述；01–06 仍是第一阶段的不可回溯修改的审计快照，函数旧行号会因本轮修改漂移。技术决策见 07，实际结果见 09。

## 边界与版本
运行工作区仍是单题库，题库实体由 questions + sources 构成。没有新增 bankId 或改变现存题目 ID；多题库及用户自带库发行版需要后续 schema v2 和显式迁移，不能把本阶段基础版本当成已完成的通用产品。
schemaVersion=1 是数据格式版本，与 version（应用版本 v2.0.0）独立。备份 kind=backup，进度快照 kind=progress。本地存储文档为 {schemaVersion:1, revision:非负安全整数, values:{...}}，唯一权威键 tiku_data_v1。
values 内保持已有逻辑键名和 JSON 数据形状，避免改写全部业务函数。snapIndex/lastBackup 也在 values 内；快照正文在 tiku_foundation_snap_<ts>。旧 tiku_v8_* 及旧无前缀快照键不被覆盖或删除。

## 题库与题目
| 字段 | 契约 |
|---|---|
| questions | 数组，允许 []；上限50000条是输入防护，不是已测容量承诺 |
| sources | 分类字符串数组，可为空；每个非空且最多50字符 |
| id | 非负安全整数、小于 MAX_SAFE_INTEGER；题库内唯一，不能当作展示顺序 |
| source | 可选分类文本，缺省“自定义”；最多50字；all/__wrong__/__all__ 为旧UI保留名称 |
| question | 必填非空文本，最长100000字符 |
| options | 2–9个非空字符串，每项最多100000字符；不要求自带字母前缀 |
| answer | 单个字母，对应存在的选项；输入trim并大写为A–I |
| type | 省略或 single；不把多选静默降级为单选 |
| answerText | 可选文本；缺省取正确选项 |
| qnum/subnum | 可选原题号，文本或安全整数；规范为文本，不作唯一键 |
| nextCustomId | 兼容旧数字游标；写回题库时至少1000000且高于所有现有ID |

添加题目仍允许逐条跳过并统计原因，但共用 validateQuestionInput；完整恢复全包拒绝，不部分导入。restore 的 validateQuestionList 对 ID 完整校验。裸 JSON 题目数组允许缺 ID，由统一入口分配；再次导入与当前内容完全相同的题目复用已有 ID。不同内容撞 ID 时拒绝，提示改用明确的新题ID。现有“添加到题库”沿用每次分配新ID的语义，仍可能产生内容重复，待向导处理。
questionIdentity 使用分类/原题号/题干/选项/答案/答案文本比较，不是跨题库版权或身份声明。bankFingerprint 使用非密码学校验，阻止不同题库误用进度快照，不提供恶意篡改认证。

## 学习、错题、收藏及SRS
wrong/done/fav：题目ID数组，内存为Set；重复引用去重，备份含题目时不存在的外键拒绝。部分旧进度包应用到当前题库时清理孤儿。wrongCount 为ID→非负安全整数；导入禁止字符串/负数/HTML计数。
srs 为ID→{ef,interval,rep,next,last}；ef为有限数且≥1.3，interval/rep非负安全整数，next/last为真实YYYY-MM-DD日期。保留原SM-2变体：首答对不入队，答错次日复习。
done 是历史去重完成标记，不是完整作答事件流水。wrong 是手工可移出的错题本。v1不把它们伪装成真实历史准确率。

## 完整备份的关键状态
| 状态 | 备份字段 | 本地兼容键 |
|---|---|---|
| 累计/今日时长 | studySec、todayStudySec | 同名 |
| 日目标/今日数量/所属日期 | dailyGoal、dailyCount、dailyDate | goal、dailyCount、dailyDate |
| 每日统计 | dailyHistory | 同名 |
| 连续学习 | streakDays、lastStudyDate | 同名 |
| 主题/键盘/乱序 | theme、keyboardMode、shuffleMode | theme、kMode、shuffle |
| 闹钟 | alarm={enabled,minutes,loop,nextAt} | alarmEnabled/Minutes/Loop/NextAt |
| 题库和所有进度 | questions/sources/wrong/done/fav/wrongCount/srs/nextCustomId | 同名 |

dailyHistory：日期→{done,correct,wrong}，三者非负安全整数且correct+wrong=done。theme为auto/light/dark；键盘和乱序为boolean。alarm的minutes为1–600整数，enabled/loop为boolean，nextAt为非负毫秒整数。
dailyDate 保留旧版 Date.toDateString 文本；lastStudyDate为ISO日期或空。loadAll保留既有跨天清零策略及最多90条日统计策略；恢复后下一次启动若非当天，会按旧行为归零今日数据。
完整v1备份必须包含所有关键字段及题库，缺字段拒绝。进度快照包含关键学习状态但不含questions，不能恢复删掉的题库。未保存的考试会话、当前页/筛选和撤销槽是会话状态，不宣称能恢复；快照历史本身不递归装入完整备份。

## 恢复与合并
覆盖备份：带questions即替换题库；旧缺失进度清空，旧缺失学习指标补默认，不继承新题同ID上的旧进度。只带进度的旧文件保留当前题库，存在的字段覆盖，其余沿用；v1进度快照必须匹配bankFingerprint。
合并：题目按ID及内容查冲突；集合并集；错次取max，不求和；SRS只接受last更新的记录，同日保留当前；累计时长取max。同一天今日计数/时长取max；不同日期不混合当前“今日”字段。dailyHistory每日期选择done较大的一整条记录，同量保留当前；连续天数随较晚lastStudyDate取值。目标/主题/偏好/闹钟保留当前。重复合并幂等，但不是能累加两台独立设备全部学习量的同步算法。
所有不可信导入拒绝 __proto__/constructor/prototype，限制遍历量、题数、字符串及文件20MB；拒绝未知schema、非法kind和无任何业务字段的JSON。XSS防线为强类型输入加现有文本/转义渲染，未声称已做全面渗透测试。

## 原子提交与失败
lsGet/lsSet 适配逻辑键，写入新单文档；dataTransaction 暂存多项变更，一次setItem成功后发布。失败抛错、还原内存state/alarm/题目索引、取消待发快照，并丢弃事务中的成功toast。主要作答/收藏/添加/恢复/类别/重置写路径接入事务。考试先提交学习数据，成功后才标记交卷和停止计时。
数据损坏不静默回填学校题库。缺失questions只在此私人过渡版新环境初始化原库，[]绝不初始化。sources=[]同样保留。未来商业发行必须删掉初始化源，并采用不同产品命名空间。
通过原始文档比较发现已变更窗口，拒绝陈旧写入；这不是跨进程CAS锁，极短同时写入竞争仍需后续IndexedDB事务或单写者策略。单键文档每次改动会整体序列化，性能和旧新存储共存配额需后续容量测试；不会自动删除旧数据换空间。

## 旧数据显式迁移与回退
仅当新键缺失且检测到旧questions键存在时，先询问是否复制；确认后才读取旧题库/学习字段并统一校验。取消停止启动，刷新可重试。旧库非法则报错，保持旧键及新文档未写入。成功迁移数值ID不变，原键仍在，旧版本可继续读取。
旧版文件导入是用户显式动作，恢复前完成校验并显示旧格式缺字段提示，再确认。旧备份没有的dailyHistory/连续天数无法凭空补回。旧快照历史不自动搬迁，不扫描浏览器其他来源。
需要回退时先导出本阶段新格式备份，再使用原私人HTML读取保留旧键；新学习记录不会自动回写旧键。新格式备份不能承诺旧程序正确恢复全部字段。迁移必须在原文件路径及浏览器来源中进行，否则只能从导出文件迁移。

