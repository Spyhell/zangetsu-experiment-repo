// IPTV India source for the Zangetsu app.
// Backend: the public iptv-org India playlist (community-maintained,
// GitHub-hosted, no login, no DRM):
//   GET https://iptv-org.github.io/iptv/countries/in.m3u
//   -> #EXTM3U, 824 India channels (verified 2026-12-03: HTTP 200,
//      223,514 bytes, 824 #EXTINF entries; groups News 292,
//      Entertainment 133, Religious 111, Music 61, General 59,
//      Movies 54, Sports 6, Kids 6, ...).
//   Per-channel stream: the m3u8 URL listed in the playlist, passed to
//   the player as-is. 5/5 sampled masters verified HTTP 200 from the VM
//   (4TV News, 6TV Telugu, 9X Jalwa, 9Plus News, 7S Music), no auth,
//   no Referer, no EXT-X-KEY seen.
// Same FAST pattern as Samsung TV Plus / Xumo Play (already live): home
// rows grouped by category with NO row ids (app client-side lazy
// fallback), one single-episode 'Live' entry per channel, type 'movie'
// throughout. ES5 only.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'iptvindia';

var PLAYLIST = 'https://iptv-org.github.io/iptv/countries/in.m3u';
var UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';

// Home row order: biggest groups first (counts from the 2026-12-03 fetch).
var ROW_ORDER = ['News', 'Entertainment', 'Movies', 'Music', 'Religious',
  'General', 'Sports', 'Kids', 'Business', 'Lifestyle', 'Education',
  'Documentary', 'Animation', 'Comedy', 'Culture'];

var _channels = null;
var _loading = null;

function getInfo() {
  return {
    name: 'IPTV India', lang: 'en',
    baseUrl: 'https://iptv-org.github.io/iptv/countries/in.m3u',
    logo: 'https://iptv-org.github.io/favicon.ico',
    type: 'movie', version: '1.0.0'
  };
}

function _get(url) {
  return fetch(url, { headers: { 'User-Agent': UA, 'Connection': 'close' } })
    .then(function (r) {
      if (!r.ok) throw new Error('IPTV India: HTTP ' + r.status);
      return r.text();
    });
}

function _attr(s, name) {
  var m = String(s).match(new RegExp(name + '="([^"]*)"'));
  return m ? m[1] : '';
}

function _trim(s) { return String(s == null ? '' : s).trim(); }

// Parse the #EXTM3U playlist into
// [{id, title, logo, group, url}].
function _parseM3U(text) {
  var out = [];
  var lines = String(text || '').split('\n');
  var meta = null;
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].replace(/\r$/, '');
    if (line.indexOf('#EXTINF') === 0) {
      meta = line;
    } else if (meta && line && line.charAt(0) !== '#') {
      var url = line.trim();
      // Keep only playable http(s) media URLs.
      if ((url.indexOf('http://') === 0 || url.indexOf('https://') === 0) &&
          (url.indexOf('.m3u8') !== -1 || url.indexOf('.mp4') !== -1)) {
        var raw = meta.slice(meta.indexOf(',') + 1).trim();
        var group = _attr(meta, 'group-title') || 'General';
        // 'Animation;Kids' -> 'Animation'; 'Undefined' -> 'General'.
        if (group.indexOf(';') !== -1) group = group.split(';')[0];
        if (group === 'Undefined') group = 'General';
        out.push({
          id: 'ch' + out.length,
          title: raw || ('Channel ' + (out.length + 1)),
          logo: _attr(meta, 'tvg-logo'),
          group: group,
          url: url
        });
      }
      meta = null;
    }
  }
  return out;
}

function _load() {
  if (_channels) return Promise.resolve(_channels);
  if (_loading) return _loading;
  _loading = _get(PLAYLIST).then(function (text) {
    var chs = _parseM3U(text);
    if (!chs.length) throw new Error('IPTV India: empty playlist');
    _channels = chs;
    _loading = null;
    return _channels;
  }).catch(function (e) {
    _loading = null;
    throw e;
  });
  return _loading;
}

