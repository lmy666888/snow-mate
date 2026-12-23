"""The comparison in Chinese. The warning comes before any number."""

from .riders import LEVELS

WARNING = "**合成数据：不代表真实效果。** 雪友、喜好和喜欢记录都是程序编造的，只能检查流程和比较方法的行为。"
TITLES = {"random": "随机", "rules": "规则打分", "content": "内容推荐（RECON 风格）", "logistic": "逻辑回归"}


def _table(head, rows):
    return "\n".join("| " + " | ".join(r) + " |" for r in [head, ["---"] * len(head), *rows])


def markdown(results, count, seeds, views):
    def cell(row, name, percent=True):
        mean, spread = row[name]
        return f"{mean:.1%} ± {spread:.1%}" if percent else f"{mean:.3f} ± {spread:.3f}"

    main, levels = [], []
    for (name, fair), row in results.items():
        title = TITLES[name] + ("" if fair else "，只按分数")
        main.append([title, cell(row, "match_rate"), cell(row, "ndcg", False), cell(row, "coverage"),
                     cell(row, "gini", False), f"{row['max_shown'][0]:.0f}", cell(row, "new_unseen")])
        if fair:
            levels.append([title, *(cell(row, f"level_{x}") for x in LEVELS), cell(row, "level_gap")])
    return "\n\n".join([
        "# 推荐方法对比",
        f"> {WARNING}",
        f"{count} 名编造的雪友，{seeds} 次不同的随机种子，平均值 ± 标准差。先随机推荐一轮（老用户每人最多 {views} 人）"
        "作为历史，再为每人推荐 10 名没见过的雪友。",
        _table(["方法", "双向匹配率", "NDCG@10", "覆盖率", "曝光基尼系数", "单人最多曝光", "没有曝光的新用户"], main),
        "除“只按分数”外，都包含 10% 探索、新用户名额和每日曝光上限。基尼系数越低，曝光越平均。",
        "## 不同水平用户的双向匹配率",
        _table(["方法", "初级", "中级", "高级", "专家", "最大差距"], levels),
    ]) + "\n"
