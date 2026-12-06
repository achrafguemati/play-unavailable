# Play Unavailable

A Spicetify extension that makes greyed-out and unavailable Spotify tracks look and play just like normal Spotify songs — with subtle availability badges, Queue Next-Up syncing, and default bottom Playbar controls.

## Features

- **Clear Availability Indicator**: Marks unavailable tracks across playlists, albums, Liked Songs, Queue, and the bottom Playbar with a subtle green play-circle badge (`Unavailable on Spotify • Playable via Play Unavailable`).
- **Queue "Next from" Sync**: Automatically shows upcoming unavailable songs in the right-hand Queue panel (**Now playing** and **Next from**), and lets you click them straight from the Queue.
- **100% Default Bottom Playbar**: Normal Spotify tracks play untouched; unavailable tracks drive Spotify's default Playbar layout (clickable cover art & artist links, Save to Liked Songs toggle, Play/Pause, Previous/Next, progress scrubbing, Repeat One/Context, Volume/Mute, and Spacebar).
- **Ad-Resilient Audio Fallback**: Prefers clean, ad-free audio through a proxied YouTube audio stream, and starts the video fallback muted. If a preroll ad still appears, the extension stays muted and rides it out instead of skipping the real song.
- **Correct Liked Songs & Context Play**: The Play button, queue, skips and Playbar state now follow Spotify's real Liked Songs context, so context Play starts the first track instead of flash-skipping greyed-out rows.
- **Always-Fresh Availability**: Catalog/market changes are picked up automatically (availability refreshes every 10 minutes) so newly playable or unavailable tracks behave correctly.
- **Full Long-Playlist & Liked Songs Support**: Scans virtualized rows smoothly down to the bottom of large playlists and paginates all Liked Songs & albums.

## Installation via Spicetify Marketplace

1. Open **Marketplace** in Spotify → **Extensions**.
2. Search for **Play Unavailable**.
3. Click **Install** and reload Spotify.
