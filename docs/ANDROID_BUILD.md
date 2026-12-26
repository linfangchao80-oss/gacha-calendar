# 巡星历 · Android APK 打包与签名指南

> 架构选型：**Capacitor 6（Android）+ React / Vite / Tailwind（Web/PWA）**
> 推荐构建方式：**GitHub Actions 云端一键出包**（免本机安装 JDK / Android SDK，彻底规避中文路径编译问题）。

---

## 一、推上 GitHub 一键云端出 APK（推荐）

### 1. 推送代码到 GitHub
在仓库根目录 `E:\工作区\gacha-calendar` 绑定你的 GitHub 远端并推送：
```powershell
git remote add origin https://github.com/<你的用户名>/<仓库名>.git
git push -u origin main
```

### 2. （可选）配置默认远端 `events.json` 数据源
- 默认情况下，云端打包会自动将 APK 预置数据源设为：
  `https://raw.githubusercontent.com/<你的用户名>/<仓库名>/data/packages/data-engine/output/events.json`
- 若你使用 GitHub Pages 或其他 HTTPS 地址，可在 GitHub 仓库进入 **Settings → Secrets and variables → Actions → Variables**，新增变量 **`EVENTS_JSON_URL`**（填入完整 HTTPS URL）。
- 安装 APK 后，仍可在 App 内的 **设置 → 数据源与离线快照** 随时切换或覆盖该地址。

### 3. 手动触发出 Debug APK（开箱即装）
1. 打开 GitHub 仓库 → **Actions** → 选择 **`Build Android APK`**。
2. 点击 **Run workflow**（可按需填入自定义 `events_url`）。
3. 等待约 3~5 分钟构建完成后，在本次运行页底部的 **Artifacts** 下载 **`xunxingli-android-debug-*.zip`**，解压安装 `.apk` 即可。

### 4. （可选）配置签名 Secrets 并打 Tag 发布 Release APK
若需要正式签名包（支持覆盖升级安装）：
1. 本地或任意装有 JDK 的环境生成签名密钥（妥善保存，切勿提交到仓库）：
   ```bash
   keytool -genkey -v -keystore xunxingli-release.keystore \
     -alias xunxingli -keyalg RSA -keysize 2048 -validity 10000
   ```
2. 将 keystore 转为单行 Base64（PowerShell）：
   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("xunxingli-release.keystore")) | Set-Clipboard
   ```
3. 在 GitHub 仓库 **Settings → Secrets and variables → Actions → Secrets** 添加 4 个密钥：
   - `ANDROID_KEYSTORE_BASE64`（上一步复制的 Base64）
   - `ANDROID_KEYSTORE_PASSWORD`（密钥库密码）
   - `ANDROID_KEY_ALIAS`（如 `xunxingli`）
   - `ANDROID_KEY_PASSWORD`（别名密码）
4. 打 tag 推送即自动产出 Debug + Signed Release APK 并挂载到 GitHub Release：
   ```powershell
   git tag v1.0.0
   git push origin v1.0.0
   ```

---

## 二、Windows 本机备选构建（`subst` 虚拟英文盘符）

由于项目位于中文路径 `E:\工作区\gacha-calendar`，若需在本机调试或离线编译 Android APK，请使用 **`subst`** 映射纯英文盘符再运行 Gradle，避免 Android SDK / Gradle 工具链路径编码报错。

### 前置依赖
- **JDK 17**（Temurin 17，配置 `JAVA_HOME`）
- **Android SDK**（Android Studio 或 Command-line Tools，配置 `ANDROID_HOME`）

### 构建命令（PowerShell，显式 UTF-8）
```powershell
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

# 1. 将中文路径映射为虚拟英文盘符 X:
subst X: "E:\工作区\gacha-calendar"

# 2. 进入 X: 构建前端并同步到 Capacitor Android 工程
Set-Location X:\
$env:VITE_EVENTS_URL = "https://raw.githubusercontent.com/<你的用户名>/<仓库名>/data/packages/data-engine/output/events.json"
npm run build:client
npm --workspace=@gacha-calendar/client run cap:sync

# 3. 编译 Debug APK
Set-Location X:\apps\client\android
.\gradlew.bat assembleDebug
# 产物位于：X:\apps\client\android\app\build\outputs\apk\debug\app-debug.apk

# 4. （可选）签名 Release APK
# $env:KEYSTORE_FILE = "D:\keys\xunxingli-release.keystore"
# $env:KEYSTORE_PASSWORD = "你的密码"
# $env:KEY_ALIAS = "xunxingli"
# $env:KEY_PASSWORD = "你的密码"
# .\gradlew.bat assembleRelease

# 5. 构建完成后解除虚拟盘符映射
Set-Location E:\
subst X: /d
```

---

## 三、安装后安卓防杀后台建议清单
1. **通知权限（Android 13+）**：在 App「防漏提醒 → 闹钟与权限」点击授权 `POST_NOTIFICATIONS`，确认 3 个通知渠道（普通 / 紧急 / 兑换码）均开启。
2. **精确闹钟（Android 12+/14+）**：如需准点触发，点击「去系统开启精确闹钟」授予 `SCHEDULE_EXACT_ALARM`；拒绝时 App 会自动降级为非精确提醒并提示延迟风险。
3. **国产 ROM 保活 + 兜底**：在系统应用管理开启自启动与无限制省电；关键卡池/商店截止建议点击 **导出 `.ics`** 写入手机自带系统日历，实现防强停终极兜底。
