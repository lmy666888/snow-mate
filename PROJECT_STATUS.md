# Snowmate 项目状态

- 当前基线：M1.1 / v1.1.0，标签指向 main 合并提交 ccac39e30ca9e26dd0ec62c10dd8e26761657a9b；上一基线 M1.0 / v1.0.0 = fda899348c0740242c67ad46307c1232b9fdd598。
- M1.1 已于 2026-11-23 获 owner 功能演示阶段验收（Demo Release Candidate），不是生产验收。
- VERSION 1.1.0；2026-12-22 owner 将必需审批数改为 0，PR #1 在必需 CI 通过后合并（无独立审批），随后经 owner 确认创建 v1.1.0 标签。未创建 GitHub Release。
- 审批与条件见 docs/releases/M1.1_APPROVAL.md；流程状态见 M1.1_RELEASE_STATUS.md。
- 当前能力：粉/梅紫 UI、35 路由覆盖、English/简体中文持久切换、手动地区/单位、七步本地身份、六图本机照片、Profile、40 个虚构成人、可筛选/持久化的演示配对与聊天。
- UI Complete / Demo Functional 按模块记录；Backend Integrated = 否，Device Tested = 否，Production Ready = 否。
- 真实 Auth、成人验证、云端图片/资料、Supabase 匹配/Realtime、AI、实时报价、BLE 与运动算法均未集成。
- main 保护真实生效：verify/database、必须经 PR（必需审批数 0）、管理员执行、禁止强推/删除。
- GitHub：https://github.com/lmy666888/snow-mate 。最新分支、SHA、PR 和 CI 记录见 docs/releases/REMOTE_STATUS.md；功能/风险见 M1.1_ENGINEERING_REPORT.md。
- 所有开发/测试仅使用本地演示资料与授权库存素材，无生产部署、付款或真实消息发送。M1.2 指令已收到，其前置条件（M1.1 已批准并合并）已于 2026-12-22 满足；owner 同日授权启动 M1.2，范围改为“真实传感器采集”；M1.3（行程、票价、社区）暂停，M2.0 未开始。
- M1.2 第一步：单节点桌面原型的固件可编译，日志解析和 Hardware Lab 导入已实现；**没有任何真机测试结果**。见 `docs/hardware-lab/BENCH_GUIDE.md`。
- M1.2 数据集准备：滑行数据格式、敲板时间对齐和标注页已实现，只用合成数据验证。见 `docs/hardware-lab/RIDE_DATASET.md`。
- M1.2 离线评估框架（`ml/`）和采集手册已写好，**没有任何真实数据或真实成绩**。防水盒版本通过桌面测试、雪场同意、同意书经专业人士审阅之前，不采集真人数据。见 `docs/hardware-lab/COLLECTION_GUIDE.md`。
- 手机滑行记录（2026-12-24）：iPhone 安装版可以记录、自检、导出和查看真实的一天。只用合成数据和自动测试检查过，**没有任何真机结果**；模拟器不能证明锁屏记录可靠。见 `docs/engineering/PHONE_INSTALL.md` 和 `PHONE_FIELD_TEST.md`。

## Hardware Lab V0.1 — 2026-12-03

- 实际仓库目录：`/Users/mingyi/Projects/snowmate`；独立分支 `feature/hardware-lab-v0.1`，最初基于 M1.1 候选分支，2026-12-22 已同步 main（v1.1.0）。
- 本地软件模拟 MVP：Three.js 交互/拆解概念、25/50/100 Hz 固定种子模拟、六场景、噪声/漂移/丢包/断线、校验/缓存/特征/规则、会话录制/按时间回放/JSON与CSV导出、16:9英文演示模式。
- 核心测试 10、浏览器测试 2、原产品单元测试 12 通过；原产品类型、lint、Web 导出通过。详见 `docs/hardware-lab/TEST_RESULTS.md`。
- 仅硬件实验室的本地规则模拟已实现；原 Coach 产品仍未接入运动算法，真实 BLE、硬件、校准、云端和科学准确性均未完成。没有公开部署或发布标签；合并到 main 须经 PR、必需 CI 与 owner 授权。
