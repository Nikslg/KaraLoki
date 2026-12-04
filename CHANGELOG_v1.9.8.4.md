# KaraLoki v1.9.8.4 Changelog

## Admin layout and settings
- Removed the Admin Resume/Pause icon, its divider, and the associated playback-control strip. The original vertical gap between Admin navigation and the song-request panel is retained. Autoplay is controlled only in Settings.
- Renamed `Автоплей` to `Автоматическое воспроизведение`.
- Settings checkboxes and duration fields are now drafts: they update locally and are committed together only by `Сохранить настройки`. Failed saves restore the last server-confirmed values.
- Event Mode and order availability remain independent settings.

## Event Mode song selection
- The existing Admin Play action now calls the dedicated Event Mode start action while Event Mode is enabled.
- Selecting a queued song makes it current immediately, bypasses preparation and confirmation, and keeps the timer/autoplay inactive.
- The previous current song is returned to the front of the queue, and the selected song is removed from its former queue position. Another queued song can be selected at any time while Event Mode remains enabled.

## Request form and responsive layout
- Performer Count remains compact and left-aligned; Duration is left-aligned beneath its label with a compact input. The same layout is used on Guest and Admin pages.
- Existing mobile form dimensions are preserved; the form stacks cleanly on narrow screens.
- Bottom navigation retains its three original positions, with each label centered inside its own button.

## Now Playing and notifications
- Reserved space for phase controls keeps the Now Playing header height stable when Event Mode hides those controls.
- Global notifications moved from 22% to 25% viewport height without changing horizontal alignment or animation.

## Deployment
- Replace the frontend files from this archive on GitHub Pages.
- Replace Apps Script `Code.gs` with the included standalone file and deploy a new Web App version using the existing deployment. Keep the existing `/exec` URL in `js/config.js`.
- No setup or migration function needs to be run.
