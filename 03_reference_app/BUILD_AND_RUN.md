# 构建与运行说明（BUILD_AND_RUN）

`03_reference_app/` 采用**纯原生 HTML5 / Vanilla CSS / ES Modules + Canvas 2D** 构建：
- **零外部 npm 运行时依赖**（无需 `npm install` 或打包构建）
- **零外部 CDN 请求**（无 Google Fonts、无第三方脚本，完全离线可运行）
- **严格 CSP**：`default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'self';`

## 1. 本地启动（任意静态 HTTP 服务器）

由于浏览器 ES Modules (`<script type="module">`) 需通过 HTTP 源加载：

```bash
# 方式 A：Python 3 内置静态服务器（推荐）
python3 -m http.server 8137 --directory 03_reference_app
# 浏览器打开 http://127.0.0.1:8137/

# 方式 B：Node.js npx serve（若本地无 Python）
npx --yes serve -l 8137 03_reference_app
```

## 2. 运行自动化物理单测（Node.js >= 20）

```bash
node --test tests/physics.test.mjs
```

覆盖：
- `G = 4π²` 单位制与地球 `T²/a³ ≈ 1.0000`
- 10 年长期积分对比：`Yoshida 4th` 与 `Velocity Verlet` 能量/角动量有界守恒 vs `Forward Euler` 显著发散
- `RK4` 与解析解高精度对比
- 四条霍曼转移航线的 `Δv₁`/`Δv₂`/`ΣΔv`/`T_trans`/`φ` 解析精度（对照 `02_inputs/transfer_missions.json`）
- 真实探测器霍曼注入并在有/无木星摄动下完成近掠验证
- 日地 CR3BP 拉格朗日点 `L1`–`L5` 牛顿求根残差 `< 1e-10` 与等边几何校验
- JSON/CSV 遥测导出字段完整性与可解析性

## 3. 运行真实 Chromium 端到端与视觉验证

```bash
python3 tests/verify_playwright.py
```

验证零 404（含 `favicon.svg` / `styles.css` / ES Modules）、零控制台/页面报错、真实 CSP 拦截内联脚本与事件处理器、全部控件交互（视角切换、积分器切换、幽灵对比、发射探测器、叠加层、折叠面板、导出 JSON），并生成关键状态截图至 `reports/`。
