# 把 Snowmate 装到 iPhone

写给没用过 Xcode 的人。装好后，App 离开 Mac 和 Wi-Fi 也能打开。

**2026-12-24：这台 Mac 已装好 Xcode 27.3 和 CocoaPods，第 1 步可以跳过，从第 2 步开始。** Xcode 的界面文字可能随版本略有不同；这份指南还没有用真手机走过一遍，遇到不一样的地方请截图告诉 Claude。

## 先知道这三件事

- 免费的 Apple 账号就可以，不用付 99 美元。
- **免费账号安装的 App 约 7 天后打不开**，要重新安装一次。重装不会删除记录，前提是**不要先删除手机上的 App**。为 1 月 5 日准备的那次安装，请在 1 月 2 日至 4 日之间做，然后用第 7 步的命令查到期时间。
- 失效后记录仍在手机里。重装就能看到，也可以用数据线在 Mac 的“访达 → 你的 iPhone → 文件 → Snowmate”里直接取出。

- **滑雪之前不要升级 iOS，也不要升级 Xcode。** iOS 26.4.1 可以直接用。建议先关掉 **设置 → 通用 → 软件更新 → 自动更新**。

## 第 1 步：安装 Xcode（一次）

1. Xcode 27 需要 macOS 26.6 或更高版本。点左上角苹果图标 → **关于本机**查看。版本较低时，先到**系统设置 → 通用 → 软件更新**安装 macOS Tahoe 的最新版。
2. 打开 **App Store**，搜索 **Xcode**，点**获取**。
   - 应该看到：蓝色锤子图标，开发者是 Apple。
3. 打开 Xcode，同意条款，输入 Mac 密码。它会问要安装哪些平台，勾选 **iOS**，等它装完。
   - 应该看到：Xcode 的欢迎窗口。
4. 在终端运行下面两行。第一行会要你输入 Mac 密码，输入时屏幕上没有显示，这是正常的。

```bash
sudo xcode-select -s /Applications/Xcode.app
```

```bash
brew install cocoapods
```

## 第 2 步：在 Xcode 登录 Apple 账号（一次）

1. Xcode 菜单栏 → **Xcode → Settings… → Accounts**（新版可能叫 **Apple Accounts**）。
2. 点左下角的 **+** → **Apple Account**，登录你平时用的账号。
   - 应该看到：账号下面有一行“你的名字 **(Personal Team)**”。

## 第 3 步：准备 iPhone（一次）

1. iPhone 需要 iOS 17 或更高版本。
2. 用数据线连接 Mac，解锁手机，点**信任**，输入手机密码。
3. 手机上打开 **设置 → 隐私与安全性 → 开发者模式**，打开它，点**重新启动**。
   - 找不到这个开关时，先让 Xcode 打开着，并保持手机连接，等一分钟再看。
4. 重启后解锁，在弹出的提示里点**打开**，输入手机密码。
5. 第一次连接时，Xcode 顶部可能显示正在准备 iPhone（Preparing…）。保持连接和解锁，等它消失。

## 第 4 步：生成工程

在项目文件夹里运行：

```bash
pnpm install
```

```bash
pnpm phone
```

第一次要几分钟。应该看到“1/3”“2/3”“3/3 完成：com.snowmate.app，Release”，然后 Xcode 自动打开。

最后一行应该写着 **最低 iOS 17.0**。`pnpm phone` 每次都会设好这个版本并检查一遍，**不需要在 Xcode 里改 Minimum Deployments**。

如果它停在“✗”开头的一行，照那一行说的做，再运行一次。

## 第 5 步：选择 Team（第一次）

1. Xcode 左侧最上面，点蓝色图标的 **Snowmate**。
2. 中间 **TARGETS** 下面，点 **Snowmate**。
3. 上面点 **Signing & Capabilities**。
4. 确认勾选了 **Automatically manage signing**。
5. **Team** 选“你的名字 (Personal Team)”。
   - 应该看到：几秒后红色的错误消失。

以后再运行 `pnpm phone` 会记住你的 Team，不用再选。它只存在这台 Mac 上，不会进入仓库。

**如果显示这个 Bundle Identifier 不可用**（Failed to register bundle identifier），说明名字被别人用了。换成你自己的，只用字母、数字和点：

```bash
SNOWMATE_BUNDLE_ID=com.你的英文名.snowmate pnpm phone
```

然后重做这一步。之后会记住这个名字。**选定后不要再换**：换名字等于装了另一个 App，旧记录会留在旧 App 里。

## 第 6 步：安装

1. Xcode 顶部中间，点设备名称，选你的 iPhone（在 **iOS Device** 或你的手机名字下面，不要选带 Simulator 的）。
2. 点左上角的 **▶**。第一次可能要 10 分钟以上。
   - Mac 弹出“codesign 想要访问钥匙串”时，输入 Mac 密码，点**始终允许**。
