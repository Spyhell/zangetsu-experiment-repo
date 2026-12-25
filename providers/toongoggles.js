// Toon Goggles source for the Zangetsu app.
// Backend: toongoggles.com (OTTera platform) public JSON API — no key, no login.
//   Config:  GET https://api.toongoggles.com/getconfiguration?<base> -> sections with
//            collection parent_ids (row ids below from live config 2026-12-11).
//   Row:     GET https://api.toongoggles.com/getreferencedobjects?<base>
//            &parent_id=<collection>&parent_type=collection&max=20
//   Search:  GET https://api.toongoggles.com/search?<base>&object_type=show|video&key=<q>
//   Show eps: GET .../getreferencedobjects?<base>&parent_id=<showId>
//            &parent_type=show -> video objects with show_info.
//   Stream:  GET https://api.toongoggles.com/embeddedVideoPlayer?<base>&id=<videoId>
//            -> JS text embedding the real stream URL:
//              * VOD: Kaltura playManifest applehttp master m3u8 (clear,
//                no EXT-X-KEY; variant->segment byte-verified 2026-12-11).
//                Subtitle EXT-X-MEDIA tracks in the master are exposed
//                with lang when present.
//              * Live: stream.ads.ottera.tv/playlist.m3u8?<params> — the
//                query carries channel identity, kept intact (master
//                verified 200 clear 2026-12-11).
//              * Fallback: bare Kaltura playManifest .../a.mp4.
//   Free, no login. India playback unverified (phone test in meta).
// ES5 only.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'toongoggles';

var API = 'https://api.toongoggles.com';
var SITE = 'https://www.toongoggles.com';
var BASE_Q = 'version=11.0&device_type=desktop&platform=web&partner=internal&language=en&connection=wifi';
var UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';

function getInfo() {
  return {
    name: 'Toon Goggles', lang: 'en',
    baseUrl: SITE,
    logo: SITE + '/themes/custom/tg/toon_goggles/favicon.png',
    type: 'movie', version: '1.0.1'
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
    t = setTimeout(function () { rej(new Error('Toon Goggles: timeout ' + label)); }, ms);
  });
  return Promise.race([promise, timer]).then(function (v) {
    clearTimeout(t); return v;
  }, function (e) { clearTimeout(t); throw e; });
}

function _get(url, isJson) {
  var headers = { 'User-Agent': UA, 'Accept': isJson ? 'application/json' : '*/*', 'Connection': 'close' };
  return _withTimeout(fetch(url, { headers: headers }), 25000, url).then(function (r) {
    if (!r.ok) throw new Error('Toon Goggles: HTTP ' + r.status + ' ' + url);
    return isJson ? r.json() : r.text();
  });
}

function _cover(o) {
  return o.thumbnail_url || o.widescreen_thumbnail_url || o.screencap_widescreen || null;
}
function _desc(o) {
  return _trim(o.short_description || o.long_description || '');
}

// Item urls are self-contained: toongoggles://<kind>/<id>?t=&c=&d=&p=
// kind: live | video | show. p = site path.
function _itemUrl(kind, o) {
  return 'toongoggles://' + kind + '/' + o.id +
    '?t=' + _enc(o.name) + '&c=' + _enc(_cover(o) || '') +
    '&d=' + _enc(_desc(o)) + '&p=' + _enc(o.url || '');
}

function _parseUrl(url) {
  var m = /^toongoggles:\/\/([^\/]+)\/([^\?]+)(?:\?(.*))?$/.exec(String(url || ''));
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
    id: 'toongoggles:' + kind + ':' + o.id,
    title: _trim(o.name),
    url: _itemUrl(kind, o),
    type: 'movie',
    cover: _cover(o) || undefined,
    description: _desc(o) || undefined
  };
}

var _ROWS = [
  ["Channels", '263655'],
  ["What's New", '255608'],
  ["Talking Tom and Friends", '261000'],
  ["TG Movies", '260146'],
  ["Comedy", '255619'],
  ["Adventure", '255618'],
  ["Hero HQ", '254931'],
  ["Espanol", '265778']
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
    if (!out.length) throw new Error('Toon Goggles: home came back empty');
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
        id: 'toongoggles:ep:' + o.id,
        number: num,
        title: _trim(label + (o.name || 'Episode ' + num)),
        url: 'toongoggles://play/' + o.id + '?p=' + _enc(o.url || '')
      });
    }
    return eps;
  });
}

