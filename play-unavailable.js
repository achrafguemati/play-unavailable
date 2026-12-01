// NAME: Play Unavailable
// AUTHOR: achrafguemati
// DESCRIPTION: Make greyed-out and unavailable Spotify tracks playable with Spotify duplicate lookup and an in-app YouTube mini-player.

(function PlayUnavailable() {
  if (window.__playUnavailableRegistered) return;
  window.__playUnavailableRegistered = true;

  const VERSION = "1.0.0";
  const TRACK_URI_RE = /^spotify:track:([A-Za-z0-9]{22})$/;
  const TRACK_DEFS = ["getTrack", "queryTrack", "fetchTrack", "track"];
  const SEARCH_DEFS = ["searchDesktop", "searchModalResults", "searchTracks"];
  const STORAGE_VOL_KEY = "pu:volume";
  const STORAGE_COMPACT_KEY = "pu:compact";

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

  /** Track playability & row metadata cache keyed by Spotify track URI. */
  const trackCache = new Map();
  const metadataCache = new Map();

  let contextMenuRegistered = false;
  let routeListenerAttached = false;
  let playerSyncAttached = false;
  let miniUi = null;
  let ytFrame = null;
  let ytReady = false;
  let ytPlaying = false;
  let ytCurrentTime = 0;
  let ytDuration = 0;
  let ytVolume = loadSavedNumber(STORAGE_VOL_KEY, 85, 0, 100);
  let ytMuted = false;
  let compactMode = localStorage.getItem(STORAGE_COMPACT_KEY) === "1";
  let lastYtStartAt = 0;
  let msgSeq = 1;
  let activeSession = null;
  let readyRetryTimer = null;
  let errorFallbackTimer = null;

  function loadSavedNumber(key, fallback, min, max) {
    try {
      const raw = Number(localStorage.getItem(key));
      if (Number.isFinite(raw)) return Math.min(max, Math.max(min, raw));
    } catch {}
    return fallback;
  }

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
      [data-pu-unplayable="true"] .main-trackList-rowTitle,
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
      .pu-mini {
        position: fixed;
        right: 18px;
        bottom: 96px;
        width: 344px;
        max-width: calc(100vw - 24px);
        background: var(--spice-card, #181818);
        color: var(--spice-text, #ffffff);
        border: 1px solid rgba(255, 255, 255, 0.12);
        border-radius: 14px;
        box-shadow: 0 16px 40px rgba(0, 0, 0, 0.55);
        overflow: hidden;
        z-index: 9999;
        font-family: var(--font-family, CircularSp, system-ui, sans-serif);
        user-select: none;
      }
      .pu-mini.pu-hidden {
        display: none;
      }
      .pu-mini-header {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 10px 12px;
        background: rgba(255, 255, 255, 0.03);
        border-bottom: 1px solid rgba(255, 255, 255, 0.07);
      }
      .pu-mini-cover {
        width: 40px;
        height: 40px;
        border-radius: 6px;
        object-fit: cover;
        background: #282828;
        flex-shrink: 0;
      }
      .pu-mini-meta {
        min-width: 0;
        flex: 1;
      }
      .pu-mini-title {
        font-size: 13px;
        font-weight: 700;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        color: var(--spice-text, #ffffff);
      }
      .pu-mini-artist {
        font-size: 11px;
        color: var(--spice-subtext, #b3b3b3);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        margin-top: 2px;
      }
      .pu-mini-header-actions {
        display: flex;
        align-items: center;
        gap: 4px;
        flex-shrink: 0;
      }
      .pu-icon-btn {
        width: 28px;
        height: 28px;
        border-radius: 50%;
        border: none;
        background: transparent;
        color: var(--spice-subtext, #b3b3b3);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        font-size: 14px;
        line-height: 1;
        transition: background 120ms ease, color 120ms ease;
      }
      .pu-icon-btn:hover {
        background: rgba(255, 255, 255, 0.1);
        color: #ffffff;
      }
      .pu-video-wrap {
        position: relative;
        width: 100%;
        height: 186px;
        background: #000000;
      }
      .pu-mini.pu-compact .pu-video-wrap {
        position: fixed;
        left: -9999px;
        top: -9999px;
        width: 320px;
        height: 180px;
        opacity: 0.01;
        pointer-events: none;
      }
      .pu-video-wrap iframe {
        width: 100%;
        height: 100%;
        border: 0;
        display: block;
      }
      .pu-controls {
        padding: 10px 12px 12px;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .pu-progress-row {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 11px;
        color: var(--spice-subtext, #b3b3b3);
        font-variant-numeric: tabular-nums;
      }
      .pu-seek {
        flex: 1;
        height: 4px;
        accent-color: #1ed760;
        cursor: pointer;
      }
      .pu-transport-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .pu-transport-left {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .pu-play-btn {
        width: 34px;
        height: 34px;
        border-radius: 50%;
        border: none;
        background: #1ed760;
        color: #000000;
        font-size: 14px;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: transform 120ms ease, background 120ms ease;
      }
      .pu-play-btn:hover {
        background: #3be477;
        transform: scale(1.06);
      }
      .pu-vol-wrap {
        display: flex;
        align-items: center;
        gap: 4px;
      }
      .pu-vol {
        width: 68px;
        height: 4px;
        accent-color: #1ed760;
        cursor: pointer;
      }
      .pu-subbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 11px;
        color: var(--spice-subtext, #b3b3b3);
      }
      .pu-source-pill {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 2px 6px;
        border-radius: 4px;
        background: rgba(255, 255, 255, 0.08);
        color: #1ed760;
        font-weight: 600;
        font-size: 10px;
      }
      .pu-match-nav {
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }
      .pu-tiny-btn {
        padding: 2px 6px;
        border-radius: 4px;
        border: 1px solid rgba(255, 255, 255, 0.14);
        background: transparent;
        color: var(--spice-text, #ffffff);
        font-size: 11px;
        cursor: pointer;
      }
      .pu-tiny-btn:hover:not(:disabled) {
        background: rgba(255, 255, 255, 0.12);
      }
      .pu-tiny-btn:disabled {
        opacity: 0.4;
        cursor: default;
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

  /**
   * Fetch rich metadata and playability for a Spotify track URI via GraphQL,
   * falling back to cached playlist/DOM info when GraphQL fields are stripped.
   */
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
      durationMs: cached.durationMs || 0,
      cover: cached.cover || "",
      playable: cached.playable,
      reason: cached.reason || "",
    };
  }

  /**
   * Check whether a playable alternative version of the same track exists on Spotify itself.
   */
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
          !primaryArtist || candArtists.some((a) => a === primaryArtist || a.includes(primaryArtist) || primaryArtist.includes(a));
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

    if (cand.duration <= 0) score -= 250; // live stream / upcoming
    else if (cand.duration < 45) score -= 180; // YouTube short
    else if (targetDurSec > 0 && targetDurSec < 480 && cand.duration > 900) score -= 140; // compilation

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

  /**
   * Resolve ranked YouTube candidates across CORS-friendly Piped & Invidious instances.
   */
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

  /**
   * Read React fiber props from a tracklist row to obtain exact track URI & playability.
   */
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
      playBtn.setAttribute("title", `Play ${songTitle} via Play Unavailable`);
    }

    // Add a subtle clickable Play pill in rowSectionEnd (before duration) so text titles never clip
    if (!row.querySelector(".pu-row-badge")) {
      const endSection = row.querySelector(".main-trackList-rowSectionEnd");
      const titleFallback = row.querySelector(".main-trackList-rowMainContent");
      const targetContainer = endSection || titleFallback;
      if (targetContainer) {
        const badge = document.createElement("button");
        badge.type = "button";
        badge.className = "pu-row-badge";
        badge.title = "Play unavailable song";
        badge.textContent = "▶ Play";
        if (endSection) {
          endSection.insertBefore(badge, endSection.firstChild);
        } else {
          targetContainer.appendChild(badge);
        }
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
    btn.textContent = "▶ Play Unavailable Track";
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

  function ensureMiniPlayer() {
    if (miniUi) return miniUi;
    const root = document.createElement("div");
    root.className = `pu-mini pu-hidden${compactMode ? " pu-compact" : ""}`;
    root.innerHTML = `
      <div class="pu-mini-header">
        <img class="pu-mini-cover" alt="" />
        <div class="pu-mini-meta">
          <div class="pu-mini-title">Loading…</div>
          <div class="pu-mini-artist"></div>
        </div>
        <div class="pu-mini-header-actions">
          <button type="button" class="pu-icon-btn pu-btn-open" title="Open on YouTube">↗</button>
          <button type="button" class="pu-icon-btn pu-btn-compact" title="Toggle compact audio / video mode">▾</button>
          <button type="button" class="pu-icon-btn pu-btn-close" title="Close player">✕</button>
        </div>
      </div>
      <div class="pu-video-wrap"></div>
      <div class="pu-controls">
        <div class="pu-progress-row">
          <span class="pu-cur-time">0:00</span>
          <input type="range" class="pu-seek" min="0" max="100" value="0" step="1" />
          <span class="pu-tot-time">0:00</span>
        </div>
        <div class="pu-transport-row">
          <div class="pu-transport-left">
            <button type="button" class="pu-icon-btn pu-btn-prev" title="Previous track">⏮</button>
            <button type="button" class="pu-play-btn pu-btn-toggle" title="Play / Pause">▶</button>
            <button type="button" class="pu-icon-btn pu-btn-next" title="Next track">⏭</button>
          </div>
          <div class="pu-vol-wrap">
            <button type="button" class="pu-icon-btn pu-btn-mute" title="Mute / Unmute">🔊</button>
            <input type="range" class="pu-vol" min="0" max="100" value="${ytVolume}" step="1" />
          </div>
        </div>
        <div class="pu-subbar">
          <span class="pu-source-pill">YouTube</span>
          <div class="pu-match-nav">
            <button type="button" class="pu-tiny-btn pu-match-prev" title="Previous match">‹</button>
            <span class="pu-match-label">1 / 1</span>
            <button type="button" class="pu-tiny-btn pu-match-next" title="Next match">›</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(root);

    const els = {
      root,
      cover: root.querySelector(".pu-mini-cover"),
      title: root.querySelector(".pu-mini-title"),
      artist: root.querySelector(".pu-mini-artist"),
      videoWrap: root.querySelector(".pu-video-wrap"),
      curTime: root.querySelector(".pu-cur-time"),
      totTime: root.querySelector(".pu-tot-time"),
      seek: root.querySelector(".pu-seek"),
      toggleBtn: root.querySelector(".pu-btn-toggle"),
      prevBtn: root.querySelector(".pu-btn-prev"),
      nextBtn: root.querySelector(".pu-btn-next"),
      muteBtn: root.querySelector(".pu-btn-mute"),
      vol: root.querySelector(".pu-vol"),
      compactBtn: root.querySelector(".pu-btn-compact"),
      closeBtn: root.querySelector(".pu-btn-close"),
      openBtn: root.querySelector(".pu-btn-open"),
      matchPrev: root.querySelector(".pu-match-prev"),
      matchNext: root.querySelector(".pu-match-next"),
      matchLabel: root.querySelector(".pu-match-label"),
    };

    els.compactBtn.textContent = compactMode ? "▴" : "▾";

    els.toggleBtn.addEventListener("click", () => {
      if (!ytFrame) return;
      if (ytPlaying) {
        postYtCommand("pauseVideo");
      } else {
        pauseNativeSpotify();
        postYtCommand("playVideo");
      }
    });

    els.seek.addEventListener("input", () => {
      const targetSec = Number(els.seek.value) || 0;
      ytCurrentTime = targetSec;
      els.curTime.textContent = formatSeconds(targetSec);
      postYtCommand("seekTo", [targetSec, true]);
    });

    els.vol.addEventListener("input", () => {
      ytVolume = Math.min(100, Math.max(0, Number(els.vol.value) || 0));
      ytMuted = ytVolume === 0;
      try {
        localStorage.setItem(STORAGE_VOL_KEY, String(ytVolume));
      } catch {}
      postYtCommand(ytMuted ? "mute" : "unMute");
      postYtCommand("setVolume", [ytVolume]);
      updateControlIcons();
    });

    els.muteBtn.addEventListener("click", () => {
      ytMuted = !ytMuted;
      postYtCommand(ytMuted ? "mute" : "unMute");
      if (!ytMuted) postYtCommand("setVolume", [ytVolume]);
      updateControlIcons();
    });

    els.compactBtn.addEventListener("click", () => {
      compactMode = !compactMode;
      try {
        localStorage.setItem(STORAGE_COMPACT_KEY, compactMode ? "1" : "0");
      } catch {}
      els.root.classList.toggle("pu-compact", compactMode);
      els.compactBtn.textContent = compactMode ? "▴" : "▾";
    });

    els.closeBtn.addEventListener("click", () => {
      closeMiniPlayer();
    });

    els.openBtn.addEventListener("click", () => {
      const cand = activeSession?.candidates?.[activeSession.candIndex];
      if (cand?.videoId) {
        window.open(`https://www.youtube.com/watch?v=${cand.videoId}`, "_blank", "noopener,noreferrer");
      }
    });

    els.matchPrev.addEventListener("click", () => {
      switchCandidate(-1);
    });
    els.matchNext.addEventListener("click", () => {
      switchCandidate(1);
    });

    els.prevBtn.addEventListener("click", () => {
      void stepContextTrack(-1);
    });
    els.nextBtn.addEventListener("click", () => {
      void stepContextTrack(1);
    });

    miniUi = els;
    return miniUi;
  }

  function updateControlIcons() {
    if (!miniUi) return;
    miniUi.toggleBtn.textContent = ytPlaying ? "❚❚" : "▶";
    miniUi.muteBtn.textContent = ytMuted || ytVolume === 0 ? "🔇" : "🔊";
  }

  function updateMatchUi() {
    if (!miniUi || !activeSession) return;
    const total = activeSession.candidates.length;
    const idx = activeSession.candIndex;
    miniUi.matchLabel.textContent = `${idx + 1} / ${total}`;
    miniUi.matchPrev.disabled = idx <= 0;
    miniUi.matchNext.disabled = idx >= total - 1;
    const hasCtx = Boolean(activeSession.contextUri && typeof activeSession.index === "number");
    miniUi.prevBtn.disabled = !hasCtx || activeSession.index <= 0;
    miniUi.nextBtn.disabled = !hasCtx;
  }

  function closeMiniPlayer() {
    clearTimeout(readyRetryTimer);
    clearTimeout(errorFallbackTimer);
    if (ytFrame) {
      ytFrame.remove();
      ytFrame = null;
    }
    ytReady = false;
    ytPlaying = false;
    ytCurrentTime = 0;
    ytDuration = 0;
    activeSession = null;
    if (miniUi) {
      miniUi.root.classList.add("pu-hidden");
    }
    refreshRowActiveStates();
  }

  function pauseNativeSpotify() {
    try {
      if (Spicetify?.Player?.isPlaying?.()) {
        Spicetify.Player.pause();
      }
    } catch {}
  }

  function loadYouTubeCandidate(cand) {
    const ui = ensureMiniPlayer();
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

    ui.curTime.textContent = "0:00";
    ui.totTime.textContent = formatSeconds(ytDuration);
    ui.seek.max = String(Math.max(1, Math.floor(ytDuration || 100)));
    ui.seek.value = "0";
    updateControlIcons();
    updateMatchUi();

    const id = ++msgSeq;
    const ifr = document.createElement("iframe");
    ifr.allow = "autoplay; encrypted-media; picture-in-picture";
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

    ui.videoWrap.appendChild(ifr);
    ytFrame = ifr;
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
      postYtCommand(ytMuted ? "mute" : "unMute");
      postYtCommand("setVolume", [ytVolume]);
      postYtCommand("playVideo");
      return;
    }

    if (msg.event === "onError" || (msg.event === "infoDelivery" && msg.info?.errorCode)) {
      const nextIdx = activeSession.candIndex + 1;
      if (nextIdx < activeSession.candidates.length) {
        clearTimeout(errorFallbackTimer);
        errorFallbackTimer = setTimeout(() => switchCandidate(1), 250);
      } else {
        notify("YouTube video cannot be embedded — opening in browser.", true);
        const cur = activeSession.candidates[activeSession.candIndex];
        if (cur?.videoId) {
          window.open(`https://www.youtube.com/watch?v=${cur.videoId}`, "_blank", "noopener,noreferrer");
        }
      }
      return;
    }

    const applyPlayerState = (st) => {
      ytPlaying = st === 1 || st === 3;
      if (st === 1) {
        pauseNativeSpotify();
      }
      updateControlIcons();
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
      if (miniUi) {
        miniUi.totTime.textContent = formatSeconds(ytDuration);
        miniUi.seek.max = String(Math.max(1, Math.floor(ytDuration)));
      }
    }

    if (typeof info.currentTime === "number") {
      const advancing = info.currentTime > ytCurrentTime + 0.05;
      ytCurrentTime = info.currentTime;
      if (advancing && !ytPlaying && Date.now() - lastYtStartAt < 5000) {
        applyPlayerState(1);
      }
      if (miniUi) {
        miniUi.curTime.textContent = formatSeconds(ytCurrentTime);
        miniUi.seek.value = String(Math.floor(ytCurrentTime));
      }
    }
  }

  /**
   * Retrieve ordered items for playlists, albums, or Liked Songs so Prev/Next & auto-advance work.
   */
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
      if (fromAutoEnd) ytPlaying = false;
      updateControlIcons();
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
        updateControlIcons();
      }
      return;
    }

    const nextItem = ctx.items[nextPos];
    if (!isTrackUri(nextItem.uri)) return;

    // Seed metadata cache for seamless transition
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
      closeMiniPlayer();
      try {
        await Spicetify.Player.playUri(nextItem.uri, ctxUri);
      } catch {
        try {
          await Spicetify.Platform.PlayerAPI.play({ uri: ctxUri }, {}, { skipTo: { uri: nextItem.uri, index: nextItem.index } });
        } catch {}
      }
      return;
    }

    await playTrackUri(nextItem.uri, {
      contextUri: activeSession.contextUri,
      index: nextItem.index,
    });
  }

  /**
   * Main entry point: resolve & play any unavailable Spotify track URI.
   */
  async function playTrackUri(uri, opts = {}) {
    if (!isTrackUri(uri)) {
      notify("Not a valid Spotify track.", true);
      return;
    }

    // Toggle pause/resume if user clicks the currently active unavailable track badge
    if (activeSession?.meta?.uri === uri && ytFrame && opts.allowToggle) {
      if (ytPlaying) postYtCommand("pauseVideo");
      else {
        pauseNativeSpotify();
        postYtCommand("playVideo");
      }
      return;
    }

    notify("Finding playable source…");
    const meta = await getTrackMetadata(uri);
    if (!meta.name && !meta.artists?.length) {
      notify("Track metadata unavailable on Spotify.", true);
      return;
    }

    // Stage 1: Try playable duplicate release natively on Spotify first
    const spotifyAlt = await findPlayableSpotifyMatch(meta);
    if (spotifyAlt?.uri) {
      closeMiniPlayer();
      notify(`Playing playable Spotify release: ${meta.name}`);
      try {
        await Spicetify.Player.playUri(spotifyAlt.uri);
        return;
      } catch {}
    }

    // Stage 2: Resolve YouTube match and start in-app mini-player
    const candidates = await findYouTubeCandidates(meta);
    if (!candidates.length) {
      notify(`No playable match found for "${meta.name}".`, true);
      return;
    }

    pauseNativeSpotify();

    const ui = ensureMiniPlayer();
    ui.cover.src = meta.cover || "";
    ui.title.textContent = meta.name || "Unknown Track";
    ui.artist.textContent = meta.artists?.join(", ") || "Unknown Artist";
    ui.root.classList.remove("pu-hidden");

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

    // Capture-phase click handler for row play button and our Play pill badge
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

    // Capture-phase double-click anywhere on an unavailable row (excluding links/buttons)
    document.addEventListener(
      "dblclick",
      (e) => {
        const row = e.target?.closest?.('[role="row"][data-pu-unplayable="true"]');
        if (!row) return;
        if (e.target.closest("a, button, input, .pu-mini")) return;
        e.preventDefault();
        e.stopPropagation();
        playTrackFromRow(row);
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
        if (isPaused === false && ytPlaying && Date.now() - lastYtStartAt > 800) {
          postYtCommand("pauseVideo");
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
