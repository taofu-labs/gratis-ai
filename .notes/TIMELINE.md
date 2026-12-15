# Timeline

Ascending. One line per decision; rationale after `—`.

## 2026-02 — Foundations

- 02-21 Custom HF model loading (`hf.co/org/repo:QUANT`).
- 02-23 `model_catalog.js` replaces tier registry — memory = file + KV + overhead, not file × 1.2. Two-card picker (smarter/faster). Collapsible `<think>` block. Download-speed estimate hook.
- 02-25 Pill composer shared by Home + Chat; store dedup race fixed (sync `set()`).
- 02-26 Electron inference moved to `utilityProcess` — main-process loads froze UI. Versionless release assets (stable `/latest/download/` URLs). Self-hosted fonts — COEP blocks Google Fonts.
- 02-27 i18n (react-i18next, 11 locales). Graceful Electron shutdown. Node console → DevTools forwarding. Conservative budgets (Apple 65%, CPU 60%, 500 MB overhead) — 8 GB Macs failed Qwen3 8B. VRAM retry: halve ctx, then full reload at 512 — failed contexts fragment VRAM.
- 02-28 Benchmark composite scores; `#root` height fix for chat scrolling.

## 2026-03 — Cloud era (since removed)

- 03-01 Vision catalog entries + attachments (images "coming soon"). CI compares version to latest release tag, not HEAD~1. TTFT-excluded tok/s + "Waking up" indicator.
- 03-03 electron-updater: dropped `setFeedURL()`.
- 03-09 Draft-until-all-builds release pipeline — `latest-mac.yml` 404'd during notarization. Electron system prompt fix. ctx estimate from arch + `os.totalmem()` replaced 2048 hard cap.
- 03-12/13 RunPod "Nerd Mode", OpenRouter/Venice cloud models, multi-GPU pools. Dolphin-only uncensored policy (abliteration rejected as fragile). All cloud code later removed; stale ids cleared at load.

## 2026-08 — Memory64

- 08-21 Browser runtime → `wllama64` 1.0 (Wllama V3, Memory64, 16 GiB ceiling): embedded Jinja replaces manual templates; OPFS streaming downloads; local compat assets (no CDN). Qwen 3.5 2B added after real UI inference.
- 08-22 Memory64 ladder verified (Qwen 3.5 4B/9B, Ministral 3 3B/14B Unsloth, GPT-OSS 20B) incl. cache-only reload. Reliable OPFS backend. Wrangler pinned — action's 3.90 dropped `_headers` (no COOP/COEP). Versioned navigation precache. WebGPU retained-buffer probe + measured `n_gpu_layers` offload with CPU fallback. Range-request speed sampling. `MIGRATE_WLLAMA64.md` runbook.

## 2026-10 — Overhaul, TPN catalog, mobile, stores

