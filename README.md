# Play Unavailable

A Spicetify extension that makes greyed-out and unavailable Spotify tracks play seamlessly right inside Spotify's normal bottom Playbar — just like any regular track, with no floating popup window.

## Features

- **Native Bottom Playbar Playback**: Plays unavailable tracks directly through Spotify's main bottom Playbar with album cover art, clickable title/artist, circular Play/Pause, Previous/Next track controls, live progress bar scrubbing, Spacebar shortcut, and native Spotify Volume/Mute slider sync.
- **Automatic Detection & Un-greying**: Scans playlists, albums, and Liked Songs for unavailable/country-restricted tracks (`isPlayable === false`), restores visual clarity, and lets you click **▶ Play**, click the row Play button, double-click the row, click **▶ Play** on unavailable track pages, or choose **Play Unavailable Track** in the right-click context menu.
- **Smart Dual Source Resolution**:
  1. Checks if a playable release of the same song exists elsewhere on Spotify and plays it natively when available.
  2. Otherwise matches the best official YouTube audio source across Piped & Invidious providers (`Emino - LouisXV`, etc.), plays it cleanly in the background, and automatically advances to the next track in your playlist or album when finished.
- **Hands Off Back & Forth**: Clicking a normal Spotify song immediately restores Spotify's native player cleanly.

## Installation via Spicetify Marketplace

1. Open **Marketplace** in Spotify → **Extensions**.
2. Search for **Play Unavailable**.
3. Click **Install** and reload Spotify.
