// Track durations looked up on demand from Deezer and cached in localStorage.
// Plain script. Depends on js/text.js (window.SS).
//
// Deezer does not send CORS headers, so requests go through JSONP: a script tag calls
// back with the JSON payload, which also works over file://. Only the track title and
// artist leave the browser, and only when the user asks for a lookup.
(function (global) {
  'use strict';
  var SS = (global.SS = global.SS || {});
  var normaliseText = SS.normaliseText;
  var artistKey = SS.artistKey;
  var looseTitleKey = SS.looseTitleKey;

  var STORE_KEY = 'scrobblestats.durations.v1';
  var ART_KEY = 'scrobblestats.images.v1';
  var ENDPOINT = 'https://api.deezer.com/search';
  var ART_ENDPOINT = 'https://api.deezer.com/search/artist';
  var ALBUM_ENDPOINT = 'https://api.deezer.com/search/album';
  var TIMEOUT_MS = 12000;
  var PAUSE_MS = 180;
  var scriptSeq = 0;

  // Cached artwork is dropped when this changes, so a new source or a new override takes
  // effect for people who already looked covers up.
  var ART_VERSION = 6;

  var cache = load();
  var artCache = loadArt();

  function load() {
    var map = new Map();
    try {
      var raw = JSON.parse(global.localStorage.getItem(STORE_KEY) || '{}');
      if (raw && typeof raw === 'object') {
        Object.keys(raw).forEach(function (k) {
          var v = raw[k];
          if (typeof v === 'number' && isFinite(v) && v > 0) map.set(k, v);
        });
      }
    } catch (e) { /* storage unavailable or corrupt */ }
    return map;
  }

  function save() {
    try {
      var obj = {};
      cache.forEach(function (v, k) { obj[k] = v; });
      global.localStorage.setItem(STORE_KEY, JSON.stringify(obj));
    } catch (e) { /* quota or privacy mode */ }
  }

  // Cover art: only the URL is stored, never the bytes. A missing entry is remembered as
  // '' so a failed lookup is not retried on every render.
  function loadArt() {
    var map = new Map();
    try {
      var raw = JSON.parse(global.localStorage.getItem(ART_KEY) || '{}');
      if (!raw || typeof raw !== 'object') return map;
      // Older caches came from a different source, so they are dropped once.
      if (raw.__version !== ART_VERSION) {
        global.localStorage.setItem(ART_KEY, JSON.stringify({ __version: ART_VERSION }));
        return map;
      }
      Object.keys(raw).forEach(function (k) {
        if (k !== '__version' && typeof raw[k] === 'string') map.set(k, raw[k]);
      });
    } catch (e) { /* storage unavailable or corrupt */ }
    return map;
  }

  function saveArt() {
    try {
      var obj = { __version: ART_VERSION };
      artCache.forEach(function (v, k) { obj[k] = v; });
      global.localStorage.setItem(ART_KEY, JSON.stringify(obj));
    } catch (e) { /* quota or privacy mode */ }
  }

  function pause(ms) {
    return new Promise(function (resolve) { global.setTimeout(resolve, ms); });
  }

  /** Copy of the cache for the statistics engine: trackKey to seconds. */
  function map() {
    return new Map(cache);
  }

  function get(trackKey) {
    return cache.get(trackKey);
  }

  function size() {
    return cache.size;
  }

  /**
   * True when a Deezer artist really is the artist of the scrobble. An exact key match,
   * or one name starting with the other at a word boundary, which covers credits like
   * "Diss Gacha" against "Diss Gacha & Sala" and rejects "Low-Red" against "Diss Gacha".
   */
  function artistMatches(want, got) {
    var a = artistKey(want);
    var b = artistKey(got);
    if (!a || !b) return false;
    if (a === b) return true;
    if (a.length >= 3 && b.indexOf(a + ' ') === 0) return true;
    if (b.length >= 3 && a.indexOf(b + ' ') === 0) return true;
    return false;
  }

  /** True when both titles reduce to the same base, ignoring feat credits and versions. */
  function titleMatches(want, got) {
    var a = looseTitleKey(want);
    var b = looseTitleKey(got);
    return !!a && !!b && a === b;
  }

  var RE_JUNK = /\b(karaoke|tribute|originally performed|made famous|in the style of|cover)\b/i;

  /** Picks the best candidate out of a Deezer search response, or null. */
  function pick(artist, title, list) {
    var best = null;
    var bestScore = -1;
    (list || []).forEach(function (t) {
      if (!t || !(t.duration > 0) || !t.artist) return;
      if (!artistMatches(artist, t.artist.name)) return;
      if (!titleMatches(title, t.title)) return;
      var score = 0;
      if (artistKey(t.artist.name) === artistKey(artist)) score += 2;
      if (looseTitleKey(t.title) === looseTitleKey(title)) score += 2;
      if (!RE_JUNK.test(t.title + ' ' + t.artist.name)) score += 1;
      if (score > bestScore) {
        best = t;
        bestScore = score;
      }
    });
    return best;
  }

  function jsonp(url) {
    return new Promise(function (resolve, reject) {
      if (!global.document || !global.document.createElement) {
        reject(new Error('JSONP needs a document'));
        return;
      }
      var name = '__ssDuration' + (++scriptSeq);
      var script = global.document.createElement('script');
      var finished = false;
      var timer = global.setTimeout(function () { finish(new Error('timeout')); }, TIMEOUT_MS);

      function finish(err, data) {
        if (finished) return;
        finished = true;
        global.clearTimeout(timer);
        try { delete global[name]; } catch (e) { global[name] = undefined; }
        if (script.parentNode) script.parentNode.removeChild(script);
        if (err) reject(err);
        else resolve(data);
      }

      global[name] = function (data) { finish(null, data); };
      script.onerror = function () { finish(new Error('network')); };
      script.src =
        url + (url.indexOf('?') >= 0 ? '&' : '?') +
        'output=jsonp&callback=' + encodeURIComponent(name);
      (global.document.head || global.document.body).appendChild(script);
    });
  }

  function queryFor(track) {
    var parts = SS.titleParts(track.title);
    var title = parts.base || normaliseText(track.title);
    var credits = SS.parseArtistCredits(track.artist);
    var artist = credits.primaries.join(' ') || normaliseText(track.artist);
    return title + ' ' + artist;
  }

  // Versions that are not the single itself, so their cover would be the wrong one.
  var RE_NOT_THE_SINGLE = /\b(remix|live|acoustic|version|edit|karaoke|cover|instrumental|tribute|sped up|slowed|reverb)\b/i;

  /**
   * The single's cover for a track, if Deezer has one.
   *
   * The track search is not enough: a song released as a single is often only listed inside
   * its album there, so the single never appears. The album search does list it, so this
   * looks for a release named exactly like the track, by the same artist, small enough to be
   * a single, and checks its record type.
   */
  function singleCover(track) {
    var want = SS.key(SS.titleParts(track.title).base || track.title);
    var wantArtist = artistKey(track.artist);
    if (!want) return Promise.resolve('');
    var q = (SS.titleParts(track.title).base || track.title) + ' ' + track.artist;
    return jsonp(ALBUM_ENDPOINT + '?q=' + encodeURIComponent(q) + '&limit=15').then(function (data) {
      var candidates = ((data && data.data) || []).filter(function (a) {
        if (!a || !a.id || !a.artist) return false;
        if (RE_NOT_THE_SINGLE.test(a.title || '') || RE_NOT_THE_SINGLE.test(a.artist.name || '')) return false;
        if (SS.key(SS.titleParts(a.title || '').base || a.title) !== want) return false;
        if (artistKey(a.artist.name) !== wantArtist) return false;
        return !(a.nb_tracks > 0) || a.nb_tracks <= 6;
      });

      var index = 0;
      function step() {
        if (index >= candidates.length) return Promise.resolve('');
        var album = candidates[index++];
        // The search response already looks right; confirm the record type before using it.
        return jsonp('https://api.deezer.com/album/' + album.id).then(function (full) {
          if (full && full.record_type === 'single' && full.cover_big) return full.cover_big;
          return step();
        }, function () {
          return step();
        });
      }
      return step();
    }, function () {
      return Promise.resolve('');
    });
  }

  /** The best matching Deezer track for a scrobble, or null. */
  function findTrack(track, list) {
    return pick(track.artist, track.title, list);
  }

  /** Resolves and caches one track's cover, single first. */
  function coverForTrack(track) {
    var url = ENDPOINT + '?q=' + encodeURIComponent(queryFor(track)) + '&limit=15';
    return jsonp(url).then(function (data) {
      var list = (data && data.data) || [];
      var hit = findTrack(track, list);
      if (!hit) return '';
      return singleCover(track).then(function (single) {
        var cover = single || artUrlOf(hit.album, 'album');
        if (cover) {
          artCache.set(trackArtKey(track.key), cover);
          saveArt();
        }
        return cover || '';
      });
    }, function () {
      return '';
    });
  }

  /**
   * Looks up covers for tracks whose picture is missing. Independent of the duration cache:
   * a track measured long ago still has no cover, so it belongs here.
   * @param {Array<{key: string, artist: string, title: string}>} tracks
   * @returns {Promise<{lookedUp: number, found: number}>}
   */
  function fetchTrackArt(tracks) {
    var todo = [];
    var seen = {};
    (tracks || []).forEach(function (t) {
      if (!t || !t.key || seen[t.key]) return;
      if (artCache.has(trackArtKey(t.key))) return;
      seen[t.key] = 1;
      todo.push(t);
    });
    if (!todo.length) return Promise.resolve({ lookedUp: 0, found: 0 });

    var index = 0;
    var found = 0;
    function step() {
      if (index >= todo.length) return Promise.resolve({ lookedUp: todo.length, found: found });
      var track = todo[index++];
      return coverForTrack(track).then(function (cover) {
        if (cover) found++;
        return pause(PAUSE_MS).then(step);
      });
    }
    return step();
  }

  /** Seconds for one track, or null when Deezer has no matching recording. */
  function search(track) {
    var url = ENDPOINT + '?q=' + encodeURIComponent(queryFor(track)) + '&limit=15';
    return jsonp(url).then(function (data) {
      var list = (data && data.data) || [];
      var hit = pick(track.artist, track.title, list);
      if (!hit) return null;
      // The cover the card shows is the single's, not the album's: a track heard from a
      // compilation should still carry its own artwork.
      return singleCover(track).then(function (single) {
        var cover = single || artUrlOf(hit.album, 'album');
        if (cover) {
          artCache.set(trackArtKey(track.key), cover);
          saveArt();
        }
        return Math.round(hit.duration);
      });
    });
  }

  /**
   * Looks up every track that is not cached yet, one at a time with a short pause.
   * @param {Array<{key: string, artist: string, title: string}>} tracks
   * @param {Object} [options]
   * @param {function} [options.onProgress]  called with { done, total, found }
   * @returns {Promise<{lookedUp: number, found: number, missing: number}>}
   */
  function fetchMany(tracks, options) {
    options = options || {};
    var todo = [];
    var seen = {};
    (tracks || []).forEach(function (t) {
      if (!t || !t.key || cache.has(t.key) || seen[t.key]) return;
      seen[t.key] = 1;
      todo.push(t);
    });

    var index = 0;
    var found = 0;
    var missing = 0;

    function report() {
      if (options.onProgress) {
        options.onProgress({ done: index, total: todo.length, found: found });
      }
    }

    function step() {
      if (index >= todo.length) {
        return Promise.resolve({ lookedUp: todo.length, found: found, missing: missing });
      }
      var track = todo[index++];
      return search(track).then(function (seconds) {
        if (seconds > 0) {
          cache.set(track.key, seconds);
          save();
          found++;
        } else {
          missing++;
        }
        report();
        return pause(PAUSE_MS).then(step);
      }, function () {
        missing++;
        report();
        return pause(PAUSE_MS).then(step);
      });
    }

    if (!todo.length) {
      return Promise.resolve({ lookedUp: 0, found: 0, missing: 0 });
    }
    // Every hit is saved as it arrives, so an interrupted run keeps what it already found.
    return step();
  }

  /* Cover art */

  var RE_PLACEHOLDER_COVER = /\/artist\/d41d8cd98f00b204e9800998ecf8427e\//;

  // Artists Deezer files under the wrong name, or that need an exact record. The id wins
  // over any search result, and the picture comes straight from that artist's endpoint.
  // `photo` pins one image outright, for names whose Deezer picture is not the right act.
  var ARTIST_OVERRIDES = {
    angie: {
      id: 272463892,
      name: 'Angie',
      photo: 'https://i.scdn.co/image/ab6761610000e5ebedddfd04566f0388121cba4d'
    }
  };

  // One naming scheme for artwork keys, shared with the UI so both sides agree.
  function artistArtKey(name) {
    return 'artist:' + artistKey(name);
  }

  function albumArtKey(artist, album) {
    return 'album:' + artistKey(artist || '') + ':' + SS.key(SS.albumBase(album || ''));
  }

  function trackArtKey(trackKeyValue) {
    return 'track:' + trackKeyValue;
  }

  function artUrlOf(obj, kind) {
    if (!obj) return '';
    var field = kind === 'artist' ? obj.picture_big : obj.cover_big;
    if (!field || RE_PLACEHOLDER_COVER.test(field)) return '';
    return field;
  }

  /** Picks the album whose name and artist match, preferring the exact name. */
  function pickAlbum(artist, album, list) {
    var wantAlbum = SS.key(SS.albumBase(album));
    var wantArtist = artistKey(artist);
    var best = null;
    var bestScore = -1;
    (list || []).forEach(function (a) {
      if (!a || !a.cover_big) return;
      var name = SS.key(SS.albumBase(a.title));
      if (!name || !wantAlbum) return;
      var nameOk = name === wantAlbum || name.indexOf(wantAlbum) === 0 || wantAlbum.indexOf(name) === 0;
      if (!nameOk) return;
      var gotArtist = (a.artist && a.artist.name) || '';
      var score = (name === wantAlbum ? 2 : 0) + (artistMatches(artist, gotArtist) ? 3 : 0) +
        (artistKey(gotArtist) === wantArtist ? 1 : 0);
      if (score > bestScore) { best = a; bestScore = score; }
    });
    return best;
  }

  /** Artist picture: a pinned image first, then the Deezer record. */
  function artistPhoto(name) {
    var override = ARTIST_OVERRIDES[artistKey(name)];
    if (override && override.photo) return Promise.resolve(override.photo);
    if (override) {
      return jsonp('https://api.deezer.com/artist/' + override.id).then(function (artist) {
        return artUrlOf(artist, 'artist');
      });
    }
    return jsonp(ART_ENDPOINT + '?q=' + encodeURIComponent(name) + '&limit=5').then(function (data) {
      var list = (data && data.data) || [];
      var exact = list.filter(function (a) {
        return artistKey(a.name) === artistKey(name);
      })[0] || list.filter(function (a) {
        return artistMatches(name, a.name);
      })[0];
      return artUrlOf(exact, 'artist');
    });
  }

  /**
   * Looks up cover art for a group of names and caches the URLs.
   * @param {Array<{key: string, name: string, artist?: string}>} items
   * @param {'artist'|'album'} kind
   * @returns {Promise<{lookedUp: number, found: number}>}
   */
  function fetchArt(items, kind) {
    var todo = [];
    var seen = {};
    (items || []).forEach(function (it) {
      if (!it || !it.key || !it.name || artCache.has(it.key) || seen[it.key]) return;
      seen[it.key] = 1;
      todo.push(it);
    });
    if (!todo.length) return Promise.resolve({ lookedUp: 0, found: 0 });

    var index = 0;
    var found = 0;

    function urlFor(it) {
      if (kind === 'artist') return artistPhoto(it.name);
      var q = (it.name + ' ' + (it.artist || '')).trim();
      return jsonp(ALBUM_ENDPOINT + '?q=' + encodeURIComponent(q) + '&limit=5').then(function (data) {
        return artUrlOf(pickAlbum(it.artist || '', it.name, (data && data.data) || []), 'album');
      });
    }

    function step() {
      if (index >= todo.length) return Promise.resolve({ lookedUp: todo.length, found: found });
      var it = todo[index++];
      return urlFor(it).then(function (url) {
        artCache.set(it.key, url || '');
        if (url) found++;
        saveArt();
        return pause(PAUSE_MS).then(step);
      }, function () {
        return pause(PAUSE_MS).then(step);
      });
    }

    return step();
  }

  /** Cached cover URL for a key, or null when it has not been looked up. */
  function art(key) {
    var v = artCache.get(key);
    return v ? v : null;
  }

  /**
   * Forgets cached artwork for the given keys, so a stale picture can be looked up again.
   * Used when the lookup source or an override changes.
   */
  function forgetArt(keys) {
    var dropped = 0;
    (keys || []).forEach(function (k) {
      if (artCache.delete(k)) dropped++;
    });
    if (dropped) saveArt();
    return dropped;
  }

  /**
   * Loads an image with CORS so it can be drawn on the shared canvas without tainting it.
   * Resolves with the image element, or null when it cannot be used.
   */
  function loadImage(url) {
    return new Promise(function (resolve) {
      if (!url || !global.Image) { resolve(null); return; }
      var img = new global.Image();
      var done = false;
      function finish(value) {
        if (done) return;
        done = true;
        resolve(value);
      }
      img.crossOrigin = 'anonymous';
      img.onload = function () { finish(img); };
      img.onerror = function () { finish(null); };
      global.setTimeout(function () { finish(null); }, 15000);
      img.src = url;
    });
  }

  SS.durations = {
    map: map,
    get: get,
    size: size,
    fetchMany: fetchMany,
    fetchArt: fetchArt,
    fetchTrackArt: fetchTrackArt,
    art: art,
    forgetArt: forgetArt,
    loadImage: loadImage,
    artistArtKey: artistArtKey,
    albumArtKey: albumArtKey,
    trackArtKey: trackArtKey,
    // Exposed for tests.
    pick: pick,
    pickAlbum: pickAlbum,
    artistMatches: artistMatches,
    titleMatches: titleMatches,
    artistPhoto: artistPhoto,
    ARTIST_OVERRIDES: ARTIST_OVERRIDES
  };
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this);