- 10-20 wllama64 1.1.0 (upstream 3.8.1). FA + q8_0 KV on CPU (+22–66% decode, measured in CI). Instant Stop, prompt progress, partial-reply persistence, real cancel/resume downloads, honest ETA. Picker never dead-ends (TPN winners else catalog). Granite 4.0 H / Gemma 4 26B / Qwen 3.6 35B added — MoE/hybrid decode speed. Toolchain majors (Vite 8, Electron 44). TPN design pass.
- 10-21 v0.45–0.47; mac signing secrets set (signed from v0.46), Electron 45. Model landscape research — IQ/MXFP4 scalar in WASM.
- 10-22 Electron vision via bundled llama-server b11818 — node-llama-cpp has no multimodal. Picker v2 (hero + Browse all). Human: catalog = TPN builds only; uncensored = any method gated by UGI; licences flagged not banned.
- 10-23 TPN rows landed (2B/4B/9B/heretic/0.8B/MiniCPM/Gemma 26B/decensored 1.7B). OPFS unless quota short (2 GB save-dialog cutoff dropped). Trusted RAM >8 GB + WASM grant probe. tok/s estimator: CI table × skeleton probe ratio. SHA-256 verification of downloads. Mobile WebGPU → CPU — Adreno 830 garbage output.
- 10-24 PWA install pill, Settings-only update (human: no badge), draft-preserving auto-update. Android app (Capacitor + llama-server child process).
- 10-26 Mobile signing; first iOS build (zsign on Linux). System prompt env → code, layered, localized. Speed gauge replaces Adjust panel; per-priority speed floors. Prompt warm-ups (TTFT 4–9 s → ~1–2 s). Play internal + TestFlight live (0.48.0).
- 10-27 Gratis chat eval + RunPod CPU bench — K-quants beat IQ on CPU; LFM2.5 1.2B wins ~1 GB tier.
- 10-28 LFM2.5 + Gemma 4 E2B/E4B TPN rows, MiniCPM hidden; `KLD_QUALITY_WEIGHT` 0.5. Human accepted LFM licence. v0.51 model wizard; `MEMORY_LENIENCY` 1.2 (human: better models over headroom). v0.52 grant probe in Worker, re-measured per visit. v0.53 wllama64 1.2.0, desktop `n_threads_batch` 2×, Firefox CPU-only.
- 10-29 v0.54 bunny redesign (paper/ink/orange + Solarized dark, pixel wordmark). v0.54.1 iOS dark inset/splash. Mac App Store target. v0.55.0 store prep; all CI signing secrets set.
- 10-30 Play listing (11 locales, by hand — API 403). gratis-ai.com custom domains. Touch-keyboard fixes. Play production + iOS/macOS 0.55.0 submitted.
- 10-31 macOS flagged `network.server` — justified, kept. iOS review asked for recording + answers.
- 11-01 iPhone X review recording (WDA MJPEG) on release `app-review-media`; resubmitted.
- 11-03 iOS 26 review recording added; notes patched while WAITING_FOR_REVIEW.
- 11-05 README: gratis-ai.com primary, pixel wordmark header. Housekeeping: notes condensed, docs rewritten to match code, stack freshness check (RESEARCH.md). Deps: Capacitor 8.6, unpdf 2, undici 8, Wrangler 4.158 + in-range; ESLint 10 still blocked. No version bump (would trigger store releases).
- 11-05 Bughunt: voice fixed (int8 WASM model, same-origin ORT + runtime cache) → PR `fix/voice-offline-ort`; modal a11y → PR `fix/a11y-dialogs`. Play/ASC vitals unreachable here (no `.secrets/google`, `signing.env`).
- 11-06 Bughunt #2: nothing new. Prod smoke (SmolLM2 download + chat) green; Electron `file://` ORT import verified in real Electron → #22 reviewer claim false positive. Host load still ~35/4 cores: no perf conclusions.
- 11-05 Modals unified on `use_dialog` hook (a11y: role=dialog, focus trap, Escape, restore); all portaled. Sidebar drawer left as-is (nav drawer, already inert-managed).
- 11-07 Bughunt #3: nothing actionable. CI green, no open PRs, issues disabled. Play 0.55.0 live, 0 vitals errors/reviews; ASC iOS+mac still waiting, 0 reviews/TestFlight crashes. Prod clean on Chromium/Firefox 157/WebKit 27 (Docker). ScriptProcessorNode deprecation warning = known (audio_capture.js), still works. ai.gratis.sh stale.
- 11-07 Bughunt #4: stores/prod/CI still clean. Fixed e2e settings seeds (`gratisai:` prefix no-op'd temp/seed/max_tokens in inference specs) → PR `fix/e2e-settings-prefix`, shared `tests/helpers/settings.js`.
- 2026-11-08 monstermerge: merged PR #23 (e2e settings prefix; test/comment-only) + pushed #21/#22 merges to main (cfeab8c). Deploy Web green; prod COOP/COEP + headful load clean. Full 1h monitor skipped (test-only change). Push/fetch of taofu-labs: HTTPS + GIT_ASKPASS cat of .env.local token; gh needs fine-grained GH_TOKEN from .env.local.
- 11-11 macOS 0.55.0 rejected (Guideline 4: no way to reopen closed window). Fix: hide-on-close + Window → Show Gratis AI + Dock reopen. MAS 0.55.0 built locally on ArjunMacbook: 5501 uploaded, then 5502 with app-menu labels "Gratis AI" (app.name is "gratisai"; renaming would move userData); Mac-specific review notes in `store/apple.json`.
- 11-11 macOS resubmitted via API: 5502 attached, 5501 expired, rejected item resolved, submission → WAITING_FOR_REVIEW. Resolution Center reply not possible via API (review notes carry the fix explanation).
- 11-14 Full device-lab pass started (web + native): container, OnePlus, iPhone X, ArjunMacbook (M1), OliviaMacbook (Intel, macOS 12), OliviaLenovo (Win 11, Radeon iGPU). One Fable agent per device; evidence in `test-results/lab-*/`. Container restarted mid-run → agents resumed from transcripts.
- 11-14 Device-lab pass done: ~35 fixes across web/desktop/Android/iOS (see CHANGELOG Unreleased). Merged origin/main (PRs #21–23). Codex 5-persona review → cancel races + fit-check fixes. Desktop ctx capped at 16K. iOS 16 Safari gated, not fixed (needs no-SIMD wasm). Both Macs stayed locked (Safari tested hidden via safaridriver). No push/deploy/version bump.
- 11-14/15 Macs unlocked (slow key delay) → real Safari runs: Safari speed probe fixed (Range across HF redirect, OPFS view writes), Safari text on CPU / images on WebGPU, Safari 17.6 slow-start mitigations. Desktop 16K ctx cap removed again (human: 70% RAM budget only). ArjunMacbook dropped off the network mid-run (voice model download).

- 2026-11-15: M1 Mac coverage finished (Safari voice/Dock/private/theme, desktop main, MAS sandbox); human OK to push + deploy + upload builds without review submission → 0.55.3.
- 2026-11-18: iOS review prep 0.55.4 (5504): GRTS AI home-screen name; on-device + hardware-speed copy (picker, chat), Stop loading; replies never fetch Markdown images; clip.cpp patch (projector alloc failure threw abort() on iPhone X after Stop loading → restart) + text-only fallback; camera-off hint; build archived/signed on ArjunMacbook, validated, uploaded, attached to the renamed ASC version. Not submitted (task said prepare + select build).

- 2026-11-23: Gratis Pro (0.56.0, uncommitted to main, branch only): user picked mockups A (top-bar Pro + "free forever" explainer), B (cloud section in model menu), D (Settings → Pro), E (wizard card); C (slow-reply nudge) rejected. Web-only. Verified with a mocked account.gratis-ai.com (sign-in → stream → sign-out); not against the real service yet (no client id).
- 2026-11-23: Gratis client ids received (dev + prod). Canonical host gratis-ai.com: old trueperformancenetwork + www hosts redirect. Privacy/support pages updated for Pro.
- 2026-11-23: Human approved decisions (www redirect, privacy copy) + asked: Pro may store data if the user enables it (privacy/support). Push main + deploy web only, NOT desktop/mobile ⇒ version kept 0.55.4 (release-electron fires on package.json version change; mobile CI only builds artifacts). Changelog section "Unreleased (web only)": bump to 0.56.0 when desktop/mobile should ship.
- 2026-11-24 monstermerge: 0 open PRs (taofu-labs + actuallymentor), 11-21→11-24 runs all no-op. Local main had diverged (notes-only commits vs origin Gratis Pro 988675e) → reset to origin, no-op log lines condensed into this one. origin 988675e Deploy Web + Mobile green; gratis-ai.com 200 + COOP/COEP; legacy hosts serve 200 + JS `location.replace` → gratis-ai.com (by design, index.html). Reruns 11-24, 11-25, 11-26, 11-27, 11-28, 11-29, 11-30: still 0 PRs, prod 200, CI green on 988675e.
- 2026-12-15: 0.56.0: human asked to remove cloud AI from privacy policy + apps and resubmit to stores; Pro switched off on web too (policy must stay true); Faster mode always offers a ~1B model. Dead OpenRouter/Venice/RunPod strings + CORS hook removed.
- 2026-12-15: 0.56.0 shipped: iOS 5600 WAITING_FOR_REVIEW (rejected 0.55.4 submission reused), Play production 5600 sent for review, desktop v0.56.0 on GitHub, MAS pkg 5600 VALID but blocked by approved-unreleased Mac 0.55.0 (human). Council ×2 (PRs #26, #27, web-only): stale Pro state cleared at boot, load spinner fix, Faster small fallback hardened, store scripts made idempotent/strict.