3. 顶部应该看到 **Build Succeeded**，手机上出现 Snowmate 图标。
4. 第一次打开时，手机会说“不受信任的开发者”。连上网，到 **设置 → 通用 → VPN 与设备管理**，点你的 Apple 账号，再点**信任**。
5. **回到 Xcode，点左上角的 ■ 停止。** 从 Xcode 启动的 App 受调试器保护，锁屏后不会被系统暂停，这时测试会比实际情况好，不能算数。
6. 拔掉数据线，回到主屏幕，自己点图标打开 Snowmate。以后测试都从图标打开。

## 第 7 步：确认真的离得开 Mac

1. 确认数据线已经拔掉。
2. 打开飞行模式，关掉 Wi-Fi。
3. 在多任务界面划掉 Snowmate，再点图标打开。
   - 应该看到：正常打开首页。看到红色错误页或“No script URL”，说明装的不是 Release，请回到第 4 步。
4. 关掉飞行模式。
5. 在 Mac 上查这次安装能用到什么时候：

```bash
pnpm phone --expires
```

首页点“体验演示”进入，底部点**教练**，再点**打开记录页**。安装版没有账号功能，因为测试服务器只在 Mac 上。

## 第 8 步：试录 5 分钟

1. 点**开始记录**。手机会依次问：
   - 位置：选**使用 App 时允许**，并保持“精确：打开”。
   - 运动与健身：**好**。
   - 通知：**允许**。App 用它提醒你记录意外停止了。
2. 应该看到：绿色的“正在记录”，时间在走，四种传感器都显示“0 秒前”或“1 秒前”。
3. 锁屏，走 5 分钟。回来按住停止按钮 2 秒，看自检。

接着做[真机测试清单](PHONE_FIELD_TEST.md)。

## 以后重新安装

连上手机，运行 `pnpm phone`，在 Xcode 里选手机，点 ▶，再运行 `pnpm phone --expires` 确认日期。**不要先删除手机上的 App。**

覆盖安装会保留记录：自动测试在模拟器里录制、覆盖安装，再逐字节比较文件，结果相同。真手机上请自己确认一次：先有一条试录，重装后打开“我的记录”，它应该还在。重要的记录先导出。

7 天从签名文件生成时算起，不是从安装时算起。`pnpm phone` 会把旧的签名文件移到 `.local/old-profiles`，让 Xcode 重新生成。如果日期仍然没有变晚，请告诉 Claude，不要等到当天。

来源：[Apple：Choosing a Membership](https://developer.apple.com/support/compare-memberships/)、[Apple：Enabling Developer Mode](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device)。

## 常见问题

| 看到什么 | 怎么办 |
|---|---|
| Developer Mode disabled | 重做第 3 步 |
| Could not launch… / 不受信任 | 重做第 6 步第 4 点，要联网 |
| The maximum number of apps… | 免费账号同时能装的 App 数量有限，先删掉手机上其他自己安装的 App |
| Xcode 说不支持这台手机的 iOS 版本 | 手机的 iOS 比 Xcode 新，在 App Store 更新 Xcode |
| Compiling for iOS 16.4, but module 'Expo' has a minimum deployment target of iOS 17.0 | 工程是用旧代码生成的。更新代码，重新运行 `pnpm phone`，再点 ▶ |
| Xcode 提示 Update to recommended settings | 不用理会。它会改动依赖的设置，下次 `pnpm phone` 又会还原 |
| 提示手机有系统更新 | 滑雪前不要装，选“稍后” |
| App 一周后打不开 | 正常，重新安装一次 |

## 这些命令验证过没有

截至 2026-12-24。“副本”指同一台 Mac 上另一份代码，用虚构的 Team 和名字，不碰正在使用的工程。

| 命令 | 状态 |
|---|---|
| `pnpm install` | 运行过（副本，使用本机已有的缓存） |
| `pnpm phone` | 运行过（副本，连续两次；最后“打开 Xcode”一步用替身代替） |
| `SNOWMATE_BUNDLE_ID=… pnpm phone` | 运行过（副本，用虚构的名字） |
| `pnpm phone --expires` | 运行过，读出了日期 |
| `pnpm ride-file 文件路径` | 运行过，并由 CI 每次运行，包括项目外、带空格和中文的路径。只用过合成文件 |
| `brew install cocoapods` | 运行过，装好的是 1.17.0 |
| `sudo xcode-select -s /Applications/Xcode.app` | **没有验证**，需要 Mac 密码 |

真机编译只验证到“不签名也能编译成功”。签名、安装和手机上的操作要由你完成。

最低版本这个错误，自动测试以前没有发现：Xcode 27.3 的窗口打开工程后，依赖的最低版本被改成了 17.0，而 App 仍是 16.4。命令行编译不会这样改，所以能通过。现在 CI 会先把依赖改成 17.0，再编译一次。
