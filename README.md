# KaraLoki v1.9.8.8

Release based on the uploaded v1.9.8.7 archive.

See `CHANGELOG_v1.9.8.8.md` for the complete changes and deployment instructions.

Deployment:
- Replace GitHub Pages files with this archive.
- Replace Apps Script `Code.gs` and deploy a new Web App version.
- Preserve the existing `/exec` URL in `js/config.js`.
- No setup or migration function needs to be run.

# KaraLoki v1.9.8.8 — tracklist duration visibility fix

- Fixed active Guest and Public Queue tracklist duration rendering.
- Added explicit CSS display rules for duration text beneath each song's requester.
- Active queue entries without a returned `durationSeconds` value display `03:00` as a compatibility fallback; real requested durations are preserved.
- Historical records without a stored duration remain blank.
- No database migration or setup is required.

Deployment:
- Replace GitHub Pages files with this archive.
- Replace Apps Script Code.gs and deploy a new Web App version.
- Keep the existing Apps Script /exec URL in js/config.js.

# KaraLoki v1.9.8.8 — per-song duration and cleanup

- Removed the redundant default song-duration control from Admin Settings. Existing legacy Settings-sheet values are left untouched for compatibility.
- Removed dead Pause/Resume/Skip client/backend action branches. Autoplay remains the only automatic-advance setting. Legacy playback fields remain intact for compatibility.
- Guest tracklists now display each song's requested duration, including current, upcoming, previous and pending entries.
- Admin History entries now retain and display song duration. The existing safe sheet-header extension adds `durationSeconds` without clearing or rewriting existing History rows.
- Corrected broad input sizing so checkboxes remain compact and icon/action buttons retain their established dimensions.
- Per-song duration remains authoritative for playback timing and is preserved through queue operations.

Deployment:
- Replace GitHub Pages files with this archive.
- Replace Apps Script Code.gs and deploy a new Web App version.
- Keep the existing Apps Script /exec URL in js/config.js.
- No setup or migration function needs to be run.

## v1.9.8.8 — unified cross-page sizing and Admin layout consistency

- Introduces shared CSS sizing tokens and reusable rules across Guest (`index.html`), Public Queue (`queue.html`), and all four Admin tabs (Queue, History, Users, Settings).
- Aligns panel padding/radius, headings, controls, list-entry sizing, section spacing, and responsive sizing principles while retaining page-specific content layouts.
- Removes the horizontal divider from the Admin Queue request panel and removes its excessive top gap so it follows the same panel spacing rhythm as the other Admin tabs.
- Reserves a fixed Now Playing action row so the header height does not change between normal playback and Event Mode.
- Makes the Settings save flow await the authoritative state refresh, avoiding the previous overlapping refresh race.
- No migration or setup function is required.

# KaraLoki v1.9.8.8


KaraLoki karaoke queue. The Public Queue and Admin interface remain hosted on GitHub Pages. Google Apps Script remains the backend and Google Sheets remains the database.


## v1.9.8.8 — Event Mode selection, saved settings, and layout corrections

- Removed the Admin Resume/Pause control strip; Autoplay is controlled only in Settings and is labeled `Автоматическое воспроизведение`.
- Settings remain local drafts until Save Settings commits Autoplay, Event Mode, order availability, default duration, and cooldown together. Failed saves restore the last confirmed settings.
- Event Mode now uses the existing Admin Play action to start any queued song immediately without preparation, confirmation, timer, or autoplay. The replaced current song returns to the front of the queue.
- Corrected compact request-form alignment, preserved mobile form sizing, restored the three bottom-navigation positions with centered labels, reserved Now Playing action space, and moved notifications to 25% viewport height.
- No setup or migration function needs to be run.

## v1.9.8.3 — Admin Autoplay placement, compact performer selector, and centered mobile navigation

