// RTM Klik source for the Zangetsu app.
// Backend: RTM Klik (Malaysian public TV, rtmklik.rtm.gov.my) Glue API —
// no key, no login.
//   Catalog: GET https://rtm.glueapi.io/v3/content?idSchemas=<schema>
//     &limit=&offset=   schemas: 2003 movies (292), 2005 programs (744),
//     2006 program episodes, 2009 periodic/documentary, 2010 periodic eps
//   Search:  GET https://rtm.glueapi.io/v3/content?q=<q>
//     &idSchemas=2003,2005,2009
//   Detail:  GET https://rtm.glueapi.io/v3/content/<id>
//     (data.program_episode / data.periodic_episode carry episode ids)
//   Stream:  GET https://rtm-cav.glueapi.io/prod/content-asset-view-cache
//     ?idContent=<id> -> asset.hlsManifestPath (CloudFront clear HLS,
//     240p-1080p, master->variant no EXT-X-KEY -> segment 206 verified
//     2026-12-14 on Bibik Mega Viral id 41216; single audio, no subs
//     in master — subtitle EXT-X-MEDIA exposed with lang if present).
// Free public-broadcaster catalog. India playback unverified. ES5 only.

var API = 'https://rtm.glueapi.io/v3/content';
var CAV = 'https://rtm-cav.glueapi.io/prod/content-asset-view-cache';
var IMG = 'https://rtm-images.glueapi.io/1280x0/';
var SITE = 'https://rtmklik.rtm.gov.my';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

