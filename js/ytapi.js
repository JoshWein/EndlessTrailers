/**
 * YouTube Data/Player API code.
 * The Data API search is only a fallback: trailers come from TMDB's video list first.
 */
let player = null;
let g_playerReady = false;
let g_pendingVideoId = null;
let g_pendingCue = false;

// The YouTube Data API key comes from Remote Config, which can arrive after a search or
// shared link has already started, so searches wait for it (briefly).
let g_resolveYoutubeKey;
const g_youtubeKey = new Promise((resolve) => { g_resolveYoutubeKey = resolve; });

function initYoutube(apiKey) {
    g_resolveYoutubeKey(apiKey && apiKey !== "not_set" ? apiKey : null);
}

// Resolves to the first embeddable video id YouTube finds for the query. null means
// YouTube answered with nothing; undefined means the search couldn't run (no key, error).
let g_youtubeSearchOff = false; // quota used up or key refused: stop asking this visit

async function youtubeSearch(q) {
    if (g_youtubeSearchOff) return null;
    const key = await Promise.race([g_youtubeKey, new Promise((r) => setTimeout(() => r(null), 8000))]);
    if (!key) return undefined;
    const params = new URLSearchParams({
        q, key, part: "snippet", type: "video", videoEmbeddable: "true", maxResults: "1",
    });
    try {
        const res = await fetch("https://www.googleapis.com/youtube/v3/search?" + params);
        if (!res.ok) {
            console.error("YouTube search returned", res.status);
            if (res.status === 403 || res.status === 429) {
                g_youtubeSearchOff = true;
                return null;
            }
            return undefined;
        }
        const data = await res.json();
        const item = data.items && data.items[0];
        return item && item.id ? item.id.videoId : null;
    } catch (err) {
        console.error(err);
        return undefined;
    }
}

function onYouTubeIframeAPIReady() {
    player = new YT.Player("player", {
        width: "100%",
        height: "100%",
        playerVars: {
            playsinline: 1,
            rel: 0,
            iv_load_policy: 3,
            modestbranding: 1,
        },
        events: {
            onReady: onPlayerReady,
            onStateChange: onPlayerStateChange,
            onError: onPlayerError,
        },
    });
}

function onPlayerReady() {
    g_playerReady = true;
    if (g_pendingVideoId) {
        if (g_pendingCue) {
            player.cueVideoById(g_pendingVideoId);
        } else {
            player.loadVideoById(g_pendingVideoId);
        }
        g_pendingVideoId = null;
    }
}

function playVideoId(videoId) {
    if (g_playerReady) {
        player.loadVideoById(videoId);
    } else {
        g_pendingVideoId = videoId;
        g_pendingCue = false;
    }
}

// Loads the video paused. Browsers block autoplay with sound until the visitor
// has clicked something, so a shared link waits for Start (or the video's own play).
function cueVideoId(videoId) {
    if (g_playerReady) {
        player.cueVideoById(videoId);
    } else {
        g_pendingVideoId = videoId;
        g_pendingCue = true;
    }
}

function stopPlayer() {
    g_pendingVideoId = null;
    if (g_playerReady) {
        player.stopVideo();
    }
}

function onPlayerStateChange(event) {
    if (event.data === YT.PlayerState.ENDED) {
        onTrailerEnded();
    } else if (event.data === YT.PlayerState.PLAYING) {
        onTrailerPlaying();
    }
}

// 100/101/150: removed, private or not embeddable. Skip it instead of stalling.
function onPlayerError() {
    onTrailerFailed();
}