- Restored the Admin Autoplay control to its original dedicated position inside the Admin queue workspace, immediately above the divider over the song-request form.
- The control is icon-only and follows the established Admin icon-button styling: Pause icon while Autoplay is enabled; Play icon while Autoplay is disabled. It toggles the existing shared Autoplay setting and does not pause the song or its timer.
- Kept the `Приготовиться` and `Завершить` controls in the shared Now Playing action position; the Autoplay control is not placed in the Now Playing header.
- Reduced the Performer Count selector to compact fixed-width options instead of stretching across the full form column. Applied the same sizing to Guest and Admin, including mobile layouts.
- Changed the three bottom navigation links to a centered, evenly spaced group so they no longer distribute across the full width or appear off-center on phones.
- Preserved the v1.9.8.2 responsive form layout, Queue PIN-only login, Event Mode and order availability settings, and expired-timer handling.
- Updated page titles and cache-busting tokens to v1.9.8.3.

## v1.9.7 — live Admin user timers and action queue

- Admin confirmed-user cooldown and temporary-ban timers now use client-side expiration targets, updating every second like the playback countdown. Server refreshes resynchronize deadlines; successful Timeout and Lift actions update the card immediately.
- Admin user actions expose distinct queued and executing feedback, show queue workload in the existing Users message area, and report duplicate same-user actions instead of silently ignoring them.
- The user-action FIFO continues to execute one request at a time. State reconciliation runs separately so a slow refresh cannot block the queue. Failed/uncertain requests are not automatically retried to avoid duplicate server-side effects.
- The Admin page warns before navigation/reload while user actions remain queued or executing; queued actions are intentionally not replayed after reload because the backend does not yet provide idempotency keys.
- Removed the unapproved `Добавить аккаунт` button and its sponsored/additional-account registration workflow. Normal independent account registration and Admin approval remain unchanged. Existing account ID and historical attribution columns/sheets are left intact; no new attribution records are created.
- Existing Admin layout, tabs, Timeout, cooldown controls, PIN reset, Return to Pending, and other functionality are retained.

## v1.9.5.4.1 — guest login flow correction

- Name entry now uses a temporary candidate identity. It is not written into the authenticated guest identity or persisted before PIN setup/login succeeds.
- Background state refreshes cannot move a candidate-name user to Pending/Denied screens while the PIN challenge is in progress.
- New users reach approval only after PIN creation succeeds. Existing Pending users reach the waiting screen only after successful PIN authentication.
- A previously Denied name is offered PIN setup again; after PIN setup it is returned to Pending for a fresh approval decision.
- The pending-page `Изменить имя` and `Выйти` buttons now share the same compact button sizing.
- Frontend cache tokens and version labels updated to v1.9.5.4.1.

**Deployment note:** this release adds/uses the `guestPinChallenge` backend action. Replace `Code.gs` from this archive and deploy a **new Apps Script web-app version** as well as uploading the frontend. Updating GitHub Pages alone can still produce `Unknown action.` when the existing Apps Script deployment is old. Keep the same `/exec` deployment URL when editing the existing deployment.

## v1.9.5.4 — guest PIN authentication and persistent sessions

- Added a separate guest PIN authentication step after name entry.
- New names create a pending approval request only after a PIN has been established.
- Existing users can establish a PIN when none is set; Admin can reset a user's PIN without changing approval or cooldown state.
- Added optional remembered login for guests and Admin using browser-stored session tokens (PINs are not stored).
- Moved global notifications to 22% viewport height and removed the duplicate override.

## v1.9.5.3 — performer count and notification recovery
- Added a compact three-way performer-count selector (`Соло`, `Дуо`, `Любое`) to both Public and Admin song-request forms. `Любое` is selected by default; selector controls remain slim and do not exceed the text-input height.
- Performer count is stored with the Queue row and returned by the shared state endpoint, so Public, Admin, and Queue-only pages display the same compact badge on each song entry. The value is also carried into History when a song leaves the queue.
- Existing queue and history sheets receive the new `performerCount` columns lazily when the next song is added or history row is written; no full `setupKaraLoki()` migration is required.
- Admin login errors now auto-dismiss after 4.5 seconds and can also be dismissed by clicking the notification.
- Transient Admin control-panel connection/synchronization errors clear after a successful state refresh; action-specific errors are replaced by the successful result when that action is retried.
- Bumped frontend cache tokens to v1.9.5.3.

