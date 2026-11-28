// Xumo Play source for the Zangetsu app.
// Backend: the public Xumo MDS channel API (no key auth beyond the
// public apiKey baked into the site's own JS chunk; no login, no geo-block
// observed from this VM).
//   Channel list:
//     GET https://valencia-app-mds.xumo.com/v2/channels/list/10006.json
//         ?sort=hybrid&geoId=2f08a9b3&apiKey=BJ8e86EyuW8GUsXJ
//     -> { channel: { item: [{ title, description, guid: { value },
//          number, callsign, genre: [{ value }], properties: { is_live } }] } }
//     455 channels verified 2026-11-23.
//   Per-channel stream (re-fetch per play; broadcast.json carries a
//   ~8-minute refresh window, do NOT cache stream URLs):
//     GET https://valencia-app-mds.xumo.com/v2/channels/channel/<id>/broadcast.json
//         ?hour=<UTC hour 0-23>
//     -> { ssaiStreamUrl, ssaiStreamUrls[], assets[], refresh{} }
//   The ssaiStreamUrl MUST be passed verbatim including its long ads.*
//   query string: the bare .../hls/master.m3u8 without the query 400s.
//   Verified end to end 2026-11-23 (Unsolved Mysteries 99991680, Dr. Phil
//   99951370): master.m3u8 200 application/vnd.apple.mpegurl, multi-bitrate
//   #EXTM3U, no EXT-X-KEY; variant playlist 200 with 10 real .ts segments.
//   Live channels are clear HLS (no DRM). VOD is NOT included: the site's
//   chunk references FairPlay/Widevine license URLs for VOD.
// ES5 only.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'xumo';

var MDS = 'https://valencia-app-mds.xumo.com/v2';
var LIST_URL = MDS + '/channels/list/10006.json?sort=hybrid&geoId=2f08a9b3&apiKey=BJ8e86EyuW8GUsXJ';
var UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';

var _channelCache = null;
var _loading = null;

function getInfo() {
  return {
    name: 'Xumo Play', lang: 'en',
    baseUrl: 'https://play.xumo.com/',
    logo: 'https://play.xumo.com/favicon.ico',
    type: 'movie', version: '1.0.0'
  };
}

function _get(url, accept) {
  // 'Connection: close' is required: the MDS host closes keep-alive
  // sockets after a response, and a reused socket dies with
  // UND_ERR_SOCKET on the next request (verified 2026-11-23 — the
  // list->broadcast sequence fails without it). One retry on failure.
  var headers = { 'User-Agent': UA, 'Accept': accept || 'application/json',
    'Connection': 'close' };
  return fetch(url, { headers: headers }).then(function (r) {
    if (!r.ok) throw new Error('Xumo Play: HTTP ' + r.status);
    return r.json();
  }).catch(function (e) {
    return fetch(url, { headers: headers }).then(function (r) {
      if (!r.ok) throw new Error('Xumo Play: HTTP ' + r.status);
      return r.json();
    });
  });
}

function _channels() {
  if (_channelCache) return Promise.resolve(_channelCache);
  if (_loading) return _loading;
  _loading = _get(LIST_URL).then(function (d) {
    var items = (d && d.channel && d.channel.item) || [];
    if (!items.length) throw new Error('Xumo Play: empty channel list');
    _channelCache = items.filter(function (c) {
      return c && c.guid && c.guid.value && c.title &&
        String((c.properties || {}).is_live) === 'true';
    });
    return _channelCache;
  }).catch(function (e) {
    _loading = null;
    throw e;
  });
  return _loading;
}

function _trim(s) { return String(s == null ? '' : s).trim(); }

function _genres(ch) {
  var g = ch.genre || [];
  var out = [];
  for (var i = 0; i < g.length; i++) {
    if (g[i] && g[i].value) out.push(g[i].value);
  }
  return out;
}

