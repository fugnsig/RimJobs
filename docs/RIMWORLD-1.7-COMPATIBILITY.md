# RimWorld 1.7 Compatibility Audit

Audit date: 2026-10-13 (four passes: audit; verification; packaging and release readiness; release engineering)
RimJobs: v1.3.37, branch `main`, base commit `32eedeb`. Nothing has been committed; all changes are staged only.
RimWorld tested: 1.7.4976 rev1043 (Steam `unstable` branch, installed locally, read-only); 1.6 saves from 1.6.4633, 1.6.4850 and 1.6.4871 rev591

---

## Status summary

| Area | Status | Basis |
|---|---|---|
| Automated compatibility | **Passing** | Local (Node 24, with real saves): 87 suites, 38,548 checks, 0 failures. CI-equivalent (Node 22, no saves): 86 suites, 1 skipped, 38,492 checks, 0 failures. 1.7 suite 64/64. |
| Release workflow | **Gated** | The `test` job runs the full suite. `build-windows` `needs: test`. The build fails on the pre-build asset and debug gate or the post-build packaged check. Publishing is the last step (section 10). |
| Clean-checkout packaging | **Verified** | The tracked index was built in an isolated repo. The portable exe's embedded app is byte-identical to the launch-tested build. The fused build launched: **38/38** checks (section 10). |
| Distributed launch hardening | **Hardened** | Node debugging fuses are disabled (`RunAsNode`, `NODE_OPTIONS`, `--inspect`). The packaged check enforces this. Verified by a live launch and headless probes. |
| RimWorld 1.6 | **Compatible** | Folder rules, `LoadFolders` gating and the C5 1.6 contract are unchanged or verified on real 1.6 data. Save import, export and round-trips pass. |
| RimWorld 1.7 | **Compatible (automated); in-game checks pending** | All 1.7 defects fixed. Decompiled code verified. The C5 contract activates only for the exact installed build and assembly (section 10). |
| Manual verification | **Required** | Exported-save loading in 1.7; overlay and hotkeys over 1.7 fullscreen; first launch of the distributed portable exe (section 8) |

Release verdict: **CONDITIONALLY READY**. Do not mark READY until checklist steps 4-7 and 10-12 pass.

---

## 1. Executive summary

**Fixed in the first two passes:**

- **R-1, the one real 1.7 regression.** The mod scanner dropped modded roles and backstories that live in unupdated mods' `1.6/` folders, along with their work restrictions. Version-folder selection now mirrors the decompiled 1.7 `ModContentPack.InitLoadFolders`.
- **R-2.** The 1.7 assembly location.

**Fixed in this pass:**

- **R-7, release blocker.** `files/perf.js` (required at runtime) and `files/fonts/` were untracked, so a CI release built from a clean checkout would have crashed on the first tab switch. Both are now tracked. A `prebuild` guard fails any build in which an asset the app loads is missing, untracked or not packaged.
- **R-3, C5 contract.** A C5 runtime contract now exists for the exact audited 1.7.4976 rev1043 build, identified by version, revision and assembly SHA-256. Every other build still degrades to the legacy-compatible values.
- **R-8, `LoadFolders` handling.** Unlisted folders are now excluded. `IfModActive`, `IfModActiveAll` and `IfModNotActive` are evaluated against the imported save's exact mod list. On real 1.6 and 1.7 data, the scanner's role and backstory filter now agrees with RimWorld's rules for every source file (0 wrong in either direction).
- **R-10, test dependency.** `@xmldom/xmldom`, imported directly by the tracked tests, is now declared in `package.json`.

---

## 2. Evidence base

### Official (Ludeon announcement, 12 October 2026)

1.6 saves load on 1.7 and back. "The vast majority of mods work on 1.7 without any changes". The game "looks and plays exactly the same". 1.7 is on the `unstable` beta branch.

### Game files and decompiled 1.7 code (read-only)

ilspycmd 11.1.0.9782 read only `Assembly-CSharp.dll`. The decompiled output was kept outside the repository.

