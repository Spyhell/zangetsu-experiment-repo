// OnDemandKorea source for the Zangetsu app.
// Backend: OnDemandKorea (ondemandkorea.com) — free K-drama / variety /
// movies, free-with-ads. Public content API, no login, no cookie, no key.
//   API base: https://odkmedia.io/odx/api/v3
//   Required header on EVERY call: 'Service-Name: odk'
//   (without it the API answers 400 'Service-Name header is invalid').
//   Optional: 'Accept-Language: en'. All JSON is snake_case.
// Verified live from this VM on 2026-11-30 (curl, anonymous):
//   Home rails: GET /curation/home-curation-default/contents/<rail>/
//     ?new_carousel_type=True -> result.contents.{title,carousels[]}
//     (featured-collection 22, popular 50; rail items carry categories[]
//     with a 'kocowa' slug — those are kept OUT of home rows, unprobed).
//   Search: GET /search/?q=<query>&page=N -> result.results[]
//     (param is 'q'; 'taxi' -> 3 results incl. A Taxi Driver).
//   Detail: GET /program/<slug>/ -> result {id, title, synopsis,
//     produce_year, images{poster_portrait,poster_landscape}, genres}.
//     NOTE: direct_play_episode is null in raw JSON — always call the
//     episodes endpoint for the episode id, never rely on that field.
//   Episodes: GET /program/<slug>/episodes/?page_size=50
//     -> result.results[] {id, title, number, sales_type, meta.is_kocowa}.
//     Movies = 1 episode ('Main Movie'); drama numbers are sane (1..N)
//     but movie 'number' is a date (20170927) — replaced with the
//     sequential position when out of range. Only FREE/GUEST episodes
//     are listed (PREMIUM ones need a login and would fail at playback).
//   Streams: GET /playback/<episodeId>/ -> result.sources[0].url (HLS).
//     Ship the URL EXACTLY as returned: movies use the
//     ol.ondemandkorea.com SSAI ad-wrapper URL — do NOT unwrap its
//     stream_url param (that would skip ads / break the SSAI session).
//     Some drama goes direct to hls-mh.ondemandkorea.com. drm:{} = no DRM.
//     Subtitles: result.text_tracks where codec === 'vtt'; entries REQUIRE
//     lang — the track 'language' field is mapped as-is ('en','ko','zh-Hans').
//   Playback verified end-to-end: A Taxi Driver (ep 365192, GUEST) —
//   wrapper master 200, real m3u8 200 (6 variants, no EXT-X-KEY), 720p
//   variant 200, first .ts 200; My Sibling's Romance 2 E1 (ep 3522261,
//   FREE, KOCoWA) — direct master 200, 720p variant 200, first segment 200.
// ES5 only. 'Connection': 'close' on every fetch (undici keep-alive bug
// class). Timer-safe withTimeout (race only when BOTH setTimeout and
// clearTimeout exist — the phone build lacks clearTimeout; see AGENT.md).

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'ondemandkorea';

var API = 'https://odkmedia.io/odx/api/v3';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

function getInfo() {
  return {
    name: 'OnDemandKorea', lang: 'en',
    baseUrl: 'https://www.ondemandkorea.com',
    logo: 'https://www.ondemandkorea.com/favicon.ico',
    type: 'movie', version: '1.0.0'
  };
}

function _trim(s) { return String(s == null ? '' : s).trim(); }

function _withTimeout(promise, ms, what) {
  if (typeof setTimeout === 'function' && typeof clearTimeout === 'function') {
    return new Promise(function (resolve, reject) {
      var done = false;
      var t = setTimeout(function () {
        if (!done) { done = true; reject(new Error('OnDemandKorea: timeout ' + what)); }
      }, ms);
      promise.then(function (v) {
        if (!done) { done = true; clearTimeout(t); resolve(v); }
      }, function (e) {
        if (!done) { done = true; clearTimeout(t); reject(e); }
      });
    });
  }
  return promise;
}

