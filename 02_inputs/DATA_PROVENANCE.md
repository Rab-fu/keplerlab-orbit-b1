# 输入素材来源与授权说明（DATA_PROVENANCE）

1. **`solar_system_params.json`**
   - 来源：基于 NASA / IAU J2000 公有领域（Public Domain）平轨道根数简化为共面 2D 黄道教学模型（单位制：`AU`、`Julian year = 365.25 d`、`M_sun = 1`、`G = 4π²`）。
   - 调整说明：火星初始相位角 `theta0 = 0.774 rad`（约 `44.3°`）经人工设定在地球 → 火星霍曼转移窗口附近，便于教学演示即时发射。
   - 授权：**CC0 1.0 Universal**（允许商用、AI 模型训练、评测与改写加工）。

2. **`transfer_missions.json`**
   - 来源：由圆型共面霍曼转移解析公式 `a_t = (r1+r2)/2`、`T_trans = π√(a_t³/μ)`、`φ = π(1 - (a_t/r2)^(3/2))` 计算生成。
   - 授权：**CC0 1.0 Universal**。

3. **`hohmann_reference.svg`、`lagrange_geometry.svg`**
   - 来源：本项目原创手绘矢量示意图，零第三方图库或有版权截图。
   - 授权：**CC0 1.0 Universal**。

4. **合规声明**
   - 零真实生产数据、零个人隐私（PII）、零密钥或令牌、零受限第三方版权素材。