| Area | Result |
|---|---|
| Def XML | 1,563 of 1,572 files unchanged since 1.6.4871. The 9 changes are Mote, Fleck and Sound. New: Material and Shader defs only. |
| Folder selection | `ModContentPack.InitLoadFolders`, `ModLoadFolders`, `LoadFolder.ShouldLoad`, `ModLister.*NoSuffix` and `VersionControl` read. Rules in R-1 and R-8. |
| C5 contract facts | All verified unchanged. `SkillRecord`: defaults, clamp, aptitude, learn rates, saturation. `StatWorker`: 28 phases incl. `noSkillOffset`, and `FinalizeValue`. `PawnCapacityOffset` and `PawnCapacityFactor`. `StatPart_Glow`, `_Slave`, `_OverseerStatOffset`, `_Age`, `_Trainable`. `SkillNeed_BaseBonus` and `_Direct`. Stat values come from the unchanged XML. |
| C3 and C4 | Capacity workers, WorkTags values, `CombinedDisabledWorkTags` and life-stage gates unchanged |
| Calculators | Raid curves, `ArmorUtility.ApplyArmor`, and `VerbProperties` cycle, accuracy and AP rules match RimJobs |
| Save format | Colonist trackers RimJobs reads are identical in shape on 1.6 and 1.7 |

---

## 3. Compatibility matrix

