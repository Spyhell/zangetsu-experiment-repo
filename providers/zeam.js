/* Zeam (zeam.com) — free live local news, ~200 US stations (Sinclair/VUit).
 * Chain: home SSR catalog (stationId/mediaId/name/cover) ->
 *   GET /api/services/StreamInfo?stationId=N -> { streamUrl, vastUrl,
 *   liveChannel } -> Syncbak HLS master (720p max, JWT access_token, 90s
 *   expiry, IP-bound: StreamInfo and playback must come from the same IP,
 *   which holds in-app since getVideoSources runs on the phone).
 * Verified 2026-12-06 from VM: KWCH Wichita (12653) + WIBW Topeka (12737)
 *   StreamInfo 200, master m3u8 200 with 720p/360p/234p variants.
 *   Media playlist 403s from this VM (JWT ip claim != VM egress IP);
 *   master validates the same JWT fine, so this is a VM-egress artifact —
 *   phone test is the verdict. No ads in-app (vastUrl preroll skipped).
 * type: movie, lang: en, version 1.0.0 */
'use strict';

var _SITE = 'https://zeam.com';
var _UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

function getInfo() {
  return {
    name: 'Zeam',
    lang: 'en',
    baseUrl: _SITE,
    logo: _SITE + '/images/zeamMetaImage.png',
    type: 'movie',
    version: '1.0.0'
  };
}

function _withTimeout(promise, ms, label) {
  if (typeof setTimeout !== 'function' || typeof clearTimeout !== 'function') return promise;
  return new Promise(function (resolve, reject) {
    var done = false;
    var t = setTimeout(function () {
      if (!done) { done = true; reject(new Error('timeout: ' + label)); }
    }, ms || 20000);
    promise.then(function (v) {
      if (!done) { done = true; clearTimeout(t); resolve(v); }
    }, function (e) {
      if (!done) { done = true; clearTimeout(t); reject(e); }
    });
  });
}

function _getText(url, referer) {
  var headers = { 'User-Agent': _UA, 'Accept': 'text/html,application/json,*/*' };
  if (referer) headers.Referer = referer;
  return _withTimeout(fetch(url, { headers: headers }), 25000, 'GET ' + url)
    .then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status + ' for ' + url);
      return r.text();
    });
}

function _getJson(url, referer) {
  return _getText(url, referer).then(function (t) { return JSON.parse(t); });
}

function _decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&#038;/g, '&')
    .replace(/\\u0026/g, '&').replace(/\\"/g, '"');
}

function _absImg(u) {
  if (!u) return null;
  if (u.indexOf('http') === 0) return u;
  if (u.indexOf('//') === 0) return 'https:' + u;
  return 'https://' + u.replace(/^\//, '');
}

/* Parse the home SSR "channels" array entries:
 * {"channelId":12653,"id":12653,"mediaId":13801656,...,"name":"KWCH ...",
 *  "city":"Wichita","state":"KS",...,"images":[{"url":".../400x224.png"}]} */
function _parseCatalog(html) {
  var out = [];
  var seen = {};
  var re = /"channelId":(\d+),"id":\d+,"mediaId":(\d+),"parentStationId":\d+,"name":"((?:[^"\\]|\\.)*)","city":"([^"]*)","state":"([^"]*)"/g;
  var m;
  while ((m = re.exec(html)) !== null) {
    var id = m[1];
    if (seen[id]) continue;
    seen[id] = true;
    var tail = html.slice(m.index, m.index + 4000);
    var cover = null;
    var cm = /"url":"([^"]*400x224\.png)"/.exec(tail);
    if (cm) cover = _absImg(cm[1]);
    if (!cover) {
      var cm2 = /"url":"([^"]+cloudfront[^"]+)"/.exec(tail);
      if (cm2) cover = _absImg(cm2[1]);
    }
    var title = _decodeEntities(m[3]).replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
    var loc = (m[4] ? m[4] : '') + (m[5] ? ', ' + m[5] : '');
    out.push({
      id: 'zeam-' + id,
      title: title,
      url: 'zeam://live/' + id,
      type: 'movie',
      cover: cover,
      _loc: loc
    });
  }
  return out;
}

function _toItem(c) {
  var item = { id: c.id, title: c.title, url: c.url, type: 'movie' };
  if (c.cover) item.cover = c.cover;
  return item;
}

function _stationId(url) {
  var m = /zeam:\/\/live\/(\d+)/.exec(String(url || ''));
  return m ? m[1] : null;
}

function getHome(opts) {
  return _getText(_SITE + '/').then(function (html) {
    var items = _parseCatalog(html).map(_toItem);
    if (!items.length) throw new Error('Zeam: no stations parsed from home');
    return [{ title: 'Live Local News', items: items }];
  });
}

function search(query, page, opts) {
  var q = String(query || '').toLowerCase();
  if (!q) return [];
  return _getText(_SITE + '/').then(function (html) {
    var all = _parseCatalog(html);
    var out = [];
    for (var i = 0; i < all.length; i++) {
      var c = all[i];
      var hay = (c.title + ' ' + (c._loc || '')).toLowerCase();
      if (hay.indexOf(q) !== -1) out.push(_toItem(c));
    }
    return out;
  });
}

function getDetail(url, opts) {
  var sid = _stationId(url);
  if (!sid) return Promise.reject(new Error('Zeam: bad url ' + url));
  return _getJson(_SITE + '/api/services/StreamInfo?stationId=' + sid, _SITE + '/')
    .then(function (d) {
      var lc = d.liveChannel || {};
      var detail = {
        id: 'zeam-' + sid,
        title: lc.name || ('Station ' + sid),
        url: url,
        type: 'movie',
        description: lc.description || null,
        episodes: [{ id: 'live', title: 'Live', url: url, number: 1 }]
      };
      return _getText(_SITE + '/').then(function (html) {
        var all = _parseCatalog(html);
        for (var i = 0; i < all.length; i++) {
          if (all[i].id === 'zeam-' + sid && all[i].cover) { detail.cover = all[i].cover; break; }
        }
        return detail;
      }, function () { return detail; });
    });
}

function getEpisodes(url, opts) {
  var sid = _stationId(url);
  if (!sid) return Promise.reject(new Error('Zeam: bad url ' + url));
  return [{ id: 'live', title: 'Live', url: url, number: 1 }];
}

function getVideoSources(episodeUrl) {
  var sid = _stationId(episodeUrl);
  if (!sid) return Promise.reject(new Error('Zeam: bad url ' + episodeUrl));
  return _getJson(_SITE + '/api/services/StreamInfo?stationId=' + sid, _SITE + '/')
    .then(function (d) {
      var u = d.streamUrl;
      if (!u || u.indexOf('http') !== 0) throw new Error('Zeam: no streamUrl for station ' + sid);
      return [{ url: u, quality: '720p', label: 'Live', container: 'hls' }];
    });
}
