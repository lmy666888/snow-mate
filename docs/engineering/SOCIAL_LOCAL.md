# 在本机运行社区与配对

需要 Docker。所有数据只在这台电脑上，不连接任何远端 Supabase。

```sh
pnpm backend:start
```

```sh
pnpm web
```

第一次启动要下载约 5 分钟。`backend:start` 会把本机地址和公开密钥写入 `apps/mobile/.env.local`（不提交），写入后要重新启动 App。在“我的 → 设置 → 演示或账号”中创建测试账号。

- **手机上的 Expo Go：** App 会自动改用提供页面的那台电脑的局域网地址。本机 Supabase 使用公开的默认密钥，同一网络的人都能访问，所以不要存真实资料，也不要在公共网络上运行。
- **检查是否对网络开放：** `pnpm backend:check`（`backend:start` 结束时也会自动检查）。Docker 默认让数据库、接口和测试邮箱监听所有网卡。在公共 Wi-Fi 上演示前，做下面任意一项：
  - 打开 Mac 防火墙（系统设置 → 网络 → 防火墙），并且不允许 Docker 接收传入连接。本机自己仍能连上，所以检查命令还会警告。
  - 在 Docker Desktop 的设置里搜索 “port binding”，改成只绑定 localhost，再运行 `pnpm backend:stop` 和 `pnpm backend:start`。之后手机上的 Expo Go 连不上。
  - 不用时运行 `pnpm backend:stop`。
- **停止：** `pnpm backend:stop`。**清空数据库：** `pnpm backend:reset`。

## 社区审核

帖子要经过审核服务才会发布。不启动它，帖子会一直停在“检查中”，10 分钟后转人工。

```sh
pnpm moderation
```

把一个本机账号设为管理员（加 `--revoke` 取消）。处理申诉需要两个管理员：

```sh
pnpm moderation:admin 你的测试邮箱
```

打开审核后台 http://127.0.0.1:4175 ：

```sh
pnpm moderation:console
```

次数限制和保存期限见 [REPORT_LIMITS.md](../architecture/REPORT_LIMITS.md)。更新代码后如果数据库结构有变化，运行 `pnpm backend:reset`，本机数据会清空。

测试审核时用文字占位，例如 `[test:hate]`。不要使用任何有害图片。

## 测试

| 命令 | 内容 |
|---|---|
| `pnpm test:db` | 在一次性 PostgreSQL 上测试权限 |
| `pnpm test:db:supabase` | 在本机 Supabase 上重复同样的测试，结束后回滚 |
| `pnpm test:social` | 配对、社区、审核、拉黑、删除账号的完整流程。会删除 `@e2e.snowmate.test` 账号 |
| `pnpm moderation:test` | 审核规则和图片处理 |
| `pnpm community:fps` | 测量社区动画的帧率 |

## 目前的限制

- 年龄是自报的，不等于验证。
- 24 小时提醒只在 App 内显示，没有系统推送。
- 审核规则很简单，会漏掉大部分违规内容。每张图片都要人工看。
- 头像、昵称、简介和私信没有自动检查。App 里还不能举报单条私信。
- 本机的登录频率上限调高到 300 次，只为了运行测试。正式环境不能照搬。
- 上线前还缺什么，见 [docs/compliance](../compliance/README.md)。
- 触感反馈和手机上的动画没有在真机上测试。
