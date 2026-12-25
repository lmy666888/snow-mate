# Snowmate

iPhone-first 单板滑雪应用。M1.0 已保存为 `v1.0.0`；**M1.1 / 1.1.0 Demo Release Candidate** 已于 2026-12-22 经 owner 授权合并到 main，并标记为 `v1.1.0`（未经独立审批），不是生产版本。

M1.1 提供双语、地区偏好、七步本地身份、照片管理、40 人虚构资料库和持久化演示探索/配对。没有真实 Auth、云上传、真实互赞、AI、实时票价或 BLE。

先看 [M1.1 审阅包](docs/design/review/m1.1/REVIEW.md)、[工程报告](docs/releases/M1.1_ENGINEERING_REPORT.md)、[验证记录](docs/testing/M1.1_VERIFICATION.md) 和 [仓库状态](docs/releases/REMOTE_STATUS.md)。M1.0 的 Day 1 文档与截图保留为历史材料。

## Hardware Lab V0.1（独立软件模拟）

桌面硬件原型位于 `apps/hardware-lab`，运行 `pnpm lab` 后访问 [本地 Hardware Lab](http://127.0.0.1:4174/lab/hardware)。包含交互式 3D 概念、传感器时序模拟、验证与规则分析、录制/回放、JSON/CSV 导出和英文演示模式。沿用淡粉色与花体品牌。硬件、BLE 和分析准确性均未实物验证；不代表 M1.2 已发布。M1.2 的桌面传感器原型见 [新手指南](docs/hardware-lab/BENCH_GUIDE.md)，固件尚未在真机运行。完整说明见 [Hardware Lab 文档](docs/hardware-lab/README.md)。

## 启动

需要 Node 24、pnpm 11。首次安装：

```sh
pnpm install --frozen-lockfile
pnpm start
```

iPhone：电脑和手机接入同一 Wi-Fi，在手机安装支持 Expo SDK 58 的 Expo Go，用相机扫描终端二维码。点击 **Explore the demo**，不需要账号或密钥。若商店版本与 SDK 不匹配，先确认可用的 SDK 58 Expo Go / development client，不能把版本错误当作代码已通过真机验证。

网页预览：

```sh
pnpm web
```

已运行开发服务器时可访问 [本地原型](http://localhost:8081)。本地端口不等于公开部署。

## 审阅材料

- [中文 UI 审阅包](docs/design/review/day1/REVIEW.md)
- [产品需求](docs/product/PRD.md)
- [系统架构](docs/architecture/SYSTEM_ARCHITECTURE.md)
- [数据库与 RLS](docs/architecture/DATABASE_SCHEMA.md)
- [传感器架构](docs/architecture/SENSOR_ARCHITECTURE.md)
- [设计系统](docs/design/DESIGN_SYSTEM.md)
- [架构决策](docs/architecture/DECISIONS.md)
- [验证记录](docs/testing/DAY1_VERIFICATION.md)

## 工程结构

`apps/mobile/app` 是 Expo Router 路由；`src/features` 按业务域组织屏幕与固定演示数据；`src/components` 与 `theme` 提供共享 UI；`packages` 仅含共享类型与传感器契约；`supabase` 含未部署的基础迁移与本地权限测试。没有另建 NestJS 或 Python 服务。

## 检查

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm build:ios
pnpm --filter @snowmate/mobile exec expo install --check
pnpm --dir apps/mobile dlx expo-doctor
PLAYWRIGHT_BROWSERS_PATH="$PWD/.local/browsers" pnpm exec playwright install chromium
PLAYWRIGHT_BROWSERS_PATH="$PWD/.local/browsers" pnpm test:ui
pnpm test:db
```

`test:db` 需要 PostgreSQL 17 的 initdb/pg_ctl/psql/createdb/dropdb。按文件名顺序执行 `supabase/migrations` 下的全部 migration。仅启动 `.local/pg-day1` 私有测试实例，使用 127.0.0.1:55439，创建并重建专用 `snowmate_policy_test` 数据库，结束自动停机；不会连接 Supabase。端口被占用时通过 `SNOWMATE_TEST_PG_PORT` 更换。

`build` 是 Web 静态导出，`expo export --platform ios` 是 iOS JS/Hermes bundle 导出，均不等于原生签名构建或真机运行。当前机器缺完整 Xcode，因此 iPhone、VoiceOver、原生手势和键盘仍需人工验证。

## 当前交互边界

社交演示的身份、地区、语言、筛选、已看、喜欢、匹配、屏蔽与聊天使用独立版本化本地存储，刷新保留。40 人资料明确虚构，预置双向喜欢才配对，单向喜欢不会配对。账号预览的成人/照片限制仅是本地演示，不等于认证或服务端权限。

照片通过系统选图，仅保存在本机（Web IndexedDB、原生文档子目录），最多六张，支持校验/主图/排序/删除。可能保留源元数据；未做生产级图片安全和云存储。不要用本地演示存储保存密码或认证 token。

Coach 顶部的“你的一天”由 `packages/ride-track` 分析合成的传感器数据得出，全程标注 SIMULATED，分数是演示规则。安装到 iPhone 的版本可以记录真实的一天，锁屏后继续，数据只留在手机上，还没有真机验证：见[安装指南](docs/engineering/PHONE_INSTALL.md)、[真机测试清单](docs/engineering/PHONE_FIELD_TEST.md)和[滑雪当天清单](docs/engineering/SKI_DAY_CHECKLIST.md)。点击一趟可以飞入 3D 回放：演示用虚构的雪山，手机录制的滑行用自己的轨迹生成雪山，都不是真实地图，不能用于导航。光线按滑行当时的时间自动选择；第一人称会叠加模拟 HUD，仅用于回放。数据来源评估见 [MAP_SOURCES.md](docs/architecture/MAP_SOURCES.md)。

Trips、Prices、Coach 其余部分、Community 仍是原有样例和局部临时交互，不能视作本轮已完成功能。票价虚构且未验证，运动图表手工合成，未推断真实技术或 AI 准确率。

## 工程约定

[M1.1 验收记录](docs/releases/M1.1_APPROVAL.md) 与 [发布流程状态](docs/releases/M1.1_RELEASE_STATUS.md) 记录了有条件的合并/标签授权。

VERSION 是应用版本来源，`pnpm version:sync` 同步 manifests，`pnpm version:check` 防止漂移。设置展示构建时的里程碑与 Git SHA。main 只接受 owner 已批准且通过 CI 的 PR；不自动合并、打最终标签、发布或开始下一里程碑。

远端：[lmy666888/snow-mate](https://github.com/lmy666888/snow-mate)。M1.0 与 M1.1 已合并到 main，标签为 `v1.0.0`、`v1.1.0`。无生产部署、无服务购买。