function getInfo() {
  return {
    name: 'RTM Klik', lang: 'ms',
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

// Timer-safe withTimeout: the app runtime may lack setTimeout/clearTimeout
// (AnimeAlbTV v1.0.3 lesson) — race only when BOTH exist, else bare promise.
function _withTimeout(promise, ms, label) {
  if (typeof setTimeout !== 'function' || typeof clearTimeout !== 'function') return promise;
  var t = null;
  var timer = new Promise(function (_, rej) {
    t = setTimeout(function () { rej(new Error('RTM Klik: timeout ' + label)); }, ms);
  });
  return Promise.race([promise, timer]).then(function (v) {
    clearTimeout(t); return v;
  }, function (e) { clearTimeout(t); throw e; });
}

function _getJson(url) {
  var headers = {
    'User-Agent': UA, 'Accept': 'application/json',
    'Referer': SITE + '/', 'Connection': 'close'
  };
  return _withTimeout(fetch(url, { headers: headers }), 25000, url).then(function (r) {
    if (!r.ok) throw new Error('RTM Klik: HTTP ' + r.status + ' ' + url);
    return r.json();
  });
}

function _cover(o) {
  var imgs = (o && o.data && o.data.images) || {};
  var keys = ['poster', 'feature', 'thumbnail', 'title', 'feature-mobile'];
  for (var i = 0; i < keys.length; i++) {
    var im = imgs[keys[i]];
    if (im && im.path) return IMG + im.path;
  }
  return null;
}

function _title(o) {
  return _trim((o && (o.longTitle || o.title)) ||
    (o && o.data && o.data.title) || '');
}

function _hasEpisodes(o) {
  var d = (o && o.data) || {};
  if (o.idSchema === 2003) return true;
  var eps = d.program_episode || d.periodic_episode || [];
  return eps.length > 0;
}

// Item urls are self-contained: rtmklik://item/<id>?t=&c=&d=
function _toItem(o) {
  if (!o || !o.id) return null;
  var title = _title(o);
  if (!title) return null;
  var cover = _cover(o) || '';
  var desc = _trim((o.data && o.data.description) || '');
  return {
    id: 'rtmklik:' + o.id,
    title: title,
    url: 'rtmklik://item/' + o.id + '?t=' + _enc(title) +
      '&c=' + _enc(cover) + '&d=' + _enc(desc),
    type: 'movie',
    cover: cover || undefined,
    description: desc || undefined
  };
}

function _parseUrl(url) {
  var m = /^rtmklik:\/\/(item|play)\/([^?]+)(?:\?(.*))?$/.exec(String(url || ''));
  if (!m) return null;
  var q = {};
  var parts = (m[3] || '').split('&');
  for (var i = 0; i < parts.length; i++) {
    var kv = parts[i].split('=');
    if (kv[0]) q[kv[0]] = _dec(kv[1] || '');
  }
  return { kind: m[1], id: m[2], q: q };
}

var _ROWS = [
  ['Movies', '2003', 0],
  ['Programmes', '2005', 0],
  ['Documentaries', '2009', 0],
  ['More Movies', '2003', 20]
];

function _row(title, schema, offset) {
  var u = API + '?idSchemas=' + schema + '&limit=30&offset=' + offset;
  return _getJson(u).then(function (d) {
    var items = [];
    var list = (d && d.data) || [];
    for (var i = 0; i < list.length && items.length < 20; i++) {
      if (!_hasEpisodes(list[i])) continue;
      var it = _toItem(list[i]);
      if (it) items.push(it);
    }
    if (!items.length) return null;
    return { title: title, items: items };
  });
}

function getHome(opts) {
  var jobs = _ROWS.map(function (r) {
    return _row(r[0], r[1], r[2]).catch(function () { return null; });
  });
  return Promise.all(jobs).then(function (rows) {
    var out = [];
    for (var i = 0; i < rows.length; i++) if (rows[i]) out.push(rows[i]);
    if (!out.length) throw new Error('RTM Klik: home came back empty');
    return out;
  });
}

function search(query, page, opts) {
  var q = _trim(query);
  if (!q) return Promise.resolve([]);
  var pg = parseInt(page, 10);
  if (isNaN(pg) || pg < 1) pg = 1;
  var u = API + '?q=' + _enc(q) + '&idSchemas=2003,2005,2009' +
    '&limit=30&offset=' + ((pg - 1) * 30);
  return _getJson(u).then(function (d) {
    var out = [];
    var list = (d && d.data) || [];
    for (var i = 0; i < list.length; i++) {
      if (!_hasEpisodes(list[i])) continue;
      var it = _toItem(list[i]);
      if (it) out.push(it);
    }
    return out;
  });
}

function _episodesFrom(o) {
  var d = (o && o.data) || {};
  var eps = d.program_episode || d.periodic_episode || [];
  var out = [];
  for (var i = 0; i < eps.length; i++) {
    if (!eps[i] || !eps[i].id) continue;
    var t = _trim(eps[i].title || '');
    var numM = /EP\s*(\d+)/i.exec(t);
    out.push({
      id: 'rtmklik:ep:' + eps[i].id,
      number: numM ? parseInt(numM[1], 10) : i + 1,
      title: t || ('Episode ' + (i + 1)),
      url: 'rtmklik://play/' + eps[i].id
    });
  }
  if (!out.length) {
    out.push({
      id: 'rtmklik:ep:' + o.id,
      number: 1,
      title: 'Watch',
      url: 'rtmklik://play/' + o.id
    });
  }
  return out;
}

function getDetail(url, opts) {
  var p = _parseUrl(url);
  if (!p) return Promise.reject(new Error('RTM Klik: bad url'));
  return _getJson(API + '/' + _enc(p.id)).then(function (o) {
    return {
      id: 'rtmklik:' + p.id,
      title: _title(o) || p.q.t || 'RTM Klik',
      url: url,
      type: 'movie',
      cover: _cover(o) || p.q.c || undefined,
      description: _trim((o.data && o.data.description) || '') || p.q.d || undefined,
      episodes: _episodesFrom(o)
    };
  });
}

function getEpisodes(url, opts) {
  var p = _parseUrl(url);
  if (!p) return Promise.reject(new Error('RTM Klik: bad url'));
  return _getJson(API + '/' + _enc(p.id)).then(function (o) {
    return _episodesFrom(o);
  });
}

// Fetch a master playlist, confirm it is a real clear playlist, and pull
// any subtitle EXT-X-MEDIA tracks out as {url, lang, label}.
function _probeMaster(url) {
  var headers = { 'User-Agent': UA, 'Connection': 'close' };
  return _withTimeout(fetch(url, { headers: headers }), 20000, 'master').then(function (r) {
    if (!r.ok) throw new Error('RTM Klik: stream unavailable (HTTP ' + r.status + ')');
    return r.text();
  }).then(function (body) {
    if (body.indexOf('#EXTM3U') === -1) throw new Error('RTM Klik: stream unavailable (bad playlist)');
    var subs = [];
    var lines = String(body).split('\n');
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (line.indexOf('#EXT-X-MEDIA:') !== 0) continue;
      if (line.indexOf('TYPE=SUBTITLES') === -1) continue;
      var uri = /URI="([^"]+)"/.exec(line);
      if (!uri) continue;
      var langM = /LANGUAGE="([^"]+)"/.exec(line);
      var nameM = /NAME="([^"]+)"/.exec(line);
      var lang = langM ? langM[1].toLowerCase() : 'ms';
      if (lang === 'msa' || lang === 'may') lang = 'ms';
      if (lang === 'eng') lang = 'en';
      var subUrl = uri[1];
      if (!/^https?:\/\//i.test(subUrl)) {
        subUrl = url.replace(/[^\/]+($|\?.*$)/, '') + subUrl;
      }
      subs.push({ url: subUrl, lang: lang, label: nameM ? nameM[1] : lang });
    }
    return subs;
  });
}

function getVideoSources(episodeUrl, opts) {
  var p = _parseUrl(episodeUrl);
  if (!p) return Promise.reject(new Error('RTM Klik: bad episode url'));
  return _getJson(CAV + '?idContent=' + _enc(p.id)).then(function (d) {
    var asset = (d && d.asset) || {};
    var hls = asset.hlsManifestPath || asset.hlsManifestPathVoD || asset.hlsManifestPathAlt;
    if (!hls || !/^https?:\/\//i.test(hls)) {
      throw new Error('RTM Klik: no stream asset for this title');
    }
    return _probeMaster(hls).then(function (subs) {
      var src = { url: hls, quality: 'Auto', container: 'hls' };
      if (subs.length) src.subtitles = subs;
      return [src];
    });
  });
}
