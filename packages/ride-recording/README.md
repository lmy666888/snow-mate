# ride-recording

读取 iPhone 录下的 `.snowride` 文件，换算到一个时钟，并交给 `ride-track` 分析。纯计算，不联网。录制由 `apps/mobile/modules/ride-recorder`（Swift）完成。

**还没有真机数据。** 测试用的是合成录制，以及在 Mac 上用同一份 Swift 代码写出的文件。

## 使用

```ts
const reader = recordingReader();
for (const piece of pieces) reader.push(piece); // 可以分很多小块
const recording = reader.finish(); // 没有任何可读数据时为 null
const summary = summarise(recording); // 自检、一天的滑行、简化路线
```

`pnpm ride-file 文件路径` 在 Mac 上打印自检，不显示位置。

## 文件

每秒追加一组数据块，从不改写已有内容。每块有类型、序号、长度和 CRC32，格式见 `src/format.ts`。文件保存 iOS 的原始数值，换算只在读取时做，所以换算写错也不会毁掉录制。

- **被杀或没电**：最后一块可能不完整，读取时跳过，前面的都能读。目标是最多丢最后几秒。
- **中间损坏**：跳到下一个有效的块，并报告损坏的字节数和缺少的块。
- **App 停过一段时间**：重新打开后写进同一个文件。超过 60 秒的中断把一天分成几段分析，不连线。

## 时钟和单位

iOS 有三种时间：GPS 用钟点，动作和气压用开机时间（休眠时停止），录制时长用不停的单调时钟。文件每秒同时记下三种，读取时全部换算到单调时钟，从 0 微秒开始。中途改时区或校准时间不影响结果。

| 数据 | iOS | 换算后（与 ride-track 相同） |
|---|---|---|
| 加速度 | g，平放时 z = −1 | m/s²，平放时 z = +9.8 |
| 角速度 | rad/s | rad/s，向左转为正 |
| 气压 | kPa | hPa（×10） |

## 大小和速度

8 小时合成数据约 97 MB。在开发用的 Mac 上读取不到 1 秒，JavaScript 堆限制在 96 MB 以内也能完成。手机会更慢，**实际时间未测试**。
