// wedotv source for the Zangetsu app.
// Backend: wedotv.com free AVOD - no key, no login.
//   Home rows: GET /api-v2.0.2/playlist.php?row=<playlistId>&poster_format=landscape
//              -> {items:[{id,title,category,url_handler,portrait,description}]}
//              (row ids from en-us home/movies/series pages 2026-12-12;
//              rows without id, lazy fallback).
//   Search:    GET /api-v2.0.2/search.php?query=<q>
//              -> {searchResults:[{media_catalog_id,title,image,url}]}
//   Detail:    GET /en-us/<slug> HTML. Series carry episode-card anchors
//              (data-season/data-episode/data-video-id + <h4> title);
//              movies carry #start-player-button data-video-id.
//   Stream:    GET /api-v2.0.2/player_video.php?video_id=<id>
//              -> {video_source: clear HLS master, title, subtitles:
//                  [{label, srclang, src}]} - master->variant no
//              EXT-X-KEY -> segment 206 verified 2026-12-12 for
//              My Name Is Nobody (video 30147, 360-1080p, subs ar/en/pl/
//              nl/it/fr/es/de exposed with lang). Single audio track.
//   geoRestricted=false on sampled detail; en-int catalog exists.
//   India playback unverified.
// ES5 only.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'wedotv';

var SITE = 'https://www.wedotv.com';
var API = SITE + '/api-v2.0.2';
var UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';