function _singleEpisode(parsed) {
  var label = parsed.kind === 'live' ? 'Live' : 'Watch';
  return [{
    id: 'toongoggles:ep:' + parsed.id,
    number: 1,
    title: label,
    url: 'toongoggles://play/' + parsed.id + '?p=' + _enc(parsed.q.p || '')
  }];
}

function getDetail(url, opts) {
  var p = _parseUrl(url);
  if (!p || (p.kind !== 'video' && p.kind !== 'show' && p.kind !== 'live')) {
    return Promise.reject(new Error('Toon Goggles: bad url'));
  }
  var base = {
    id: 'toongoggles:' + p.kind + ':' + p.id,
    title: p.q.t || 'Toon Goggles',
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
  if (!p) return Promise.reject(new Error('Toon Goggles: bad url'));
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

// Fetch a master playlist, confirm it is a real clear playlist, and pull
// any subtitle EXT-X-MEDIA tracks out as {url, lang, label}.
function _probeMaster(url) {
  var headers = { 'User-Agent': UA, 'Connection': 'close' };
  return _withTimeout(fetch(url, { headers: headers }), 20000, 'master').then(function (r) {
    if (!r.ok) throw new Error('Toon Goggles: stream unavailable (HTTP ' + r.status + ')');
    return r.text();
  }).then(function (body) {
    if (body.indexOf('#EXTM3U') === -1) throw new Error('Toon Goggles: stream unavailable (bad playlist)');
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
      var lang = langM ? langM[1].toLowerCase() : 'en';
      if (lang === 'eng') lang = 'en';
      var suri = uri[1];
      if (!/^https?:\/\//i.test(suri)) suri = url.replace(/\/[^\/]*$/, '/') + suri.replace(/^\//, '');
      subs.push({ url: suri, lang: lang, label: nameM ? nameM[1] : lang });
    }
    return subs;
  });
}

function getVideoSources(episodeUrl, opts) {
  var p = _parseUrl(episodeUrl);
  if (!p || p.kind !== 'play') return Promise.reject(new Error('Toon Goggles: bad episode url'));
  return _playerJs(p.id, p.q.p).then(function (js) {
    var text = String(js || '').replace(/\\\//g, '/').replace(/\\u0026/g, '&');
    var m;
    // 1. VOD: Kaltura playManifest applehttp master (clear HLS).
    m = /https:\/\/cdnapisec\.kaltura\.com\/p\/\d+\/sp\/\d+\/playManifest\/entryId\/[^\/]+\/format\/applehttp\/[^"'\\\s]+/.exec(text);
    if (m) {
      var master = m[0];
      return _probeMaster(master).then(function (subs) {
        var src = { url: master, quality: 'Auto', container: 'hls' };
        if (subs.length) src.subtitles = subs;
        return [src];
      });
    }
    // 1b. OTTera otteravision master (AfroLandTV migrated off Kaltura
    // 2026-12-25; muxed audio, relative subtitle URIs absolutized).
    m = /https:\/\/[^\/"'\\\s]*otteravision\.com\/[^"'\\\s]+_master\.m3u8/.exec(text);
    if (m) {
      var omaster = m[0];
      return _probeMaster(omaster).then(function (subs) {
        var src = { url: omaster, quality: 'Auto', container: 'hls' };
        if (subs.length) src.subtitles = subs;
        return [src];
      });
    }
    // 2. Live: OTTera ads playlist — query carries channel identity.
    m = /https:\/\/stream\.ads\.ottera\.tv\/playlist\.m3u8\?[^"'\\\s]+/.exec(text);
    if (m) {
      var live = m[0];
      return _probeMaster(live).then(function (subs) {
        var src = { url: live, quality: 'Auto', container: 'hls', label: 'Live' };
        if (subs.length) src.subtitles = subs;
        return [src];
      });
    }
    // 3. Fallback: bare Kaltura MP4 playManifest.
    m = /https:\/\/cdnapisec\.kaltura\.com\/p\/\d+\/sp\/\d+\/playManifest\/entryId\/[^\/]+\/format\/url\/[^"'\\\s]+/.exec(text);
    if (m) {
      return [{ url: m[0], quality: 'Auto', container: 'mp4' }];
    }
    throw new Error('Toon Goggles: no stream URL in player response');
  });
}
