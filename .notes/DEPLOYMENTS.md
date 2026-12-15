# Deployments

| Target | Where | Ships via |
| --- | --- | --- |
| Web (primary) | https://gratis-ai.com (canonical; Workers custom domain). www.gratis-ai.com (custom domain) + gratis.trueperformancenetwork.com (DNS + Worker route) serve the same Worker but redirect to gratis-ai.com in index.html; worker `gratis-trueperformancenetwork` | `deploy-web.yml` on push to `main` (Workers Static Assets) |
| Web (upstream fork) | https://ai.gratis.sh | same workflow when repo = `actuallymentor/gratis-ai` |
| Desktop | GitHub Releases, taofu-labs/gratis-ai (mac signed+notarized since v0.46; Windows unsigned by decision) | `release-electron.yml` on `package.json` version change |
| Android | Play app `com.trueperformancenetwork.gratis`: production 0.56.0 / 5600 uploaded + sent for review 2026-12-15 (0.55.4 / 5504 live before); internal 0.55.3 | CI `Mobile apps` artifact → `PATH=vendor/android/jdk/bin:$PATH node scripts/play_internal.js app-release.aab --track=production` |
| iOS | ASC app 6827061396 (store name "GRTS AI"); 0.56.0 (5600) WAITING_FOR_REVIEW since 2026-12-15 (0.55.4 rejected 2026-11-23, reason not readable via API); TestFlight group "Gratis internal" | CI artifact → `node scripts/ios_testflight.js App.ipa`, then `node scripts/store_apple.mjs x --no-screenshots --platform=IOS --submit` |
| macOS App Store | same ASC app, MAC_OS platform; 0.55.0 (5502) APPROVED, PENDING_DEVELOPER_RELEASE (never released); 0.56.0 (5600) pkg VALID 2026-12-15 but no version can be created until 0.55.0 is released or developer-rejected | `release-mac-app-store.yml` (dispatch), then `node scripts/store_apple.mjs x --no-screenshots --platform=MAC_OS --submit` |

- Store build number = major·10000 + minor·100 + patch; every upload needs a new version.
- Store releases are MANUAL: press Release in ASC after approval; Play managed publishing off (live on approval).
- Check prod: `curl -sI <url>` → COOP `same-origin` + COEP `require-corp` on every origin; headful load → `crossOriginIsolated`, Memory64 probe, real SmolLM2 download + chat, no console errors.
- Domains managed in Cloudflare dashboard, not `wrangler.toml` (see GOTCHAS).

## RunPod (eval GPUs; shared account)

- REST `https://rest.runpod.io/v1/pods`, Bearer `RUNPOD_API_KEY` (`.env.local`). Proxy `https://<pod>-8080.proxy.runpod.net`.
- Our pods: `gratis-eval-*`; never touch others. Budget cap $100 (2026-10-27; ~$12 used, see TPN_LEDGER.md).