## v1.9.5.2 — refresh stability
- Added a shared completion-driven state polling scheduler used by both Public and Admin pages. Polling pauses while a tab is hidden and resumes with one refresh when visible.
- Admin refreshes now reuse the in-flight request instead of chaining additional refresh promises. Forced refresh requests are coalesced into at most one follow-up.
- User approval/rejection actions no longer wait for a state refresh before releasing the FIFO action queue. A slow refresh therefore cannot hold later user actions hostage.
- Optimized Admin state assembly by indexing sessions and active devices once instead of repeatedly scanning those collections for every user.
- Existing Admin controls, user action ordering, guest heartbeat, and backend data model are retained.

## Current behavior (v1.9.7)
- Original project structure and existing Admin tabs/controls are retained. The only removed Admin user control is the obsolete Log out user action.
- Guest accounts can have multiple independent sessions. There is no account-occupied login restriction; account-level moderation (Timeout, Return to Pending, PIN reset) remains available.
- Admin online presence is based on recent heartbeat and is independent of remembered-session validity.
- Guest heartbeat runs every 30 seconds only while the page is visible. It stops when the page becomes hidden and sends an immediate heartbeat when the page becomes visible again.
- Existing `SessionTransfers` sheet, if present, is left untouched for historical records; the application no longer reads or writes it.
- Exact guest greeting: `Добро пожаловать, $user$!`.
- Admin username and four-digit PIN are read from the private `Admin` sheet. No fixed Admin username is embedded in the frontend or backend source.
- PIN login uses a one-time challenge-response. The PIN itself is not sent in the JSONP URL. On first successful login, the backend replaces the plaintext four-digit PIN with a salted SHA-256 verifier.
- Server-side Admin sessions are required for privileged operations; Remember Me sessions persist until explicit logout or revocation.
- Failed Admin login attempts are rate-limited: five failures trigger a 15-minute lockout.
- Additive `Admin` and `AdminSessions` sheets; device tracking has been retired in v1.9.6.

## Deployment (backup first)
1. Make a copy of your existing Google spreadsheet and Apps Script project.
2. In Apps Script, replace the existing `Code.gs` with `google-apps-script/Code.gs` from this archive and save.
3. No setup or migration function needs to be run for v1.9.8.8. The v1.9.6 migration marker and existing sheets are preserved.
4. Open the `Admin` tab. Replace `CHANGE_ME` with your chosen Admin username and `0000` with your chosen four-digit PIN. Leave `enabled` as `true`. Do this before exposing the updated deployment.
5. Deploy a new version of the existing Apps Script web app. Keep the same deployment URL if you update the existing deployment.
6. Check `js/config.js` and make sure `API_URL` contains your Apps Script `/exec` URL. The archive retains the original placeholder if the uploaded source did not contain your live URL.
7. Upload the archive's GitHub Pages files (`index.html`, `admin.html`, `css/`, `js/`, and assets) to your existing repository.
8. Open `admin.html`, sign in with the username and PIN. After successful first login, the `pin` cell will contain a value beginning `sha256$` instead of the plaintext PIN.

## Resetting the Admin PIN
In the private `Admin` sheet, replace the `pin` cell with exactly four digits. On the next successful login, the backend hashes it again. No GitHub update is required. To change the Admin username, edit `username` in the same row.

## Important migration safety
- **Do not run `setupKaraLoki()` for this update.** The legacy setup function performs unrelated migrations.
- Do not delete or rename existing `Queue`, `Playback`, `History`, `Users`, `Sessions`, `SessionTransfers`, or `Settings` tabs.
- Take a spreadsheet backup before deployment. No migration is required for v1.9.8.1.
- Device tracking was retired in v1.9.6; the legacy `Devices` sheet is removed by the one-time migration. The `Добавить аккаунт` control and its sponsored-registration workflow were removed in v1.9.7.

## Validation
JavaScript and Apps Script syntax checks were run on the packaged source. This is not a live integration test: the actual spreadsheet, Apps Script deployment permissions, and GitHub Pages configuration must be verified in your environment.


## v1.9.2 UI updates
- Confirmed and pending user cards now share the same username and metadata alignment, font sizing, line spacing, and left indentation.
- Admin user labels are localized; device metadata is no longer displayed.
- Cooldown and action controls are vertically centred within the confirmed-user information row.
- Routine playback and queue actions use their local section feedback instead of also displaying the global floating loading notification. The global notification remains for Admin login/navigation loading.
- Public song submission now hides the song and artist fields while the request is in progress, disables the submit button, and uses a client-side duplicate-submission guard. Fields return after completion; on failure, entered values are preserved for retry.