function getInfo() {
  return {
    name: 'wedotv', lang: 'en',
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
function _unescape(s) {
  return _trim(String(s || '')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
}

// Timer-safe withTimeout: race only when BOTH timers exist.
function _withTimeout(promise, ms, label) {
  if (typeof setTimeout !== 'function' || typeof clearTimeout !== 'function') return promise;
  var t = null;
  var timer = new Promise(function (_, rej) {
    t = setTimeout(function () { rej(new Error('wedotv: timeout ' + label)); }, ms);
  });
  return Promise.race([promise, timer]).then(function (v) {
    clearTimeout(t); return v;
  }, function (e) { clearTimeout(t); throw e; });
}

function _get(url, isJson) {
  var headers = { 'User-Agent': UA, 'Accept': isJson ? 'application/json' : '*/*', 'Connection': 'close' };
  return _withTimeout(fetch(url, { headers: headers }), 25000, url).then(function (r) {
    if (!r.ok) throw new Error('wedotv: HTTP ' + r.status + ' ' + url);
    return isJson ? r.json() : r.text();
  });
}

// Item urls self-contained: wedotv://title?path=/en-us/<slug>&t=&c=&d=
function _itemUrl(path, title, cover, desc) {
  return 'wedotv://title?path=' + _enc(path) + '&t=' + _enc(title) +
    '&c=' + _enc(cover || '') + '&d=' + _enc(desc || '');
}

function _parseUrl(url) {
  var m = /^wedotv:\/\/([^?]+)\?(.*)$/.exec(String(url || ''));
  if (!m) return null;
  var q = {};
  var parts = (m[2] || '').split('&');
  for (var i = 0; i < parts.length; i++) {
    var kv = parts[i].split('=');
    if (kv[0]) q[kv[0]] = _dec(kv.slice(1).join('='));
  }
  return { kind: m[1], q: q };
}

var _ROWS = [
  ['New on wedotv', '173'],
  ['Series', '263'],
  ['Comedy', '164'],
  ['Thriller', '172'],
  ['Horror', '205'],
  ['Romantic Movies', '202'],
  ['Western', '193'],
  ['Documentary', '192']
];

function _row(title, rowId) {
  var u = API + '/playlist.php?row=' + rowId + '&poster_format=landscape';
  return _get(u, true).then(function (d) {
    var items = [], seen = {};
    var list = (d && d.items) || [];
    for (var i = 0; i < list.length && items.length < 20; i++) {
      var o = list[i];
      if (!o || !o.title || !o.url_handler || seen[o.id]) continue;
      seen[o.id] = true;
      items.push({
        id: 'wedotv:' + o.id,
        title: _trim(o.title),
        url: _itemUrl(o.url_handler, o.title, o.portrait || o.image_placeholder, o.description),
        type: 'movie',
        cover: o.portrait || o.image_placeholder || undefined,
        description: _trim(o.description || '') || undefined
      });
    }
    if (!items.length) return null;
    return { title: title, items: items };
  });
}

function getHome(opts) {
  var jobs = _ROWS.map(function (r) {
    return _row(r[0], r[1]).catch(function () { return null; });
  });
  return Promise.all(jobs).then(function (rows) {
    var out = [];
    for (var i = 0; i < rows.length; i++) if (rows[i]) out.push(rows[i]);
    if (!out.length) throw new Error('wedotv: home came back empty');
    return out;
  });
}

function search(query, page, opts) {
  var q = _trim(query);
  if (!q) return Promise.resolve([]);
  return _get(API + '/search.php?query=' + _enc(q), true).then(function (d) {
    var out = [], seen = {};
    var list = (d && d.searchResults) || [];
    for (var i = 0; i < list.length && out.length < 30; i++) {
      var o = list[i];
      if (!o || !o.title || !o.url || seen[o.media_catalog_id]) continue;
      seen[o.media_catalog_id] = true;
      out.push({
        id: 'wedotv:' + o.media_catalog_id,
        title: _trim(o.title),
        url: _itemUrl(o.url, o.title, o.image, ''),
        type: 'movie',
        cover: o.image || undefined
      });
    }
    return out;
  });
}

function _episodesFromPage(path, fallbackTitle) {
  return _get(SITE + path, false).then(function (html) {
    var text = String(html || '');
    if (/geoRestricted\s*=\s*true/.test(text)) {
      throw new Error('wedotv: geo-restricted in your region');
    }
    var eps = [], seen = {};
    var re = /<a[^>]*data-season="(\d+)"[^>]*data-episode="(\d+)"[^>]*class="episode-card"[\s\S]*?data-video-id="(\d+)"[\s\S]*?<h4[^>]*>([^<]+)<\/h4>/g;
    var m;
    while ((m = re.exec(text)) !== null && eps.length < 200) {
      if (seen[m[3]]) continue;
      seen[m[3]] = true;
      eps.push({
        id: 'wedotv:ep:' + m[3],
        number: parseInt(m[2], 10),
        title: 'S' + m[1] + ' E' + m[2] + ': ' + _unescape(m[4]),
        url: 'wedotv://play?vid=' + m[3] + '&t=' + _enc(_unescape(m[4]))
      });
    }
    if (eps.length) return eps;
    var single = /id="start-player-button"[^>]*data-video-id="(\d+)"/.exec(text) ||
      /data-video-id="(\d+)"[^>]*id="start-player-button"/.exec(text);
    if (single) {
      return [{
        id: 'wedotv:ep:' + single[1],
        number: 1,
        title: fallbackTitle || 'Watch',
        url: 'wedotv://play?vid=' + single[1] + '&t=' + _enc(fallbackTitle || '')
      }];
    }
    throw new Error('wedotv: no playable video on page');
  });
}

function getDetail(url, opts) {
  var p = _parseUrl(url);
  if (!p || !p.q.path) return Promise.reject(new Error('wedotv: bad url'));
  var base = {
    id: 'wedotv:' + p.q.path,
    title: p.q.t || 'wedotv',
    url: url,
    type: 'movie',
    cover: p.q.c || undefined,
    description: p.q.d || undefined
  };
  return _episodesFromPage(p.q.path, p.q.t).then(function (eps) {
    base.episodes = eps;
    return base;
  });
}

function getEpisodes(url, opts) {
  var p = _parseUrl(url);
  if (!p || !p.q.path) return Promise.reject(new Error('wedotv: bad url'));
  return _episodesFromPage(p.q.path, p.q.t);
}

function getVideoSources(episodeUrl, opts) {
  var p = _parseUrl(episodeUrl);
  if (!p || p.kind !== 'play' || !p.q.vid) {
    return Promise.reject(new Error('wedotv: bad episode url'));
  }
  return _get(API + '/player_video.php?video_id=' + _enc(p.q.vid), true).then(function (d) {
    if (!d || !d.video_source) throw new Error('wedotv: no stream URL');
    var subs = [], seen = {};
    var list = d.subtitles || [];
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      if (!s || !s.src || !s.srclang || seen[s.srclang]) continue;
      seen[s.srclang] = true;
      subs.push({ url: s.src, lang: String(s.srclang).toLowerCase(), label: s.label || s.srclang });
    }
    var src = { url: d.video_source, quality: 'Auto', container: 'hls' };
    if (subs.length) src.subtitles = subs;
    return [src];
  });
}
