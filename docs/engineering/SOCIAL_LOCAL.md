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
- **停止：** `pnpm backend:stop`。**清空数据库：** `pnpm backend:reset`。

## 测试

| 命令 | 内容 |
|---|---|
| `pnpm test:db` | 在一次性 PostgreSQL 上测试权限 |
| `pnpm test:db:supabase` | 在本机 Supabase 上重复同样的测试，结束后回滚 |
| `pnpm test:social` | 两个账号的完整流程、断网、照片、动画。会删除 `@e2e.snowmate.test` 账号 |

## 目前的限制

- 年龄是自报的，不等于验证。
- 24 小时提醒只在 App 内显示，没有系统推送。
- 删除整个账号的流程还没有做。
- 举报只保存，没有审核后台。
- 社区页仍是演示内容。
- 触感反馈和手机上的动画没有在真机上测试。