## v1.9.3 UI and interaction corrections
- Admin confirmed and pending user cards share the same three-column geometry: user details on the left, the centered `Ожидание` column in the same fixed position, and action buttons on the right.
- Pending and confirmed user action buttons use matching square dimensions (50 px desktop, responsive reductions on narrow screens).
- The Admin `Снять ожидание / блокировку` action is enabled for either an active cooldown or temporary ban; the backend now clears both `cooldownUntil` and `bannedUntil`.
- Public and Admin song requests create a temporary semi-transparent pending queue card immediately after submission.
- Song and artist inputs are locked during submission, and submit buttons are disabled with a client-side duplicate-request guard.
- Admin song-request feedback is displayed inside the song-request form rather than the Queue panel.
- On success, temporary pending cards are replaced by server queue data and fields are cleared. On failure, temporary cards are removed and original input values remain for retry.


## v1.9.4.6 notification system
- Restored a global overlay notification panel on both Public Queue and Admin pages.
- Notifications cascade newest-first, with a maximum of four visible entries.
- Loading notices remain until cleared by their operation; success notices expire after four seconds; errors remain until dismissed or replaced.
- Repeated updates with the same message key replace that notification rather than creating duplicates.
- User-card-specific action feedback remains attached to its own user card; pending-song queue cards remain separate client-side optimistic UI elements.
- Updated public and Admin document titles to v1.9.4.6.


## v1.9.4.6 hotfix

- Added the missing Admin `unlocked()` panel-switching function.
- A previously rejected username can be reused during rename; account relationship history is retained where possible.
- Self-rename now preserves the active guest session, synchronizes the stored/input name, and ignores stale heartbeat/state responses sent under the previous name.
- Global notifications are positioned near the centre of the screen.

Apply the frontend files to GitHub Pages and replace `Code.gs` in the existing Apps Script project, then deploy a new Apps Script version. No spreadsheet reset or migration is required.


## v1.9.4.6 hotfix
- Declared queueDragActive to prevent the Admin refresh ReferenceError.
- Moved global notifications to top: 75%.
- Added cache-busting query versions to the shared stylesheet and Admin script.


## v1.9.4.6 — Страница Очередей
- Добавлена отдельная страница `queue.html` — только текущая композиция, статус воспроизведения и список очереди.
- Страница открыта для просмотра без входа, подтверждения имени и возможности менять порядок или отправлять заявки.
- В нижней навигации добавлена ссылка «Страница Очередей» слева от панели ведущего.
- Исправлена гонка heartbeat при переименовании пользователя: перед сменой имени клиент дожидается незавершённого heartbeat, а ответ со старой идентичностью не может завершить новую сессию.
- Повторное использование ранее отклонённого имени очищает все совпадающие исторические записи Denied, но по-прежнему блокируется при наличии любого активного совпадения.
- Обновлены cache-busting версии CSS и JavaScript.
- Сохранены изменения v1.9.4.2, включая уведомления на позиции 75% экрана и исправления Admin UI.


## v1.9.4.6 — Navigation and login-notice hotfix
- Global notifications are positioned at 25% from the top of the viewport.
- The guest login progress notification is cleared immediately after a successful server response.
- Restored consistent three-way bottom navigation on all three pages: Public panel (left), Queue page (centre), Admin panel (right).
- Added clearer Admin state-response validation and automatic return to login when the backend reports an expired Admin session.
- Updated cache-busting version on CSS and JavaScript references.


## v1.9.4.6
- Restored Admin queue and history rendering helpers, including queue controls and history actions.
- Moved global notifications to 20% from the top of the viewport.


## v1.9.4.8 Admin UI hotfix
- Login progress notice is cleared as soon as authentication succeeds, before the Admin data refresh completes.
- Admin song requests now show a temporary pending song card in the queue, matching the public request flow; inputs remain locked while submitting and retain their values on failure.
- History actions use refreshed SVG icons (play, hide, delete); queue action icons are unchanged.
- Removed the artificial pending-user cooldown/"Ожидание" column.
- Re-aligned confirmed-user cooldown and action controls.
- Removed the unwanted internal scrollbars from pending and confirmed user lists.
- No Apps Script backend changes; playback logic is unchanged.


