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
  var ENDPOINT = 'https://api.deezer.com/search';
  var TIMEOUT_MS = 12000;
  var PAUSE_MS = 180;
  var scriptSeq = 0;

  var cache = load();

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

  /** Seconds for one track, or null when Deezer has no matching recording. */
  function search(track) {
    var url = ENDPOINT + '?q=' + encodeURIComponent(queryFor(track)) + '&limit=10';
    return jsonp(url).then(function (data) {
      var hit = pick(track.artist, track.title, data && data.data);
      return hit ? Math.round(hit.duration) : null;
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

  SS.durations = {
    map: map,
    get: get,
    size: size,
    fetchMany: fetchMany,
    // Exposed for tests.
    pick: pick,
    artistMatches: artistMatches,
    titleMatches: titleMatches
  };
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this);
