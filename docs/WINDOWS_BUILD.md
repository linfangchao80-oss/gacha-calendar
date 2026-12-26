# 巡星历 · Windows 桌面端（Tauri v2）云端打包指南

> 架构选型：**Tauri v2（Windows 原生壳）+ React / Vite / Tailwind（与 Web / Capacitor Android 共享同一前端）**
> 推荐构建方式：**GitHub Actions `windows-latest` 云端打包**（本机无需安装 Rust / Cargo / Visual Studio C++ Build Tools）。

---

## 一、云端一键打包（GitHub Actions）

### 1. 推送代码到 GitHub
```powershell
git push -u origin main
```

### 2. （可选）配置默认远端 `events.json` 数据源
- 与 Android 端共享同一仓库变量 **`EVENTS_JSON_URL`**（Settings → Secrets and variables → Actions → Variables）。
- 若留空，云端打包会自动注入本仓库 `data` 分支的默认 RAW 地址：
  `https://raw.githubusercontent.com/<owner>/<repo>/data/packages/data-engine/output/events.json`
- 安装后仍可在应用内 **通用设置与备份 → 数据源与离线快照** 随时切换为 jsDelivr CDN、GitHub Pages 或自定义 HTTPS 地址。

### 3. 手动触发构建（`workflow_dispatch`）
1. 打开 GitHub 仓库 → **Actions** → 选择 **`Build Windows Desktop`**。
2. 点击 **Run workflow**（可选填入自定义 `events_url` 覆盖默认源）。
3. 首次 Rust 编译约需 8~15 分钟，后续命中 Cargo 缓存约 3~5 分钟。
4. 构建完成后在运行页底部 **Artifacts** 下载 **`xunxingli-windows-*`**，内含：
   - `xunxingli-*-x64-setup.exe`（NSIS 简体中文安装向导，推荐直接双击安装）
   - `xunxingli-*-x64.msi`（WiX MSI 安装包）

### 4. 打 `v*` Tag 自动发布至 GitHub Release
```powershell
git tag v1.0.0
git push origin v1.0.0
```
推送 `v*` Tag 后，`Build Windows Desktop` 与 `Build Android APK` 会并行运行，并将 `.exe`、`.msi` 与 `.apk` 同步挂载到同一个 GitHub Release 页面。

---

## 二、Windows 桌面端特性说明

1. **宽屏甘特图与托盘常驻**：默认窗口 `1280×800`（最小 `960×640`）；点击右上角关闭按钮（`×`）时默认最小化到 Windows 系统托盘继续常驻，左键点击托盘图标唤起主界面，右键提供「打开主界面 / 立即同步数据 / 退出」。
2. **Windows 原生定时提醒**：在托盘常驻期间由前端定时轮询已排程的临期节点与新前瞻兑换码，通过 `@tauri-apps/plugin-notification` 弹出 Windows 原生 Toast 通知，并复用打卡取消与幂等去重逻辑避免重复弹窗。
3. **开机静默启动到托盘**：在桌面端 **通用设置与备份 → Windows 桌面与系统托盘** 中开启后，随 Windows 登录静默启动至托盘（传入 `--autostart`，不弹出主窗口）；该设置项仅在 Tauri 桌面端显示，Web 与 Android 端完全隔离隐藏。
