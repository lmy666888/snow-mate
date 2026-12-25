# 地图数据与依赖评估

2026-12-24 查阅。这是工程记录，不是法律意见；使用真实数据前需要律师确认。

## 结论

- 现在不使用任何真实地图数据。演示雪山由 `packages/ride-track/src/synthetic.ts` 生成，随 App 打包；手机录制的滑行用自己的轨迹生成雪山。回放时没有网络请求。
- 换成真实高程时，实现 `packages/ride-track/src/land/land.ts` 的 `Elevation`（一个点的高度、是测量还是生成）并传给 `buildLand`，画面部分不用改。
- 以后做真实雪场时，雪道首选 OpenSkiData 的下载文件，高程首选 Copernicus GLO-30（美国境内可用 USGS 3DEP）。两者都在自己的服务器上裁剪后打包，App 不直接请求第三方。
- 动手前需要负责人批准，并确认 ODbL 的“相同方式共享”对产品的影响。

## 雪道

| 来源 | 许可证 | 署名 | 用量限制 | 判断 |
|---|---|---|---|---|
| [OpenSkiData](https://openskidata.org/)（OpenSkiMap 的数据） | ODbL，可商用；分发修改后的数据库需以相同方式共享 | OpenSkiData / OpenSkiMap.org、© OpenStreetMap contributors、Skimap.org、Who's On First、© Mapterhorn | 自动下载每天最多一次；格式可能变化 | 可用，需自己制作瓦片 |
| OpenSkiMap 矢量瓦片 | 同上 | 同上 | 不允许直接使用 `tiles.openskimap.org` | 不用 |
| [OpenStreetMap 官方瓦片](https://operations.osmfoundation.org/policies/tiles/) | 数据为 ODbL | © OpenStreetMap contributors | 禁止批量下载、预取和离线使用；没有可用性保证 | 不用 |

OpenSkiMap 网站代码是 Apache-2.0。数据处理程序的仓库没有标明许可证，不使用其代码。

## 高程

| 来源 | 许可证 | 署名 | 限制 | 判断 |
|---|---|---|---|---|
| [Copernicus GLO-30](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM) | [专用许可证](https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/DEM/resources/license/License-COPDEM-30.pdf)，免费 | 需要标明 DLR、Airbus 和 Copernicus；修改过的数据用另一段说明，并附免责声明 | 30 m 网格，包含树和建筑的高度；个别国家的图块可能未公开 | 首选。许可证全文尚未逐条核对 |
| USGS 3DEP | 公有领域 | 建议标明 USGS | 仅美国 | 美国雪场可用 |
| [Terrain Tiles（AWS）](https://registry.opendata.aws/terrain-tiles) | 没有统一许可证，[按来源分别规定](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) | 每个来源都要列出 | 来源多，难以逐一确认 | 不首选 |
| [Mapterhorn](https://mapterhorn.com/attribution/) | 按来源分别规定 | 见其清单 | 未找到明确的用量说明 | 未评估完，不用 |

30 m 网格看不出跳台和窄雪道，只能表现山的形状。

## 依赖

| 依赖 | 版本 | 许可证 | 说明 |
|---|---|---|---|
| Three.js | 0.180.0 | MIT | 许可证全文写入打包页面。Hardware Lab 已在使用同一版本 |
| react-native-webview | 14.0.1 | MIT | Expo SDK 58 指定的版本 |
| esbuild | 0.25.12 | MIT | 只在打包时使用 |

## 打包页面

`scripts/build-ride-map.mjs` 把 Three.js 和 `replay/page/` 合成一个约 0.6 MB 的 HTML，不进入 Git。

- 内容安全策略只允许一段已知哈希的脚本，禁止一切连接、表单和外部资源。
- 手机端 WebView 只允许 `about:blank`。`originWhitelist` 必须是 `*`：不在名单里的地址会被这个库交给系统浏览器打开，所以由我们自己的检查拒绝。
- 网页端放在没有同源权限的沙盒框架中。框架若加载第二个页面，立即移除并改用平面回放。
- 双方的消息带版本号，字段、类型和范围不符就丢弃。时间从这一趟的起点算起，页面拿不到当天的钟点。

## 画面素材

地形、远山、树、滑手、雪板、雪花、天空、灯和图标全部由 `replay/page/` 和 `packages/ride-track/src/land/` 的代码生成。没有外部图片、模型、贴图、字体或声音，也没有使用任何游戏或品牌的角色和标志。

## 实测

见 [回放引擎](RIDE_WORLD_ENGINES.md)。
