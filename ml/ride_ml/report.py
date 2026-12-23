"""The evaluation report, in Chinese. Warnings come before any score."""

MIN_RIDERS = 5
MIN_RIDERS_PER_ACTION = 3
# The security scan refuses files with this marker.
MARKER = "<!-- snowmate.ml_report -->"
TITLES = {"majority": "始终猜最多类别", "lightgbm": "LightGBM"}


def warnings(origin, result, unused=()):
    found = []
    if origin == "synthetic":
        found.append("**合成数据：仅验证流程，不代表真实准确率。**")
    riders = len(result.windows_per_rider)
    if riders < MIN_RIDERS:
        found.append(f"**结果不可靠：** 只有 {riders} 名滑手，少于 {MIN_RIDERS} 名。")
    few = [a for a, n in result.riders_per_action.items() if n < MIN_RIDERS_PER_ACTION]
    if few:
        names = "、".join(f"{a}（{result.riders_per_action[a]} 人）" for a in few)
        found.append(
            f"**结果不可靠：** 以下动作少于 {MIN_RIDERS_PER_ACTION} 名滑手：{names}。"
        )
    if unused:
        found.append(
            f"**以下动作有标签，但没有可用窗口，不在成绩里：** {'、'.join(unused)}。"
            "动作短于窗口的 80% 时会这样，可用 `--window` 缩短窗口。"
        )
    return found


def _table(head, rows):
    lines = [head, ["---"] * len(head), *rows]
    return "\n".join("| " + " | ".join(map(str, r)) + " |" for r in lines)


def _agreement(counts):
    if counts.agreement is None:
        return "没有由多人标注的窗口，无法计算"
    return f"{counts.agreement:.1%}（{counts.agreed}/{counts.judged_by_several}）"


def markdown(origin, result, counts, window_s, step_s, unused=()):
    source = {
        "synthetic": "SYNTHETIC（程序生成）",
        "real_unverified": "REAL · UNVERIFIED（真实采集，准确性未验证）",
    }[origin]
    parts = [
        MARKER,
        "# 动作识别基线评估",
        "\n".join(f"> {w}\n>" for w in warnings(origin, result, unused)).removesuffix("\n>"),
        "\n".join(
            [
                f"- 数据来源：{source}",
                f"- 滑手 {len(result.windows_per_rider)} 名，窗口 {counts.used} 个（{window_s:g} 秒，步长 {step_s:g} 秒）",
                f"- 划分方式：{result.method}，共 {result.folds} 组；同一滑手不会同时出现在训练集和测试集",
                f"- 标注不一致而排除的窗口：{counts.disagreement} 个",
                f"- 多人标注一致率：{_agreement(counts)}",
                f"- 未标注或覆盖不足 80% 的窗口：{counts.unlabelled} 个，未使用",
                "- 相邻窗口重叠，不是相互独立的样本",
                "- 方向统一假设盒子的 X 轴指向板头、Z 轴朝上，日志无法证明这一点",
            ]
        ),
        "## 总成绩",
        _table(
            ["方法", "macro F1", "准确率"],
            [
                [TITLES[n], f"{m['macroF1']:.3f}", f"{m['accuracy']:.3f}"]
                for n, m in result.models.items()
            ],
        ),
        "## 每类动作",
        _table(
            ["动作", "滑手数", "窗口数", *(f"F1 {TITLES[n]}" for n in result.models)],
            [
                [
                    a,
                    result.riders_per_action[a],
                    result.windows_per_action[a],
                    *(f"{m['f1'][a]:.3f}" for m in result.models.values()),
                ]
                for a in result.actions
            ],
        ),
        "## 每名滑手",
        _table(
            ["滑手", "窗口数", *(f"macro F1 {TITLES[n]}" for n in result.models)],
            [
                [r, n, *(f"{m['riders'][r]['macroF1']:.3f}" for m in result.models.values())]
                for r, n in result.windows_per_rider.items()
            ],
        ),
        "## 混淆矩阵",
        "行是标注的动作，列是预测的动作。列号对应行首的编号。",
    ]
    numbers = [str(i + 1) for i in range(len(result.actions))]
    for name, model in result.models.items():
        parts += [
            f"### {TITLES[name]}",
            _table(
                ["标注 \\ 预测", *numbers],
                [
                    [f"{i + 1}. {a}", *model["confusion"][i]]
                    for i, a in enumerate(result.actions)
                ],
            ),
        ]
    return "\n\n".join(p for p in parts if p) + "\n"