function _fetchText(url) {
  var headers = {
    'User-Agent': UA,
    'Accept': 'application/json',
    'Accept-Language': 'en',
    'Service-Name': 'odk',
    'Connection': 'close',
    'Referer': 'https://www.ondemandkorea.com/'
  };
  var req = fetch(url, { headers: headers }).then(function (r) {
    if (!r.ok) throw new Error('OnDemandKorea: HTTP ' + r.status + ' for ' + url);
    return r.text();
  });
  return _withTimeout(req, 25000, url);
}

function _getJson(url) {
  return _fetchText(url).then(function (t) { return JSON.parse(t); });
}

function _result(d, what) {
  if (!d || typeof d !== 'object' || !d.result) {
    throw new Error('OnDemandKorea: ' + what + ' returned no result');
  }
  return d.result;
}

function _cover(images) {
  if (!images) return null;
  return images.poster_portrait || images.poster_landscape || images.poster || null;
}

function _isKocowa(p) {
  var cats = (p && p.categories) || [];
  for (var i = 0; i < cats.length; i++) {
    if (cats[i] && cats[i].slug === 'kocowa') return true;
  }
  return false;
}

function _itemFromProgram(p) {
  if (!p || !p.slug || !_trim(p.title)) return null;
  return {
    id: 'odk:' + p.slug,
    title: _trim(p.title),
    url: 'ondemandkorea://program/' + p.slug,
    type: 'movie',
    cover: _cover(p.images)
  };
}

var HOME_RAILS = ['featured-collection', 'popular', 'recent-movies', 'whats-new'];

function _rail(rail) {
  return _getJson(API + '/curation/home-curation-default/contents/' +
    encodeURIComponent(rail) + '/?new_carousel_type=True')
    .then(function (d) {
      var contents = _result(d, 'rail ' + rail).contents || {};
      var title = _trim(contents.title) || rail;
      var cars = contents.carousels || [];
      var items = [], seen = {};
      for (var i = 0; i < cars.length; i++) {
        // Most rails list programs; whats-new lists EPISODES whose program
        // is nested under .program — normalize to the program either way.
        var prog = (cars[i] && cars[i].program) || cars[i];
        if (_isKocowa(prog)) continue;  // KOCoWA kept out of home rows
        var it = _itemFromProgram(prog);
        if (it && !seen[it.id]) { seen[it.id] = true; items.push(it); }
      }
      if (!items.length) return null;
      return { title: title, items: items };
    })
    .catch(function () { return null; });
}

function getHome(opts) {
  var jobs = [];
  for (var i = 0; i < HOME_RAILS.length; i++) jobs.push(_rail(HOME_RAILS[i]));
  return Promise.all(jobs).then(function (rows) {
    var out = [];
    for (var i = 0; i < rows.length; i++) if (rows[i]) out.push(rows[i]);
    if (!out.length) throw new Error('OnDemandKorea: home is empty');
    return out;
  });
}

function search(query, page, opts) {
  var q = _trim(query);
  if (!q) return Promise.resolve([]);
  var url = API + '/search/?q=' + encodeURIComponent(q) +
    '&page=' + (page || 1);
  return _getJson(url).then(function (d) {
    var res = _result(d, 'search');
    var list = res.results || [];
    var out = [], seen = {};
    for (var i = 0; i < list.length; i++) {
      var it = _itemFromProgram(list[i]);
      if (it && !seen[it.id]) { seen[it.id] = true; out.push(it); }
    }
    return out;
  });
}

function _program(slug) {
  return _getJson(API + '/program/' + encodeURIComponent(slug) + '/')
    .then(function (d) { return _result(d, 'program ' + slug); });
}

