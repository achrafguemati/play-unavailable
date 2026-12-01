// NAME: Play Unavailable
// AUTHOR: achrafguemati
// DESCRIPTION: Make greyed-out and unavailable Spotify tracks play seamlessly right through Spotify's native bottom Playbar.

(function PlayUnavailable() {
  if (window.__playUnavailableRegistered) return;
  window.__playUnavailableRegistered = true;

  const VERSION = "1.1.0";
  const TRACK_URI_RE = /^spotify:track:([A-Za-z0-9]{22})$/;
  const TRACK_DEFS = ["getTrack", "queryTrack", "fetchTrack", "track"];
  const SEARCH_DEFS = ["searchDesktop", "searchModalResults", "searchTracks"];

  const PIPED_INSTANCES = [
    "https://api.piped.private.coffee",
    "https://pipedapi.ducks.party",
  ];
  const INVIDIOUS_INSTANCES = [
    "https://yt.chocolatemoo53.com",
    "https://inv.nadeko.net",
  ];

  const POSITIVE_MARKERS = [
    "official music video",
    "official video",
    "official audio",
    "music video",
    "clip officiel",
    "video officiel",
    "officiel",
    "audio officiel",
    "videoclip",
    "video clip",
    "official lyric",
    "lyrics",
    "paroles",
    "vevo",
    "topic",
  ];

  const PENALTY_MARKERS = [
    "cover",
    "karaoke",
    "instrumental",
    "nightcore",
    "slowed",
    "reverb",
    "sped up",
    "8d audio",
    "reaction",
    "review",
    "tutorial",
    "piano",
    "guitar",
    "violin",
    "drum",
    "remix",
    "bootleg",
    "mashup",
    "live",
    "concert",
    "festival",
    "teaser",
    "trailer",
    "snippet",
    "ringtone",
    "shorts",
    "#shorts",
  ];

  const ICON_PLAY =
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M3 1.713a.7.7 0 0 1 1.05-.607l10.89 6.288a.7.7 0 0 1 0 1.212L4.05 14.894A.7.7 0 0 1 3 14.288z"></path></svg>';
  const ICON_PAUSE =
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M2.7 1a.7.7 0 0 0-.7.7v12.6a.7.7 0 0 0 .7.7h2.6a.7.7 0 0 0 .7-.7V1.7a.7.7 0 0 0-.7-.7H2.7zm8 0a.7.7 0 0 0-.7.7v12.6a.7.7 0 0 0 .7.7h2.6a.7.7 0 0 0 .7-.7V1.7a.7.7 0 0 0-.7-.7h-2.6z"></path></svg>';
  const ICON_PREV =
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M3.3 1a.7.7 0 0 1 .7.7v5.15l9.95-5.744a.7.7 0 0 1 1.05.606v12.575a.7.7 0 0 1-1.05.607L4 9.149V14.3a.7.7 0 0 1-.7.7H1.7a.7.7 0 0 1-.7-.7V1.7a.7.7 0 0 1 .7-.7h1.6z"></path></svg>';
  const ICON_NEXT =
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M12.7 1a.7.7 0 0 0-.7.7v5.15L2.05 1.107A.7.7 0 0 0 1 1.712v12.575a.7.7 0 0 0 1.05.607L12 9.149V14.3a.7.7 0 0 0 .7.7h1.6a.7.7 0 0 0 .7-.7V1.7a.7.7 0 0 0-.7-.7h-1.6z"></path></svg>';

  const trackCache = new Map();
  const metadataCache = new Map();

  let contextMenuRegistered = false;
  let routeListenerAttached = false;
  let playerSyncAttached = false;
  let barUi = null;
  let ytHost = null;
  let ytFrame = null;
  let ytReady = false;
  let ytPlaying = false;
  let ytCurrentTime = 0;
  let ytDuration = 0;
  let lastVolume = -1;
  let lastMuted = null;
  let volumeSyncTimer = null;
  let lastYtStartAt = 0;
  let msgSeq = 1;
  let activeSession = null;
  let readyRetryTimer = null;
  let errorFallbackTimer = null;
  let isSeeking = false;

  function notify(msg, isError = false) {
    try {
      Spicetify.showNotification(msg, isError);
    } catch {
      console[isError ? "error" : "log"]("[play-unavailable]", msg);
    }
  }

  function isTrackUri(uri) {
    return typeof uri === "string" && TRACK_URI_RE.test(uri);
  }

  function normalizeText(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[\[\(][^\]\)]*(?:feat|ft|with|official|audio|video|remaster|version|clean|explicit)[^\]\)]*[\]\)]/gi, " ")
      .replace(/[^a-z0-9\u0600-\u06ff\u0400-\u04ff]+/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function cleanTitleForQuery(title) {
    return String(title || "")
      .replace(/\s*[\[\(](?:feat\.?|ft\.?|with)\s+[^\]\)]+[\]\)]/gi, "")
      .replace(/\s+-\s+(?:remaster(?:ed)?|single version|album version|explicit|clean).*$/i, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function formatSeconds(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, "0")}`;
  }

  function getStyles() {
    return `
      [data-pu-unplayable="true"] > div,
      [data-pu-unplayable="true"] .main-trackList-trackListRow {
        opacity: 1 !important;
      }
      [data-pu-unplayable="true"] img {
        filter: none !important;
        opacity: 1 !important;
      }
      [data-pu-unplayable="true"] .main-trackList-rowMainContentTitle,
      [data-pu-unplayable="true"] [class*="rowTitle"] {
        color: var(--spice-text, #ffffff) !important;
      }
      [data-pu-unplayable="true"] .main-trackList-rowImagePlayButton {
        pointer-events: auto !important;
        cursor: pointer !important;
        opacity: 1 !important;
      }
      [data-pu-unplayable="true"]:hover .main-trackList-rowImagePlayButton {
        color: #1ed760 !important;
      }
      .pu-row-badge {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        margin-right: 10px;
        padding: 3px 9px;
        border-radius: 999px;
        border: 1px solid rgba(30, 215, 96, 0.45);
        background: rgba(30, 215, 96, 0.14);
        color: #1ed760;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.03em;
        cursor: pointer;
        line-height: 1.4;
        flex-shrink: 0;
        transition: background 120ms ease, transform 120ms ease, border-color 120ms ease;
      }
      .pu-row-badge:hover {
        background: rgba(30, 215, 96, 0.28);
        border-color: #1ed760;
        transform: translateY(-1px);
      }
      .pu-row-badge.pu-active {
        background: #1ed760;
        color: #000000;
      }
      .pu-trackpage-btn {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        height: 44px;
        padding: 0 18px;
        border-radius: 999px;
        border: none;
        background: #1ed760;
        color: #000000;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        margin-left: 12px;
        transition: transform 120ms ease, background 120ms ease;
      }
      .pu-trackpage-btn:hover {
        background: #3be477;
        transform: scale(1.03);
      }
      .pu-yt-host {
        position: fixed;
        right: 0;
        bottom: 0;
        width: 320px;
        height: 180px;
        opacity: 1;
        pointer-events: none;
        z-index: -1;
        overflow: hidden;
      }
      .pu-yt-host iframe {
        width: 320px;
        height: 180px;
        border: 0;
      }
      body.pu-active-bar .main-nowPlayingBar-left > :not(.pu-nowplaying) {
        display: none !important;
      }
      body.pu-active-bar .main-nowPlayingBar-center > :not(.pu-player-controls) {
        display: none !important;
      }
      .pu-nowplaying,
      .pu-player-controls {
        display: none;
      }
      body.pu-active-bar .pu-nowplaying {
        display: flex;
        align-items: center;
        gap: 12px;
        min-width: 0;
        padding-left: 8px;
      }
      body.pu-active-bar .pu-player-controls {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        width: 100%;
        gap: 6px;
      }
      .pu-np-cover {
        width: 56px;
        height: 56px;
        border-radius: 4px;
        object-fit: cover;
        background: #282828;
        flex-shrink: 0;
      }
      .pu-np-info {
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .pu-np-title {
        font-size: 14px;
        font-weight: 500;
        color: var(--spice-text, #ffffff);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        cursor: pointer;
        text-decoration: none;
      }
      .pu-np-title:hover {
        text-decoration: underline;
      }
      .pu-np-artist {
        font-size: 12px;
        color: var(--spice-subtext, #b3b3b3);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .pu-np-extras {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        margin-left: 4px;
        opacity: 0.75;
        transition: opacity 120ms ease;
      }
      .pu-np-extras:hover {
        opacity: 1;
      }
      .pu-np-chip {
        border: none;
        background: transparent;
        color: var(--spice-subtext, #b3b3b3);
        font-size: 12px;
        cursor: pointer;
        padding: 2px 5px;
        border-radius: 4px;
        line-height: 1;
      }
      .pu-np-chip:hover:not(:disabled) {
        color: #ffffff;
        background: rgba(255, 255, 255, 0.1);
      }
      .pu-np-chip:disabled {
        opacity: 0.35;
        cursor: default;
      }
      .pu-np-match {
        font-size: 11px;
        color: var(--spice-subtext, #b3b3b3);
        font-variant-numeric: tabular-nums;
      }
      .pu-pc-buttons {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 16px;
      }
      .pu-pc-icon {
        width: 32px;
        height: 32px;
        border: none;
        background: transparent;
        color: var(--spice-subtext, #b3b3b3);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        border-radius: 50%;
        transition: color 100ms ease, transform 100ms ease;
      }
      .pu-pc-icon:hover:not(:disabled) {
        color: var(--spice-text, #ffffff);
      }
      .pu-pc-icon:disabled {
        opacity: 0.35;
        cursor: default;
      }
      .pu-pc-play {
        width: 32px;
        height: 32px;
        border-radius: 50%;
        border: none;
        background: var(--spice-text, #ffffff);
        color: #000000;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: transform 80ms ease;
      }
      .pu-pc-play:hover {
        transform: scale(1.06);
      }
      .pu-pc-progress-row {
        display: flex;
        align-items: center;
        gap: 8px;
        width: 100%;
      }
      .pu-pc-time {
        min-width: 36px;
        font-size: 11px;
        color: var(--spice-subtext, #b3b3b3);
        font-variant-numeric: tabular-nums;
        text-align: center;
      }
      .pu-pc-bar {
        position: relative;
        flex: 1;
        height: 12px;
        display: flex;
        align-items: center;
        cursor: pointer;
      }
      .pu-pc-track {
        position: relative;
        width: 100%;
        height: 4px;
        border-radius: 2px;
        background: rgba(255, 255, 255, 0.3);
        overflow: visible;
      }
      .pu-pc-fill {
        position: relative;
        height: 100%;
        width: 0%;
        border-radius: 2px;
        background: var(--spice-text, #ffffff);
      }
      .pu-pc-bar:hover .pu-pc-fill {
        background: #1ed760;
      }
      .pu-pc-thumb {
        position: absolute;
        right: -6px;
        top: 50%;
        transform: translateY(-50%);
        width: 12px;
        height: 12px;
        border-radius: 50%;
        background: #ffffff;
        box-shadow: 0 2px 4px rgba(0, 0, 0, 0.5);
        opacity: 0;
        transition: opacity 100ms ease;
      }
      .pu-pc-bar:hover .pu-pc-thumb {
        opacity: 1;
      }
    `;
  }

  function injectStyles() {
    if (document.getElementById("pu-styles")) return;
    const style = document.createElement("style");
    style.id = "pu-styles";
    style.textContent = getStyles();
    document.head.appendChild(style);
  }

  function extractArtistsFromGraphQL(trackObj) {
    const names = [];
    const pushName = (n) => {
      if (n && !names.includes(n)) names.push(n);
    };
    const arrays = [
      trackObj?.artists?.items,
      trackObj?.firstArtist?.items,
      trackObj?.otherArtists?.items,
    ];
    for (const arr of arrays) {
      if (!Array.isArray(arr)) continue;
      for (const a of arr) pushName(a?.profile?.name || a?.name);
    }
    return names;
  }

  function extractCoverFromGraphQL(trackObj) {
    const sources =
      trackObj?.albumOfTrack?.coverArt?.sources ||
      trackObj?.visualIdentity?.squareCoverImage?.image?.data?.sources ||
      [];
    return sources[0]?.url || "";
  }

  async function getTrackMetadata(uri) {
    const cached = metadataCache.get(uri) || {};
    const defs = Spicetify?.GraphQL?.Definitions;
    const loader = Spicetify?.Platform?.GraphQLLoader;

    if (loader && defs) {
      for (const name of TRACK_DEFS) {
        const def = defs[name];
        if (!def) continue;
        try {
          const res = await loader(def, { uri });
          const data = res?.data || res;
          const t = data?.trackUnion || data?.track || data?.trackV2 || data?.track_v2;
          if (!t) continue;
          const artists = extractArtistsFromGraphQL(t);
          const merged = {
            uri,
            name: t.name || cached.name || "",
            artists: artists.length ? artists : cached.artists || [],
            album: t.albumOfTrack?.name || cached.album || "",
            albumUri: t.albumOfTrack?.uri || cached.albumUri || "",
            durationMs: Number(t.duration?.totalMilliseconds) || cached.durationMs || 0,
            cover: extractCoverFromGraphQL(t) || cached.cover || "",
            playable: t.playability ? Boolean(t.playability.playable) : cached.playable,
            reason: t.playability?.reason || cached.reason || "",
          };
          metadataCache.set(uri, merged);
          if (typeof merged.playable === "boolean") {
            const prev = trackCache.get(uri) || {};
            trackCache.set(uri, { ...prev, isPlayable: merged.playable });
          }
          return merged;
        } catch {}
      }
    }

    return {
      uri,
      name: cached.name || "",
      artists: cached.artists || [],
      album: cached.album || "",
      albumUri: cached.albumUri || "",
      durationMs: cached.durationMs || 0,
      cover: cached.cover || "",
      playable: cached.playable,
      reason: cached.reason || "",
    };
  }

  async function findPlayableSpotifyMatch(meta) {
    if (!meta?.name) return null;
    const defs = Spicetify?.GraphQL?.Definitions;
    const loader = Spicetify?.Platform?.GraphQLLoader;
    if (!defs || !loader) return null;

    const searchDefName = SEARCH_DEFS.find((k) => Boolean(defs[k]));
    if (!searchDefName) return null;

    const targetTitle = normalizeText(cleanTitleForQuery(meta.name));
    const primaryArtist = normalizeText(meta.artists?.[0] || "");
    if (!targetTitle) return null;

    const q = [cleanTitleForQuery(meta.name), meta.artists?.[0] || ""].filter(Boolean).join(" ");
    try {
      const res = await loader(defs[searchDefName], {
        searchTerm: q,
        offset: 0,
        limit: 8,
        numberOfTopResults: 4,
        includeAudiobooks: false,
        includePreReleases: false,
        includeAuthors: false,
        includeArtists: false,
        includePlaylists: false,
        includeAlbums: false,
        includePodcasts: false,
        includeEpisodes: false,
        includeUsers: false,
      });
      const items = res?.data?.searchV2?.tracksV2?.items || [];
      for (const entry of items) {
        const d = entry?.item?.data;
        if (!d?.uri || d.uri === meta.uri || !isTrackUri(d.uri)) continue;
        if (d.playability && d.playability.playable === false) continue;

        const candTitle = normalizeText(cleanTitleForQuery(d.name || ""));
        const candArtists = (d.artists?.items || []).map((a) => normalizeText(a?.profile?.name || ""));
        const candDur = Number(d.duration?.totalMilliseconds) || 0;

        const titleMatch =
          candTitle === targetTitle ||
          (targetTitle.length >= 4 && (candTitle.includes(targetTitle) || targetTitle.includes(candTitle)));
        const artistMatch =
          !primaryArtist ||
          candArtists.some((a) => a === primaryArtist || a.includes(primaryArtist) || primaryArtist.includes(a));
        const durOk =
          !meta.durationMs || !candDur || Math.abs(candDur - meta.durationMs) <= 15000;

        if (titleMatch && artistMatch && durOk) {
          return { uri: d.uri, name: d.name };
        }
      }
    } catch {}
    return null;
  }

  function extractYouTubeId(urlOrId) {
    if (!urlOrId) return null;
    if (/^[A-Za-z0-9_-]{11}$/.test(urlOrId)) return urlOrId;
    const m = String(urlOrId).match(/(?:v=|\/embed\/|youtu\.be\/)([A-Za-z0-9_-]{11})/);
    return m ? m[1] : null;
  }

  async function fetchJsonWithTimeout(url, timeoutMs = 4500) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function searchPiped(baseUrl, query) {
    const data = await fetchJsonWithTimeout(
      `${baseUrl}/search?q=${encodeURIComponent(query)}&filter=videos`
    );
    const items = Array.isArray(data?.items) ? data.items : [];
    return items
      .map((it) => {
        const videoId = extractYouTubeId(it.url);
        if (!videoId) return null;
        return {
          videoId,
          title: it.title || "",
          channel: it.uploaderName || "",
          verified: Boolean(it.uploaderVerified),
          duration: Number(it.duration) || 0,
          views: Number(it.views) || 0,
        };
      })
      .filter(Boolean);
  }

  async function searchInvidious(baseUrl, query) {
    const data = await fetchJsonWithTimeout(
      `${baseUrl}/api/v1/search?q=${encodeURIComponent(query)}&type=video`
    );
    const items = Array.isArray(data) ? data : [];
    return items
      .map((it) => {
        const videoId = extractYouTubeId(it.videoId);
        if (!videoId) return null;
        return {
          videoId,
          title: it.title || "",
          channel: it.author || "",
          verified: Boolean(it.authorVerified),
          duration: Number(it.lengthSeconds) || 0,
          views: Number(it.viewCount) || 0,
        };
      })
      .filter(Boolean);
  }

  function scoreYouTubeCandidate(cand, meta) {
    const normCandTitle = normalizeText(cand.title);
    const normChannel = normalizeText(cand.channel);
    const combined = `${normCandTitle} ${normChannel}`;
    const targetTitle = normalizeText(cleanTitleForQuery(meta.name));
    const spacelessCandTitle = normCandTitle.replace(/\s+/g, "");
    const spacelessTargetTitle = targetTitle.replace(/\s+/g, "");
    const normArtists = (meta.artists || []).map(normalizeText).filter(Boolean);
    const primaryArtist = normArtists[0] || "";
    const targetDurSec = meta.durationMs ? Math.round(meta.durationMs / 1000) : 0;

    let score = 0;

    if (cand.duration <= 0) score -= 250;
    else if (cand.duration < 45) score -= 180;
    else if (targetDurSec > 0 && targetDurSec < 480 && cand.duration > 900) score -= 140;

    if (targetTitle) {
      if (normCandTitle === targetTitle) score += 80;
      else if (
        normCandTitle.includes(targetTitle) ||
        (spacelessTargetTitle.length >= 4 && spacelessCandTitle.includes(spacelessTargetTitle))
      ) {
        score += 65;
      } else {
        const words = targetTitle.split(" ").filter((w) => w.length >= 2);
        const hits = words.filter(
          (w) => normCandTitle.includes(w) || spacelessCandTitle.includes(w)
        ).length;
        if (words.length) score += Math.round((hits / words.length) * 45);
        if (hits === 0) score -= 90;
      }
    }

    if (primaryArtist) {
      if (normChannel === primaryArtist || normChannel === `${primaryArtist}vevo` || normChannel === `${primaryArtist} topic`) {
        score += 95;
      } else if (normChannel.includes(primaryArtist)) {
        score += 65;
      } else if (normCandTitle.includes(primaryArtist)) {
        score += 35;
      } else {
        score -= 35;
      }
    }

    for (const extra of normArtists.slice(1, 3)) {
      if (combined.includes(extra)) score += 12;
    }

    if (cand.verified) score += 20;
    if (/\bvevo\b/i.test(cand.channel) || /- topic$/i.test(cand.channel)) score += 35;

    for (const marker of POSITIVE_MARKERS) {
      if (normCandTitle.includes(marker) || normChannel.includes(marker)) {
        score += marker.includes("official") || marker.includes("officiel") ? 30 : 14;
        break;
      }
    }

    for (const bad of PENALTY_MARKERS) {
      const inOriginal = targetTitle.includes(bad);
      if (!inOriginal && normCandTitle.includes(bad)) {
        score -= 65;
      }
    }

    if (targetDurSec > 0 && cand.duration > 0) {
      const diff = Math.abs(cand.duration - targetDurSec);
      if (diff <= 6) score += 35;
      else if (diff <= 22) score += 20;
      else if (diff <= 45) score += 5;
      else if (diff > 120) score -= 45;
    }

    if (cand.views > 0) {
      score += Math.min(20, Math.round(Math.log10(cand.views + 1) * 3));
    }

    return score;
  }

  async function findYouTubeCandidates(meta) {
    const cleanTitle = cleanTitleForQuery(meta.name);
    const artistsText = (meta.artists || []).slice(0, 2).join(" ");
    const query = [artistsText, cleanTitle].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    if (!query) return [];

    const tasks = [
      ...PIPED_INSTANCES.map((u) => () => searchPiped(u, query)),
      ...INVIDIOUS_INSTANCES.map((u) => () => searchInvidious(u, query)),
    ];

    const byId = new Map();
    for (let i = 0; i < tasks.length; i += 2) {
      const batch = tasks.slice(i, i + 2).map((fn) => fn().catch(() => []));
      const results = await Promise.all(batch);
      for (const list of results) {
        for (const item of list) {
          if (!byId.has(item.videoId)) {
            byId.set(item.videoId, item);
          }
        }
      }
      if (byId.size >= 5) break;
    }

    return Array.from(byId.values())
      .map((cand) => ({ ...cand, score: scoreYouTubeCandidate(cand, meta) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);
  }

  function readRowFiberInfo(row) {
    const targets = [row.firstElementChild, row].filter(Boolean);
    for (const el of targets) {
      const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
      if (!key) continue;
      let node = el[key];
      for (let depth = 0; depth < 12 && node; depth++) {
        const p = node.memoizedProps;
        if (p && typeof p.uri === "string" && isTrackUri(p.uri)) {
          return {
            uri: p.uri,
            isPlayable: typeof p.isPlayable === "boolean" ? p.isPlayable : null,
            contextUri: typeof p.contextUri === "string" ? p.contextUri : null,
            index: typeof p.index === "number" ? p.index : null,
          };
        }
        node = node.return;
      }
    }
    return null;
  }

  function extractDomTrackFallback(row) {
    const titleEl = row.querySelector(
      '.main-trackList-rowMainContentTitle, [data-testid="internal-track-link"], [class*="rowTitle"], [class*="standalone-ellipsis"]'
    );
    const artistLinks = Array.from(row.querySelectorAll('a[href^="/artist/"]'))
      .map((a) => a.textContent?.trim())
      .filter(Boolean);
    const img = row.querySelector("img");
    return {
      name: titleEl?.textContent?.trim() || "",
      artists: artistLinks,
      cover: img?.src || "",
    };
  }

  function decorateRow(row) {
    if (!row || !row.closest("main")) return;
    if (row.className?.includes("trackListHeaderRow")) return;

    const fiber = readRowFiberInfo(row);
    const playBtn = row.querySelector("button.main-trackList-rowImagePlayButton");
    const unavailableLabel = playBtn && /unavailable|not available/i.test(playBtn.getAttribute("aria-label") || "");
    const uri = fiber?.uri || row.dataset.puUri;

    if (uri && fiber) {
      const isPlayable = fiber.isPlayable;
      if (typeof isPlayable === "boolean") {
        trackCache.set(uri, {
          isPlayable,
          contextUri: fiber.contextUri,
          index: fiber.index,
        });
      }
      const domMeta = extractDomTrackFallback(row);
      if (domMeta.name || domMeta.artists.length) {
        const prev = metadataCache.get(uri) || {};
        metadataCache.set(uri, {
          ...prev,
          uri,
          name: prev.name || domMeta.name,
          artists: prev.artists?.length ? prev.artists : domMeta.artists,
          cover: prev.cover || domMeta.cover,
          playable: isPlayable !== null ? isPlayable : prev.playable,
        });
      }
    }

    const isUnplayable = (fiber && fiber.isPlayable === false) || unavailableLabel;
    if (!isUnplayable || !uri) {
      if (row.dataset.puUnplayable) {
        delete row.dataset.puUnplayable;
        delete row.dataset.puUri;
        row.querySelector(".pu-row-badge")?.remove();
      }
      return;
    }

    row.dataset.puUnplayable = "true";
    row.dataset.puUri = uri;
    if (fiber?.contextUri) row.dataset.puContext = fiber.contextUri;
    if (fiber && typeof fiber.index === "number") row.dataset.puIndex = String(fiber.index);

    if (playBtn) {
      const songTitle = metadataCache.get(uri)?.name || "unavailable track";
      playBtn.setAttribute("title", `Play ${songTitle}`);
    }

    if (!row.querySelector(".pu-row-badge")) {
      const endSection = row.querySelector(".main-trackList-rowSectionEnd");
      const targetContainer = endSection || row.querySelector(".main-trackList-rowMainContent");
      if (targetContainer) {
        const badge = document.createElement("button");
        badge.type = "button";
        badge.className = "pu-row-badge";
        badge.title = "Play unavailable song";
        badge.textContent = "▶ Play";
        if (endSection) endSection.insertBefore(badge, endSection.firstChild);
        else targetContainer.appendChild(badge);
      }
    }
  }

  function scanVisibleRows() {
    const rows = document.querySelectorAll('main [role="row"][aria-rowindex]');
    for (const row of rows) {
      decorateRow(row);
    }
    refreshRowActiveStates();
    void maybeDecorateTrackPage();
  }

  function refreshRowActiveStates() {
    const activeUri = activeSession?.meta?.uri || "";
    const badges = document.querySelectorAll(".pu-row-badge");
    for (const badge of badges) {
      const row = badge.closest('[role="row"][data-pu-uri]');
      const isActive = Boolean(activeUri && row?.dataset.puUri === activeUri);
      badge.classList.toggle("pu-active", isActive);
      badge.textContent = isActive ? (ytPlaying ? "❚❚ Playing" : "▶ Paused") : "▶ Play";
    }
  }

  async function maybeDecorateTrackPage() {
    const path = Spicetify?.Platform?.History?.location?.pathname || "";
    const actionRow = document.querySelector('main [data-testid="action-bar-row"]');
    if (!actionRow) return;

    const trackMatch = path.match(/^\/track\/([A-Za-z0-9]{22})$/);
    let targetUri = trackMatch ? `spotify:track:${trackMatch[1]}` : null;

    if (!targetUri && path.startsWith("/album/")) {
      const rows = document.querySelectorAll('main [role="row"][aria-rowindex]:not(.main-trackList-trackListHeaderRow)');
      if (rows.length === 1 && rows[0].dataset.puUnplayable === "true") {
        targetUri = rows[0].dataset.puUri || null;
      }
    }

    const existing = actionRow.querySelector(".pu-trackpage-btn");
    if (!targetUri) {
      existing?.remove();
      return;
    }

    const meta = await getTrackMetadata(targetUri);
    if (meta.playable !== false) {
      existing?.remove();
      return;
    }
    if (existing) {
      existing.dataset.puUri = targetUri;
      return;
    }

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pu-trackpage-btn";
    btn.dataset.puUri = targetUri;
    btn.textContent = "▶ Play";
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void playTrackUri(targetUri, {});
    });
    actionRow.appendChild(btn);
  }

  function postYtCommand(func, args = []) {
    if (!ytFrame?.contentWindow) return;
    try {
      ytFrame.contentWindow.postMessage(
        JSON.stringify({ event: "command", func, args }),
        "*"
      );
    } catch {}
  }

  function syncSpotifyVolumeToYt(force = false) {
    if (!ytFrame || !activeSession) return;
    let vol = 85;
    let muted = false;
    try {
      const v = Spicetify?.Player?.getVolume?.();
      if (typeof v === "number" && Number.isFinite(v)) vol = Math.round(v * 100);
      muted = Boolean(Spicetify?.Player?.getMute?.());
    } catch {}

    if (force || muted !== lastMuted) {
      lastMuted = muted;
      postYtCommand(muted || vol === 0 ? "mute" : "unMute");
    }
    if (force || vol !== lastVolume) {
      lastVolume = vol;
      postYtCommand("setVolume", [vol]);
    }
  }

  function ensurePlaybarMount() {
    const bar = document.querySelector('[data-testid="now-playing-bar"]');
    const leftSlot = bar?.querySelector(".main-nowPlayingBar-left");
    const centerSlot = bar?.querySelector(".main-nowPlayingBar-center");
    if (!leftSlot || !centerSlot) return null;

    if (barUi && leftSlot.contains(barUi.npRoot) && centerSlot.contains(barUi.pcRoot)) {
      return barUi;
    }

    barUi?.npRoot?.remove();
    barUi?.pcRoot?.remove();

    const npRoot = document.createElement("div");
    npRoot.className = "pu-nowplaying";
    npRoot.innerHTML = `
      <img class="pu-np-cover" alt="" />
      <div class="pu-np-info">
        <a class="pu-np-title" href="#"></a>
        <div class="pu-np-artist"></div>
      </div>
      <div class="pu-np-extras" title="Alternative playback controls">
        <button type="button" class="pu-np-chip pu-match-prev" title="Previous match">‹</button>
        <span class="pu-np-match">1/1</span>
        <button type="button" class="pu-np-chip pu-match-next" title="Next match">›</button>
        <button type="button" class="pu-np-chip pu-btn-open" title="Open on YouTube">↗</button>
        <button type="button" class="pu-np-chip pu-btn-stop" title="Stop">✕</button>
      </div>
    `;
    leftSlot.appendChild(npRoot);

    const pcRoot = document.createElement("div");
    pcRoot.className = "pu-player-controls";
    pcRoot.innerHTML = `
      <div class="pu-pc-buttons">
        <button type="button" class="pu-pc-icon pu-btn-prev" aria-label="Previous" title="Previous">${ICON_PREV}</button>
        <button type="button" class="pu-pc-play pu-btn-toggle" aria-label="Play" title="Play / Pause">${ICON_PLAY}</button>
        <button type="button" class="pu-pc-icon pu-btn-next" aria-label="Next" title="Next">${ICON_NEXT}</button>
      </div>
      <div class="pu-pc-progress-row">
        <span class="pu-pc-time pu-cur-time">0:00</span>
        <div class="pu-pc-bar" role="slider" aria-label="Change progress">
          <div class="pu-pc-track">
            <div class="pu-pc-fill"><div class="pu-pc-thumb"></div></div>
          </div>
        </div>
        <span class="pu-pc-time pu-tot-time">0:00</span>
      </div>
    `;
    centerSlot.appendChild(pcRoot);

    const ui = {
      npRoot,
      pcRoot,
      cover: npRoot.querySelector(".pu-np-cover"),
      title: npRoot.querySelector(".pu-np-title"),
      artist: npRoot.querySelector(".pu-np-artist"),
      matchPrev: npRoot.querySelector(".pu-match-prev"),
      matchNext: npRoot.querySelector(".pu-match-next"),
      matchLabel: npRoot.querySelector(".pu-np-match"),
      openBtn: npRoot.querySelector(".pu-btn-open"),
      stopBtn: npRoot.querySelector(".pu-btn-stop"),
      prevBtn: pcRoot.querySelector(".pu-btn-prev"),
      toggleBtn: pcRoot.querySelector(".pu-btn-toggle"),
      nextBtn: pcRoot.querySelector(".pu-btn-next"),
      curTime: pcRoot.querySelector(".pu-cur-time"),
      totTime: pcRoot.querySelector(".pu-tot-time"),
      progBar: pcRoot.querySelector(".pu-pc-bar"),
      progFill: pcRoot.querySelector(".pu-pc-fill"),
    };

    ui.title.addEventListener("click", (e) => {
      e.preventDefault();
      const albumUri = activeSession?.meta?.albumUri;
      const trackUri = activeSession?.meta?.uri;
      if (albumUri?.startsWith("spotify:album:")) {
        Spicetify?.Platform?.History?.push?.(`/album/${albumUri.split(":").pop()}`);
      } else if (trackUri) {
        Spicetify?.Platform?.History?.push?.(`/track/${trackUri.split(":").pop()}`);
      }
    });

    ui.toggleBtn.addEventListener("click", () => togglePlayPause());
    ui.prevBtn.addEventListener("click", () => void stepContextTrack(-1));
    ui.nextBtn.addEventListener("click", () => void stepContextTrack(1));
    ui.matchPrev.addEventListener("click", () => switchCandidate(-1));
    ui.matchNext.addEventListener("click", () => switchCandidate(1));
    ui.stopBtn.addEventListener("click", () => stopPlayback());
    ui.openBtn.addEventListener("click", () => {
      const cand = activeSession?.candidates?.[activeSession.candIndex];
      if (cand?.videoId) {
        window.open(`https://www.youtube.com/watch?v=${cand.videoId}`, "_blank", "noopener,noreferrer");
      }
    });

    const seekFromPointer = (clientX) => {
      if (!ytDuration) return;
      const rect = ui.progBar.getBoundingClientRect();
      if (!rect.width) return;
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const targetSec = ratio * ytDuration;
      ytCurrentTime = targetSec;
      updateProgressUi();
      postYtCommand("seekTo", [targetSec, true]);
    };

    ui.progBar.addEventListener("pointerdown", (e) => {
      isSeeking = true;
      seekFromPointer(e.clientX);
      const onMove = (ev) => seekFromPointer(ev.clientX);
      const onUp = () => {
        isSeeking = false;
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    });

    barUi = ui;
    return barUi;
  }

  function ensureYtHost() {
    if (ytHost && document.body.contains(ytHost)) return ytHost;
    ytHost = document.createElement("div");
    ytHost.className = "pu-yt-host";
    document.body.appendChild(ytHost);
    return ytHost;
  }

  function updateProgressUi() {
    if (!barUi) return;
    barUi.curTime.textContent = formatSeconds(ytCurrentTime);
    barUi.totTime.textContent = formatSeconds(ytDuration);
    const pct = ytDuration > 0 ? Math.min(100, Math.max(0, (ytCurrentTime / ytDuration) * 100)) : 0;
    barUi.progFill.style.width = `${pct.toFixed(2)}%`;
  }

  function updateBarControls() {
    if (!barUi) return;
    barUi.toggleBtn.innerHTML = ytPlaying ? ICON_PAUSE : ICON_PLAY;
    barUi.toggleBtn.setAttribute("aria-label", ytPlaying ? "Pause" : "Play");
    if (!activeSession) return;
    const total = activeSession.candidates.length;
    const idx = activeSession.candIndex;
    barUi.matchLabel.textContent = `${idx + 1}/${total}`;
    barUi.matchPrev.disabled = idx <= 0;
    barUi.matchNext.disabled = idx >= total - 1;
    const hasCtx = Boolean(activeSession.contextUri && typeof activeSession.index === "number");
    barUi.prevBtn.disabled = !hasCtx || activeSession.index <= 0;
    barUi.nextBtn.disabled = !hasCtx;
  }

  function stopPlayback() {
    clearTimeout(readyRetryTimer);
    clearTimeout(errorFallbackTimer);
    clearInterval(volumeSyncTimer);
    volumeSyncTimer = null;
    if (ytFrame) {
      ytFrame.remove();
      ytFrame = null;
    }
    ytReady = false;
    ytPlaying = false;
    ytCurrentTime = 0;
    ytDuration = 0;
    activeSession = null;
    document.body.classList.remove("pu-active-bar");
    refreshRowActiveStates();
  }

  function pauseNativeSpotify() {
    try {
      if (Spicetify?.Player?.isPlaying?.()) {
        Spicetify.Player.pause();
      }
    } catch {}
  }

  function togglePlayPause() {
    if (!ytFrame || !activeSession) return;
    if (ytPlaying) {
      ytPlaying = false;
      updateBarControls();
      refreshRowActiveStates();
      postYtCommand("pauseVideo");
    } else {
      pauseNativeSpotify();
      lastYtStartAt = Date.now();
      ytPlaying = true;
      updateBarControls();
      refreshRowActiveStates();
      postYtCommand("playVideo");
    }
  }

  function loadYouTubeCandidate(cand) {
    const ui = ensurePlaybarMount();
    const host = ensureYtHost();
    clearTimeout(readyRetryTimer);
    clearTimeout(errorFallbackTimer);
    if (ytFrame) {
      ytFrame.remove();
      ytFrame = null;
    }

    ytReady = false;
    ytPlaying = false;
    ytCurrentTime = 0;
    ytDuration = Number(cand.duration) || Math.round((activeSession?.meta?.durationMs || 0) / 1000);
    lastYtStartAt = Date.now();
    lastVolume = -1;
    lastMuted = null;

    if (ui) {
      updateProgressUi();
      updateBarControls();
    }

    const id = ++msgSeq;
    const ifr = document.createElement("iframe");
    ifr.allow = "autoplay; encrypted-media";
    ifr.referrerPolicy = "strict-origin-when-cross-origin";
    ifr.src =
      `https://www.youtube.com/embed/${encodeURIComponent(cand.videoId)}` +
      `?autoplay=1&enablejsapi=1&playsinline=1&rel=0&origin=${encodeURIComponent(location.origin)}`;

    const sendListen = () => {
      try {
        ifr.contentWindow?.postMessage(
          JSON.stringify({ event: "listening", id, channel: "widget" }),
          "*"
        );
      } catch {}
    };

    ifr.addEventListener("load", () => {
      sendListen();
      readyRetryTimer = setTimeout(() => {
        if (!ytReady) sendListen();
      }, 400);
    });

    host.appendChild(ifr);
    ytFrame = ifr;

    clearInterval(volumeSyncTimer);
    volumeSyncTimer = setInterval(() => syncSpotifyVolumeToYt(false), 250);
  }

  function switchCandidate(delta) {
    if (!activeSession?.candidates?.length) return;
    const next = activeSession.candIndex + delta;
    if (next < 0 || next >= activeSession.candidates.length) return;
    activeSession.candIndex = next;
    pauseNativeSpotify();
    loadYouTubeCandidate(activeSession.candidates[next]);
  }

  function handleYouTubeMessage(ev) {
    if (!ev.origin?.includes("youtube")) return;
    if (!activeSession || !ytFrame || ev.source !== ytFrame.contentWindow) return;

    let msg;
    try {
      msg = typeof ev.data === "string" ? JSON.parse(ev.data) : ev.data;
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;

    if (msg.event === "onReady") {
      ytReady = true;
      clearTimeout(readyRetryTimer);
      syncSpotifyVolumeToYt(true);
      postYtCommand("playVideo");
      return;
    }

    if (msg.event === "onError" || (msg.event === "infoDelivery" && msg.info?.errorCode)) {
      const nextIdx = activeSession.candIndex + 1;
      if (nextIdx < activeSession.candidates.length) {
        clearTimeout(errorFallbackTimer);
        errorFallbackTimer = setTimeout(() => switchCandidate(1), 250);
      } else {
        notify("Could not play track in background.", true);
      }
      return;
    }

    const applyPlayerState = (st) => {
      ytPlaying = st === 1 || st === 3;
      if (st === 1) pauseNativeSpotify();
      updateBarControls();
      refreshRowActiveStates();
      if (st === 0 && activeSession) {
        void stepContextTrack(1, true);
      }
    };

    if (msg.event === "onStateChange" && typeof msg.info === "number") {
      applyPlayerState(msg.info);
      return;
    }

    const info = msg.info;
    if (!info || typeof info !== "object") return;

    if (typeof info.playerState === "number") {
      applyPlayerState(info.playerState);
    }

    if (typeof info.duration === "number" && info.duration > 0) {
      ytDuration = info.duration;
      if (!isSeeking) updateProgressUi();
    }

    if (typeof info.currentTime === "number") {
      const advancing = info.currentTime > ytCurrentTime + 0.05;
      ytCurrentTime = info.currentTime;
      if (advancing && !ytPlaying && Date.now() - lastYtStartAt < 5000) {
        applyPlayerState(1);
      }
      if (!isSeeking) updateProgressUi();
    }
  }

  async function getContextTracks(contextUri, approxIndex) {
    if (!contextUri) return null;
    try {
      if (contextUri.startsWith("spotify:playlist:")) {
        const res = await Spicetify.Platform.PlaylistAPI.getContents(contextUri);
        const items = (res?.items || []).map((it, idx) => ({
          uri: it.uri,
          index: idx,
          isPlayable: it.isPlayable !== false,
          name: it.name || "",
          artists: (it.artists || []).map((a) => a.name).filter(Boolean),
          durationMs: Number(it.duration?.milliseconds) || 0,
          cover: it.album?.images?.[0]?.url || "",
        }));
        return { baseIndex: 0, items };
      }

      if (contextUri.startsWith("spotify:collection")) {
        const offset = Math.max(0, (approxIndex || 0) - 25);
        const res = await Spicetify.Platform.LibraryAPI.getTracks({ offset, limit: 60 });
        const items = (res?.items || []).map((it, idx) => ({
          uri: it.uri,
          index: offset + idx,
          isPlayable: it.isPlayable !== false,
          name: it.name || "",
          artists: (it.artists || []).map((a) => a.name).filter(Boolean),
          durationMs: Number(it.duration?.milliseconds) || 0,
          cover: it.album?.images?.[0]?.url || "",
        }));
        return { baseIndex: offset, items };
      }

      if (contextUri.startsWith("spotify:album:")) {
        const def = Spicetify.GraphQL?.Definitions?.getAlbum;
        if (def) {
          const res = await Spicetify.Platform.GraphQLLoader(def, {
            uri: contextUri,
            locale: "",
            offset: 0,
            limit: 100,
          });
          const raw = res?.data?.albumUnion?.tracksV2?.items || [];
          const cover = res?.data?.albumUnion?.coverArt?.sources?.[0]?.url || "";
          const items = raw.map((entry, idx) => {
            const t = entry?.track || {};
            return {
              uri: t.uri,
              index: idx,
              isPlayable: t.playability ? t.playability.playable !== false : true,
              name: t.name || "",
              artists: (t.artists?.items || []).map((a) => a?.profile?.name).filter(Boolean),
              durationMs: Number(t.duration?.totalMilliseconds) || 0,
              cover,
            };
          });
          return { baseIndex: 0, items };
        }
      }
    } catch {}
    return null;
  }

  async function stepContextTrack(delta, fromAutoEnd = false) {
    if (!activeSession?.contextUri || typeof activeSession.index !== "number") {
      if (fromAutoEnd) {
        ytPlaying = false;
        updateBarControls();
      }
      return;
    }

    const ctx = await getContextTracks(activeSession.contextUri, activeSession.index);
    if (!ctx?.items?.length) return;

    const currentPos = ctx.items.findIndex(
      (it) => it.index === activeSession.index && it.uri === activeSession.meta.uri
    );
    const fallbackPos = ctx.items.findIndex((it) => it.uri === activeSession.meta.uri);
    const pos = currentPos >= 0 ? currentPos : fallbackPos;
    if (pos < 0) return;

    const nextPos = pos + delta;
    if (nextPos < 0 || nextPos >= ctx.items.length) {
      if (fromAutoEnd) {
        ytPlaying = false;
        updateBarControls();
      }
      return;
    }

    const nextItem = ctx.items[nextPos];
    if (!isTrackUri(nextItem.uri)) return;

    metadataCache.set(nextItem.uri, {
      ...(metadataCache.get(nextItem.uri) || {}),
      uri: nextItem.uri,
      name: nextItem.name,
      artists: nextItem.artists,
      durationMs: nextItem.durationMs,
      cover: nextItem.cover,
      playable: nextItem.isPlayable,
    });

    if (nextItem.isPlayable) {
      const ctxUri = activeSession.contextUri;
      stopPlayback();
      try {
        await Spicetify.Player.playUri(nextItem.uri, ctxUri);
      } catch {
        try {
          await Spicetify.Platform.PlayerAPI.play(
            { uri: ctxUri },
            {},
            { skipTo: { uri: nextItem.uri, index: nextItem.index } }
          );
        } catch {}
      }
      return;
    }

    await playTrackUri(nextItem.uri, {
      contextUri: activeSession.contextUri,
      index: nextItem.index,
    });
  }

  async function playTrackUri(uri, opts = {}) {
    if (!isTrackUri(uri)) {
      notify("Not a valid Spotify track.", true);
      return;
    }

    if (activeSession?.meta?.uri === uri && ytFrame && opts.allowToggle) {
      togglePlayPause();
      return;
    }

    const meta = await getTrackMetadata(uri);
    if (!meta.name && !meta.artists?.length) {
      notify("Track metadata unavailable on Spotify.", true);
      return;
    }

    // Stage 1: Native playable Spotify release if available
    const spotifyAlt = await findPlayableSpotifyMatch(meta);
    if (spotifyAlt?.uri) {
      stopPlayback();
      try {
        await Spicetify.Player.playUri(spotifyAlt.uri);
        return;
      } catch {}
    }

    // Stage 2: Resolve match & play silently through Spotify's native bottom Playbar
    const candidates = await findYouTubeCandidates(meta);
    if (!candidates.length) {
      notify(`No playable match found for "${meta.name}".`, true);
      return;
    }

    pauseNativeSpotify();

    const ui = ensurePlaybarMount();
    if (!ui) {
      notify("Spotify Playbar not ready.", true);
      return;
    }

    ui.cover.src = meta.cover || "";
    ui.title.textContent = meta.name || "Unknown Track";
    ui.artist.textContent = meta.artists?.join(", ") || "Unknown Artist";
    document.body.classList.add("pu-active-bar");

    activeSession = {
      meta,
      candidates,
      candIndex: 0,
      contextUri: opts.contextUri || trackCache.get(uri)?.contextUri || null,
      index: typeof opts.index === "number" ? opts.index : trackCache.get(uri)?.index ?? null,
    };

    refreshRowActiveStates();
    loadYouTubeCandidate(candidates[0]);
  }

  function playTrackFromRow(row) {
    const fiber = readRowFiberInfo(row);
    const uri = fiber?.uri || row?.dataset?.puUri;
    if (!isTrackUri(uri)) return;
    void playTrackUri(uri, {
      contextUri: fiber?.contextUri || row.dataset.puContext || null,
      index: fiber?.index ?? (row.dataset.puIndex !== undefined ? Number(row.dataset.puIndex) : null),
      allowToggle: true,
    });
  }

  function attachDomListeners() {
    injectStyles();

    document.addEventListener(
      "click",
      (e) => {
        const badge = e.target?.closest?.(".pu-row-badge");
        if (badge) {
          const row = badge.closest('[role="row"][data-pu-unplayable="true"]');
          if (row) {
            e.preventDefault();
            e.stopPropagation();
            playTrackFromRow(row);
          }
          return;
        }

        const playBtn = e.target?.closest?.(
          '[data-pu-unplayable="true"] .main-trackList-rowImagePlayButton, [data-pu-unplayable="true"] .main-trackList-rowSectionIndex button'
        );
        if (playBtn) {
          const row = playBtn.closest('[role="row"][data-pu-unplayable="true"]');
          if (row) {
            e.preventDefault();
            e.stopPropagation();
            playTrackFromRow(row);
          }
        }
      },
      true
    );

    document.addEventListener(
      "dblclick",
      (e) => {
        const row = e.target?.closest?.('[role="row"][data-pu-unplayable="true"]');
        if (!row) return;
        if (e.target.closest("a, button, input")) return;
        e.preventDefault();
        e.stopPropagation();
        playTrackFromRow(row);
      },
      true
    );

    document.addEventListener(
      "keydown",
      (e) => {
        if (!activeSession || e.code !== "Space") return;
        if (e.target?.closest?.("input, textarea, select, [contenteditable='true']")) return;
        e.preventDefault();
        e.stopPropagation();
        togglePlayPause();
      },
      true
    );

    window.addEventListener("message", handleYouTubeMessage);

    let scanTimer = null;
    const scheduleScan = () => {
      if (scanTimer) return;
      scanTimer = setTimeout(() => {
        scanTimer = null;
        scanVisibleRows();
      }, 120);
    };

    const observer = new MutationObserver(scheduleScan);
    observer.observe(document.body, { childList: true, subtree: true });
    scanVisibleRows();
  }

  function registerContextMenu() {
    if (contextMenuRegistered) return;
    if (!Spicetify?.ContextMenu?.Item) return;

    new Spicetify.ContextMenu.Item(
      "Play Unavailable Track",
      (uris) => {
        if (uris?.[0]) void playTrackUri(uris[0], {});
      },
      (uris) => {
        if (!uris || uris.length !== 1 || !isTrackUri(uris[0])) return false;
        const cached = trackCache.get(uris[0]);
        if (cached) return cached.isPlayable === false;
        return metadataCache.get(uris[0])?.playable === false;
      },
      "play"
    ).register();

    contextMenuRegistered = true;
  }

  function attachPlayerAndRouteSync() {
    if (!playerSyncAttached && Spicetify?.Player?.addEventListener) {
      Spicetify.Player.addEventListener("onplaypause", () => {
        const isPaused = Spicetify.Player.data?.isPaused;
        if (isPaused === false && activeSession && Date.now() - lastYtStartAt > 800) {
          stopPlayback();
        }
      });
      playerSyncAttached = true;
    }

    if (!routeListenerAttached && Spicetify?.Platform?.History?.listen) {
      Spicetify.Platform.History.listen(() => {
        setTimeout(scanVisibleRows, 250);
      });
      routeListenerAttached = true;
    }
  }

  async function init() {
    for (let i = 0; i < 80; i++) {
      if (
        window.Spicetify?.ContextMenu?.Item &&
        window.Spicetify?.Platform?.GraphQLLoader &&
        window.Spicetify?.GraphQL?.Definitions &&
        window.Spicetify?.Player
      ) {
        break;
      }
      await new Promise((r) => setTimeout(r, 200));
    }

    attachDomListeners();
    registerContextMenu();
    attachPlayerAndRouteSync();
    console.log(`[play-unavailable] v${VERSION} loaded`);
  }

  void init();
})();
