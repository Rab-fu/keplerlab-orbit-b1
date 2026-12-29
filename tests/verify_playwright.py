#!/usr/bin/env python3
"""
Real Chromium Playwright E2E, CSP, zero-404, interactive control, and visual capture
verification for KeplerLab (Order #13712).
"""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import json
import time

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
APP_DIR = ROOT / "03_reference_app"
REPORTS = ROOT / "reports"
REPORTS.mkdir(parents=True, exist_ok=True)


def start_server():
    class QuietHandler(SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(APP_DIR), **kwargs)

        def log_message(self, format, *args):
            return

    server = ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
    port = server.server_address[1]
    Thread(target=server.serve_forever, daemon=True).start()
    return server, f"http://127.0.0.1:{port}/index.html"


def main():
    server, url = start_server()
    http_errors = []
    console_errors = []
    page_errors = []

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(
                executable_path="/usr/bin/google-chrome",
                args=["--no-sandbox", "--disable-gpu"],
            )
            page = browser.new_page(viewport={"width": 1280, "height": 800})
            page.on("response", lambda r: http_errors.append(f"{r.status} {r.url}") if r.status >= 400 else None)
            page.on(
                "console",
                lambda m: console_errors.append(m.text)
                if m.type == "error" and "Content Security Policy" not in m.text
                else None,
            )
            page.on("pageerror", lambda e: page_errors.append(str(e)))

            page.goto(url, wait_until="networkidle")
            page.wait_for_selector("#orbit-canvas")
            time.sleep(0.5)

            # V1: Canvas fills main viewport comfortably with zero page overflow
            dims = page.evaluate(
                """() => {
                  const r = document.getElementById('orbit-canvas').getBoundingClientRect();
                  return {
                    cw: r.width, ch: r.height,
                    vw: window.innerWidth, vh: window.innerHeight,
                    overflowX: document.documentElement.scrollWidth > window.innerWidth,
                    overflowY: document.documentElement.scrollHeight > window.innerHeight
                  };
                }"""
            )
            assert dims["cw"] / dims["vw"] >= 0.65, f"Canvas width ratio too small: {dims}"
            assert dims["ch"] / dims["vh"] >= 0.70, f"Canvas height ratio too small: {dims}"
            assert not dims["overflowX"] and not dims["overflowY"], f"Viewport overflow detected: {dims}"
            print(f"[PASS] [V1] Canvas {int(dims['cw'])}x{int(dims['ch'])} inside {dims['vw']}x{dims['vh']}, no overflow")

            # V2: Explicit asset check (favicon.svg, styles.css, src/physics.js)
            for asset in ["./favicon.svg", "./styles.css", "./src/physics.js", "./src/renderer.js", "./src/app.js"]:
                status = page.evaluate(f"fetch('{asset}').then(r => r.status)")
                assert status == 200, f"{asset} returned HTTP {status}"
            print("[PASS] [V2] All static & ES module assets returned HTTP 200")

            # F1: Real Chromium CSP blocks inline <script> and inline event handler
            csp = page.evaluate(
                """async () => {
                  window.__CSP_INLINE__ = false;
                  window.__CSP_ATTR__ = false;
                  const violations = [];
                  document.addEventListener('securitypolicyviolation', e => {
                    violations.push({ directive: e.violatedDirective, uri: e.blockedURI });
                  });
                  const s = document.createElement('script');
                  s.textContent = 'window.__CSP_INLINE__ = true;';
                  document.head.appendChild(s);
                  const img = document.createElement('img');
                  img.setAttribute('onerror', 'window.__CSP_ATTR__ = true;');
                  img.setAttribute('src', 'data:image/svg+xml,<svg/>');
                  document.body.appendChild(img);
                  await new Promise(r => setTimeout(r, 120));
                  s.remove();
                  img.remove();
                  return { inlineRan: window.__CSP_INLINE__, attrRan: window.__CSP_ATTR__, count: violations.length };
                }"""
            )
            assert csp["inlineRan"] is False and csp["attrRan"] is False, f"CSP leak: {csp}"
            assert csp["count"] >= 1, f"Missing CSP violation event: {csp}"
            print(f"[PASS] [F1] Real Chromium CSP blocked inline script & onerror ({csp['count']} violations)")

            # Capture View 1: Default inner solar system view
            page.screenshot(path=str(REPORTS / "view_inner_default.png"))

            # F2: Pause, Reset, Step +10d across dt=1d, dt=3d, dt=15d
            page.click("#btn-play")  # pause
            assert page.inner_text("#btn-play").strip() == "运行"
            for dt_val in ("1", "3", "15"):
                page.evaluate(
                    f"""() => {{
                      const r = document.getElementById('range-dt');
                      r.value = '{dt_val}';
                      r.dispatchEvent(new Event('input'));
                    }}"""
                )
                page.click("#btn-reset")
                st0 = page.evaluate("window.__KEPLERLAB_DEBUG__.getState()")
                assert st0["stepCount"] == 0 and st0["timeYr"] == 0, f"Reset failed: {st0}"
                page.click("#btn-step")
                st1 = page.evaluate("window.__KEPLERLAB_DEBUG__.getState()")
                days_moved = st1["timeYr"] * 365.25
                assert abs(days_moved - 10.0) < 1e-6, f"dt={dt_val}d +10d moved {days_moved:.4f}d instead of 10.0d!"
            # Restore dt=1d
            page.evaluate("() => { const r = document.getElementById('range-dt'); r.value = '1'; r.dispatchEvent(new Event('input')); }")
            page.click("#btn-reset")
            print("[PASS] [F2] Pause, reset, and exact +10.0d step verified for dt=1d, 3d, 15d")

            # F5: Preview === Launch parity + launch Earth->Mars Hohmann mission and advance ~260 days
            ui_ttrans = page.inner_text("#m-ttrans").strip()
            preview_plan = page.evaluate("window.__KEPLERLAB_DEBUG__.previewMission('earth-mars')")
            assert ui_ttrans == f"{preview_plan['transferTimeDays']:.1f} d", f"UI {ui_ttrans} != preview {preview_plan['transferTimeDays']:.1f} d"
            page.click("#btn-launch-mission")
            for _ in range(26):
                page.click("#btn-step")
            st_h = page.evaluate("window.__KEPLERLAB_DEBUG__.getState()")
            assert st_h["activeMission"] is not None and st_h["bodyCount"] == 7, f"Probe missing: {st_h}"
            assert abs(st_h["activeMission"]["plan"]["transferTimeDays"] - preview_plan["transferTimeDays"]) < 1e-9
            assert st_h["activeMission"]["status"] == "corridor_flyby", f"Unexpected status: {st_h['activeMission']['status']}"
            status_text = page.inner_text("#mission-status")
            assert "非真实捕获" in status_text and "已捕获" not in status_text, f"Misleading status wording: {status_text}"
            assert st_h["lagrangeCount"] == 5, "Expected 5 Lagrange points"
            page.check("#chk-vel")
            page.check("#chk-force")
            time.sleep(0.15)
            page.screenshot(path=str(REPORTS / "view_hohmann.png"))
            print(
                f"[PASS] [F5/V5] Hohmann parity ({ui_ttrans}) & honest corridor_flyby (minDist={st_h['activeMission']['minTargetDistAU']:.4f} AU, bodies=7, L1-L5=5)"
            )

            # Clear probe & switch to full system view with Jupiter
            page.uncheck("#chk-vel")
            page.uncheck("#chk-force")
            page.click("#btn-clear-mission")
            assert page.evaluate("window.__KEPLERLAB_DEBUG__.getState().bodyCount") == 6
            page.click("#btn-view-system")
            time.sleep(0.15)
            page.screenshot(path=str(REPORTS / "view_system_jupiter.png"))

            # F4 / V4: Ghost Forward Euler divergence comparison (dt=5d, advance 600 days)
            page.click("#btn-view-inner")
            page.click("#btn-reset")
            page.select_option("#select-ghost", "euler")
            page.evaluate(
                """() => {
                  const r = document.getElementById('range-dt');
                  r.value = '5';
                  r.dispatchEvent(new Event('input'));
                }"""
            )
            for _ in range(60):
                page.click("#btn-step")
            st_g = page.evaluate("window.__KEPLERLAB_DEBUG__.getState()")
            assert st_g["ghostIntegratorId"] == "euler"
            assert st_g["latest"]["ghostRelEnergyDrift"] > 1e-2 and st_g["latest"]["ghostRelEnergyDrift"] > st_g["latest"]["relEnergyDrift"] * 1e3, f"Ghost Euler didn't diverge: {st_g['latest']}"
            time.sleep(0.15)
            page.screenshot(path=str(REPORTS / "view_ghost_euler.png"))
            print(
                f"[PASS] [F4/V4] Ghost Euler diverged ({st_g['latest']['ghostRelEnergyDrift']:.2e}) vs Yoshida4 ({st_g['latest']['relEnergyDrift']:.2e})"
            )

            # F3/F6: Collapse & expand sidebar + JSON & CSV telemetry export with body coords/velocities
            page.click("#btn-toggle-sidebar")
            assert page.get_attribute("#btn-toggle-sidebar", "aria-expanded") == "false"
            page.click("#btn-toggle-sidebar")
            assert page.get_attribute("#btn-toggle-sidebar", "aria-expanded") == "true"
            exported = page.evaluate("window.__KEPLERLAB_DEBUG__.exportJSON()")
            assert len(exported["bodies"]) == 6 and len(exported["telemetrySamples"]) > 10
            csv_text = page.evaluate("window.__KEPLERLAB_DEBUG__.exportCSV()")
            csv_lines = csv_text.strip().split("\n")
            cols = csv_lines[0].split(",")
            for body_id in ("sun", "mercury", "venus", "earth", "mars", "jupiter", "spacecraft"):
                for suf in ("x", "y", "vx", "vy"):
                    assert f"{body_id}_{suf}" in cols, f"Missing CSV column {body_id}_{suf}"
            assert len(csv_lines[-1].split(",")) == len(cols), "CSV column count mismatch"
            print(f"[PASS] [F3/F6] Sidebar toggle, JSON schema, and CSV ({len(cols)} cols, {len(csv_lines)-1} rows with all body coords/vels) verified")

            # Assert zero HTTP errors, zero console errors, zero page errors
            assert not http_errors, f"HTTP >= 400 errors: {http_errors}"
            assert not console_errors, f"Console errors: {console_errors}"
            assert not page_errors, f"Page errors: {page_errors}"
            print("[PASS] [V2] Zero 404s, 0 console errors, 0 page errors across entire session")

            browser.close()
    finally:
        server.shutdown()
        server.server_close()

    print("[OK] Playwright visual & E2E verification PASSED.")


if __name__ == "__main__":
    main()
