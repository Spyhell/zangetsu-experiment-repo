// Runtime source for the Zangetsu app.
// Backend: Runtime.tv (OTTera platform) public JSON API — no key, no login.
//   Config:  GET https://api-ott.runtime.tv/getconfiguration
//                ?version=11.0&device_type=desktop&platform=web&partner=internal
//                &language=en&connection=wifi
//            -> { sections[] (home/movie/series rows, each a collection
//               parent_id), requests{} } — row collection ids below are from
//            the live config fetched 2026-12-04.
//   Row:     GET https://api-ott.runtime.tv/getreferencedobjects
//                ?<base>&image_width=366&for_user=0&image_format=widescreen
//                &parent_id=<collection>&parent_type=collection&max=20
//            -> { objects[] } (type video|show|news; skip news).
//   Search:  GET https://api-ott.runtime.tv/search?<base>&image_width=366
//                &object_type=show|video&video_type=non_episode|linear&key=<q>
//   Show eps: GET .../getreferencedobjects?<base>&parent_id=<showId>
//                &parent_type=show -> { objects[] } video objects with
//                show_info {season_num, episode_num, sequential_episode_num}.
//                (Verified: Emergencias 11721 -> 8 eps; some shows return 0,
//                e.g. The Deerskins — those surface as empty episode lists.)
//   Stream:  GET https://api-ott.runtime.tv/embeddedVideoPlayer?<base>
//                &div_id=video_player&content_page_url=<site url>
//                &image_width=1280&mute=false&id=<videoId>&timestamp=<sec>
//            -> JS text embedding the real stream URL:
//              * live/linear channels: Amagi master m3u8
//                https://<host>.playouts.now.amagi.tv/playlist/<slug>/playlist.m3u8?...(ad params)
//                The query params are ad-targeting only: the STRIPPED master
//                returns a real multi-bitrate playlist (verified 200 for
//                Deal Or No Deal 17778 and Fear Factor 17780).
//              * VOD movies/episodes: AWS execute-api master.m3u8?payload=<b64>
//                (Kaltura playManifest behind it, 1080p variants, signed
//                URLs with ~1h expiry — re-fetched fresh on every play, never
//                cached). Fallback: bare Kaltura playManifest .../a.mp4.
//   Verified end to end 2026-12-04 (VM): live Deal Or No Deal + Fear Factor
//   Amagi masters 200; VOD Cobra 11 (28356) + Emergencias E1 (11722)
//   execute-api masters 200 with 1080p variants. Some titles are US
//   geo-restricted on paper (allowed_countries: US) but played from this VM.
//   Free tier; a $4.99/mo premium exists but live + catalog titles above
//   play without login.
// ES5 only.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'runtime';

var API = 'https://api-ott.runtime.tv';
var SITE = 'https://www.runtime.tv';
var BASE_Q = 'version=11.0&device_type=desktop&platform=web&partner=internal&language=en&connection=wifi';
var UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';

function getInfo() {
  return {
    name: 'Runtime', lang: 'en',
    baseUrl: SITE,
    logo: SITE + '/themes/custom/run/runtime/favicon.png',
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
    t = setTimeout(function () { rej(new Error('Runtime: timeout ' + label)); }, ms);
  });
  return Promise.race([promise, timer]).then(function (v) {
    clearTimeout(t); return v;
  }, function (e) { clearTimeout(t); throw e; });
}

function _get(url, isJson) {
  var headers = { 'User-Agent': UA, 'Accept': isJson ? 'application/json' : '*/*', 'Connection': 'close' };
  return _withTimeout(fetch(url, { headers: headers }), 25000, url).then(function (r) {
    if (!r.ok) throw new Error('Runtime: HTTP ' + r.status + ' ' + url);
    return isJson ? r.json() : r.text();
  });
}

function _api(path) { return _get(API + path, true); }

function _cover(o) {
  return o.thumbnail_url || o.widescreen_thumbnail_url || o.screencap_widescreen || null;
}

function _desc(o) {
  return _trim(o.short_description || o.long_description || '');
}

