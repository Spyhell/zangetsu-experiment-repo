// Samsung TV Plus (India) source for the Zangetsu app.
// Backend: the public Samsung TV Plus India M3U playlist (BuddyChewChew
// app-m3u-generator mirror, refreshed from Samsung's own channel list):
//   GET https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/samsungtvplus_in.m3u
//   -> #EXTM3U, 205 India channels (verified 2026-11-30 and re-verified
//      2026-12-02: HTTP 200, 59,869 bytes, 205 #EXTINF entries).
//   Per-channel stream: https://jmp2.uk/stvp-<channel-id> (Matt Huisman
//   mirror) -> redirects to Samsung CloudFront / Amagi HLS master.
//   Verified end to end 2026-11-30 (Aaj Tak HD, 9X Jalwa, 9XM: master
//   m3u8 HTTP 200, multi-bitrate, no EXT-X-KEY) and re-verified 2026-12-02
//   (9X Jalwa: Amagi master 200, 640x360, no EXT-X-KEY). Free, no auth,
//   no token, no DRM observed.
//   Caveat: master URLs carry {PSID}-style ad placeholders — the jmp2.uk
//   URL is passed to the player as-is, exactly as the playlist lists it.
// Same FAST pattern as Xumo Play v1.0.0 (already live): home rows grouped
// by category with NO row ids (app client-side lazy fallback), one
// single-episode 'Live' entry per channel, type 'movie' throughout.
// ES5 only.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'samsungtvplus';

var PLAYLIST = 'https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/samsungtvplus_in.m3u';
var UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';

// Home row order: biggest groups first (counts from the 2026-11-30 fetch).
var ROW_ORDER = ['Entertainment', 'Regional News', 'Music', 'Hindi News',
  'Lifestyle', 'Infotainment', 'Movies', 'Sports', 'English News', 'Kids',
  'Devotional'];

var _channels = null;
var _loading = null;

function getInfo() {
  return {
    name: 'Samsung TV Plus', lang: 'en',
    baseUrl: 'https://www.samsungtvplus.com/',
    logo: 'https://www.samsungtvplus.com/favicon.ico',
    type: 'movie', version: '1.0.0'
  };
}

function _get(url) {
  return fetch(url, { headers: { 'User-Agent': UA, 'Connection': 'close' } })
    .then(function (r) {
      if (!r.ok) throw new Error('Samsung TV Plus: HTTP ' + r.status);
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
      if (url.indexOf('http://') === 0 || url.indexOf('https://') === 0) {
        var raw = meta.slice(meta.indexOf(',') + 1).trim();
        var id = _attr(meta, 'channel-id') || _attr(meta, 'tvg-id') ||
          ('ch' + out.length);
        out.push({
          id: id,
          title: raw || ('Channel ' + (out.length + 1)),
          logo: _attr(meta, 'tvg-logo'),
          group: _attr(meta, 'group-title') || 'Entertainment',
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
    if (!chs.length) throw new Error('Samsung TV Plus: empty playlist');
    _channels = chs;
    _loading = null;
    return _channels;
  }).catch(function (e) {
    _loading = null;
    throw e;
  });
  return _loading;
}

function _chanUrl(ch) { return 'samsungtvplus://channel/' + ch.id; }

function _item(ch) {
  var it = {
    id: 'samsungtvplus:ch:' + ch.id,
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
        rows.push({ title: 'Samsung TV Plus: ' + group, items: items });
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
        rows.push({ title: 'Samsung TV Plus: ' + g, items: extra[g] });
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
    throw new Error('Samsung TV Plus: channel not found');
  });
}

function getDetail(url, opts) {
  var m = /^samsungtvplus:\/\/channel\/(.+)$/.exec(String(url || ''));
  if (!m) return Promise.reject(new Error('Samsung TV Plus: bad url'));
  return _find(m[1]).then(function (ch) {
    var d = {
      id: 'samsungtvplus:ch:' + ch.id,
      title: ch.title,
      url: _chanUrl(ch),
      type: 'movie',
      description: ch.group + ' — live channel on Samsung TV Plus (India)',
      episodes: [{
        id: 'samsungtvplus:ep:' + ch.id,
        number: 1,
        title: 'Live',
        url: 'samsungtvplus://play/' + ch.id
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
  var m = /^samsungtvplus:\/\/play\/(.+)$/.exec(String(episodeUrl || ''));
  if (!m) return Promise.reject(new Error('Samsung TV Plus: bad episode url'));
  var headers = { 'User-Agent': UA, 'Connection': 'close' };
  return _find(m[1]).then(function (ch) {
    // Probe the master so a dead channel fails loudly instead of
    // handing the player an unusable URL. The jmp2.uk URL is passed
    // to the player verbatim (including its {PSID}-style ad params).
    return fetch(ch.url, { headers: headers }).then(function (r) {
      if (!r.ok) throw new Error('Samsung TV Plus: stream unavailable (HTTP ' + r.status + ')');
      return r.text();
    }).then(function (body) {
      if (body.indexOf('#EXTM3U') === -1) {
        throw new Error('Samsung TV Plus: stream unavailable (bad playlist)');
      }
      return [{
        url: ch.url,
        quality: 'Auto',
        container: 'hls',
        headers: headers
      }];
    });
  });
}
