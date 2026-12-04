# KaraLoki v1.9.9.1

## Fixes
- Matched the Admin song-duration field placement to the Guest form, including mobile layout.
- Made all three mobile footer navigation targets equal in width and height.
- Added digit-replacement editing to the Admin request cooldown (М:СС) field, preserving the colon and allowing cursor-based replacement, Backspace/Delete, and validated paste.
- Preserved the Public Queue's independent host controls after a guest starts a song; playback permissions remain: Public Queue/Admin can control any active song, while Guest can control only a song whose requester matches the logged-in guest.
- Kept already-applied/stale playback transitions as synchronization outcomes rather than routine user-facing errors. Server-side validation remains enabled.
- Retained silent optimistic playback and failure-only notifications from v1.9.9.
- Confirmed the stray literal \\n is absent from all three page headers.

## Deployment
Replace the GitHub Pages files and deploy `google-apps-script/Code.gs` as a new Apps Script deployment version.