// Item urls are self-contained: runtime://<kind>/<id>?t=&c=&d=&p=
// kind: live | video | show. p = site path (e.g. /linear/deal-or-no-deal).
function _itemUrl(kind, o) {
  return 'runtime://' + kind + '/' + o.id +
    '?t=' + _enc(o.name) + '&c=' + _enc(_cover(o) || '') +
    '&d=' + _enc(_desc(o)) + '&p=' + _enc(o.url || '');
}

function _parseUrl(url) {
  var m = /^runtime:\/\/([^\/]+)\/([^\?]+)(?:\?(.*))?$/.exec(String(url || ''));
  if (!m) return null;
  var q = {};
  var parts = (m[3] || '').split('&');
  for (var i = 0; i < parts.length; i++) {
    var kv = parts[i].split('=');
    if (kv[0]) q[kv[0]] = _dec(kv[1] || '');
  }
  return { kind: m[1], id: m[2], q: q };
}

function _kindOf(o) {
  if (o.type === 'show') return 'show';
  if (o.video_type === 'linear' || o.video_type === 'live') return 'live';
  return 'video';
}

function _toItem(o) {
  if (!o || !o.id || !o.name) return null;
  if (o.type !== 'video' && o.type !== 'show') return null;
  var kind = _kindOf(o);
  return {
    id: 'runtime:' + kind + ':' + o.id,
    title: _trim(o.name),
    url: _itemUrl(kind, o),
    type: 'movie',
    cover: _cover(o) || undefined,
    description: _desc(o) || undefined
  };
}

var _ROWS = [
  ['Live Channels', '11356'],
  ['Trending', '7064'],
  ['Most Popular', '7100'],
  ['Movies', '797'],
  ['Series', '7094'],
  ['Documentary', '13'],
  ['SciFi', '18708'],
  ['Family & Kids', '14']
];