function _chanUrl(ch) { return 'iptvindia://channel/' + ch.id; }

function _item(ch) {
  var it = {
    id: 'iptvindia:ch:' + ch.id,
    title: ch.title,
    url: _chanUrl(ch),
    type: 'movie'
  };
  if (ch.logo) it.cover = ch.logo;
  return it;
}

function getHome(page, opts) {
  return _load().then(function (channels) {
    var rows = [], seen = {}, i, j;
    for (i = 0; i < ROW_ORDER.length; i++) {
      var group = ROW_ORDER[i];
      var items = [];
      for (j = 0; j < channels.length && items.length < 24; j++) {
        if (channels[j].group === group) items.push(_item(channels[j]));
      }
      if (items.length) {
        rows.push({ title: 'IPTV India: ' + group, items: items });
        seen[group] = true;
      }
    }
    // Any group not in the fixed order gets its own trailing row.
    var extra = {};
    for (j = 0; j < channels.length; j++) {
      if (!seen[channels[j].group]) {
        if (!extra[channels[j].group]) extra[channels[j].group] = [];
        if (extra[channels[j].group].length < 24) {
          extra[channels[j].group].push(_item(channels[j]));
        }
      }
    }
    for (var g in extra) {
      if (Object.prototype.hasOwnProperty.call(extra, g)) {
        rows.push({ title: 'IPTV India: ' + g, items: extra[g] });
      }
    }
    return rows;
  });
}

function search(query, page, opts) {
  var q = _trim(query).toLowerCase();
  if (!q) return Promise.resolve([]);
  return _load().then(function (channels) {
    var out = [];
    for (var i = 0; i < channels.length && out.length < 30; i++) {
      var name = _trim(channels[i].title).toLowerCase();
      var group = _trim(channels[i].group).toLowerCase();
      if (name.indexOf(q) !== -1 || group.indexOf(q) !== -1) {
        out.push(_item(channels[i]));
      }
    }
    return out;
  });
}

function _find(id) {
  return _load().then(function (channels) {
    for (var i = 0; i < channels.length; i++) {
      if (String(channels[i].id) === String(id)) return channels[i];
    }
    throw new Error('IPTV India: channel not found');
  });
}

function getDetail(url, opts) {
  var m = /^iptvindia:\/\/channel\/(.+)$/.exec(String(url || ''));
  if (!m) return Promise.reject(new Error('IPTV India: bad url'));
  return _find(m[1]).then(function (ch) {
    var d = {
      id: 'iptvindia:ch:' + ch.id,
      title: ch.title,
      url: _chanUrl(ch),
      type: 'movie',
      description: ch.group + ' — live channel on IPTV India',
      episodes: [{
        id: 'iptvindia:ep:' + ch.id,
        number: 1,
        title: 'Live',
        url: 'iptvindia://play/' + ch.id
      }]
    };
    if (ch.logo) d.cover = ch.logo;
    return d;
  });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) { return d.episodes || []; });
}

function getVideoSources(episodeUrl, opts) {
  var m = /^iptvindia:\/\/play\/(.+)$/.exec(String(episodeUrl || ''));
  if (!m) return Promise.reject(new Error('IPTV India: bad episode url'));
  var headers = { 'User-Agent': UA, 'Connection': 'close' };
  return _find(m[1]).then(function (ch) {
    // Probe the master so a dead channel fails loudly instead of
    // handing the player an unusable URL. The playlist URL is passed
    // to the player verbatim.
    return fetch(ch.url, { headers: headers }).then(function (r) {
      if (!r.ok) throw new Error('IPTV India: stream unavailable (HTTP ' + r.status + ')');
      return r.text();
    }).then(function (body) {
      if (body.indexOf('#EXTM3U') === -1 && ch.url.indexOf('.m3u8') !== -1) {
        throw new Error('IPTV India: stream unavailable (bad playlist)');
      }
      return [{
        url: ch.url,
        quality: 'Auto',
        container: ch.url.indexOf('.mp4') !== -1 ? 'mp4' : 'hls',
        headers: headers
      }];
    });
  });
}
