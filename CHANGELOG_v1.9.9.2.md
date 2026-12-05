# KaraLoki v1.9.9.2

## Fixes
- Restored Public Queue playback controls by removing the permanently hidden parent wrapper; individual controls remain state-driven.
- Fixed guest PIN challenge handling for incomplete credentials: a confirmed account with missing or partial PIN data is directed to PIN setup instead of being blocked before the PIN page.
- Added a dedicated mobile layout for Admin > Users: user details stack naturally, text wraps at word boundaries, cooldown information gets its own row, and action buttons use a compact three-column grid.
- Normalized Admin mobile footer navigation into equal-width controls.

## Retained behaviour
- Existing name + four-digit PIN login model.
- Existing host-initiated PIN reset.
- Existing account status, account identity, cooldown and history are preserved when an incomplete PIN is re-established.
- Existing desktop Admin Users layout is retained.
- Existing cooldown digit-replacement editor remains enabled.

## Validation notes
- Source-level syntax and archive-integrity checks are included in this release validation.
- Live browser, deployed Apps Script and multi-device testing must still be performed in the actual party environment.