## v1.9.4.9 Admin action hotfix
- User-management mutations now run through a single FIFO queue, preventing overlapping changes and making cooldown/ban removal reliable when multiple user actions are pending.
- History playback is serialized: only one historical song can be queued at a time; all history action buttons are temporarily disabled during the operation.
- The global "Добавляем песню в очередь…" notice is cleared as soon as the play request completes, before the subsequent state refresh.
- Confirmed-user cooldown display is positioned at approximately 40% of the card width; cooldown action icon buttons are centered.
- History action buttons now have distinct play/hide/delete colors.
- Playback engine and Apps Script backend are unchanged.


# KaraLoki v1.9.5

## Included changes

### Retained from the accumulated v1.9.4.9 work
- User-management actions are serialized through a shared FIFO queue.
- History replay requests are serialized and history action buttons are disabled while replay is in progress.
- Loading notification for history replay clears when the server action completes, without waiting for state refresh.
- Confirmed-user cooldown is positioned around 40% across the card; action icons are centered.
- History play/hide/delete buttons retain distinct colors.

### History page
- Clear History button moved to the right side of the heading, immediately before the count.
- Each history record shows its played/skipped timestamp.
- Played/replayed statuses use green bubbles; skipped uses yellow; other results have distinct neutral/warning treatment.
- Replaying a history item highlights the original row purple while sending, then green for approximately 3.2 seconds after the server accepts it.
- The original history row remains in its original position. When the replay is later completed or skipped, the backend creates a separate new history event.
- Bottom navigation links are styled as pill buttons on all three pages.

### Song request confirmation
- The temporary song card exists only on the page where the request was submitted.
- It remains visible after the add endpoint acknowledges the request.
- The Apps Script add response now returns the committed Queue row ID.
- The submitting page polls state until that exact ID appears in its database-backed queue/current/history data, then replaces the temporary card with the real row.
- The Admin request form unlocks immediately after database confirmation, not after an arbitrary delay or unrelated refresh.
- Public request form follows the same confirmation rule; its normal user cooldown still applies after a successful request.
- Ambiguous network timeouts are reconciled against the queue before treating the request as failed, reducing duplicate submissions.

## Deployment
This release includes an Apps Script optimization in `google-apps-script/Code.gs` for Admin state assembly. Replace the existing Apps Script source with this version and deploy a new version of the web app. Then upload the frontend files to GitHub Pages. Keep the existing spreadsheet and script properties; no sheet reset or data migration is required.


## v1.9.5.1 fixes
- Admin and guest song-request confirmation polling is bounded, so forms cannot remain locked indefinitely when state refreshes fail or lag.
- Successful admin rejection removes the pending card immediately after the server acknowledges the action; the next state refresh reconciles the lists.
- Pending and accepted user lists scroll vertically with visible scrollbars while horizontal overflow remains hidden (preventing the duplicate horizontal scrollbar).


## v1.9.5.4.2 — guest PIN challenge and login loading fixes

- Guest PIN challenges are now stored independently by unique nonce, so a second tab or login attempt no longer overwrites the first challenge.
- PIN setup validates the matching username/challenge and only consumes the challenge after successful proof verification.
- Failed PIN login consumes only its own challenge; the guest client automatically requests a fresh challenge after an expired or invalid challenge so the user can retry without returning to the name screen.
- Login notifications are cleared when their associated step completes or the screen changes; stale name/PIN loading notices no longer remain on the pending or public page.
- PIN setup uses operation-specific wording ("Создаём PIN-код…").
- The existing full-screen loading animation starts immediately when the user submits a PIN, remains visible during verification and queue initialization, and is dismissed on completion or error.
- Updated page titles and cache-busting tokens to v1.9.5.4.2.

**Deployment:** Upload the frontend files and replace the Apps Script `Code.gs`, then deploy a new Web App version. Preserve the live Apps Script `/exec` URL in `js/config.js`.


## v1.9.5.5 — last stable baseline