function _item(ch) {
  return {
    id: 'xumo:ch:' + ch.guid.value,
    title: _trim(ch.title),
    url: 'xumo://channel/' + ch.guid.value,
    type: 'movie',
    cover: null,
    description: _trim(ch.description)
  };
}

var _ROW_GENRES = ['Movies', 'News', 'Sports', 'Comedy', 'Crime TV',
  'Horror & Sci-Fi', 'Action & Drama', 'Reality TV', 'Local News',
  'Game Shows'];

function getHome(page, opts) {
  return _channels().then(function (chs) {
    var rows = [], i, j;
    for (i = 0; i < _ROW_GENRES.length; i++) {
      var genre = _ROW_GENRES[i];
      var items = [];
      for (j = 0; j < chs.length && items.length < 24; j++) {
        if (_genres(chs[j]).indexOf(genre) !== -1) items.push(_item(chs[j]));
      }
      if (items.length) rows.push({ title: 'Xumo Play: ' + genre, items: items });
    }
    return rows;
  });
}

function search(query, page, opts) {
  var q = _trim(query).toLowerCase();
  if (!q) return Promise.resolve([]);
  return _channels().then(function (chs) {
    var out = [];
    for (var i = 0; i < chs.length && out.length < 30; i++) {
      var name = _trim(chs[i].title).toLowerCase();
      var call = _trim(chs[i].callsign).toLowerCase();
      var genres = _genres(chs[i]).join(' ').toLowerCase();
      if (name.indexOf(q) !== -1 || call.indexOf(q) !== -1 ||
          genres.indexOf(q) !== -1) out.push(_item(chs[i]));
    }
    return out;
  });
}

function _find(id) {
  return _channels().then(function (chs) {
    for (var i = 0; i < chs.length; i++) {
      if (String(chs[i].guid.value) === String(id)) return chs[i];
    }
    throw new Error('Xumo Play: channel not found');
  });
}

function getDetail(url, opts) {
  var m = /^xumo:\/\/channel\/(\d+)/.exec(String(url || ''));
  if (!m) return Promise.reject(new Error('Xumo Play: bad url'));
  return _find(m[1]).then(function (ch) {
    return {
      id: 'xumo:ch:' + ch.guid.value,
      title: _trim(ch.title),
      url: 'xumo://channel/' + ch.guid.value,
      type: 'movie',
      cover: null,
      description: _trim(ch.description),
      episodes: [{
        id: 'xumo:ep:' + ch.guid.value,
        number: 1,
        title: 'Live',
        url: 'xumo://play/' + ch.guid.value
      }]
    };
  });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) { return d.episodes || []; });
}

function getVideoSources(episodeUrl, opts) {
  var m = /^xumo:\/\/play\/(\d+)/.exec(String(episodeUrl || ''));
  if (!m) return Promise.reject(new Error('Xumo Play: bad episode url'));
  var hour = new Date().getUTCHours();
  var bc = MDS + '/channels/channel/' + m[1] + '/broadcast.json?hour=' + hour;
  // 'Connection: close' — see _get: the MDS host kills keep-alive
  // sockets, and CloudFront gets the same treatment for safety.
  var headers = { 'User-Agent': UA, 'Referer': 'https://play.xumo.com/',
    'Connection': 'close' };
  return _get(bc).then(function (d) {
    var master = d && d.ssaiStreamUrl;
    if (!master) throw new Error('Xumo Play: no stream URL in broadcast');
    // Probe the master so a dead channel fails loudly instead of
    // handing the player an unusable URL.
    return fetch(master, { headers: headers }).then(function (r) {
      if (!r.ok) throw new Error('Xumo Play: stream unavailable (HTTP ' + r.status + ')');
      return r.text();
    }).then(function (body) {
      if (body.indexOf('#EXTM3U') === -1) {
        throw new Error('Xumo Play: stream unavailable (bad playlist)');
      }
      return [{
        url: master,
        quality: 'Auto',
        container: 'hls',
        headers: headers
      }];
    });
  });
}
