# 运动传感器电路

**当前状态：只在电脑上设计和检查过。没有买零件，没有搭过实物，没有测过电压、电流或波形。**

| 文件                                                                                         | 内容                                                                               |
| -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `bench.kicad_sch`（[图片](../../docs/hardware-lab/schematic-bench.png)）                     | 桌面原型电路图。接线以[新手指南](../../docs/hardware-lab/BENCH_GUIDE.md)和固件为准 |
| `on-snow-concept.kicad_sch`（[图片](../../docs/hardware-lab/schematic-on-snow-concept.png)） | **CONCEPT**，上雪版草图。电池、保护、开关和防水盒都没有选定，不可生产              |
| `bom.csv`                                                                                    | 桌面原型的物料表。microSD 卡、面包板和线材见新手指南                               |
| [POWER.md](POWER.md)                                                                         | 功耗估算                                                                           |
| `timing/`                                                                                    | 时序图的 WaveDrom 源文件（`.json5`）                                               |

## 修改和检查

需要 KiCad 10.0.8。用 KiCad 打开 `bench.kicad_pro` 修改，然后运行：

```sh
pnpm hardware:export
pnpm hardware:check --write
```

第一条运行 ERC，并把网表、SVG、PDF 和物料表写到 `.local/hardware/`。第二条核对后更新图片和物料表。SVG 和 PDF 不提交，因为仓库的安全扫描两种都拒绝；提交的是 PNG。

检查内容：

- 网表的每个连接与 `main.cpp` 的引脚常量完全一致，不多也不少。SPI 的 D8、D9、D10 来自 Seeed 板级定义，固件里没有写。
- 接线表与电路图一致，仿真用的板子也接在同样的引脚上。
- ERC 没有错误和警告；图片与电路图是同一版本。

ERC 只检查连接是否合理。它不能发现买错模块、跳线位置不对、虚焊、电源噪声或信号质量问题。

`pnpm hardware:timing` 把时序图的 SVG 写到 `.local/hardware/timing/`。Hardware Lab 构建时也会自动生成，打开 `/lab/simulation` 可以查看。

## 时序图里的数字

| 数字                                  | 类别                                   | 来源                                                  |
| ------------------------------------- | -------------------------------------- | ----------------------------------------------------- |
| INT1 脉冲宽 100 µs                    | datasheet 规定                         | TDK DS-000577，tINT                                   |
| IMU 的 SPI 最高 24 MHz                | datasheet 规定                         | TDK DS-000577                                         |
| IMU 片选建立至少 17 ns、保持至少 5 ns | datasheet 规定                         | TDK DS-000577，tSU.CS、tHD.CS                         |
| 采样 200 Hz，每帧 5 ms                | 代码设定                               | `kHz`                                                 |
| 每 10 帧（50 ms）触发一次 INT1        | 代码设定                               | `kWatermark`                                          |
| SPI 时钟 8 MHz                        | 代码设定                               | `kSpiHz`                                              |
| 每块 26 个样本，队列 160 块           | 代码设定                               | `kRecordsPerBlock`、`kQueueBlocks`                    |
| 每 500 ms 同步一次                    | 代码设定                               | `kSyncIntervalMs`                                     |
| 一次写入等待 600 ms 后超时            | 代码设定                               | SdFat 库                                              |
| 失败后等 50 ms 再试，最多 5 次        | 代码设定                               | `writeBlock`                                          |
| INT1 到选中 IMU 约 8 µs               | 仿真测得                               | `short` 场景                                          |
| 读 10 帧约 0.33–0.6 ms                | 仿真测得                               | `short` 场景                                          |
| 写一块约 1.6 ms                       | 仿真测得，**其中 1 ms 是假设的卡延迟** | `short` 场景                                          |
| 卡顿 1 秒时 FIFO 最多 120 帧，丢样 0  | 仿真测得                               | `stall-1` 场景                                        |
| 断电最多丢约 0.55 秒                  | 仿真测得                               | `power-cuts` 场景                                     |
| FIFO 容量 496 帧                      | **推断**                               | 见[仿真说明](../../firmware/motion-pod/sim/README.md) |

仿真不精确到时钟周期，微秒级的数字只能看顺序和量级。
