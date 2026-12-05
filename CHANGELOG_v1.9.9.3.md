# KaraLoki v1.9.9.3

## Playback synchronization fix
- Public Queue now discards state reads that began before a newer playback transition.
- Public Queue does not apply polling results while a local playback action is pending.
- Cross-tab optimistic playback updates temporarily suspend polling reconciliation; a confirmed broadcast replaces the pending state.
- If a tab disappears before confirmation, the pending guard expires and a fresh server read reconciles the page.
- A successful or failed local playback action waits for any older refresh to finish, then requests authoritative server state.
- Playback buttons remain governed by the current song and phase; no permission rules were broadened.

## Retained fixes
- Public Queue playback controls wrapper remains visible; individual buttons remain state-driven.
- Admin Users mobile layout and PIN credential consistency handling from v1.9.9.2 are retained.
- Name + four-digit PIN authentication and host-initiated PIN reset remain unchanged.
- Only the current release changelog is included.

## Validation notes
- JavaScript syntax, targeted stale-state assertions, and ZIP integrity are checked.
- Live browser, deployed Apps Script and multi-device testing remain necessary in the party environment.
