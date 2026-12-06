(function () {
  const listeners = {};
  const inst = {
    isAuthorized: false, storefrontId: 'us', isPlaying: false, currentPlaybackTime: 0, currentPlaybackDuration: 0, volume: 1,
    addEventListener(n, f) { (listeners[n] = listeners[n] || []).push(f); },
    fire(n, e) { (listeners[n] || []).forEach((f) => f(e || {})); },
    async authorize() { this.isAuthorized = true; this.fire('authorizationStatusDidChange'); return 'user-token'; },
    async unauthorize() { this.isAuthorized = false; this.fire('authorizationStatusDidChange'); },
    api: { music: async (path, params) => ({ data: window.__fakeApple(path, params) }) },
    async setQueue(o) { window.__applePlayed = (window.__applePlayed || []).concat(o.song); this.currentPlaybackTime = 0; if (o.startPlaying) await this.play(); },
    async play() { this.isPlaying = true; this.currentPlaybackDuration = 200; this.fire('playbackStateDidChange', { state: 2 }); },
    pause() { this.isPlaying = false; this.fire('playbackStateDidChange', { state: 3 }); },
    async stop() { this.isPlaying = false; this.fire('playbackStateDidChange', { state: 4 }); },
    seekToTime(t) { this.currentPlaybackTime = t; this.fire('playbackTimeDidChange'); },
    finish() { this.isPlaying = false; this.fire('playbackStateDidChange', { state: 5 }); this.fire('playbackStateDidChange', { state: 10 }); }
  };
  window.MusicKit = {
    configure: async (c) => { window.__appleCfg = c; return inst; },
    getInstance: () => inst,
    Events: { playbackStateDidChange: 'playbackStateDidChange', playbackTimeDidChange: 'playbackTimeDidChange', playbackDurationDidChange: 'playbackDurationDidChange', mediaPlaybackError: 'mediaPlaybackError', authorizationStatusDidChange: 'authorizationStatusDidChange' },
    PlaybackStates: { none: 0, loading: 1, playing: 2, paused: 3, stopped: 4, ended: 5, seeking: 6, waiting: 8, stalled: 9, completed: 10 }
  };
  const song = (id, name, n) => ({ id, type: 'library-songs', attributes: { name, artistName: 'Real Artist', albumName: 'Real Album', durationInMillis: 200000, trackNumber: n, artwork: { url: '' }, playParams: { id, kind: 'song', isLibrary: true, catalogId: 'c' + id } } });
  window.__fakeApple = (path) => {
    if (path.includes('/search')) return { results: { songs: { data: [song('s1', 'Searched Song', 1)] }, albums: { data: [{ id: 'a1', type: 'albums', attributes: { name: 'Found Album', artistName: 'Real Artist', artwork: { url: '' } } }] } } };
    if (path.endsWith('/library/playlists')) return { data: [{ id: 'p.1', type: 'library-playlists', attributes: { name: 'Road Trip Mix', artwork: { url: '' } } }] };
    if (path.includes('/tracks')) return { data: [song('i.1', 'Full Song One', 1), song('i.2', 'Full Song Two', 2), song('i.3', 'Full Song Three', 3)] };
    return { data: [] };
  };
  document.dispatchEvent(new Event('musickitloaded'));
})();