function _row(title, parentId) {
  var u = API + '/getreferencedobjects?' + BASE_Q +
    '&image_width=366&for_user=0&image_format=widescreen' +
    '&parent_id=' + parentId + '&parent_type=collection&max=20';
  return _get(u, true).then(function (d) {
    var items = [];
    var objs = (d && d.objects) || [];
    for (var i = 0; i < objs.length; i++) {
      var it = _toItem(objs[i]);
      if (it) items.push(it);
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
    if (!out.length) throw new Error('Runtime: home came back empty');
    return out;
  });
}

function search(query, page, opts) {
  var q = _trim(query);
  if (!q) return Promise.resolve([]);
  var k = _enc(q);
  var calls = [
    API + '/search?' + BASE_Q + '&image_width=366&object_type=show&key=' + k,
    API + '/search?' + BASE_Q + '&image_width=366&object_type=video&video_type=non_episode&key=' + k,
    API + '/search?' + BASE_Q + '&image_width=366&object_type=video&video_type=linear&key=' + k
  ].map(function (u) { return _get(u, true).catch(function () { return null; }); });
  return Promise.all(calls).then(function (rs) {
    var out = [], seen = {};
    for (var i = 0; i < rs.length; i++) {
      var objs = (rs[i] && rs[i].objects) || [];
      for (var j = 0; j < objs.length; j++) {
        var o = objs[j];
        if (!o || seen[o.id]) continue;
        seen[o.id] = true;
        var it = _toItem(o);
        if (it) out.push(it);
      }
    }
    return out.slice(0, 30);
  });
}

function _showEpisodes(showId) {
  var u = API + '/getreferencedobjects?' + BASE_Q +
    '&image_width=366&for_user=0&image_format=widescreen' +
    '&parent_id=' + showId + '&parent_type=show&max=100';
  return _get(u, true).then(function (d) {
    var eps = [];
    var objs = (d && d.objects) || [];
    for (var i = 0; i < objs.length; i++) {
      var o = objs[i];
      if (!o || o.type !== 'video' || !o.id) continue;
      var si = o.show_info || {};
      var num = parseInt(si.sequential_episode_num || si.episode_num || '', 10);
      if (isNaN(num)) num = i + 1;
      var label = '';
      if (si.season_num) label += 'S' + si.season_num + ' ';
      if (si.episode_num) label += 'E' + si.episode_num + ' ';
      eps.push({
        id: 'runtime:ep:' + o.id,
        number: num,
        title: _trim(label + (o.name || 'Episode ' + num)),
        url: 'runtime://play/' + o.id + '?p=' + _enc(o.url || '')
      });
    }
    return eps;
  });
}

function _singleEpisode(parsed) {
  var label = parsed.kind === 'live' ? 'Live' : 'Watch';
  return [{
    id: 'runtime:ep:' + parsed.id,
    number: 1,
    title: label,
    url: 'runtime://play/' + parsed.id + '?p=' + _enc(parsed.q.p || '')
  }];
}

function getDetail(url, opts) {
  var p = _parseUrl(url);
  if (!p || (p.kind !== 'video' && p.kind !== 'show' && p.kind !== 'live')) {
    return Promise.reject(new Error('Runtime: bad url'));
  }
  var base = {
    id: 'runtime:' + p.kind + ':' + p.id,
    title: p.q.t || 'Runtime',
    url: url,
    type: 'movie',
    cover: p.q.c || undefined,
    description: p.q.d || undefined
  };
  if (p.kind === 'show') {
    return _showEpisodes(p.id).then(function (eps) {
      base.episodes = eps;
      return base;
    });
  }
  base.episodes = _singleEpisode(p);
  return Promise.resolve(base);
}

function getEpisodes(url, opts) {
  var p = _parseUrl(url);
  if (!p) return Promise.reject(new Error('Runtime: bad url'));
  if (p.kind === 'show') return _showEpisodes(p.id);
  return Promise.resolve(_singleEpisode(p));
}

function _playerJs(videoId, sitePath) {
  var ts = Math.floor(Date.now() / 1000);
  var u = API + '/embeddedVideoPlayer?' + BASE_Q +
    '&div_id=video_player&content_page_url=' + _enc(SITE + (sitePath || '/')) +
    '&image_width=1280&mute=false&id=' + _enc(videoId) + '&timestamp=' + ts;
  return _get(u, false);
}

function _probeMaster(url) {
  var headers = { 'User-Agent': UA, 'Connection': 'close' };
  return _withTimeout(fetch(url, { headers: headers }), 20000, 'master').then(function (r) {
    if (!r.ok) throw new Error('Runtime: stream unavailable (HTTP ' + r.status + ')');
    return r.text();
  }).then(function (body) {
    if (body.indexOf('#EXTM3U') === -1) throw new Error('Runtime: stream unavailable (bad playlist)');
    return true;
  });
}

function getVideoSources(episodeUrl, opts) {
  var p = _parseUrl(episodeUrl);
  if (!p || p.kind !== 'play') return Promise.reject(new Error('Runtime: bad episode url'));
  return _playerJs(p.id, p.q.p).then(function (js) {
    var text = String(js || '').replace(/\\\//g, '/');
    var m;
    // 1. VOD: AWS execute-api master (Kaltura behind it, fresh signed URLs).
    m = /https:\/\/of5xi6lyjh\.execute-api\.us-west-2\.amazonaws\.com\/dev\/master\.m3u8\?payload=[A-Za-z0-9%_\-\.=]+/.exec(text);
    if (m) {
      var master = m[0];
      return _probeMaster(master).then(function () {
        return [{ url: master, quality: 'Auto', container: 'hls' }];
      });
    }
    // 2. Live: Amagi master — strip the ad-targeting query string.
    m = /https:\/\/[a-z0-9\-]+\.playouts\.now\.amagi\.tv\/playlist\/[^"'\\\s]+/.exec(text);
    if (m) {
      var stripped = m[0].split('?')[0];
      return _probeMaster(stripped).then(function () {
        return [{ url: stripped, quality: 'Auto', container: 'hls' }];
      });
    }
    // 3. Fallback: bare Kaltura MP4 playManifest.
    m = /https:\/\/cdnapisec\.kaltura\.com\/p\/\d+\/sp\/\d+\/playManifest\/entryId\/[^\/]+\/format\/url\/[^"'\\\s]+/.exec(text);
    if (m) {
      return [{ url: m[0], quality: 'Auto', container: 'mp4' }];
    }
    throw new Error('Runtime: no stream URL in player response');
  });
}