- PIN creation and PIN verification now use only the full-screen loading overlay; the duplicate global loading notification is cleared when PIN submission begins. Error notifications remain available when authentication fails.
- The login loading overlay now has explicit ownership by the authentication flow. Ordinary queue renders and background refreshes cannot dismiss it while PIN authentication or the post-login queue initialization is still in progress.
- The welcome overlay remains visible while the authenticated public page is initialized, preventing the previous page from flashing briefly before the welcome transition completes.
- The pending-approval page now shows one useful explanation: “Ваша заявка отправлена. Вы сможете заказывать песни после подтверждения ведущим.” Redundant pending success notifications are suppressed.
- Admin icon buttons have stronger background contrast, a clearer border and subtle elevation; hover, keyboard-focus and pressed states are more visible while preserving each action’s existing color semantics and compact sizing.
- Corrected the README and Apps Script header version labels; all page titles and cache-busting tokens now identify v1.9.6.

**Deployment:** This was the previous stable release. v1.9.6 supersedes its authentication/session and device-tracking architecture.


## v1.9.6 — session and identity migration
- Removed device ID generation, client metadata submission, device records, device grouping and device display. The migration removes the legacy `Devices` sheet and `clientInfo` session column; the remaining references exist only inside the migration code to safely retire old data.
- Guest accounts now support multiple independent sessions. Each browser has its own token; logging out revokes only that browser's session. Returning an account to Pending or resetting its PIN revokes every session for that account.
- Remembered Guest sessions remain valid until logout, PIN reset or return-to-Pending. Unchecked sessions are held in `sessionStorage` and naturally disappear when the browser session ends.
- Admin sessions no longer expire after 12 hours of inactivity. Admin Remember Me still controls `localStorage` versus `sessionStorage` persistence.
- Removed only the Admin **Log out user** control and its backend action. Timeout (30 minutes), cooldown controls, Return to Pending and PIN reset remain.
- Admin Users lists now show Last activity rather than device details. Existing Queue, History, Users and Settings pages remain; no Database tab was added.
- Existing accounts receive immutable `accountId` values. New additional-account registration is initiated from an authenticated account; the new account receives its own PIN, status and sessions. `AccountLinks` records the submitting account's immutable ID. The attribution is server-bound to the active primary-account session.
- Existing account names, statuses and PIN salts/hashes are preserved. Legacy accounts without a PIN cannot self-claim it; Admin must reset their PIN first. Cooldowns/temporary-ban timestamps and song History are cleared as authorized. Queue data is preserved.
- `setupKaraLoki()` applies a guarded one-time migration: adds account/session columns and `AccountLinks`, assigns account IDs, preserves existing session tokens, clears cooldown fields and History rows, removes legacy device metadata and sets the migration marker. Re-running it does not repeat the destructive cleanup.

**Deployment and migration:** Upload the frontend files, replace `Code.gs`, and deploy a new Apps Script Web App version. Preserve your actual `/exec` URL in `js/config.js`. Then run `setupKaraLoki()` once from the Apps Script editor. It will preserve Users/PINs/statuses and Queue, while clearing History/cooldowns and retiring device records. Do not manually delete columns or sheets before running it.


## v1.9.8.1 — two-stage performance flow

- Added per-song duration input (default 03:00; accepted range 01:00–20:00).
- Added fixed two-minute preparation and requested-duration performance phases.
- Fixed the Guest request form structure and restored the compact two-row layout. The test arrangement places Performer Count on the left and Duration on the right; Song Name and Artist remain side by side above.
- Preparation and completion actions now share the same header position on Guest, Queue, and Admin pages and are mutually exclusive by playback phase. Guest actions remain requester-only; Admin actions use the Admin session.
- Queue page now requires the Admin PIN only (no username). Its authenticated session is tab-scoped, has no inactivity timeout while the page remains open, and is cleared when the tab session ends. Queue actions are authorized by the backend using the resulting Admin session token.
- Moved Autoplay, Event Mode, and order availability into Admin Settings. They remain independently controlled; no separate Pause or Skip playback buttons are exposed.
- Event Mode remains timer-free; Admin queue Play interrupts the current song and returns the previous song to the front of the queue.
- Missed preparation advances automatically and is recorded as Missed for previous-list recovery.

Before deployment, restore your actual Apps Script `/exec` URL in `js/config.js`. Deploy the included Code.gs as a new Apps Script Web App version. No migration or setup rerun is intended for this release.
