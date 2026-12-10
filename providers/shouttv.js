// Shout! TV source for the Zangetsu app.
// Backend: Shout Factory TV (watch.shout-tv.com) on the DICE/onvesper
// platform. Free guest access, no account:
//   Guest:  POST https://web.api.onvesper.com/api/v2/login/guest/checkin {}
//           -> { authorisationToken, refreshToken } (201, verified
//           2026-12-09; headers x-api-key = public web key from the site
//           bundle, Realm: dce.shout).
//   Home:   GET /api/v2/content/Home|Film?rpp=12&bpp=10 (Bearer guest)
//           -> buckets[].contentList[]; only accessLevel GRANTED items
//           play for guests (GRANTED_ON_SIGN_IN / DENIED filtered out).
//           VOD = movies, LIVE = live channels. VOD_SERIES items are
//           skipped in v1.0.0: the series/seasons episode endpoint was
//           not traced (vod/<seriesId> 404s).
//   Search: client-side title match over the Home+Film catalog scan
//           (site search is Algolia; catalog scan covers 80+ granted
//           movies + live channels, verified 2026-12-09).
//   Detail: GET /api/v2/vod/<id> or /api/v2/event/<id>.
//   Stream: GET /api/v2/stream/vod/<id> (or stream/event/<id>)
//           -> playerUrlCallback -> GET callback -> { hlsUrl }.
//           VOD HLS is Akamai clear (master+variant+segment verified
//           2026-12-09, Stagecoach 610287: no EXT-X-KEY in variant,
//           EN audio + EN subtitle renditions in master). Live is
//           Amagi clear HLS (MST3K channel verified). Signed URLs are
//           short-lived, re-fetched fresh on every play.
//   India playback unverified (guest token geolocates to the VM);
//   phone test is the verdict.
// ES5 only.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'shouttv';

var API = 'https://web.api.onvesper.com';
var SITE = 'https://watch.shout-tv.com';
var API_KEY = '857a1e5d-e35e-4fdf-805b-a87b6f8364bf';
var UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';

function getInfo() {
  return {
    name: 'Shout! TV', lang: 'en',
    baseUrl: SITE,
    logo: SITE + '/favicon.ico',
    type: 'movie', version: '1.0.0'
  };
}

function _trim(s) { return String(s == null ? '' : s).trim(); }
function _enc(s) { return encodeURIComponent(String(s == null ? '' : s)); }
function _dec(s) {
  try { return decodeURIComponent(String(s || '')); } catch (e) { return String(s || ''); }
}

// Timer-safe withTimeout (AnimeAlbTV lesson): race only when both exist.
function _withTimeout(promise, ms, label) {
  if (typeof setTimeout !== 'function' || typeof clearTimeout !== 'function') return promise;
  var t = null;
  var timer = new Promise(function (_, rej) {
    t = setTimeout(function () { rej(new Error('Shout! TV: timeout ' + label)); }, ms);
  });
  return Promise.race([promise, timer]).then(function (v) {
    clearTimeout(t); return v;
  }, function (e) { clearTimeout(t); throw e; });
}

function _headers(auth) {
  var h = {
    'User-Agent': UA,
    'x-api-key': API_KEY,
    'Realm': 'dce.shout',
    'Origin': SITE,
    'Referer': SITE + '/',
    'Connection': 'close'
  };
  if (auth) h['Authorization'] = 'Bearer ' + auth;
  return h;
}

var _authPromise = null;
function _guest() {
  if (_authPromise) return _authPromise;
  var h = _headers(null);
  h['Content-Type'] = 'application/json';
  _authPromise = _withTimeout(fetch(API + '/api/v2/login/guest/checkin', {
    method: 'POST', headers: h, body: '{}'
  }), 25000, 'guest').then(function (r) {
    if (!r.ok) throw new Error('Shout! TV: guest checkin HTTP ' + r.status);
    return r.json();
  }).then(function (d) {
    if (!d || !d.authorisationToken) throw new Error('Shout! TV: no guest token');
    return d.authorisationToken;
  });
  return _authPromise;
}

function _getJson(url, auth) {
  return _withTimeout(fetch(url, { headers: _headers(auth) }), 25000, url)
    .then(function (r) {
      if (!r.ok) throw new Error('Shout! TV: HTTP ' + r.status + ' ' + url);
      return r.json();
    });
}

function _api(path) {
  return _guest().then(function (auth) { return _getJson(API + path, auth); });
}

function _cover(o) {
  return o.posterUrl || o.coverUrl || o.thumbnailUrl || null;
}

function _kindOf(o) {
  if (o.type === 'LIVE') return 'live';
  if (o.type === 'VOD') return 'vod';
  return null;
}

function _toItem(o) {
  if (!o || !o.id || !o.title) return null;
  if (o.accessLevel !== 'GRANTED') return null;
  var kind = _kindOf(o);
  if (!kind) return null;
  return {
    id: 'shouttv:' + kind + ':' + o.id,
    title: _trim(o.title),
    url: 'shouttv://' + kind + '/' + o.id +
      '?t=' + _enc(o.title) + '&c=' + _enc(_cover(o) || '') +
      '&d=' + _enc(_trim(o.description || '')),
    type: 'movie',
    cover: _cover(o) || undefined,
    description: _trim(o.description || '') || undefined
  };
}