| Feature | Status | Evidence | Source | Tested on | Action |
|---|---|---|---|---|---|
| Save import and export | Passed (automated) | 7 saves byte-identical with no edits. Combined edits confined to their blocks and read back. | [app-save.js:679](../files/app-save.js) | 1.7, 1.6 | Checklist step 4 |
| Scanner: version folders | Fixed (R-1) | Decompiled rules. Real-data parity with 1.6. | [main.js:1106](../main.js), [data.js:1210](../files/data.js) | 1.7, 1.6 | None |
| Scanner: `LoadFolders` lists and conditions | Fixed (R-8) | 0 FP / 0 FN at file level on 1.7 and 1.6 | [data.js:1229](../files/data.js) | 1.7, 1.6 | None |
| C5 effectiveness | Fixed (R-3) | Exact-build contract; unknown builds fall back | [c5-runtime-contract.js:348](../files/c5-runtime-contract.js) | 1.7.4976 rev1043, 1.6.4871 rev590 | Re-audit for each new 1.7 build |
| C4 permission and availability | Passed | XML unchanged; decompiled work-tag logic unchanged | requirement-registry.js | 1.7 | None |
| Work Priorities, Planner, Skills Web, Ideology, Relations, Records, Journal, Blueprints | Passed | Full suite. All 13 tabs opened twice in the packaged app with 0 exceptions. | files/*.js | 1.7, packaged | None |
| Armoury and raid calculator | Passed | Decompiled formulas match | app-combat.js, app-raid.js | 1.7 | Optional step 9 |
| Packaging: renderer assets | Fixed (R-7) | Guard plus clean build, archive inspection and launch | [scripts/verify-release-assets.js](../scripts/verify-release-assets.js) | Clean checkout | None |
| Packaging: native hook | Passed (load) / Not Tested (live input) | koffi native binary packaged in `app.asar.unpacked`. Hook module loads at startup in the packaged app. | [keyboard-hook.js](../keyboard-hook.js) | Packaged app | Checklist step 6 |
| Overlay over 1.7 fullscreen | Not Tested | Engine-independent code | [main.js:519](../main.js) | n/a | Checklist steps 5-7 |

---

## 4. Problems found and resolution

### R-1 (High, fixed): modded roles and backstories dropped on 1.7

The parsers required the version folder name to equal the runtime branch. RimWorld 1.7 instead selects folders in this order (decompiled `InitLoadFolders`):

1. **`LoadFolders.xml`:** the highest declared version key at or below the runtime, compared by string order. An empty chosen block loads nothing.
2. **Else** its `<default>` block.
3. **Else the directory rules:** the exact version folder, else the highest lower one, else the lowest newer one, plus `Common` and the root.

`resolveModLoadBranches` ([main.js:1106](../main.js)) and `_versionFolderMatchesRuntime` ([data.js:1210](../files/data.js)) implement this.

**Fresh real scan of 1.7, mod list unknown:**

| Rule | Roles | Backstories | With restrictions |
|---|---|---|---|
| Old rule | 16 | 1,031 | 553 |
| New rule | 35 | 1,912 | 803 |

Before the R-8 refinements, the new result was identical to the 1.6 result definition by definition.

The first pass's 674 vs 675 discrepancy was a stale-cache artefact. One mod added a `1.7/` folder after the cache was written; a real scan includes it.

### R-7 (High, fixed this pass): untracked runtime assets

- **Cause:** `.gitignore` excluded `files/perf.js` and `files/fonts/`. `perf.js` is pure in-memory instrumentation, but `Perf.*` is called unguarded across the renderer (e.g. `App.setTab`, [app.js:1528](../files/app.js)), so the app depends on it. The fonts are referenced by `styles.css` and licensed under SIL OFL 1.1, which permits redistribution; the licence file ships with them.
- **Correction:** both are now tracked; the ignore lines were removed for exactly these paths. No `typeof Perf` fallbacks were added, so programming errors still surface.
- **Guard:** `scripts/verify-release-assets.js` collects every asset referenced by `files/*.html` (scripts, links, images), `files/styles.css` `url()`, and `main.js`/`preload.js` (`path.join(__dirname, ...)` and `require('./...')`). It fails when any is missing, untracked by git, or not covered by `build.files`. It also fails when a runtime dependency isn't included. It runs as npm `prebuild` and `prebuild:compressed`, so CI's `npm run build` runs it too, and as `npm run verify:assets`.
- **Verification:**
  - Before the fix the guard reported `perf.js` and the four fonts.
  - In a throwaway repo, untracking `perf.js` made `npm run build` exit 1 with no exe, deleting it failed `verify:assets`, and restoring it passed.
- **Other local dependencies:** all 47 referenced assets are present and tracked. No other untracked runtime files exist under `files/`.

### R-3 (Medium, resolved this pass): C5 runtime contract for 1.7

**Justification:** every fact in the 1.6.4871 rev590 contract is either Def XML (byte-identical in 1.7.4976) or C# that the decompiled 1.7.4976 rev1043 assembly implements identically (section 2).

**Implementation:**

- **`C5VerifiedRuntimes`** ([c5-runtime-contract.js:348](../files/c5-runtime-contract.js)) lists two builds: the audited 1.6.4871 rev590 (`5CF1B5BE...`) and the verified-equivalent 1.7.4976 rev1043 (`A75352BE...`).
- **Selection** needs an exact match of version, revision, display version and assembly SHA-256. The hash compare is case-insensitive.
- **The 1.7 contract** is the 1.6 contract with only its runtime identity changed, so snapshots are labelled `1.7.4976 rev1043`.
- **`C5RuntimeContract` itself is unchanged**, so its fixture-parity test still holds.
- **`C5DefinitionSnapshotFactory`** selects the contract by build. Every other case returns no snapshot, and C5 displays fall back to legacy values with a notice: any other 1.7 build (including later betas), the same 1.7 version with a different or missing hash, unaudited 1.6 revisions (e.g. rev591), and a missing fingerprint.

**Real data:** the scanner's actual 1.7 fingerprint selects the 1.7 contract (`verifiedEquivalent`). The resulting snapshot's semantics are identical to the 1.6-identity snapshot of the same definitions. A hypothetical later 1.7 beta yields no snapshot.

**Tests:** V17-F01 to F13 cover selection, valid snapshots, 1.6 retention, semantic equality, and fallback for hash mismatch, missing hash, later beta, unaudited 1.6 revision, crossed identity and missing fingerprint. The existing `C5 packaged production runtime contract` suite is still 23/23.

**Operational note:** each new 1.7 beta build needs this audit repeated before it is added. Until then it degrades safely.

### R-8 (Low, resolved this pass): `LoadFolders` lists and conditions

The decompiled `InitLoadFolders` makes `LoadFolders.xml` authoritative: Defs load only from listed folders. `LoadFolder.ShouldLoad` applies `IfModActive` (any of), `IfModActiveAll` (all of) and `IfModNotActive` (none of). Ids are matched case-insensitively with the `_steam` suffix ignored (`ModLister.GetActiveModWithIdentifier(..., ignorePostfix: true)`).

**Is the information available offline?** The folder lists, yes: they come from the scanner. The exact active mod list exists only when a save has been imported; RimJobs reads it from `<modIds>` and already uses it to exclude inactive mods.

**Implementation** (`_loadFolderActivation`, [data.js:1229](../files/data.js)): for mods with a usable `LoadFolders.xml`, the role and backstory parsers now:

| Situation | Outcome |
|---|---|
| File under no listed folder | Excluded (structural, no mod list needed) |
| Every folder holding the file is conditional and fails against the save's list | Excluded |
| A condition passes, or an unconditional folder holds the file | Kept unchanged |
| No mod list available | Kept but marked `loadFolderActivationUnknown`, so it is not presented as exact. This follows the existing `MayRequire` convention, making restrictions permissive rather than wrong. |

**Real data:** file-level checks used mods active in the save and an independent model of the decompiled rules.

| Runtime (save) | Sources compared | Wrongly kept | Wrongly dropped | Old rule wrongly kept |
|---|---|---|---|---|
| 1.7 (`New Tavern5`, 1,490 mods) | 1,501 role-precept, 3,190 backstory | 0 | 0 | 9 backstories |
| 1.6 mirror (`Irreligion`, 1,484 mods) | 1,278 role-precept, 2,345 backstory | 0 | 0 | 7 + 9 |

On both versions the same 9 never-loaded integration backstories are now excluded. They come from `OtherMods/GalacticEmpire`, which is unlisted, and `OtherMods/Obsidians`, whose condition is false; the earlier report wrongly called all 9 conditional. Without a mod list, 6 roles and 5 backstories behind conditions are kept as partial.

**Limits:**

- Mods without `LoadFolders.xml` still treat every path outside version folders as loaded, as before.
- Evaluation happens at scan time, so a rescan after importing a save applies the save's list, as with the existing activity filter.

### R-10 (Low, fixed this pass): test dependency hoisting

`test/_xml-dom-shim.js` imports `@xmldom/xmldom`, which previously arrived only via `electron-builder` → `plist`. It is now declared in `devDependencies` (`^0.8.13`, the version already locked). The lockfile change is limited to that root entry; npm's unrelated `peer`-flag rewrites were reverted. Other tracked test and script imports are Node built-ins. `@xmldom` is not packaged into the app.

### Remaining (unchanged)

- **R-4 (Low, pre-existing):** first-copy-wins in some catalogue parsers ([data.js:1772](../files/data.js)).
- **R-5 (Low):** the release workflow built without running tests. Resolved in pass 4 (section 10).
- **R-6 (Low, future only):** `versionNum` uses `parseFloat`.
- **R-9 (note):** without an imported save, inactive mods are not excluded.

---

## 5. Clean-checkout packaging and launch test

**Procedure:**

1. `git checkout-index -a` of the staged index into `%TEMP%\rj-clean2`, made into a throwaway git repo there. This is not your repository.
2. `npm ci`: 301 packages, exit 0. npm 11 printed an informational allow-scripts notice; the electron and koffi install scripts were not needed or did complete, since `electron.exe` and koffi's `@koromix/koffi-win32-x64/win32_x64/koffi.node` were present.
3. `node test/rimworld-1.7-compat.test.js`: 61/61.
4. `npm run build`: the guard passed (47 assets), then the portable exe was built.
5. The packaged archive contains all 16 required entries, including `files/perf.js`, the fonts and licence, the 1.7 contract, the preload, the keyboard hook and koffi. `koffi.node` is unpacked. No tests, scripts, docs or `@xmldom` are packaged.

**Launch** (with your approval; you approved the UAC prompt):

- **What ran:** `dist/win-unpacked/RimJobs.exe` (identical app archive to the portable exe) with `--user-data-dir=%TEMP%\rjsmoke` and a localhost DevTools port.
- **Why not the portable exe:** its self-elevation drops arguments, so it would use your real profile.

**Results: 34 of 37 checks passed.**

- The main window loaded. The app ran elevated as designed, which shows the hook module and koffi loaded, since both are required before the window exists.
- The preload bridge exposed 79 members, `Perf` was present, and all four OpenDyslexic faces loaded from `files/fonts`.
- All 13 tabs opened and were revisited (26 switches) with `Perf` enabled, and the Perf report built.
- 0 uncaught exceptions, 0 console errors and 0 failed resource loads were seen.
- The app quit cleanly through its own `confirmQuit`. Its isolated profile log shows one clean session.
- Your real profile `%APPDATA%\RimJobs` was byte-for-byte unchanged: 12 files, identical sizes and mtimes. Saves were never opened.

**The 3 unmet checks:**

1. **"Scripts loaded":** the method was flawed. Chromium does not record `file://` scripts in resource timing. A static check confirms all 34 `<script src>` in the packaged HTML exist in the archive, and the runtime showed 0 failed loads and 0 exceptions.
2. **Main-process inspector unreachable:** a harness limit. The non-elevated first instance holds the `--inspect` port while waiting on UAC. The fuse `EnableNodeCliInspectArguments` is enabled, so this is not an app defect.
3. **"App exited":** this followed from (2). The app was then quit through its own IPC and confirmed gone.

**Not observable automatically:** whether `SetWindowsHookExW` succeeded. That result is only printed to stdout, which a GUI process doesn't expose. Live hotkeys are checklist step 6.

---

## 6. Changes implemented (staged, not committed)

| File | Change | Reason |
|---|---|---|
| `main.js` | `resolveModLoadBranches` mirrors decompiled 1.7 rules and returns `LoadFolders` entries with conditions. The walk records version folders and `LoadFolders.xml`. Fingerprint hashes the root-level 1.7 assembly. | R-1, R-2, R-8 |
| `files/data.js` | `_normaliseScanPath`, `_versionFolderMatchesRuntime`, `_loadFolderActivation`, used by the role and backstory parsers | R-1, R-8 |
| `files/app-editors.js` | Forwards `versionFolderResolution` | R-1 |
| `files/c5-runtime-contract.js` | `C5VerifiedRuntimes` registry; the 1.6 contract object is unchanged | R-3 |
| `files/c5-definition-snapshot-factory.js` | Exact-build contract selection | R-3 |
| `files/perf.js`, `files/fonts/*` | Now tracked (unchanged content) | R-7 |
| `scripts/verify-release-assets.js` | Pre-build asset and debug-setting gate. `--packaged` post-build check of `app.asar` contents, the koffi native binary, leaked development files and Electron fuses. | R-7, R-11 |
| `package.json` | `prebuild`/`postbuild` (and `:compressed`) and `verify:assets` scripts. `@xmldom/xmldom` devDependency. `build.electronFuses` disables `runAsNode`, `enableNodeOptionsEnvironmentVariable` and `enableNodeCliInspectArguments`. | R-7, R-10, R-11 |
| `package-lock.json` | Root devDependency entry only | R-10 |
| `.github/workflows/release.yml` | New `test` job (Node 22, `npm ci`, `node test/run-tests.js`). `build-windows` `needs: test`. Per-job permissions (`contents: read` for tests, `write` only for the release job). | R-5 |
| `.gitignore` | Stop ignoring `files/perf.js`, `files/fonts/` and `test/` (you approved tracking the full suite). Exception for this report. | Tracking |
| `test/` (95 files, incl. `run-tests.js`, all suites, 3 fixtures) | Now tracked. `rimworld-1.7-compat.test.js` has 64 checks. | Coverage, CI gate |
| `docs/RIMWORLD-1.7-COMPATIBILITY.md` | This report | |
| Local only (ignored): `docs/architecture/INVARIANTS.md` (SCAN-001), `docs/architecture/CODE-MAP.md` | Updated | |

Not changed: saves, game files, Steam settings, your RimJobs profile, version labels, the 1.6 contract hash, dependency versions, privileges, hook behaviour and the elevation and startup code. Machine-level installs, approved earlier: .NET 8 SDK 8.0.425 and ilspycmd 11.1.0.9782.

---

## 7. Testing results (final, pass 4)

| Command or check | Result |
|---|---|
| `node --check` on all 131 tracked JS files (app, scripts, tests) | OK |
| `node test/run-tests.js`, working tree, Node 24.13 (newest save `Autosave-4.rws`, 1.7.4976) | **87 suites, 38,548 checks, 0 failures** |
| CI-equivalent: index export, `npm ci`, `node@22.23.3 test/run-tests.js`, no home saves | **86 suites, 1 skipped (save-parser fuzz: no save), 38,492 checks, 0 failures** |
| `node test/rimworld-1.7-compat.test.js` | 64/64 |
| `npm run verify:assets` | Passed: 47 assets; no debug launch settings in shipped code |
| `npm run build` (CI-equivalent clean repo and working tree) | Success. Pre-build gate and post-build packaged check both passed. |
| Guard negative tests (throwaway copies) | Untracked asset → build exit 1, no exe. Missing asset → fail. Injected `appendSwitch('remote-debugging-port')` → fail. Planted `test/` file in `app.asar` → fail. Pre-fuse build → fail on all 3 fuses. |
| Portable exe payload (bundled 7za, read-only extraction) | Embedded `app.asar`, `koffi.node` and Electron `RimJobs.exe` byte-identical to `win-unpacked`. Fuse wire `00000001`. |
| Release build vs launch-tested build | All 114 `app.asar` entries identical (integrity hash and size) |
| Packaged-app launch, fused build, isolated profile | **38/38** (section 10.5) |
| Headless fuse probes (Electron 35.7.5) | Unfused: `NODE_OPTIONS=--inspect` opened an inspector. Fused copy: `NODE_OPTIONS`, `--inspect` and `ELECTRON_RUN_AS_NODE` all inert. |
| Real profile `%APPDATA%\RimJobs` before and after both launches | Unchanged (12 files, identical sizes and mtimes) |
| Round-trip script, 4 x 1.7 and 3 x 1.6 saves (passes 2/3) | 203/203 |

**Not tested automatically:**

- Loading an exported save in RimWorld.
- The overlay over 1.7 fullscreen, live hotkeys, DPI, multi-monitor.
- Whether `SetWindowsHookExW` succeeded (stdout only).
- The distributed portable exe's own launch (section 10.3).
- The workflow on GitHub's runners. It was simulated locally step by step; no tag was pushed.
- 1.7 colonies other than one young 4-pawn colony.

---

## 8. Manual test checklist (your RimWorld 1.7 install)

Before you start, back up `%APPDATA%\RimJobs` (copy the folder). The portable exe always uses that real profile.

1. **Rescan mods.** In RimJobs, rescan the 1.7 install after importing a 1.7 save, so the save's mod list applies. Roles from unupdated mods should appear in the Ideology Planner.
2. **Backstory restrictions.** A colonist with a modded work-disabling backstory should show that Work Priorities cell as blocked.
3. **Skill display.** Skill and work-speed tooltips should no longer show the "legacy-compatible value" notice for colonists on 1.7.4976 rev1043.
4. **Export and load.** Import `New Tavern5.rws` and edit one colonist: a skill, a passion, add a trait, remove a trait, certainty. Export, then load the `_rimjobs` save in 1.7. Expect no red errors, the edits applied, and other colonists unchanged. Save in game and re-import.
5. **Overlay visibility.** In 1.7 fullscreen at 3440x1440, check the overlay is visible on top. Repeat in windowed mode.
6. **Hotkeys.** With RimWorld focused, press F12 and your RimJobs hotkeys. The overlay should toggle and game input should not be lost or duplicated.
7. **Focus and recovery.** Alt-tab and minimise/restore. The overlay should stay on top without stealing focus.
8. **Displays.** Multiple monitors or DPI scaling: move the overlay between them and check sizing.
9. **Raid points (optional).** Compare RimJobs raid points with the dev-mode threat points.
10. **Portable exe, first launch.** Close any running RimJobs. Copy `dist\RimJobs.exe` to a normal folder (e.g. Desktop) and double-click it.
    - Expect one UAC prompt. If `%APPDATA%\RimJobs\.admin-prompt-shown` is missing, the one-time "Admin Required" message appears first.
    - The overlay should appear with your existing data and settings.
    - In Task Manager, the running `RimJobs.exe` should show "Elevated: Yes" (add the "Elevated" column on the Details tab).
11. **Portable exe, hook and quit.** Repeat step 6 with the portable build, then quit from the app's own quit button. Check the overlay closes and no `RimJobs.exe` remains in Task Manager. Check `%TEMP%` has no leftover `ns*.tmp` folder containing `app\RimJobs.exe`; the wrapper deletes it on exit.
12. **Portable exe, UAC declined.** Launch it again and click **No** on the UAC prompt. RimJobs should exit quietly, without a partial window or error dialog, and your profile should be unchanged.

If anything fails, send the RimWorld log, RimJobs' `%APPDATA%\RimJobs\crash-report.ndjson`, and which step failed.

---

## 9. Final verdict

**CONDITIONALLY READY.**

- **Release engineering is in place:**
  - tests gate the build;
  - assets, debug settings and fuses are enforced at build time;
  - the shipped payload is verified identical to the launch-tested build.
- **Automated compatibility passes on 1.6 and 1.7.**
- **Remaining for READY:**
  - In-game checks: exported-save loading (step 4) and the overlay and hotkeys over 1.7 fullscreen (steps 5-7).
  - The distributed portable exe's first launch, quit and decline paths (steps 10-12).
  - A re-audit before adding any future 1.7 build to the C5 contract.

---

## 10. Release engineering (pass 4)

### 10.1 Release workflow

`.github/workflows/release.yml` is still triggered by `v*` tags.

- **`test` job** (Windows, Node 22, the existing project version): checkout, `npm ci`, `node test/run-tests.js`. `run-tests.js` exits non-zero on any failure or harness error. It has `contents: read` permission only.
- **`build-windows` job:**
  - has `needs: test`, so it does not start unless the test job succeeds;
  - runs checkout, `npm ci`, then `npm run build`, which runs npm `prebuild` (asset and debug gate), electron-builder, then npm `postbuild` (`--packaged` check);
  - runs the publish step last, so any failed step means nothing is published;
  - is the only job with `contents: write`.

Because the workflow builds from `actions/checkout`, it builds exactly the tracked state. That state now includes `files/perf.js`, `files/fonts/*`, the full `test/` directory and `scripts/verify-release-assets.js`. The pre-build gate fails if any referenced asset is untracked. A local CI-equivalent run (index export, `npm ci`, Node 22.23.3, full suite, build) passed. The real GitHub run cannot be confirmed without a tag push, which was not done.

### 10.2 Debugging and test settings cannot ship (R-11, fixed)

- **Code and config:** no shipped code or build config adds a DevTools port, inspector, alternative profile or DevTools window. The pre-build gate scans `main.js`, `preload.js`, `keyboard-hook.js`, `logo-motion.js`, `files/*.js`, `files/*.html` and the `build` config, and fails on any. The post-build check repeats it on the packaged code.
- **Smoke-test files:** the release verification driver and isolated profiles are kept outside the repository. Test launch arguments are not included in shipped code or build configuration.
- **Environment vector found:** with Electron's default fuses, a `NODE_OPTIONS=--inspect` environment variable opened a main-process inspector (headless probe). RimJobs runs elevated, so that would expose an administrator process.
- **Fix:** `build.electronFuses` now disables `runAsNode`, `enableNodeOptionsEnvironmentVariable` and `enableNodeCliInspectArguments`; other fuses are unchanged (wire `10110001` → `00000001`). The post-build check reads the fuse wire from the packaged exe and fails otherwise. RimJobs uses none of these features.
- **Verification:**
  - A fused Electron 35.7.5 copy ignored `NODE_OPTIONS=--inspect`, `--inspect` and `ELECTRON_RUN_AS_NODE`.
  - The fused RimJobs build launched normally.
- **Remaining by design:** `--remote-debugging-port` is a Chromium switch with no fuse. It can only come from an explicit command line. In the distributed portable exe, a non-elevated launch's arguments are dropped at the elevation hop (10.3), so they never reach the running app. They only apply if someone deliberately launches it already elevated with that switch.

### 10.3 Portable executable elevation and startup (reviewed, not changed)

Electron-builder's portable template (`app-builder-lib/templates/nsis/portable.nsi`) works like this:

1. **Wrapper (non-elevated):** extracts the embedded `win-unpacked` payload to `$PLUGINSDIR\app` in `%TEMP%`. It sets `PORTABLE_EXECUTABLE_FILE`, `PORTABLE_EXECUTABLE_DIR` and `PORTABLE_EXECUTABLE_APP_FILENAME`, runs the inner `RimJobs.exe` with the wrapper's arguments, waits, then deletes the extraction.
2. **Inner app (non-elevated):** `isAdmin()` is false. On first run (no `.admin-prompt-shown` in `%APPDATA%\RimJobs`) it shows the one-time dialog. It then calls `ShellExecuteW('runas', PORTABLE_EXECUTABLE_FILE, '')`, with arguments dropped, and exits.
3. **Wrapper (elevated, after UAC):** extracts again and runs the inner app elevated. From here the code path is the same as the unpacked build: same `main.js`, same profile `%APPDATA%\RimJobs`.
4. **GPU safe-mode restart:** also relaunches the wrapper, with `args: []`.

**Differences from the launch-tested `win-unpacked` exe:**

- the extraction-and-cleanup wrapper and its double extraction;
- arguments are dropped at the elevation hop (unpacked forwards them, joined unquoted);
- `process.execPath` is in `%TEMP%`.

**Evidence the payload is identical:** the portable exe's embedded `app.asar`, `koffi.node` and Electron exe are byte-identical to the tested `win-unpacked` build.

**Why it was not launched automatically:** because arguments are dropped and Electron resolves the profile through the Windows known-folder API (ignoring `%APPDATA%` overrides), a portable launch cannot be isolated and would use your real profile. Manual steps 10-12 cover it.

### 10.4 C5 contract activation (confirmed)

- **Requirement:** the 1.7 contract applies only when `C5VerifiedRuntimes.select` matches version `1.7.4976`, revision `rev1043`, display string and assembly SHA-256 `A75352BE...` exactly.
- **Source of identity:** the scanner reads it at scan time from the scanned install. `Version.txt` gives the version and revision; the SHA-256 is computed from the actual `Assembly-CSharp.dll` bytes.
- **Not persisted:** the identity never comes from saves or settings. `_buildSavePayload` persists an explicit allowlist that excludes the provider, and your real state file has no fingerprint. Each session therefore needs a fresh scan, and any mismatch falls back.
- **New regression tests:**
  - **V17-H01:** the persisted payload carries no runtime identity.
  - **V17-H02:** the real `main.js` scanner handler, on a temp install with `Version.txt` = `1.7.4976 rev1043` and a dummy assembly, reports the dummy's real hash.
  - **V17-H03:** that identity is rejected (`runtimeAssemblyMismatch`) and yields no snapshot.
- **Earlier tests (F02-F12):** exact-match activation, plus fallback for later betas, unaudited 1.6 revisions, missing or different hashes and crossed identities.
- **Real-install check:** the scanner's fingerprint selects the contract.
- **Limitations:**
  - If Steam updates RimWorld while RimJobs stays open, the session keeps the fingerprint from its last scan until you rescan or restart.
  - The contract follows whichever install folder you point the scanner at.

### 10.5 Packaged-app launch, fused release-equivalent build: 38/38

`%TEMP%\rj-ci3\dist\win-unpacked\RimJobs.exe` (the CI-equivalent build) was launched with an isolated `--user-data-dir`, a localhost DevTools port and `--inspect`. You approved UAC.

**Passed:**

- the renderer, `Perf`, 79-member preload bridge, 34 declared scripts and all 4 font faces loaded;
- all 13 tabs opened and were revisited (26 checks); the Perf report built;
- 0 exceptions, 0 console errors, 0 failed loads;
- the main-process inspector was **not** reachable despite `--inspect`, as the fuse requires;
- the app exited through its own quit path;
- the isolated log showed one clean session with no failure events;
- your real profile was unchanged.