function _episodes(slug) {
  return _getJson(API + '/program/' + encodeURIComponent(slug) +
    '/episodes/?page_size=50')
    .then(function (d) {
      var res = _result(d, 'episodes ' + slug);
      var list = res.results || [];
      var eps = [];
      for (var i = 0; i < list.length; i++) {
        var e = list[i];
        if (!e || !e.id) continue;
        // Only free episodes — PREMIUM needs a login and fails at playback.
        if (e.sales_type !== 'FREE' && e.sales_type !== 'GUEST') continue;
        var n = (typeof e.number === 'number') ? e.number : parseInt(e.number, 10);
        if (isNaN(n) || n < 1 || n > 9999) n = eps.length + 1;
        var title = _trim(e.title);
        if (!title) title = 'Episode ' + n;
        eps.push({
          id: 'odk:ep:' + e.id,
          title: title,
          url: 'ondemandkorea://episode/' + e.id,
          number: n,
          thumbnail: (e.images && e.images.thumbnail) || null
        });
      }
      // API returns newest-first; present episodes in viewing order.
      eps.sort(function (a, b) { return a.number - b.number; });
      return eps;
    });
}

function getDetail(url, opts) {
  var m = /^ondemandkorea:\/\/program\/(.+)$/.exec(String(url || ''));
  if (!m) return Promise.reject(new Error('OnDemandKorea: bad url'));
  var slug = m[1];
  return Promise.all([_program(slug), _episodes(slug)])
    .then(function (res) {
      var p = res[0], eps = res[1];
      if (!_trim(p.title)) throw new Error('OnDemandKorea: empty program');
      if (!eps.length) throw new Error('OnDemandKorea: no free episodes (premium only?)');
      var year = null;
      if (p.produce_year != null) year = String(p.produce_year);
      var desc = _trim(p.synopsis);
      var genres = p.genres || [];
      var gnames = [];
      for (var i = 0; i < genres.length; i++) {
        if (genres[i] && genres[i].title) gnames.push(genres[i].title);
      }
      if (gnames.length && desc) desc = desc + ' [' + gnames.join(', ') + ']';
      return {
        id: 'odk:' + slug,
        title: _trim(p.title),
        url: 'ondemandkorea://program/' + slug,
        type: 'movie',
        cover: _cover(p.images),
        description: desc || null,
        year: year,
        episodes: eps
      };
    });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) { return d.episodes || []; });
}

function getVideoSources(episodeUrl, opts) {
  var m = /^ondemandkorea:\/\/episode\/(\d+)$/.exec(String(episodeUrl || ''));
  if (!m) return Promise.reject(new Error('OnDemandKorea: bad episode url'));
  var epId = m[1];
  return _getJson(API + '/playback/' + encodeURIComponent(epId) + '/')
    .then(function (d) {
      var res = _result(d, 'playback ' + epId);
      var sources = res.sources || [];
      var src = null;
      for (var i = 0; i < sources.length; i++) {
        var s = sources[i];
        if (s && s.url && /^https?:\/\//i.test(s.url)) { src = s; break; }
      }
      if (!src) throw new Error('OnDemandKorea: no stream URL (premium/login-only?)');
      var subs = [];
      var tracks = res.text_tracks || [];
      for (var j = 0; j < tracks.length; j++) {
        var t = tracks[j];
        // VTT only (the app plays VTT natively); lang is REQUIRED per contract.
        if (!t || t.codec !== 'vtt' || !t.url) continue;
        var lang = _trim(t.language);
        if (!lang) continue;
        subs.push({ url: t.url, lang: lang, label: _trim(t.label) || lang });
      }
      var out = {
        url: src.url,
        quality: _trim(src.preset) || '720p',
        container: 'hls',
        label: 'OnDemandKorea · ' + (_trim(src.preset) || 'HLS'),
        headers: { 'User-Agent': UA, 'Referer': 'https://www.ondemandkorea.com/', 'Connection': 'close' }
      };
      if (subs.length) out.subtitles = subs;
      return [out];
    });
}