function _parseUrl(url) {
  var m = /^shouttv:\/\/([^\/]+)\/([^?]+)(?:\?(.*))?$/.exec(String(url || ''));
  if (!m) return null;
  var q = {};
  var parts = (m[3] || '').split('&');
  for (var i = 0; i < parts.length; i++) {
    var kv = parts[i].split('=');
    if (kv[0]) q[kv[0]] = _dec(kv[1] || '');
  }
  return { kind: m[1], id: m[2], q: q };
}

function _section(name) {
  return _api('/api/v2/content/' + name + '?rpp=12&bpp=10');
}

function getHome(opts) {
  return Promise.all([
    _section('Home').catch(function () { return null; }),
    _section('Film').catch(function () { return null; })
  ]).then(function (secs) {
    var rows = [], seenRow = {};
    for (var s = 0; s < secs.length; s++) {
      var buckets = (secs[s] && secs[s].buckets) || [];
      for (var b = 0; b < buckets.length; b++) {
        var name = _trim(buckets[b].name || '');
        if (!name || seenRow[name.toLowerCase()]) continue;
        var items = [], seen = {};
        var list = buckets[b].contentList || [];
        for (var i = 0; i < list.length; i++) {
          var it = _toItem(list[i]);
          if (it && !seen[it.id]) { seen[it.id] = true; items.push(it); }
        }
        if (items.length >= 3) {
          seenRow[name.toLowerCase()] = true;
          rows.push({ title: name, items: items });
        }
      }
    }
    if (!rows.length) throw new Error('Shout! TV: home came back empty');
    return rows;
  });
}

function _catalog() {
  return Promise.all([
    _section('Home').catch(function () { return null; }),
    _section('Film').catch(function () { return null; })
  ]).then(function (secs) {
    var out = [], seen = {};
    for (var s = 0; s < secs.length; s++) {
      var buckets = (secs[s] && secs[s].buckets) || [];
      for (var b = 0; b < buckets.length; b++) {
        var list = buckets[b].contentList || [];
        for (var i = 0; i < list.length; i++) {
          var it = _toItem(list[i]);
          if (it && !seen[it.id]) { seen[it.id] = true; out.push(it); }
        }
      }
    }
    return out;
  });
}

function search(query, page, opts) {
  var q = _trim(query).toLowerCase();
  if (!q) return Promise.resolve([]);
  return _catalog().then(function (items) {
    var words = q.split(/\s+/);
    var out = [];
    for (var i = 0; i < items.length; i++) {
      var t = items[i].title.toLowerCase();
      var ok = true;
      for (var w = 0; w < words.length; w++) {
        if (t.indexOf(words[w]) === -1) { ok = false; break; }
      }
      if (ok) out.push(items[i]);
    }
    return out.slice(0, 30);
  });
}

function _episode(p) {
  return [{
    id: 'shouttv:ep:' + p.id,
    number: 1,
    title: p.kind === 'live' ? 'Live' : 'Watch',
    url: 'shouttv://play/' + p.kind + '/' + p.id
  }];
}

function getDetail(url, opts) {
  var p = _parseUrl(url);
  if (!p || (p.kind !== 'vod' && p.kind !== 'live')) {
    return Promise.reject(new Error('Shout! TV: bad url'));
  }
  var base = {
    id: 'shouttv:' + p.kind + ':' + p.id,
    title: p.q.t || 'Shout! TV',
    url: url,
    type: 'movie',
    cover: p.q.c || undefined,
    description: p.q.d || undefined,
    episodes: _episode(p)
  };
  var path = p.kind === 'live' ? '/api/v2/event/' + p.id : '/api/v2/vod/' + p.id;
  return _api(path).then(function (d) {
    if (d && d.title) base.title = _trim(d.title);
    if (d && _cover(d)) base.cover = _cover(d);
    if (d && d.description) base.description = _trim(d.description);
    return base;
  }).catch(function () { return base; });
}

function getEpisodes(url, opts) {
  var p = _parseUrl(url);
  if (!p) return Promise.reject(new Error('Shout! TV: bad url'));
  return Promise.resolve(_episode(p));
}

function getVideoSources(episodeUrl, opts) {
  var m = /^shouttv:\/\/play\/(vod|live)\/(.+)$/.exec(String(episodeUrl || ''));
  if (!m) return Promise.reject(new Error('Shout! TV: bad episode url'));
  var kind = m[1], id = m[2];
  var path = kind === 'live' ? '/api/v2/stream/event/' + id : '/api/v2/stream/vod/' + id;
  return _guest().then(function (auth) {
    return _getJson(API + path, auth).then(function (d) {
      if (!d || !d.playerUrlCallback) throw new Error('Shout! TV: no player callback');
      return _getJson(d.playerUrlCallback, null);
    });
  }).then(function (d) {
    var hls = (d && (d.hlsUrl || (d.hls && d.hls.url))) || null;
    if (!hls) throw new Error('Shout! TV: no HLS stream in callback');
    var subs = [];
    var raw = (d && d.subtitles) || [];
    for (var i = 0; i < raw.length; i++) {
      var s = raw[i];
      if (s && s.url && (s.languageCode || s.language || s.lang)) {
        subs.push({
          url: String(s.url),
          lang: String(s.languageCode || s.language || s.lang).split(/[-_]/)[0],
          label: String(s.label || s.languageCode || s.language || s.lang)
        });
      }
    }
    var out = [{
      url: String(hls),
      quality: 'Auto',
      label: kind === 'live' ? 'Live' : 'Auto',
      container: 'hls'
    }];
    if (subs.length) out[0].subtitles = subs;
    return out;
  });
}
