# Play Unavailable

A Spicetify extension that makes greyed-out and unavailable Spotify tracks playable directly inside Spotify.

## Features

- **Automatic Detection**: Scans playlists, albums, and Liked Songs for unavailable/country-restricted tracks (`isPlayable === false`), restores visual clarity, and adds an interactive **▶ Play** badge.
- **Click, Double-Click, Track Page, or Context Menu**:
  - Click the row's **Play** button or **▶ Play** badge.
  - Double-click any greyed-out track row.
  - Click **▶ Play Unavailable Track** on unavailable `/track/...` pages.
  - Right-click (or `...` menu) → **Play Unavailable Track**.
- **Smart Dual Playback**:
  1. Checks if a playable release of the same song exists elsewhere on Spotify and plays it natively when available.
  2. Otherwise matches the best official YouTube audio/video across multiple CORS-friendly Piped & Invidious providers and plays it in an in-app **Spotify-themed Mini-Player**.
- **In-App Mini-Player Controls**:
  - Switch between **Video Mode** and **Compact Audio Mode**.
  - Seek bar, play/pause, persistent volume & mute controls.
  - Alternative match switcher (`‹` / `›`) + auto-fallback if an upload restricts embedding.
  - **Playlist & Album Auto-Advance**: Automatically continues to the next playable or unplayable track in your playlist/album when the song ends.
  - Automatically pauses native Spotify playback while active (and pauses itself when you resume Spotify).

## Installation via Spicetify Marketplace

1. Open **Marketplace** in Spotify → **Extensions**.
2. Search for **Play Unavailable**.
3. Click **Install** and reload Spotify.
