# 动作识别评估

用训练导出文件和对应的 `.SMB` 日志，检查简单基线能否识别**没见过的滑手**的动作。只做离线评估，不进入 App，也不是教学准确率。

目前只用合成数据验证过流程，没有真实成绩。

## 安装和运行

需要 [uv](https://docs.astral.sh/uv/)。在 macOS 上 LightGBM 还需要 `brew install libomp`。

```sh
pnpm ml:setup
```

```sh
pnpm ml:evaluate data/rides/*.training.json --logs data
```

结果写入 `data/ml/<时间>/`，不会提交：`report.md` 是中文报告，`run.json` 是完整数字和所用数据的清单，`model.txt` 是用全部滑手训练的 LightGBM 模型，**报告里的成绩不是这个模型的成绩**。

没有真实数据时，可以先生成合成数据：

```sh
PYTHONPATH=ml .local/ml/bin/python -m ride_ml.synthetic
```

```sh
pnpm ml:evaluate data/synthetic/synthetic.training.json --logs data/synthetic
```

合成动作是随意编造、很容易区分的信号，高分没有任何意义。

## 规则

- **日志核对：** 按 `deviceId` 和 `logSessionId` 查找，不看文件名。来源、位置、采样率、首尾时间有任何不符就报错。
- **再次检查：** 没有同意记录、对齐不合格、盒子没有静止或 Z 轴没有朝上，都会拒绝。
- **来源不混合：** `synthetic` 与 `real_unverified` 不能一起评估。
- **窗口：** 默认 1 秒、步长 0.5 秒，用 `--window` 和 `--step` 修改。不跨越丢样缺口。同一个标签覆盖至少 80% 才使用，未标注的部分不当作 `other`。
- **多位标注者：** 另一个人把窗口 20% 以上标成其他动作，就算不一致，窗口被排除。一致率只统计至少两人都覆盖了 80% 的窗口。
- **特征：** 加速度、角速度各三轴和合成大小，每个取均值、标准差、范围、能量（平方的均值）和主频。
- **站姿：** Goofy 的数据做左右镜像，使前刃方向与 Regular 相同。这假设 X 轴指向板头、Z 轴朝上；程序能发现上下装反，**发现不了前后装反**。
- **划分：** 不超过 10 名滑手用留一人法，更多时用 5 组 GroupKFold。同一滑手永远在同一侧。
- **macro F1：** 只对实际出现过的动作取平均。
- 只使用第一个节点，它必须装在板上。

## 测试

```sh
pnpm ml:test
```

`tests/golden/` 由 TypeScript 代码生成，保证两边读取日志和导出格式完全一致。修改日志解析或导出格式后运行 `pnpm ml:golden`。
