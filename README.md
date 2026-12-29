# KeplerLab — 行星轨道与霍曼转移物理仿真台（#13712 · B1 Visual Coding 困难 · `v1.1.0`）

![KeplerLab Inner Solar System](./reports/view_inner_default.png)

> **订单 #13712 交付题包（`v1.1.0` 独立验收修补版）**：纯原生零依赖、全离线可运行，包含四部分结构（原始需求、输入素材、参考成品、可判定 Rubric）、**12 项物理与完整性单测（`Q1–Q11`）**、**7 项破坏性变异测试（`7/7 KILLED`）** 以及真实 Chromium 视觉/交互回归报告。

## `v1.1.0` 修补说明（对应独立验收四项意见）
1. **F2 精确 `+10 天` 单步推进**：新增 `engine.advanceByDuration(targetDtYr)`（整步 + 精确余数步），无论 `dt` 设为 `1 d`、`3 d` 还是 `15 d`，点击「+10 天」均精确推进 `10.000 d`。
2. **F6 完整矩形 CSV 导出**：`exportTelemetryCSV()` 扩展为 **34 列**规整表格，每行均包含时间序列、能量、漂移及全部 6 个天体 + `spacecraft` 的 `(x, y, vx, vy)`。
3. **霍曼面板与发射计划严格一致 + 如实区分近掠与捕获**：
   - 新增 `engine.previewHohmannMission()` 供界面与发射共用，确保面板显示的 `Δv₁`/`Δv₂`/`ΣΔv`/`T_trans`/`φ` 与实际注入发射计划逐位一致（如 `t=0` 地球位于近日点 `r₁=0.9833 AU → a₂=1.5237 AU`，两者均精确为 `256.3 d`）。
   - 单次 `Δv₁` 弹道发射未执行 `Δv₂` 制动；进入 `0.25 AU` 教学走廊时状态如实改为 `corridor_flyby`（`deltaV2Applied: false`），界面文案改为 **「进入近掠走廊（未执行 Δv₂ 制动，非真实捕获）」** 并同时显示 `AU` 与 `万 km`，不再误称“已捕获”。
4. **增强测试与 7/7 破坏性变异测试**：新增 `Q9`（RK4 四阶收敛阶）、`Q10`（探测器零质量不变性）、`Q11`（独立重算最近距离 + `0.5×` 错发敏感度）及独立变异套件 `tests/mutation.test.mjs`，实测 **7/7 人为错误全部检出击杀**。

## 快速复现（零外部 npm 依赖）
```bash
# 1. 启动本地离线静态服务
python3 -m http.server 8137 --directory 03_reference_app

# 2. 运行定量物理与完整性单测 (12/12 PASS)
node --test tests/physics.test.mjs

# 3. 运行 7 项破坏性变异测试 (7/7 KILLED)
node tests/mutation.test.mjs

# 4. 运行真实 Chromium 全交互、CSP、精确 +10d、CSV 与零 404 验证
python3 tests/verify_playwright.py
```

## 关键状态截图
| 默认内行星视图（含 L1–L5） | 地火霍曼转移近掠走廊（未制动，非捕获） |
| --- | --- |
| ![Default View](./reports/view_inner_default.png) | ![Hohmann View](./reports/view_hohmann.png) |

| 含木星全景视角 | 幽灵对比（Yoshida 4th vs 发散 Forward Euler） |
| --- | --- |
| ![System View](./reports/view_system_jupiter.png) | ![Ghost Euler View](./reports/view_ghost_euler.png) |

## 许可证与合规
- 代码与测试脚本：**MIT License**
- 文档、输入数据、原创示意图、Rubric、报告与截图：**CC0 1.0 Universal**（明确允许 AI 模型训练、评测与改写加工；详见 [LICENSES_AND_PROVENANCE.md](./LICENSES_AND_PROVENANCE.md)）
