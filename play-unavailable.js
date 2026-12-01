// NAME: Play Unavailable
// AUTHOR: achrafguemati
// DESCRIPTION: Play greyed-out and unavailable Spotify tracks seamlessly using Spotify's native bottom Playbar with zero extra UI clutter.

(function PlayUnavailable() {
  if (window.__playUnavailableRegistered) return;
  window.__playUnavailableRegistered = true;

  const VERSION = "1.3.0";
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

  const ICON_PLAY_SVG =
    '<svg role="img" aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="currentColor"><path d="M3 1.713a.7.7 0 0 1 1.05-.607l10.89 6.288a.7.7 0 0 1 0 1.212L4.05 14.894A.7.7 0 0 1 3 14.288z"></path></svg>';
  const ICON_PAUSE_SVG =
    '<svg role="img" aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="currentColor"><path d="M2.7 1a.7.7 0 0 0-.7.7v12.6a.7.7 0 0 0 .7.7h2.6a.7.7 0 0 0 .7-.7V1.7a.7.7 0 0 0-.7-.7H2.7zm8 0a.7.7 0 0 0-.7.7v12.6a.7.7 0 0 0 .7.7h2.6a.7.7 0 0 0 .7-.7V1.7a.7.7 0 0 0-.7-.7h-2.6z"></path></svg>';

  const trackCache = new Map();
  const metadataCache = new Map();
  const contextTrackCache = new Map();

  let contextMenuRegistered = false;
  let routeListenerAttached = false;
  let playerSyncAttached = false;
  let barMirrors = null;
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
  let lastManualActionAt = 0;
  let lastNativeTrack = null;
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
      /* Un-grey unavailable rows smoothly across playlist, album, and Liked Songs */
      [data-pu-unplayable="true"] > div,
      [data-pu-unplayable="true"] .main-trackList-trackListRow,
      [data-pu-unplayable="true"] .main-trackList-rowMarker,
      [data-pu-unplayable="true"] .main-trackList-rowSectionStart,
      [data-pu-unplayable="true"] .main-trackList-rowSectionStart img,
      [data-pu-unplayable="true"] .main-trackList-rowMainContent,
      [data-pu-unplayable="true"] .main-trackList-rowSectionVariable,
      [data-pu-unplayable="true"] .main-trackList-rowSectionVariable > *,
      [data-pu-unplayable="true"] .main-trackList-duration {
        opacity: 1 !important;
        filter: none !important;
      }
      [data-pu-unplayable="true"] .main-trackList-rowMainContent > div:first-child,
      [data-pu-unplayable="true"] .main-trackList-rowMainContent a[href^="/track/"],
      [data-pu-unplayable="true"] .main-trackList-rowMainContentTitle {
        color: var(--spice-text, #ffffff) !important;
      }
      [data-pu-active-row="true"] .main-trackList-rowMainContent > div:first-child,
      [data-pu-active-row="true"] .main-trackList-rowMainContent a[href^="/track/"],
      [data-pu-active-row="true"] .main-trackList-rowMainContentTitle {
        color: var(--spice-button, #1ed760) !important;
      }
      /* Replace unavailable padlock icon cleanly with Spotify's default play triangle on hover */
      [data-pu-unplayable="true"] .main-trackList-rowImagePlayButton {
        pointer-events: auto !important;
        cursor: pointer !important;
        color: #ffffff !important;
      }
      [data-pu-unplayable="true"]:hover .main-trackList-rowImagePlayButton {
        opacity: 1 !important;
      }
      [data-pu-unplayable="true"]:hover .main-trackList-number {
        opacity: 0 !important;
      }
      [data-pu-unplayable="true"] .main-trackList-rowImagePlayButton svg {
        display: none !important;
      }
      [data-pu-unplayable="true"] .main-trackList-rowImagePlayButton::after {
        content: "";
        display: block;
        width: 16px;
        height: 16px;
        margin: auto;
        background-color: currentColor;
        -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M3 1.713a.7.7 0 0 1 1.05-.607l10.89 6.288a.7.7 0 0 1 0 1.212L4.05 14.894A.7.7 0 0 1 3 14.288z'/%3E%3C/svg%3E") no-repeat center / contain;
      }
      [data-pu-active-row="true"][data-pu-playing="true"] .main-trackList-rowImagePlayButton::after {
        -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M2.7 1a.7.7 0 0 0-.7.7v12.6a.7.7 0 0 0 .7.7h2.6a.7.7 0 0 0 .7-.7V1.7a.7.7 0 0 0-.7-.7H2.7zm8 0a.7.7 0 0 0-.7.7v12.6a.7.7 0 0 0 .7.7h2.6a.7.7 0 0 0 .7-.7V1.7a.7.7 0 0 0-.7-.7h-2.6z'/%3E%3C/svg%3E") no-repeat center / contain;
      }

      /* Invisible background player host inside viewport so Chromium never throttles audio */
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

      /* Mirror slots injected unobtrusively into Spotify's real Playbar when pu-active-bar is on */
      .pu-mirror-left,
      .pu-mirror-play,
      .pu-mirror-pos,
      .pu-mirror-dur,
      .pu-mirror-bar {
        display: none;
      }

      body.pu-active-bar .main-nowPlayingBar-left > :not(.pu-mirror-left) {
        display: none !important;
      }
      body.pu-active-bar .pu-mirror-left {
        display: flex;
        align-items: center;
        gap: 12px;
        min-width: 0;
        padding-left: 8px;
      }
      .pu-ml-cover {
        width: 56px;
        height: 56px;
        border-radius: 4px;
        object-fit: cover;
        background: #282828;
        flex-shrink: 0;
      }
      .pu-ml-info {
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .pu-ml-title {
        font-size: 14px;
        font-weight: 400;
        color: var(--spice-text, #ffffff);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        text-decoration: none;
        cursor: pointer;
      }
      .pu-ml-title:hover {
        text-decoration: underline;
      }
      .pu-ml-artist {
        font-size: 12px;
        color: var(--spice-subtext, #b3b3b3);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      body.pu-active-bar [data-testid="control-button-playpause"] {
        display: none !important;
      }
      body.pu-active-bar .pu-mirror-play {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 32px;
        height: 32px;
        border-radius: 50%;
        border: none;
        background: #ffffff;
        color: #000000;
        cursor: pointer;
        flex-shrink: 0;
        transition: transform 80ms ease;
      }
      body.pu-active-bar .pu-mirror-play:hover {
        transform: scale(1.06);
      }

      body.pu-active-bar [data-testid="playback-position"]:not(.pu-mirror-pos),
      body.pu-active-bar [data-testid="playback-duration"]:not(.pu-mirror-dur) {
        display: none !important;
      }
      body.pu-active-bar .pu-mirror-pos,
      body.pu-active-bar .pu-mirror-dur {
        display: block;
        min-width: 40px;
        font-size: 12px;
        color: var(--spice-subtext, #b3b3b3);
        font-variant-numeric: tabular-nums;
      }
      body.pu-active-bar .pu-mirror-pos {
        text-align: right;
      }
      body.pu-active-bar .pu-mirror-dur {
        text-align: left;
      }

      body.pu-active-bar [data-testid="playback-progressbar"] > :not(.pu-mirror-bar) {
        display: none !important;
      }
      body.pu-active-bar .pu-mirror-bar {
        display: flex;
        align-items: center;
        width: 100%;
        height: 12px;
        cursor: pointer;
      }
      .pu-mb-track {
        position: relative;
        width: 100%;
        height: 4px;
        border-radius: 2px;
        background: rgba(255, 255, 255, 0.3);
      }
      .pu-mb-fill {
        position: relative;
        height: 100%;
        width: 0%;
        border-radius: 2px;
        background: #ffffff;
      }
      .pu-mirror-bar:hover .pu-mb-fill {
        background: #1ed760;
      }
      .pu-mb-thumb {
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
      .pu-mirror-bar:hover .pu-mb-thumb {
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
      '.main-trackList-rowMainContentTitle, .main-trackList-rowMainContent > div:first-child, [data-testid="internal-track-link"], [class*="rowTitle"], [class*="standalone-ellipsis"]'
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
        delete row.dataset.puActiveRow;
        delete row.dataset.puPlaying;
      }
      return;
    }

    row.dataset.puUnplayable = "true";
    row.dataset.puUri = uri;
    if (fiber?.contextUri) row.dataset.puContext = fiber.contextUri;
    if (fiber && typeof fiber.index === "number") row.dataset.puIndex = String(fiber.index);

    if (playBtn) {
      const songTitle = metadataCache.get(uri)?.name || "track";
      playBtn.setAttribute("title", `Play ${songTitle}`);
    }
  }

  function scanVisibleRows() {
    const rows = document.querySelectorAll('main [role="row"][aria-rowindex]');
    for (const row of rows) {
      decorateRow(row);
    }
    refreshRowActiveStates();
  }

  function refreshRowActiveStates() {
    const activeUri = activeSession?.meta?.uri || "";
    const rows = document.querySelectorAll('main [role="row"][data-pu-unplayable="true"]');
    for (const row of rows) {
      const isActive = Boolean(activeUri && row.dataset.puUri === activeUri);
      if (isActive) {
        row.dataset.puActiveRow = "true";
        row.dataset.puPlaying = ytPlaying ? "true" : "false";
      } else {
        delete row.dataset.puActiveRow;
        delete row.dataset.puPlaying;
      }
    }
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

  /**
   * Inject mirror slots inside Spotify's REAL bottom Playbar controls without mutating React nodes.
   */
  function ensurePlaybarMirrors() {
    const bar = document.querySelector('[data-testid="now-playing-bar"]');
    if (!bar) return null;

    const leftSlot = bar.querySelector(".main-nowPlayingBar-left");
    const genControls = bar.querySelector('[data-testid="general-controls"]');
    const playPauseNative = bar.querySelector('[data-testid="control-button-playpause"]');
    const posNative = bar.querySelector('[data-testid="playback-position"]:not(.pu-mirror-pos)');
    const durNative = bar.querySelector('[data-testid="playback-duration"]:not(.pu-mirror-dur)');
    const progWrap = bar.querySelector('[data-testid="playback-progressbar"]');

    if (!leftSlot || !genControls || !playPauseNative || !posNative || !durNative || !progWrap) {
      return null;
    }

    if (
      barMirrors &&
      leftSlot.contains(barMirrors.leftRoot) &&
      genControls.contains(barMirrors.playBtn) &&
      progWrap.contains(barMirrors.progBar)
    ) {
      return barMirrors;
    }

    barMirrors?.leftRoot?.remove();
    barMirrors?.playBtn?.remove();
    barMirrors?.posEl?.remove();
    barMirrors?.durEl?.remove();
    barMirrors?.progBar?.remove();

    const leftRoot = document.createElement("div");
    leftRoot.className = "pu-mirror-left";
    leftRoot.innerHTML = `
      <img class="pu-ml-cover" alt="" />
      <div class="pu-ml-info">
        <a class="pu-ml-title" href="#"></a>
        <div class="pu-ml-artist"></div>
      </div>
    `;
    leftSlot.appendChild(leftRoot);

    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "pu-mirror-play";
    playBtn.setAttribute("aria-label", "Play");
    playBtn.innerHTML = ICON_PLAY_SVG;
    playPauseNative.insertAdjacentElement("afterend", playBtn);

    const posEl = document.createElement("div");
    posEl.className = "pu-mirror-pos";
    posEl.textContent = "0:00";
    posNative.insertAdjacentElement("afterend", posEl);

    const durEl = document.createElement("div");
    durEl.className = "pu-mirror-dur";
    durEl.textContent = "0:00";
    durNative.insertAdjacentElement("afterend", durEl);

    const progBar = document.createElement("div");
    progBar.className = "pu-mirror-bar";
    progBar.setAttribute("role", "slider");
    progBar.setAttribute("aria-label", "Change progress");
    progBar.innerHTML = `<div class="pu-mb-track"><div class="pu-mb-fill"><div class="pu-mb-thumb"></div></div></div>`;
    progWrap.appendChild(progBar);

    const titleEl = leftRoot.querySelector(".pu-ml-title");
    titleEl.addEventListener("click", (e) => {
      e.preventDefault();
      const albumUri = activeSession?.meta?.albumUri;
      const trackUri = activeSession?.meta?.uri;
      if (albumUri?.startsWith("spotify:album:")) {
        Spicetify?.Platform?.History?.push?.(`/album/${albumUri.split(":").pop()}`);
      } else if (trackUri) {
        Spicetify?.Platform?.History?.push?.(`/track/${trackUri.split(":").pop()}`);
      }
    });

    playBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      togglePlayPause();
    });

    const progFill = progBar.querySelector(".pu-mb-fill");
    const seekFromPointer = (clientX) => {
      if (!ytDuration) return;
      const rect = progBar.getBoundingClientRect();
      if (!rect.width) return;
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const targetSec = ratio * ytDuration;
      ytCurrentTime = targetSec;
      updateProgressUi();
      postYtCommand("seekTo", [targetSec, true]);
    };

    progBar.addEventListener("pointerdown", (e) => {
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

    barMirrors = {
      leftRoot,
      cover: leftRoot.querySelector(".pu-ml-cover"),
      title: titleEl,
      artist: leftRoot.querySelector(".pu-ml-artist"),
      playBtn,
      posEl,
      durEl,
      progBar,
      progFill,
    };
    return barMirrors;
  }

  function ensureYtHost() {
    if (ytHost && document.body.contains(ytHost)) return ytHost;
    ytHost = document.createElement("div");
    ytHost.className = "pu-yt-host";
    document.body.appendChild(ytHost);
    return ytHost;
  }

  function updateProgressUi() {
    if (!barMirrors) return;
    barMirrors.posEl.textContent = formatSeconds(ytCurrentTime);
    barMirrors.durEl.textContent = formatSeconds(ytDuration);
    const pct = ytDuration > 0 ? Math.min(100, Math.max(0, (ytCurrentTime / ytDuration) * 100)) : 0;
    barMirrors.progFill.style.width = `${pct.toFixed(2)}%`;
  }

  function updatePlayButtonUi() {
    if (!barMirrors) return;
    barMirrors.playBtn.innerHTML = ytPlaying ? ICON_PAUSE_SVG : ICON_PLAY_SVG;
    barMirrors.playBtn.setAttribute("aria-label", ytPlaying ? "Pause" : "Play");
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
      updatePlayButtonUi();
      refreshRowActiveStates();
      postYtCommand("pauseVideo");
    } else {
      pauseNativeSpotify();
      lastYtStartAt = Date.now();
      ytPlaying = true;
      updatePlayButtonUi();
      refreshRowActiveStates();
      postYtCommand("playVideo");
    }
  }

  function loadYouTubeCandidate(cand) {
    const mirrors = ensurePlaybarMirrors();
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

    if (mirrors) {
      updateProgressUi();
      updatePlayButtonUi();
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
        notify("Could not play unavailable track.", true);
        stopPlayback();
      }
      return;
    }

    const applyPlayerState = (st) => {
      ytPlaying = st === 1 || st === 3;
      if (st === 1) pauseNativeSpotify();
      updatePlayButtonUi();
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

  async function getContextTracks(contextUri, approxIndex, forceRefresh = false) {
    if (!contextUri) return null;
    if (!forceRefresh && contextTrackCache.has(contextUri)) {
      const cached = contextTrackCache.get(contextUri);
      if (cached?.items?.length) return cached;
    }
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
        const out = { baseIndex: 0, items };
        contextTrackCache.set(contextUri, out);
        return out;
      }

      if (contextUri.startsWith("spotify:collection")) {
        const offset = Math.max(0, (approxIndex || 0) - 25);
        const res = await Spicetify.Platform.LibraryAPI.getTracks({ offset, limit: 80 });
        const items = (res?.items || []).map((it, idx) => ({
          uri: it.uri,
          index: offset + idx,
          isPlayable: it.isPlayable !== false,
          name: it.name || "",
          artists: (it.artists || []).map((a) => a.name).filter(Boolean),
          durationMs: Number(it.duration?.milliseconds) || 0,
          cover: it.album?.images?.[0]?.url || "",
        }));
        const out = { baseIndex: offset, items };
        if (offset === 0 || !contextTrackCache.has(contextUri)) {
          contextTrackCache.set(contextUri, out);
        }
        return out;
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
          const out = { baseIndex: 0, items };
          contextTrackCache.set(contextUri, out);
          return out;
        }
      }
    } catch {}
    return null;
  }

  function resolveCurrentPosition(items, uri, preferredIndex) {
    if (!Array.isArray(items) || !uri) return -1;
    if (typeof preferredIndex === "number") {
      const exact = items.findIndex((it) => it.index === preferredIndex && it.uri === uri);
      if (exact >= 0) return exact;
    }
    return items.findIndex((it) => it.uri === uri);
  }

  function preloadContext(contextUri) {
    if (!contextUri) return;
    if (
      contextUri.startsWith("spotify:playlist:") ||
      contextUri.startsWith("spotify:album:") ||
      contextUri.startsWith("spotify:collection")
    ) {
      void getContextTracks(contextUri, 0, false);
    }
  }

  async function playNativeInContext(trackUri, contextUri, index) {
    stopPlayback();
    try {
      if (contextUri && typeof index === "number") {
        await Spicetify.Platform.PlayerAPI.play(
          { uri: contextUri },
          {},
          { skipTo: { uri: trackUri, index } }
        );
        return;
      }
    } catch {}
    try {
      await Spicetify.Player.playUri(trackUri);
    } catch {}
  }

  async function stepContextTrack(delta, fromAutoEnd = false) {
    if (!activeSession?.contextUri || typeof activeSession.index !== "number") {
      if (fromAutoEnd) {
        ytPlaying = false;
        updatePlayButtonUi();
        refreshRowActiveStates();
      }
      return;
    }

    const ctx = await getContextTracks(activeSession.contextUri, activeSession.index, false);
    if (!ctx?.items?.length) return;

    const pos = resolveCurrentPosition(ctx.items, activeSession.meta.uri, activeSession.index);
    if (pos < 0) return;

    const nextPos = pos + delta;
    if (nextPos < 0 || nextPos >= ctx.items.length) {
      if (fromAutoEnd) {
        ytPlaying = false;
        updatePlayButtonUi();
        refreshRowActiveStates();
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
      await playNativeInContext(nextItem.uri, activeSession.contextUri, nextItem.index);
      return;
    }

    await playTrackUri(nextItem.uri, {
      contextUri: activeSession.contextUri,
      index: nextItem.index,
    });
  }

  async function playTrackUri(uri, opts = {}) {
    if (!isTrackUri(uri)) return;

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

    // Stage 2: Resolve best official match & play silently through Spotify's native Playbar
    const candidates = await findYouTubeCandidates(meta);
    if (!candidates.length) {
      notify(`Could not find playable source for "${meta.name}".`, true);
      return;
    }

    pauseNativeSpotify();

    const mirrors = ensurePlaybarMirrors();
    if (!mirrors) return;

    mirrors.cover.src = meta.cover || "";
    mirrors.title.textContent = meta.name || "Unknown Track";
    mirrors.artist.textContent = meta.artists?.join(", ") || "Unknown Artist";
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

    const tryInterceptNativeSkip = (delta, e) => {
      if (Spicetify?.Player?.data?.shuffle) return false;
      if (delta < 0 && (Number(Spicetify?.Player?.getProgress?.()) || 0) > 5000) return false;
      const d = Spicetify?.Player?.data;
      const curUri = d?.item?.uri;
      const ctxUri = d?.context?.uri;
      if (!curUri || !ctxUri) return false;

      const ctx = contextTrackCache.get(ctxUri);
      if (!ctx?.items?.length) return false;

      const prefIdx =
        typeof d?.index?.itemIndex === "number"
          ? d.index.itemIndex
          : lastNativeTrack?.uri === curUri
          ? lastNativeTrack.index
          : null;
      const pos = resolveCurrentPosition(ctx.items, curUri, prefIdx);
      if (pos < 0) return false;

      const target = ctx.items[pos + delta];
      if (!target || target.isPlayable !== false || !isTrackUri(target.uri)) return false;

      e.preventDefault();
      e.stopPropagation();
      metadataCache.set(target.uri, {
        ...(metadataCache.get(target.uri) || {}),
        uri: target.uri,
        name: target.name,
        artists: target.artists,
        durationMs: target.durationMs,
        cover: target.cover,
        playable: false,
      });
      void playTrackUri(target.uri, { contextUri: ctxUri, index: target.index });
      return true;
    };

    // Capture-phase clicks on unavailable rows, album/playlist Play, and Skip Back/Forward
    document.addEventListener(
      "click",
      (e) => {
        const playBtn = e.target?.closest?.(
          '[data-pu-unplayable="true"] .main-trackList-rowImagePlayButton, [data-pu-unplayable="true"] .main-trackList-rowSectionIndex button'
        );
        if (playBtn) {
          lastManualActionAt = Date.now();
          const row = playBtn.closest('[role="row"][data-pu-unplayable="true"]');
          if (row) {
            e.preventDefault();
            e.stopPropagation();
            playTrackFromRow(row);
          }
          return;
        }

        const anyRow = e.target?.closest?.('main [role="row"][aria-rowindex]');
        if (anyRow && e.target?.closest?.(".main-trackList-rowImagePlayButton")) {
          lastManualActionAt = Date.now();
          const fiber = readRowFiberInfo(anyRow);
          if (fiber?.contextUri) preloadContext(fiber.contextUri);
          if (fiber?.uri && typeof fiber.index === "number") {
            lastNativeTrack = {
              uri: fiber.uri,
              contextUri: fiber.contextUri,
              index: fiber.index,
              duration: 0,
              progress: 0,
              at: Date.now(),
            };
          }
        }

        // Main green Play button when all visible tracks are unplayable
        const actionPlay = e.target?.closest?.('main [data-testid="action-bar-row"] .main-playButton-PlayButton button');
        if (actionPlay) {
          lastManualActionAt = Date.now();
          const allRows = Array.from(
            document.querySelectorAll('main [role="row"][aria-rowindex]:not(.main-trackList-trackListHeaderRow)')
          );
          if (allRows.length > 0 && allRows.every((r) => r.dataset.puUnplayable === "true")) {
            e.preventDefault();
            e.stopPropagation();
            if (activeSession?.meta?.uri === allRows[0].dataset.puUri) {
              togglePlayPause();
            } else {
              playTrackFromRow(allRows[0]);
            }
            return;
          }
        }

        const skipBackBtn = e.target?.closest?.('[data-testid="control-button-skip-back"]');
        if (skipBackBtn) {
          lastManualActionAt = Date.now();
          if (activeSession) {
            e.preventDefault();
            e.stopPropagation();
            void stepContextTrack(-1);
          } else {
            tryInterceptNativeSkip(-1, e);
          }
          return;
        }

        const skipFwdBtn = e.target?.closest?.('[data-testid="control-button-skip-forward"]');
        if (skipFwdBtn) {
          lastManualActionAt = Date.now();
          if (activeSession) {
            e.preventDefault();
            e.stopPropagation();
            void stepContextTrack(1);
          } else {
            tryInterceptNativeSkip(1, e);
          }
        }
      },
      true
    );

    // Double-click any row (record user intent for playable rows, play unavailable rows directly)
    document.addEventListener(
      "dblclick",
      (e) => {
        const row = e.target?.closest?.('main [role="row"][aria-rowindex]');
        if (!row) return;
        lastManualActionAt = Date.now();
        const fiber = readRowFiberInfo(row);
        if (fiber?.contextUri) preloadContext(fiber.contextUri);
        if (row.dataset.puUnplayable === "true") {
          if (e.target.closest("a, button, input")) return;
          e.preventDefault();
          e.stopPropagation();
          playTrackFromRow(row);
        } else if (fiber?.uri && typeof fiber.index === "number") {
          lastNativeTrack = {
            uri: fiber.uri,
            contextUri: fiber.contextUri,
            index: fiber.index,
            duration: 0,
            progress: 0,
            at: Date.now(),
          };
        }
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
      const snapshotNativeTrack = () => {
        const d = Spicetify.Player.data;
        const uri = d?.item?.uri;
        const ctxUri = d?.context?.uri || null;
        if (!uri || activeSession) return;
        if (ctxUri) preloadContext(ctxUri);
        const idx =
          typeof d?.index?.itemIndex === "number"
            ? d.index.itemIndex
            : lastNativeTrack?.uri === uri && lastNativeTrack?.contextUri === ctxUri
            ? lastNativeTrack.index
            : null;
        lastNativeTrack = {
          uri,
          contextUri: ctxUri,
          index: idx,
          duration: Number(d?.duration) || Number(Spicetify.Player?.getDuration?.()) || 0,
          progress: Number(Spicetify.Player?.getProgress?.()) || Number(d?.positionAsOfTimestamp) || 0,
          at: Date.now(),
        };
      };

      const onNativePlayPause = () => {
        if (activeSession && Spicetify.Player.data?.isPaused === false) {
          stopPlayback();
        } else {
          snapshotNativeTrack();
        }
      };

      const onNativeSongChange = async () => {
        const d = Spicetify.Player.data;
        const prev = lastNativeTrack;
        if (activeSession && d?.isPaused === false) {
          stopPlayback();
          return;
        }
        const newUri = d?.item?.uri;
        const ctxUri = d?.context?.uri || null;
        if (ctxUri) preloadContext(ctxUri);

        // If native Spotify auto-skipped unplayable track(s) at natural song end, catch and play them in order
        if (
          !activeSession &&
          !d?.shuffle &&
          prev?.uri &&
          newUri &&
          newUri !== prev.uri &&
          ctxUri &&
          ctxUri === prev.contextUri &&
          Date.now() - lastManualActionAt > 1200 &&
          prev.duration > 0 &&
          prev.duration - prev.progress <= 6500
        ) {
          const ctx = await getContextTracks(ctxUri, prev.index || 0, false);
          if (ctx?.items?.length) {
            const prevPos = resolveCurrentPosition(ctx.items, prev.uri, prev.index);
            const newPos = resolveCurrentPosition(ctx.items, newUri, null);
            if (
              prevPos >= 0 &&
              newPos > prevPos + 1 &&
              ctx.items.slice(prevPos + 1, newPos).every((t) => t.isPlayable === false)
            ) {
              const skipped = ctx.items[prevPos + 1];
              if (skipped && isTrackUri(skipped.uri)) {
                pauseNativeSpotify();
                metadataCache.set(skipped.uri, {
                  ...(metadataCache.get(skipped.uri) || {}),
                  uri: skipped.uri,
                  name: skipped.name,
                  artists: skipped.artists,
                  durationMs: skipped.durationMs,
                  cover: skipped.cover,
                  playable: false,
                });
                void playTrackUri(skipped.uri, { contextUri: ctxUri, index: skipped.index });
                return;
              }
            }
          }
        }

        snapshotNativeTrack();
      };

      Spicetify.Player.addEventListener("onplaypause", onNativePlayPause);
      Spicetify.Player.addEventListener("songchange", () => void onNativeSongChange());
      Spicetify.Player.addEventListener("onprogress", () => {
        if (!activeSession && Spicetify.Player.data?.isPaused === false) {
          snapshotNativeTrack();
        }
      });
      snapshotNativeTrack();
      playerSyncAttached = true;
    }

    const preloadCurrentRoute = () => {
      const path = Spicetify?.Platform?.History?.location?.pathname || "";
      const m = path.match(/^\/(playlist|album)\/([A-Za-z0-9]+)$/);
      if (m) preloadContext(`spotify:${m[1]}:${m[2]}`);
      else if (path.startsWith("/collection/tracks")) preloadContext("spotify:collection:tracks");
    };

    if (!routeListenerAttached && Spicetify?.Platform?.History?.listen) {
      Spicetify.Platform.History.listen(() => {
        preloadCurrentRoute();
        setTimeout(scanVisibleRows, 250);
      });
      routeListenerAttached = true;
    }
    preloadCurrentRoute();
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
