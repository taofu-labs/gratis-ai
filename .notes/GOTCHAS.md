# Gotchas

Terse footguns. Code comments hold the "how"; this holds the "don't".

## Invariants

- Logging = `mentie` named levels, never raw console. mentie enables `log.info` only on URLs containing `localhost` (or `?loglevel=`) → tests asserting log lines need a `localhost` baseURL (Playwright binds Vite to 127.0.0.1, keeps `baseURL: http://localhost:5173`).
- Storage prefix = `gratis:` (`.env` `VITE_APP_NAME=Gratis`; code default `gratisAI`). Seeding `gratisai:*` silently no-ops. Known offender: `tests/e2e/inference_large.spec.js` seeds `gratisai:settings:*`.
- Cloud providers (RunPod/OpenRouter/Venice) are gone; `llm_store.ensure_provider` clears stale `runpod:`/`openrouter:`/`venice:` ids. Hidden `*-cloud`/`*-venice` catalog rows are dead data.
- Gratis Pro is OFF everywhere since 2026-12-15 (human: no cloud AI in privacy policy or apps; deploy-web sets no client id). Privacy policy now promises no account/no server: turning Pro back on REQUIRES restoring the Pro sections of privacy.md/support.md. Saved `cloud:` ids are cleared (with the session) in `ensure_provider` and `get_access_token` refuses while Pro is off. `load_model` must call `ensure_provider` INSIDE its try, or a provider rejection leaves `is_loading` stuck. Pro is the only cloud path: `cloud:<alias>` ids → `GratisProvider`; switching type unloads the other provider. Local inference must never depend on Pro code paths. Pro hidden unless `VITE_GRATIS_CLIENT_ID` is set AND `!window.electronAPI` (desktop file:// + Capacitor origins fail the `/v1` origin check; iOS IAP rule 3.1.1). New redirect origin ⇒ ask the Gratis admin to register `<origin>/pro/callback`.
- Pro refresh tokens rotate on every use: keep the single-flight `refreshing` promise in `gratis_auth.js`, or two tabs/requests burn each other's token.
- System prompt is layered, never replaced: identity (persona swaps only that line) → date → rules → uncensored line → custom. `prompt.json` = short imperative bullets (360M–1B models need them). New locale ⇒ new `prompt.json`. `english_only` catalog flag forces English (SmolLM2 hallucinates under non-en).
- Retire catalog models with `hidden: true`, never delete: installed users load by id.
- Picker picks pinned by `tests/unit/picker_personas.test.js` (cheap Android / iPhone / 8 GB laptop / 32 GB Mac, unprobed). Moving a pick = update the matrix deliberately. `reasoning_enabled: true` divides reply speed by 3. `runtime_memory()` adds `projector_memory()` (×1.25); drop that if `estimate_model_memory` ever includes the mmproj.
- Locale JSON: edit line-wise; `json.dumps` rewrites drop the blank-line key groups.

## wllama64 (browser runtime)

- V3 API: no `tokenize()`; chat = `createChatCompletion({ messages })`, text in `chunk.choices[0].delta.content`. Let the GGUF's Jinja render; never reintroduce family-based manual templates.
- Never pass catalog `reasoning: true` to the load flag (moves thinking out of `delta.content`; UI expects `<think>` inline). Use `reasoning_enabled` template default. Qwen 3.5 / Gemma 4 / Qwen 3.6 default to non-thinking or a short cap gets eaten by hidden reasoning.
- Compat mode defaults to a jsDelivr CDN → privacy/offline breach. Keep `setCompat()` with local `public/wasm/compat` assets and mode `firefox_safari` (default `safari` disables compat on Firefox). `@wllama/wllama-compat` = wasm only; JS glue from wllama64 (`compatVersion` pins it, 3.8.1 for 1.2.0). PWA precache limit must exceed the ~16 MiB compat wasm.
- Force compat in Chromium for tests: `addInitScript(() => { delete WebAssembly.Suspending })`.
- `n_gpu_layers` omitted ⇒ 99999 (full GPU). Only explicit `0` disables WebGPU. Every `loadModel` caller must pass it.
- `n_gpu_layers: N` offloads the final N blocks; output layer moves only when N > block_count. Budget exact block count, not +1. Hybrid models: `block_count` ≠ KV `layers`.
- WebGPU offload does NOT save RAM: whole GGUF stays in WASM memory. Fit on RAM/WASM estimate; GPU only adds speed. `maxBufferSize` ≠ VRAM. GPU-specific failure ⇒ recreate with `n_gpu_layers: 0`; ordinary errors (KV full) propagate without reload.
- Abort lands only between worker calls (one `n_batch` or one token). Provider races each call against the signal, throws `AbortError`, parks the drain in `_settling`. Never `return` silently on abort (store saves "template incompatible" fallback). Only `name === 'AbortError'` is a stop; Emscripten crashes also say "Aborted()".
- `exit()` doesn't settle queued calls → reset `_settling` on dispose or next load hangs. Worker crash must poison future calls.
- `unload_model()` mid-load: clear `is_loading`/`_load_promise`/ids synchronously first, or the next load dedups onto a zombie promise. Same rule for any Zustand async IIFE: set dedup state in one sync `set()` outside the IIFE.
- 1.0.x OPFS worker ignored partial `write()` counts → `ReliableOPFSBackend` loops + verifies size. Validate OPFS `Model` and call `loadModel(model)`; `loadModelFromUrl(useCache)` silently redownloads on stale metadata.
- HF/Xet may omit `Content-Length` → wllama stores size 0 → `validate()` fails. Catalog size wins over cached metadata; exact-size mismatch ⇒ remove.
- Purge must clear OPFS + IDB + legacy Workbox `hf-model-cache`.
- `loadModel()` has no progress callback: `LOAD_STAGE_PATTERNS` (llm_store) regex-matches provider status strings. Reword status ⇒ stage text silently regresses.
- 16 GiB linear memory ≠ 16 GiB weights: file ceiling 15 GB, 2K baseline ctx, smaller `n_batch` above 8 GB. `navigator.deviceMemory` is rounded/missing; never free-memory proof. Auto cards capped 5.6 GB (×1.2 leniency); bigger = receipt-backed explicit picks.
- `cache_ram_mib` defaults 256 since 1.2.0 (llama.cpp's 8192 could exhaust heap, wllama64#12).
- Firefox: app always passes `n_gpu_layers`, so `webgpu_offload_trusted()` must return false for Firefox itself.
- Vendor Ministral 3 GGUFs: `tokenizer.ggml.scores` type rejected; Unsloth builds work.
- Heretic/abliterated Qwen3.5 GGUFs (TPN converter) declare an MTP layer they lack (`block_count = layers+1`, `nextn_predict_layers = 1`). Native llama.cpp loads; wllama fails ("Model failed to load"; real error only with `BENCH_NATIVE_LOG=1`). Fix: scratchpad `tpn/fix_mtp.py` (gguf `copy_with_new_metadata`; patching block_count alone fails the array-length check). Run on every TPN build before publishing; update catalog `file_size_bytes` (header rewrite shifts bytes). Skeleton GGUFs must zero `nextn_predict_layers` too.
- Worktrees lack `public/wasm/` (gitignored, postinstall). SPA HTML served for `/wasm/wllama.wasm` ⇒ "expected magic word". Copy from main checkout.

## Browser memory / probes
- WebGPU probe: overall time budget ≠ single stalled op. Buffers confirmed before budget exhaustion = valid lower bound; device loss / per-op timeout invalidates the sample.
- Custom/legacy loads (no `n_gpu_layers` derivation) must still await an in-flight probe, else retained UMA buffers overlap the WASM model allocation.
- WASM grant probe (`probe_wasm_memory_grant`) grows untouched pages: catches engine/address-space/commit limits, NOT free physical RAM.
- Network probe: one bounded `Range` request to the exact GGUF origin; HF may redirect/ignore Range → count streamed bytes, abort at byte/time limit.
- `n_threads_batch ≠ n_threads` spawns a second worker pool; compat (3.8.1) ignores batch threads but still spawns it → keep equal on compat + phones.
- `probe_wasm_memory_grant` runs in a throwaway blob Worker (shared memory, 10 s timeout ⇒ null). Main-thread probing was wrong twice (page-load contention; 16 GB reservation lingers until GC). Deadline ⇒ null (unmeasured), NEVER the partial grant (read as "4 GB" on a 16 GiB device). WebKit non-shared `grow` copies the buffer (0.5–1 s/GB).
- Re-measured each ModelSelectPage visit, skipped while a model is loaded (under-reads).
- deviceMemory > 8 on Memory64 browsers is trusted; exactly 8 = maybe clamped.
- Big Blobs (≳500 MB) → `NotReadableError` in headful Chrome (headless hides it). Speed probe stages its skeleton in OPFS (`speed-probe.gguf`).
- Probe changes (model/layers/tokens/options) or table edits ⇒ bump `SPEED_REFERENCE_ID` + rebench all.
- Phone Chrome probe is noisy (ratio 0.40 vs 1.20 same phone, same day) ⇒ phone estimates ~3× off until a real reply recalibrates.
- Mobile WebGPU = garbage: Adreno 830 (`shader-f16` + `subgroups`) produced multilingual soup; same GGUF fine on CPU and Adreno 619. `webgpu_offload_trusted()` keeps mobile vendors/UAs on CPU. Revisit only with device evidence.
- SwiftShader WebGPU gives wllama no GPU device → test WebGPU on RunPod (below).

## Downloads

- Abort must reach the write loop: Xet `XetBlob.stream()` keeps feeding OPFS after fetch abort → wrap in `abortable_stream()`. DownloadPage unmount = cancel. Abort deletes partial; other failures keep it for resume.
- Resume: bytes go to the final key; wllama metadata written last (prefix never validates). Resume record `partial_download:<key>` (etag + size) must match HF's current one, else restart at 0. `sweep_partial_downloads` removes all but the active prefix (two tabs can sweep each other; accepted).
- Browsers drop `Range` across HF resolve→CDN redirect → 200 full body appended after prefix. `ranged_web_body()` retries the final URL, restarts on non-206.
- Xet: ramps ~0.2 MB/s for ~10 s then 3–10 MB/s (ETA logic anchors at first byte; trace in `tests/fixtures/xet_download_trace.json`). Crashes WebKit tabs and needs byte streams (absent iOS <16.4) → `can_use_xet()` false for all WebKit.
- WebKit `File.stream()` can throw on big files (bug 272600) → hash via `slice().arrayBuffer()`.
- Voice (parakeet.js): unset `ort.env.wasm.wasmPaths` ⇒ jsDelivr; any `webgpu` backend ⇒ 2.4 GB fp32 encoder ORT can't fetch. Keep `wasm` + same-origin `?url` wasm. ORT wasm (~25 MB) is precache-excluded, runtime CacheFirst (`ort-wasm` cache) instead.
- Storage choice is quota-driven (`should_use_external_model_file`); save dialog only when OPFS quota short.
- HF 404s (no CORS) any `*.workers.dev` Referer → `index.html` keeps `<meta name="referrer" content="no-referrer">` (unit-tested). Chrome HSTS-forces `.dev`; verify on real deployment.

## Checksums

- HF etag (`fileDownloadInfo().etag` / `x-linked-etag`) = SHA-256 for LFS/Xet; `xetHash` is a merkle hash; small git files = SHA-1 (skip).
- Browser hashes what OPFS stored (catches write/resume bugs); Electron hashes the stream.
- Old wllama metadata etags may be CDN etags: legacy verify asks HF; offline ⇒ skip, retry later (`sha256_verified`). `lookup_sha256` returns null when HF size ≠ stored size (re-uploaded TPN builds); 15 s timeout.
- `verifying` progress = hashing; keep out of speed/ETA.

## Vision + attachments

- mmproj = another Blob in `loadModel([...model, ...projector])`; always in OPFS. Install counts only once IDB metadata exists (after both validate). Adding a projector to a loaded model needs unload+load.
- `image_max_tokens` ≤ n_batch AND n_ubatch. Clip warmup encodes 864×864 dummy → vision loads slower.
- Never await `blob.arrayBuffer()` inside an open IDB transaction (auto-commits). Images stored as ArrayBuffer + mime (old Safari rejects Blobs in IDB).
- Docs inlined as `<document name>` blocks; token estimate ASCII/4 + 1/non-ASCII. `limit_images()` is the single image cap for both runtimes; text-only models get an "[N earlier images omitted]" note.
- HomePage `/chat?q=` can't carry images.

## Chat lifecycle / warm-ups

- Store clears `is_generating` before the final IDB save: history rewrites await `replies_settled_ref`; async flows capture `epoch_ref` and bail if bumped.
- New conversation: route briefly still `/chat`; reset effect skips the pending id (else first message erased).
- `use_settings` in modal + page: same-document localStorage writes don't fire `storage` → `EVENTS.settings_changed`.
- Warm-up and request must both use `build_turns` + `build_system_prompt` (any drift = cache miss; date line misses once after midnight, harmless).
- Prefill settle = `Promise.all([previous, run])`, else a reply overtakes a running warm.
- No warm after Stop/error, on image drafts, or on mere chat open. `n_cache_reuse` off on purpose. `max_tokens: 0` still samples ≥1 → use 1. Hybrid Qwen 3.5 warms end ~4 new tokens (checkpoint rollback), expected.
- Code fences without language wrap (small models fence prose).

## UI
- `#root` needs `height: 100dvh`, not `min-height`: indefinite height lets flex children grow and the message list never scrolls (`body` is `overflow: hidden`).

- Every modal = `use_dialog` (role/aria-modal/name, trap, Escape via `close_modal` event, restore) + `createPortal( …, document.body )`; unportaled = inerts itself. Modals portal to `document.body`; `#root` + closed sidebar are `inert`. Dialog content outside the portal is unclickable; tests must open the sidebar first.
- Only TopBar renders `model-selector-dropdown`; select models via `model-option-{id}` (expand alternatives first). Never match page text (hidden cards).
- Catalog-mode e2e must not mock a fitting TPN winner. Seed IDB `models` store for "On this device" tests. Wizard: `skip_model_wizard()` or seed `model_wizard_answers`.
- Accent `#FF8A57` + white fails contrast: fills use `accent_ink`, orange text `accent_text`. CTAs via `atoms/Button`; its 44px hit area is `::before` (no `overflow: hidden`). StrictMode double-mounts → toasts need `id`.
- Frequently changing widths (progress) via `.attrs()` inline style; dynamic styled rules leak classes.
- Sprites imported (not `/absolute` public paths) for Electron `file://` + precache. Wordmark = potrace (`brand_paths.js`), retrace with `potrace -a 0 --flat` on 4×-downsampled masks; mid-grey snaps by luminance.
- Theme follows `prefers-color-scheme` live; e2e must `emulateMedia`.
- Composer: popovers anchor to InputPill (`position: relative`), not the button. ≤30rem the InputRow wraps. Check composer changes at 375 px + real iPhone.
- Touch keyboard: Chrome Android needs `interactive-widget=resizes-content`; iOS Safari ignores it → `use_viewport_height` (`--app-height`). Centered columns use `scroll_center` (flex spacers; iOS <17.6 lacks `safe center`). Simulate iOS on Android Chrome by dropping the meta.
- Route preloading: `requestIdleCallback` must be bound to `globalThis` (Illegal invocation). `less-lazy` is gone (broke Electron + Vite 8).
- Chat page needs a loaded model to show messages; dev seeding: IDB + `setState` on llm_store at its exact `?t=` module URL.

## PWA / deploy

- SW stays `autoUpdate` (skipWaiting + clientsClaim); `prompt` would strand old pages. Reload gated by `has_active_browser_work`; first `controllerchange` (own clientsClaim) skipped. No floating update badge (human). Drafts stashed on `before_update_reload`.
- Workbox caches whole navigation Responses incl. headers: header changes need a versioned `index.html` precache revision.
- Don't force-reload on `vite:preloadError` (bypasses busy guard).
- Verify updates with two real builds: tiny static server switching dist_a → dist_b (COOP/COEP), bumped version, `registration.update()`. `vite preview` can't swap builds.
- Phone Chrome may hold stale SWs from old dev sessions: unregister via CDP.
- Wrangler must be pinned (package.json + `deploy-web.yml`, unit-tested match): `wrangler-action` default 3.90 skipped `_headers` → no COOP/COEP, Memory64 silently off. Verify headers on every origin after deploy.
- Domains live in Cloudflare, not `wrangler.toml`: any `routes` key makes wrangler rewrite all (CI token can't touch trueperformancenetwork.com routes).

## Electron / desktop
- `LlamaChatSession.prompt()` gets only the last user message → system prompt lives in the session; `_ensure_system_prompt()` recreates it on change. Don't bypass.

- electron-updater v6: never `setFeedURL()`; coordinates come from `electron-builder.yml` `publish`.
- `ipcMain.handle` rejections serialize Errors as `{}` → return `{ status, message }`.
- Releases stay draft until every matrix job finishes; every `action-gh-release` upload passes `draft: true`; queue, don't cancel, release concurrency. Failed draft → fix, push, `gh workflow run release-electron.yml`.
- Windows CI `tar` = Git's GNU tar (no zip, `D:` = host) → `%SystemRoot%\System32\tar.exe`.
- `vendor/llama-server/` gitignored; `npm run fetch:llama-server` (predev/prebuild). Missing ⇒ vision silently text-only. Projectors stored as `<model stem>.<mmproj name>` (all repos name theirs `mmproj-F16.gguf`).
- node-llama-cpp stream hides thinking; llama-server streams `<think>` (`--reasoning-format none`). Tiny Qwen3 tests on node-llama-cpp need `/no_think` or big `max_tokens`.
- Sidecar orphaned on SIGKILL of the app (no parent-death signal).
- `npm install <pkg>` skips root postinstall → run `npm run postinstall` (Electron binary, wasm assets).

## Mac App Store

- `mas:` deep-merges `mac:` → override `hardenedRuntime: false`. Info.plist from `mac.extendInfo` (`mas.extendInfo` ignored).
- Inherit plist exactly `app-sandbox` + `inherit`; rights go in parent. `network.server` required for llama-server loopback (else "no vision", text still works). Apple flags it; justification in `store/apple.json` MAC_OS `review_notes`. Fallback: unix socket (`--host x.sock`), drop entitlement.
- Never pass both CSC_LINK and CSC_INSTALLER_LINK (double keychain unlock fails); workflow imports both into CSC_KEYCHAIN. `.pkg` lands in `release/mas-arm64/`.
- Cert CNs: "3rd Party Mac Developer Application/Installer: Taofu B.V. (2GQT3SY42B)". macOS `security import` needs PBE-SHA1-3DES .p12 (`scripts/ios_signing.js` does it).
- Store builds need MAC_OS build attached: `node scripts/store_apple.mjs <shots> --platform=MAC_OS`.
- Guideline 4: mac main window must be reopenable after close. `close` hides on darwin (`_allow_window_close` set by before-quit / quitAndInstall); Window → Show Gratis AI + Dock `activate` call `show_main_window`. Don't revert to destroy-on-close.
- MAS build 0.55.0 (5502; 5501 superseded, menu said "Quit gratisai") was built on ArjunMacbook (`~/gratis-mas`), not CI: workflow derives version from package.json (0.55.1 ⇒ 5501). Next MAS upload must use build > 5502 (0.55.1/0.55.2 collide).
- Local MAS packaging: Mac lacks WWDR G3 intermediate (identities CSSMERR_TP_NOT_TRUSTED) → import AppleWWDRCAG3.cer into the temp keychain. Provisioning profile must be 0644 (0600 copied from `.secrets/` ⇒ altool 409 "files only readable by root").
- Distribution-signed MAS apps don't launch locally: test with `--mac mas-dev` + Apple Development cert + MAC_APP_DEVELOPMENT profile (ArjunMacbook UDID registered 2026-11-11, `.secrets/apple/Gratis_Mac_Development.provisionprofile`). Electron MAS dSYMs: `electron-vX-mas-arm64-dsym.tar.xz` from electron releases.
- ArjunMacbook lock screen (Dutch layout) rejected `babysit mac unlock` 2026-11-11; stop after 3 tries.

## Stores (API)

- Play draft app: listing commits 403 despite permissions (13 h retries); entered by hand from `/review/play-*`. Tracks commits OK but only `status: draft` releases. Retry `scripts/store_play.mjs` after first production publish.
- `store_apple.mjs` exits 0 when the target version is already in review, refuses when another version blocks, and refuses submissions holding other items. `play_internal.js` rejects unknown flags/tracks.
- ASC has ONE appInfo; it locks (state PENDING_RELEASE) while any version awaits developer release ⇒ categories/name/privacy URL/age rating can't change; `store_apple.mjs` skips them then. `--submit` resolves rejected items and reuses the UNRESOLVED_ISSUES submission.
- ASC submit: POST `/reviewSubmissions` → `/reviewSubmissionItems` → PATCH `submitted: true`. Resubmit after rejection: PATCH each REJECTED item `resolved: true` first (else 409). Review notes editable while WAITING_FOR_REVIEW.
- App Review media on GitHub pre-release `app-review-media` (not latest → updater ignores); link in `store/apple.json` `review_video`.
- `scripts/play_internal.js` needs `jarsigner`: `PATH=$PWD/vendor/android/jdk/bin:$PATH`. Commit 400 "Changes cannot be sent for review automatically" ⇒ `--no-review` (then Send for review in Play Console).
- CI iOS artifact is dev-signed `App.ipa`; `ios_testflight.js` re-signs it fine.

## Mobile

- Container resets wipe `~`: Android toolchain/Gradle/debug key live in `vendor/android/` (`scripts/android_toolchain.sh`). New debug key ⇒ `adb uninstall`. Release over debug ⇒ uninstall (wipes models); release over release `adb install -r` keeps them.
- llama.cpp `--cpu-strict 1` with threads > mask cores → ~0.1 tok/s; `tuning_args` keeps threads ≤ big cores. Q5_0/IQ* lack ARM repack (3× slower prefill) → K-quants on phones.
- Mobile bridge start/stop only inside `serialized()`.
- iOS Swift never built on a Mac: run `scripts/swift_typecheck.sh` (Swift 6.2 in vendor/swift; Debian 13 needs libncurses.so.6 symlink in vendor/swift/compat). iOS CMake needs `CMAKE_MACOSX_BUNDLE=OFF`.
- iOS WebView: `contentInset: always` + `ThemedBridgeViewController` paints the status strip (config `backgroundColor` is static). Keyboard plugin `resize: native`. Android 12+ splash = `windowSplashScreenBackground`. Capacitor `SystemBars` DEFAULT resolved once → `use_theme` re-applies.
- `increased-memory-limit` entitlement needs a paid team; without it iOS caps the app ~½ RAM.
- In-process llama-server: a projector weights alloc that fails hits `GGML_ASSERT(buffer)` → abort() kills the app (patched in `build_ios_llama_server.sh`, marker `gratis-clip-v1`). Its log lines go to os_log (subsystem com.trueperformancenetwork.gratis, category llama-server): read them with the syslog tool, process image `App`.
- First llama-server start after an install sits ~28 s in `initializing ...` on A11 (embedded Metal library compiled at device init, even with `--device none`); later starts take seconds. Stop during load waits for the load to finish (terminate hook installs only after load).
- iPhone X perf (0.55.4, Qwen 3.5 0.8B Q5_K_M + projector, CPU): download 798 MB ~150 s, load ~4 s warm, text ~13 tok/s, TTFT ~5 s; photo question ~1000 prompt tokens, ~65 s TTFT.
- iOS signed builds without CI: ArjunMacbook `~/gratis-ios` mirrors `mobile/` + `node_modules/@capacitor/keyboard` (+ prebuilt `LlamaServer.xcframework`, not in git). Build the web bundle in a container worktree, but a symlinked node_modules makes `cap sync` write absolute paths into Package.swift/capacitor.settings.gradle: `git checkout` them before shipping. Export plists `build/store.plist` (app-store-connect) and `build/dev.plist` (debugging, lab phone) live there; `asc.env` + `altool --validate-app/--upload-app`.
- Lab phone: pcapd is not offered over Wi-Fi (use App Privacy Report or code audit). WDA MJPEG stalls while the app generates → screen recordings freeze; ffmpeg on a stalled MJPEG ignores SIGINT (use `-t` + mkv). WDA died after an on-device image prompt on the 3 GB iPhone X and would not relaunch remotely.
- iOS home-screen icon may stay cached after a Wi-Fi install.

## Device lab

- Android: CDP via `adb forward tcp:9222 localabstract:chrome_devtools_remote`; WebView via `webview_devtools_remote_<pid>`; unpushed builds via `adb reverse tcp:5180 tcp:5180`. Wireless adb port changes on re-enable: TCP-scan 30000–50000 on 192.168.2.114 (mDNS dead). Seed models as `<file>.part` via `run-as` (debug only). Release WebView not debuggable → screencap + `input tap` (px × 1.2). OnePlus blocks `screenrecord`.
- iPhone X (iOS 16, wasm32, no WebGPU, shared with other sessions — check screen before tapping). pymobiledevice3 over Wi-Fi: services drop unless the same client runs `HeartbeatService`. One heartbeat client per phone (`pgrep -f "python3 syslog"` first). `install_from_local` hangs when the app is foreground under WDA (termination resistance): WDA `app_terminate` first. Wedged phone (all services drop <4 s) = human reboot. After reboot remount DDI (`mobile_image_mounter.auto_mount`) with heartbeat.
- WDA: `c.session(bundle)` relaunches app (kills downloads); one session per flow; tap without session via `POST /session/<id>/wda/tap/0` (pt = px/3). Recording: MJPEG on :9100 → `ffmpeg -f mjpeg -use_wallclock_as_timestamps 1 -i http://HOST:9100 -vf fps=30 -c:v libx264 -pix_fmt yuv420p out.mp4`.
- OliviaMacbook (Intel 2016, macOS 12.7.6, Safari 17.6): `/usr/bin/python3`, `xcrun`, `lipo`, `git`, `xcodebuild` are CLT shims that pop an install dialog (use ruby/perl/curl/PlistBuddy). Unlock: see the lock-screen line below. Chrome 150 = last Chrome for macOS 12 (`~/Applications`, Chrome for Testing + Firefox installed).
- Mac tunnels: `babysit mac ssh NAME -N -R p:127.0.0.1:p -L ...` (same for `babysit windows ssh`). geckodriver checks Host incl. port → same port both ends; `-headless` while locked.
- WebDriver Safari is always ephemeral: no OPFS, no real model download → real Safari needs an unlocked GUI.
- SW answers any navigation with `index.html`: inject extra test pages, don't navigate to them.
- Android offline tests: `set-package-networking-enabled false` and CDP offline both block loopback → native app looks broken. Abort non-loopback requests (`page.route`) or drop `adb reverse` (true offline for a localhost origin, any browser).
- Android side-by-side debug build without repo changes: Gradle init script (`-I`) setting `applicationIdSuffix '.debug'`; launch `com.trueperformancenetwork.gratis.debug/com.trueperformancenetwork.gratis.MainActivity`. `pm clear` blocked on the OnePlus (uninstall/reinstall). `uiautomator dump` sees web text in Firefox, not DDG.
- `npm run build:native` writes `dist/`: build in a worktree outside `/workspace` (one under `test-results/` gets swept into vitest discovery via the `vendor` symlink).
- Brave reports `deviceMemory` 4 + 2 GB quota, DDG WebView 4 GB (no COI → compat): picker goes smaller there than in Chrome.
- Parallel agents in one worktree: commit with `git commit <paths>` or a private `GIT_INDEX_FILE`; a shared index sweeps other agents' staged files into your commit.
- `/tmp` scratch is wiped on container restart. NEVER keep evidence in `test-results/`: any Playwright run with the default output dir wipes the whole folder (lost most 2026-11-14 lab evidence). Keep it in `.lab-evidence/<date>/` (local git exclude) and pass `--output` to Playwright.
- iPhone: CI `Mobile apps` artifact `App.ipa` is dev-signed for the lab phone (in-place install ~10 s, keeps data). JS-only native fix without a Mac: `vite build --mode native --outDir X` in a worktree → swap `Payload/App.app/public` (keep `cordova*.js`) → `zsign -f` (without `-f` on a signed folder: install `0xe8008001`).
- iPhone Safari tabs inspectable via pymobiledevice3 `WebinspectorService` + heartbeat; evals >~600 chars time out (chunk); worker console needs a BroadcastChannel relay. `timeout -k 3` (plain `timeout` doesn't kill hung clients). WDA `source()`/screenshot can hang >60 s during background generation; no `/wda/device/appearance` (toggle dark via Settings).
- Pre-commit hook runs `eslint --fix src` over the whole tree, incl. other agents' uncommitted files; slow under load (>2 min).
- Mac lock screens drop keystrokes at the default typing speed (`babysit mac unlock` fails). Works: `BABYSIT_MAC_WARMUP=6..8 BABYSIT_MAC_KEY_DELAY=0.2..0.35 babysit mac run NAME "click <field>; password; key Return"` (Arjun field ≈ 783,801; Olivia ≈ 783,596 in shot px), then `caffeinate -d -u -t 14400 &` over SSH so it stays unlocked. Locked ⇒ Safari pages `hidden` (rAF/CSS animations frozen, CPU throttled, native safaridriver clicks no-op → DOM clicks); Chrome/Firefox/Electron stay `visible`. safaridriver windows are ephemeral but OPFS works on Safari 26 (not on 17.6). Lab harness kept in `~/lab-mac/` on the Mac; node at `~/gratis-mas/node-v24.22.2-darwin-arm64`.
- Real Safari 26.1 has neither JSPI nor Memory64 (wasm32 compat + WebGPU); only Playwright WebKit claims them.
- Speed probe is skipped under `navigator.webdriver` → `gratis:settings:force_speed_probe=1` to see a real visitor's pick. geckodriver `refresh` bypasses the SW (use `location.reload()`).
- Never write logs into the project dir during `electron-builder` (file growing mid-pack corrupts the asar). `files: [out/**, package.json]` allowlist keeps src/.notes/.secrets out of `app.asar`.
- Node inspector `Runtime.evaluate` in Electron main: `require` exists only during the evaluation (later timer callbacks throw → modal blocks quit).
- OliviaLenovo (Win 11, Ryzen 5 5625U, Radeon iGPU, 16 GB): clean Windows has NO MSVC runtime (CI runners do) → node-llama-cpp addon + `llama-server.exe` die (`ERR_DLOPEN_FAILED`, `C0000135`); DLLs are vendored next to llama-server by `fetch_llama_server.js` (`VC_RUNTIME_DIR`, else System32). `npm ci` there without git needs `NODE_LLAMA_CPP_SKIP_DOWNLOAD=true`.
- Windows GUI apps: scheduled task `/it /rl LIMITED` running a rewritable `run.cmd` (SSH-started apps are invisible; `babysit windows type` drops backslashes). Extra CDP ports: `ssh -L 127.0.0.N:5194:127.0.0.1:<port>`. Firefox = WebDriver BiDi only, `Host: 127.0.0.1:<own port>`, one session (`session.end`).
- Lab Edge profiles MUST launch with `--disable-sync --disable-features=msImplicitSignin`: a bare `--no-first-run` profile signed into the owner's Microsoft account and enabled sync.
- Integrated GPUs (non-mac, `unifiedSize >= total`) run CPU-only on desktop: Radeon Vulkan was slower than CPU, 2× memory, `ErrorOutOfDeviceMemory` (not a crash → no CPU retry). Browser WebGPU on the same iGPU is correct and faster than WASM CPU: keep.
- Catalog sizes are exact-match: an upstream re-upload (ggml-org projectors +32 bytes) breaks downloads at 99% forever. Audit: `node scripts/check_catalog_sizes.mjs` (HEAD per file, exit 1 on mismatch).
- Chromium `storage.estimate()` reports a fake 10 GB quota.
- Prod journey: temp config (baseURL prod, no webServer) + copy of `cross_browser.spec.js` without the `[wllama] Loaded` log assert (mentie logs only on localhost). Container Firefox failed to spawn child processes on 2026-11-15 (`Failed to launch tab subprocess`, cause unknown) → use a device.
- iOS 16 Safari (JSC) hangs compiling large SIMD functions in the compat wasm; needs threads, bulk memory, SIMD, sign-ext, nontrapping-fptoint only. Scalarising v128 moves boots the runtime but real SIMD functions still hang → needs a no-SIMD build. The speed probe doubles as the runtime boot check (runtime files fetched first, 30 s watchdog, visible tab only, session flag): keep downloads out of the timed window or slow connections get gated.
- Desktop load paths: `llm:load` carries a `load_generation`; sidecar launches tag `cancelled` (incl. CPU retry). Never fall back to text-only on a cancelled load.
- Macs re-lock the moment a Screen Sharing connection closes: one-shot `babysit mac shot|click` lands on the lock screen. Hold one VNC connection open for the whole run (`.lab-evidence/2026-11-14/mac-arm-unlocked/scripts/vnc_hold.py`, statement queue); extra short connections are fine while it is up. `screencapture` over SSH fails.
- WebKit OPFS `createWritable().write( view )` writes the view's WHOLE underlying buffer (copy views first). Safari drops `Range` across the Hugging Face → CDN redirect (200, not 206): retry on the final URL.
- Safari wasm32 runtime: WebGPU text decode is ~half the CPU speed (M1: 10.5 vs 21 tok/s) but images never finish on CPU → `webgpu_offload_worthwhile( { vision } )`.
- Several loaded-model tabs + a 640 MB voice download took the 8 GB M1 off the network: one heavy Safari flow at a time there.
- Safari 17.x (JSC) keeps optimising the runtime's biggest function for minutes after a runtime first works; a second runtime started meanwhile (reload, load after the probe) crawls (505 s vs 50 s on a 2016 dual-core). Hence the 15 min CPU load timeout; the short boot watchdog applies only where `runtime_may_hang()` (WebKit without `URL.canParse`).
- Real Safari can be scripted with `osascript … do JavaScript` after `defaults write` (Develop menu + Allow JavaScript from Apple Events) and one Automation click; `ioreg` `CGSSessionScreenIsLocked` lies (trust a screenshot); VNC `IncompleteReadError` is transient (retry).
- ArjunMacbook iOS signing over SSH: keychain needs WWDR G3 **and** Apple Inc. Root (`AppleIncRootCertificate.cer`), else codesign `unable to build chain` + `errSecInternalComponent` (verify-cert/cms still pass). Re-`unlock-keychain` in every SSH session. Disk: our home holds only ~6 GB of the 228 GB; ~4 GB free is the ceiling without touching others' data (Droog sim 2.9 GB isn't ours). No brew: cmake/ninja in `~/bin` (not on PATH).

## Testing / tooling
- Seed/read settings in tests via `tests/helpers/settings.js` (prefix derived from `VITE_APP_NAME`); hardcoded `gratisai:` keys silently no-op. PWA install-pill test flakes when run alongside a real-inference spec (host load).
- mentie enables `log.info` only when the URL contains `localhost`: Vite binds 127.0.0.1 but `baseURL` stays `http://localhost:5173` (log-asserting tests break on the IP).

- Never `pkill -f`/`pgrep -f` with patterns matching your own shell (kills the Bash tool, exit 144). Use `ps -eo pid,args | grep "[v]ite"` or bracket regex.
- `tests/playwright.config.js` reuses any :5173 server; shared machines → private port. `chromiumSandbox: !process.env.CI`.
- Playwright `newPage()` = incognito: tiny OPFS quota; WebKit ephemeral has no OPFS → `launchPersistentContext`.
- Playwright WebKit claims Memory64 + JSPI. Install: `npx playwright install webkit && sudo npx playwright install-deps webkit`.
- Flaky, not regressions: `error_handling` "invalid model param shows toast" (~1/3 cold), `inference.spec` SmolLM2 2+2 at temp 0.7.
- Container CPU is noisy (load 5–67): never trust absolute tok/s; pair runs or use CI/RunPod.
- `codex exec` from a foreground shell waits on stdin forever ("Reading additional input from stdin..."): redirect `< /dev/null`.
- Codex CLI: bubblewrap fails here → `--dangerously-bypass-approvals-and-sandbox` + "do not change files".
- Model eval: undici 300 s headers timeout → eval.mjs uses a no-timeout Agent.
- RunPod: `llama.cpp:server-cuda --model-url` starts router mode with no model while /health = ok → curl GGUF then `-m`. `llama.cpp:full` tools need `LD_LIBRARY_PATH=/app`. Delete only pod ids we logged.
- WebGPU on RunPod NVIDIA: `nvidia/cuda:*-base`, `NVIDIA_DRIVER_CAPABILITIES=all`, apt `libegl1 libgl1 libglvnd0 libvulkan1 xvfb`, headful Chromium under xvfb, `XDG_RUNTIME_DIR=/tmp`. Flags `--enable-unsafe-webgpu --enable-features=Vulkan --use-angle=vulkan --ignore-gpu-blocklist --enable-dawn-features=vulkan_enable_f16_on_nvidia` (no shader-f16 ⇒ llama.cpp registers 0 WebGPU devices ⇒ silent CPU). Test on localhost (about:blank has no `navigator.gpu`).
- e2e while others edit `src/`: Vite HMR reloads mid-test → serve a build snapshot (`vite preview --outDir <private> --port N`, `E2E_PORT=N`; also `PWA_PORT`, `PWA_OUT_DIR`). Cross-browser journey: `--project=smoke-chromium|firefox|webkit` (`tests/e2e/cross_browser.spec.js`, own runtime + forced compat).
- Playwright Firefox here needs `MOZ_ASSUME_USER_NS=0` (else content processes segfault, launch times out). Config `use.launchOptions` leak into `launchPersistentContext` (Chromium switches reached Firefox).
- Benign console noise (allowlisted in the journey spec): Firefox "uncaught exception: undefined" from blob workers on reload + React dev `timeStamp` events; WebKit `interactive-widget` viewport key.
- Electron specs: per-launch `--user-data-dir`; `multi_architecture` 120 s limits flake under load (different model each run). `/tmp/gratisai-test-models` wiped on restart → `scripts/download_test_models.sh --medium`.
- Filtering `git commit` output for "error" matches the lint summary's "0 errors".
- Playwright Chromium adds `--no-sandbox` by default (container rule: never). Put `chromiumSandbox: true` inside `use.launchOptions`; top-level `use.chromiumSandbox` gets overridden when `launchOptions` is set. Verify via `ps`.
- Playwright Firefox crashes on `newPage` ("Target crashed") and WebKit lacks gstreamer libs in the Babysit container → probe via `sudo docker` + `mcr.microsoft.com/playwright:v1.64.1-noble`. Daemon is host-side: bind mounts are empty, use `docker create` + `docker cp` + `start -a`.

## Git / secrets

- Never commit `.secrets/` (keys, p12, jks, profiles). Stage with `git add -A -- . ':!.env'`, grep cached diff for key material.
- Play vitals/reviews: `playdeveloperreporting` scope works with the Play service account (`errorIssues:search`, `errorReports:search`); reviews via androidpublisher `/reviews`.
- Push: env `GH_TOKEN` is a classic PAT the org blocks; use fine-grained `GH_TOKEN` from `.env.local` over HTTPS (extraheader). SSH host key untrusted. That token can't write Actions secrets. `gh` reads too: prefix `GH_TOKEN=$(grep ^GH_TOKEN= .env.local | cut -d= -f2-)`. Guard blocks token-in-URL/git-config: push via `GIT_ASKPASS` script that cats the token.
- `pkill -f <pattern>` in a Bash call matches that call's own shell command line ⇒ exit 144, kills itself. Kill by PID.
- Orphan `vite preview` on 127.0.0.1:4173 can outlive sessions and shadow a new `[::1]:4173` one; check `ss -ltnp` first.

- Xcode 27 (Sept 2026): Apple silicon + macOS ≥ 26.6 only; GitHub label `xcode-27` (macos-latest = Xcode 26.6 / SDK 26.5 as of 2026-11). Can only debug devices on iOS ≥ 17 (lab iPhone X is 16: install via pymobiledevice3 still fine).
- Picker: `select_for_preferences` priority `faster` falls back to the best model ≤ `SMALL_MODEL_BYTES` (2 GB runtime) when it would equal the `better` pick, whenever Faster would exceed 2 GB and the small one is no slower (hard budget tried too), so every device keeps a ~1B option (human 2026-12-15: small models like Qwen 3.5 0.8B must stay offered).
- Gratis Pro client ids: dev in `.env.development` (vite dev only), prod in `deploy-web.yml` env. `.env` must NOT carry one: the fork deploy (ai.gratis.sh) reads `.env` too and the prod client only accepts gratis-ai.com. `/authorize` validates client + redirect only after login.
- `pkill -f`/`pgrep -f` with a pattern that appears in the same Bash command kills that shell (exit 144): stop servers by port (`fuser -k PORT/tcp`).
