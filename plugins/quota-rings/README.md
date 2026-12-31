# Quota Time Rings · 额度时间环

A local, read-only Codex quota panel with three rings: remaining quota, time until the natural reset, and AIHOT reset-credit delivery estimates. Supports seven interface languages, loading indicators, and cached readings while refreshing.

本地只读额度插件：展示 Codex 额度剩余、自然重置倒计时，以及 AIHOT 重置卡发放预测。没有缓存时显示加载状态，有缓存时先展示并后台刷新。

**[中文安装与使用指南](GETTING_STARTED.zh-CN.md)** · [Privacy / 隐私说明](PRIVACY.md)

## Quick start / 快速开始

已安装 Node.js 20+、Git 和支持插件命令的 Codex，并已在本机登录自己的 ChatGPT 账号？在终端依次运行：

```sh
codex plugin marketplace add jusin-lab/quota-time-rings --ref main
codex plugin add quota-rings@quota-rings-personal
```

重启桌面应用，在插件/侧栏打开“额度时间环”；也可以在新对话中说“用额度时间环查看我的额度”。首次打开会显示加载状态，再次打开可先显示缓存并自动刷新。无需下载源码、编译或填写 API Key。尚未准备好环境，请从[新手指南](GETTING_STARTED.zh-CN.md)开始。

For a signed-in local Codex installation with Node.js 20+ and Git, run the two commands above, restart the desktop host, and open **Quota Time Rings**. No source build or plugin-specific credentials are required. Only macOS has been validated; web/mobile cannot run this local plugin.

## In-panel help and setup checks / 面板内帮助与检查

Use the **?** button for help in English, Simplified Chinese, Traditional Chinese, Japanese, Spanish, French or German. It follows the selected interface language. Startup checks run once on each panel opening alongside quota reads; they do not delay cached readings. **Check again** repeats the environment/sign-in check; **Refresh quota** verifies current quota access.

The check distinguishes a missing runtime/service, no local ChatGPT sign-in, an unsupported sign-in mode and an unavailable check. It never signs in or switches accounts. If Node.js cannot start the plugin at all, the panel cannot run its check: install Node.js 20+ first and reopen the desktop app. Errors show translated next steps and retry/help controls.

点击面板顶部 **?** 查看七种语言的使用帮助和检查结果。每次打开自动检查本机环境与登录配置；“重新检查”用于重查环境，“刷新额度”用于确认能否读取当前额度。读取异常和来源异常会分别显示处理方法。

## Requirements and sign-in / 安装与登录

- Node.js 20+.
- An official Codex CLI or desktop installation signed in with the user's own ChatGPT account.
- A desktop host that supports local stdio MCP plugins. Only macOS has been tested; this is not a web/mobile GPT or a hosted remote service.

**No API key, password or token is entered into this plugin.** Sign in through the official Codex flow (for the CLI, run `codex login` and select ChatGPT sign-in). The plugin starts the official local App Server and requests `account/rateLimits/read`; it never reads authentication files itself. Being signed in to the ChatGPT website alone does not verify that the local Codex service is ready. The quota endpoint must be supported for that account.

**无需向插件填写 API Key、密码或令牌。** 用户先在本机通过官方 Codex 登录自己的 ChatGPT 账号，再安装插件。它读取的是使用者本机账号的 Codex 额度，不是开发者的账号，也不是所有 ChatGPT 模型的额度。

The GitHub installation above is recommended for normal use. For local development, clone the repository and register its directory instead:

```sh
git clone https://github.com/jusin-lab/quota-time-rings.git
cd quota-time-rings
codex plugin marketplace add "$PWD"
codex plugin add quota-rings@quota-rings-personal
```

Open “Quota Time Rings / 额度时间环” in the desktop host's plugin/sidebar entry. The server is bundled: installation does not require `npm install`. Local plugin support and the final entrypoint must be verified in the user's host; this repository is not an official directory listing or approval.

Official sign-in reference: https://learn.chatgpt.com/docs/auth

## Update / 更新

For the recommended GitHub installation:

```sh
codex plugin marketplace upgrade quota-rings-personal
codex plugin add quota-rings@quota-rings-personal
```

Then restart the desktop host and open a new chat/panel. A panel already open may still use the prior version. Check the version displayed at the top of the panel. For a local source checkout, pull changes in that directory before reinstalling instead. See the [Chinese guide](GETTING_STARTED.zh-CN.md) for troubleshooting and removal.

## What the rings mean

1. Quota: `max(0, 100 - usedPercent)` from the official local endpoint.
2. Natural reset: time remaining relative to the service-reported quota window. A completed countdown does not confirm replenishment; refresh to confirm.
3. Reset credits: [AIHOT](https://aihot.news/codex-reset) provides estimated delivery windows or announced times for manually redeemable credits. The third ring shows the nearest active window relative to seven days. It stays empty when the timing is unknown.

The panel lists the nearest published redemption deadline separately when available. Check your account for individual eligibility, receipt and expiry. AIHOT receives anonymous HTTPS requests with no quota or account details. Its data is subject to the [AIHOT terms](https://aihot.news/terms). External commercial uses require prior written authorization from AIHOT.

## Loading, cache and errors

- An empty panel shows loading while connecting and reading.
- Reopening restores a successful local display snapshot, labeled as cached, and revalidates it. Original timestamps are preserved.
- Cached snapshots older than 24 hours, malformed snapshots, demos and failures are not used as a new successful cache entry.
- Failed reads retain previous values. Unknown values remain unknown.
- `来源扫描时间晚于本机时间` means the monitor's scan timestamp is more than five minutes ahead of the local clock. The source is rejected and any prior reading retained; this does not indicate failed account authentication.
- Quota polling defaults to one minute; five minutes and Off are available. Public-source reads use a separate 15-minute cache. Hidden panels stop polling.

## Privacy

See [PRIVACY.md](PRIVACY.md). No credentials, private configuration, real account snapshots or local test reports are included in the distribution. The UI may store the latest display values in its own browser storage; those are not part of the Git repository. The plugin has no telemetry and listens on no network port. The optional development preview binds to loopback only.

## Development

```sh
npm ci
npm test
npm run build
npm run test:loading
npm run test:onboarding
node scripts/smoke-mcp.mjs
node scripts/package-release.mjs
```

`test:loading` uses synthetic data and a locally installed Chrome. `preview:live`, `check:live` and `verify-installed.mjs` explicitly read the developer's own account: keep their output local. Packages are built from an allowlist, excluding caches and local data. Never upload a whole development directory or installed cache.

## License

Project-authored code is MIT licensed; see [LICENSE](LICENSE). Bundled dependencies retain their own notices in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and `licenses/`. The icon was generated with AI and retains its provenance metadata. This project is independent and is not an OpenAI endorsement or an official reset announcement service.

## 0.3.4

Clarifies future-dated source errors while retaining the timestamp checks. Removes machine-specific examples from packaging checks, uses synthetic source fixtures, and includes licensing and installation documentation for source distribution.

## 0.3.5

Adds seven-language in-panel help, read-only startup environment/sign-in checks and contextual recovery actions. Setup responses contain only status enums; account profile fields are discarded.

## 0.4.0

The third ring now reads the AIHOT Codex calendar. It distinguishes reset-credit forecasts from automatic resets and independently displays published redemption deadlines.
