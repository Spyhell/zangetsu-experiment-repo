// LG Channels source for the Zangetsu app.
// Backend: the public LG Channels web API (free, no login, no DRM on
// live channels). US service — playback from India is unverified on
// the phone.
//   Lineup (808 channels, 11 categories, verified 2026-12-05):
//     GET https://api.lgchannels.com/lineupapi/v1.0/channellist
//     headers X-Device-Country: US, X-Device-Language: en,
//     X-Device-Type: WEB
//     -> base64(zlib(JSON)) {channelList: [{categoryName,
//        channelInfo: [{channelId, channelNumber, channelName,
//        providerId}]}]} — NO stream URLs, NO logos here.
//   Per-channel schedule + stream URL:
//     GET https://api.lgchannels.com/api/v1.0/schedulelist?channelId=<id>
//     (same headers, same base64+zlib envelope)
//     -> categories[].channels[] {channelLogoUrl, mediaStaticUrl,
//        programs: [{programTitle, description, startDateTime,
//        endDateTime, ...}]}
//     mediaStaticUrl is the linear HLS master with an ads.* query
//     string of [PLACEHOLDER] values — the query MUST be stripped.
//     Hosts vary by provider: Amagi (cdn-*.tsv2.amagi.tv, 302s to the
//     real *.amagi.tv playlist host), Wurl/Transmit
//     (*.global.transmit.live), Frequency (linear-*.frequency.stream),
//     CloudFront, Stingray.
//   Bulk fallback: GET .../api/v1.0/schedulelist (no channelId)
//     returns the ~200 channels with current programs + mediaStaticUrl
//     (covers FREQCY/XUMO/STINGR channels whose per-channel call is
//     empty); used only when the per-channel call has no entry.
//   Pluto channels (providerId PLT, 66): LG carries no schedule for
//     them, but the channelId IS the Pluto channel UUID, so the Pluto
//     stitcher works:
//     https://service-stitcher.clusters.pluto.tv/v1/stitch/embed/hls/
//       channel/<id>/master.m3u8?deviceType=web&...&deviceDNT=0
//     (the deviceDNT param is required — 400 without it).
// Verified end to end 2026-12-05 from this VM:
//   Anger Management (AMG): stripped master 302 -> Amagi playlist
//     200, 240p-720p + EN subs; variant 200, real MPEG-TS segments.
//   The Beverly Hillbillies (WRL): Wurl master 200, 216p-720p;
//     variant 200, TS segment byte-range 206.
//   Jersey Shore (PLT via Pluto stitcher): master 200 + EN subs.
// The API envelope is base64+zlib, and the app runtime has neither
// atob nor Buffer, so this file carries a pure-JS base64 decoder +
// inflate (RFC 1951) — verified against the live blobs (lineup
// 93,711 chars in 39ms under Node).
// Same FAST pattern as Samsung TV Plus / Xumo Play / WatchFree+:
// home rows are the API's own categories with NO row ids (app
// client-side lazy fallback paginates), one single-episode 'Live'
// entry per channel, type 'movie' throughout. ES5 only.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'lgchannels';

var API = 'https://api.lgchannels.com/api/v1.0';
var LINEUP_API = 'https://api.lgchannels.com/lineupapi/v1.0';
var SITE = 'https://www.lgchannels.com';
var LOGO = SITE + '/lgch_logo_new.png';
var UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';
var HEADERS = {
  'User-Agent': UA,
  'Accept': '*/*',
  'X-Device-Country': 'US',
  'X-Device-Language': 'en',
  'X-Device-Type': 'WEB',
  'Connection': 'close'
};

// Timer-safe withTimeout: race only when BOTH setTimeout and
// clearTimeout exist (the user's phone build lacks one of them; an
// unguarded race ate whole results there). Otherwise the bare promise.
function _withTimeout(promise, ms, label) {
  if (typeof setTimeout !== 'function' || typeof clearTimeout !== 'function') {
    return promise;
  }
  var timer = null;
  var timeout = new Promise(function (_, reject) {
    timer = setTimeout(function () {
      reject(new Error('LG Channels: timeout: ' + label));
    }, ms);
  });
  return Promise.race([promise, timeout]).then(
    function (v) { clearTimeout(timer); return v; },
    function (e) { clearTimeout(timer); throw e; });
}

function _get(url, label) {
  return _withTimeout(
    fetch(url, { headers: HEADERS })
      .then(function (r) {
        if (!r.ok) throw new Error('LG Channels: HTTP ' + r.status + ' for ' + url);
        return r.text();
      }),
    30000, label || url);
}

function _trim(s) { return String(s == null ? '' : s).trim(); }

// ---- pure-JS base64 decode ----
var _B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function _b64decode(s) {
  s = String(s || '').replace(/[^A-Za-z0-9+/=]/g, '');
  var out = [], i, v = 0, bits = 0;
  for (i = 0; i < s.length; i++) {
    var c = s.charAt(i);
    if (c === '=') break;
    v = (v << 6) | _B64.indexOf(c);
    bits += 6;
    if (bits >= 8) { bits -= 8; out.push((v >> bits) & 0xff); }
  }
  return out;
}

// ---- pure-JS inflate (RFC 1951) over a zlib stream ----
var _LEN_BASE = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
var _LEN_EXT = [0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
var _DIST_BASE = [1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];
var _DIST_EXT = [0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
var _CL_ORDER = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];

function _buildHuff(lengths) {
  var maxBits = 0, i, bl_count = [], next_code = [], table = {};
  for (i = 0; i < lengths.length; i++) if (lengths[i] > maxBits) maxBits = lengths[i];
  for (i = 0; i <= maxBits; i++) bl_count[i] = 0;
  for (i = 0; i < lengths.length; i++) bl_count[lengths[i]]++;
  bl_count[0] = 0;
  var code = 0;
  for (i = 1; i <= maxBits; i++) { code = (code + bl_count[i - 1]) << 1; next_code[i] = code; }
  for (i = 0; i < lengths.length; i++) {
    var len = lengths[i];
    if (len !== 0) { table[len + ':' + next_code[len]] = i; next_code[len]++; }
  }
  return { table: table, maxBits: maxBits };
}

function _inflate(bytes) {
  var pos = 2, bitbuf = 0, bitcnt = 0, out = []; // skip zlib header
  function bits(n) {
    while (bitcnt < n) {
      if (pos >= bytes.length) throw new Error('LG Channels: inflate truncated');
      bitbuf |= bytes[pos++] << bitcnt;
      bitcnt += 8;
    }
    var v = bitbuf & ((1 << n) - 1);
    bitbuf >>= n; bitcnt -= n;
    return v;
  }
  function decode(huff) {
    var code = 0, len = 0;
    while (true) {
      code = (code << 1) | bits(1);
      len++;
      if (len > huff.maxBits) throw new Error('LG Channels: inflate bad code');
      var sym = huff.table[len + ':' + code];
      if (sym !== undefined) return sym;
    }
  }
  function buildFixed() {
    var lit = [], i;
    for (i = 0; i < 288; i++) lit[i] = (i < 144) ? 8 : (i < 256) ? 9 : (i < 280) ? 7 : 8;
    var dist = [];
    for (i = 0; i < 32; i++) dist[i] = 5;
    return { lit: _buildHuff(lit), dist: _buildHuff(dist) };
  }
  function buildDynamic() {
    var hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4;
    var cl = [], i;
    for (i = 0; i < 19; i++) cl[i] = 0;
    for (i = 0; i < hclen; i++) cl[_CL_ORDER[i]] = bits(3);
    var clHuff = _buildHuff(cl);
    var lens = [], sym, prev = 0, rep;
    while (lens.length < hlit + hdist) {
      sym = decode(clHuff);
      if (sym < 16) { lens.push(sym); prev = sym; }
      else if (sym === 16) {
        rep = 3 + bits(2);
        for (i = 0; i < rep; i++) lens.push(prev);
      } else if (sym === 17) {
        rep = 3 + bits(3);
        for (i = 0; i < rep; i++) lens.push(0);
        prev = 0;
      } else if (sym === 18) {
        rep = 11 + bits(7);
        for (i = 0; i < rep; i++) lens.push(0);
        prev = 0;
      }
    }
    return { lit: _buildHuff(lens.slice(0, hlit)), dist: _buildHuff(lens.slice(hlit)) };
  }
  var bfinal = 0;
  while (!bfinal) {
    bfinal = bits(1);
    var btype = bits(2);
    if (btype === 0) {
      bitbuf = 0; bitcnt = 0;
      var len = bytes[pos] | (bytes[pos + 1] << 8);
      pos += 4;
      for (var i = 0; i < len; i++) out.push(bytes[pos++]);
    } else {
      var tables = (btype === 1) ? buildFixed() : buildDynamic();
      while (true) {
        var sym = decode(tables.lit);
        if (sym === 256) break;
        if (sym < 256) { out.push(sym); continue; }
        var li = sym - 257;
        if (li >= 29) throw new Error('LG Channels: inflate bad length');
        var length = _LEN_BASE[li] + bits(_LEN_EXT[li]);
        var dsym = decode(tables.dist);
        if (dsym >= 30) throw new Error('LG Channels: inflate bad distance');
        var dist = _DIST_BASE[dsym] + bits(_DIST_EXT[dsym]);
        var start = out.length - dist;
        if (start < 0) throw new Error('LG Channels: inflate bad distance');
        for (var j = 0; j < length; j++) out.push(out[start + j]);
      }
    }
  }
  var s = '';
  for (var k = 0; k < out.length; k++) s += String.fromCharCode(out[k]);
  return s;
}

// The API envelope is base64(zlib(JSON)); decode it. Returns parsed JSON.
function _decodeApiResponse(body) {
  var bytes = _b64decode(body);
  if (!bytes.length || bytes[0] !== 0x78) throw new Error('LG Channels: unexpected API envelope');
  return JSON.parse(_inflate(bytes));
}

var _lineup = null;      // [{name, channels: [{id, number, title, provider}]}]
var _channelsById = null;
var _loadingLineup = null;
var _bulkSchedule = null; // channelId -> mediaStaticUrl, lazy
var _loadingBulk = null;

function _loadLineup() {
  if (_lineup) return Promise.resolve(_lineup);
  if (_loadingLineup) return _loadingLineup;
  _loadingLineup = _get(LINEUP_API + '/channellist', 'lineup').then(function (body) {
    var d = _decodeApiResponse(body);
    var cats = (d && d.channelList) || [];
    var rows = [], byId = {};
    for (var i = 0; i < cats.length; i++) {
      var infos = cats[i].channelInfo || [];
      var chs = [];
      for (var j = 0; j < infos.length; j++) {
        var c = infos[j];
        if (!c.channelId || !c.channelName) continue;
        var ch = {
          id: String(c.channelId),
          number: c.channelNumber != null ? Number(c.channelNumber) : 0,
          title: _trim(c.channelName),
          provider: String(c.providerId || '')
        };
        chs.push(ch);
        byId[ch.id] = ch;
      }
      chs.sort(function (a, b) { return a.number - b.number; });
      if (chs.length) rows.push({ name: _trim(cats[i].categoryName) || 'Channels', channels: chs });
    }
    if (!rows.length) throw new Error('LG Channels: empty lineup');
    _lineup = rows;
    _channelsById = byId;
    _loadingLineup = null;
    return _lineup;
  }).catch(function (e) {
    _loadingLineup = null;
    throw e;
  });
  return _loadingLineup;
}

function _chanUrl(ch) { return 'lgchannels://channel/' + encodeURIComponent(ch.id); }
function _playUrl(ch) { return 'lgchannels://play/' + encodeURIComponent(ch.provider) + '/' + encodeURIComponent(ch.id); }

function _item(ch) {
  return {
    id: 'lgchannels:ch:' + ch.id,
    title: ch.title,
    url: _chanUrl(ch),
    type: 'movie'
  };
}

function getInfo() {
  return {
    name: 'LG Channels', lang: 'en',
    baseUrl: SITE + '/',
    logo: LOGO,
    type: 'movie', version: '1.0.0'
  };
}

function getHome(page, opts) {
  return _loadLineup().then(function (rows) {
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var items = [];
      for (var j = 0; j < rows[i].channels.length; j++) items.push(_item(rows[i].channels[j]));
      if (items.length) out.push({ title: 'LG Channels: ' + rows[i].name, items: items });
    }
    return out;
  });
}

function search(query, page, opts) {
  var q = _trim(query).toLowerCase();
  if (!q) return Promise.resolve([]);
  return _loadLineup().then(function (rows) {
    var out = [];
    for (var i = 0; i < rows.length && out.length < 30; i++) {
      for (var j = 0; j < rows[i].channels.length && out.length < 30; j++) {
        var ch = rows[i].channels[j];
        if (ch.title.toLowerCase().indexOf(q) !== -1 ||
            rows[i].name.toLowerCase().indexOf(q) !== -1) {
          out.push(_item(ch));
        }
      }
    }
    return out;
  });
}

function _find(id) {
  return _loadLineup().then(function () {
    var ch = _channelsById[id];
    if (!ch) throw new Error('LG Channels: channel not found');
    return ch;
  });
}

// Per-channel schedule: {logo, programs, mediaStaticUrl} or null.
function _schedule(id) {
  return _get(API + '/schedulelist?channelId=' + encodeURIComponent(id), 'schedule ' + id)
    .then(function (body) {
      var d = _decodeApiResponse(body);
      var cats = (d && d.categories) || [];
      for (var i = 0; i < cats.length; i++) {
        var chs = cats[i].channels || [];
        for (var j = 0; j < chs.length; j++) {
          if (String(chs[j].channelId) === String(id)) return chs[j];
        }
      }
      return null;
    });
}

// Bulk schedule (no channelId): ~200 channels with current programs.
// Loaded once, only as a fallback for channels whose per-channel call
// comes back empty (FREQCY/XUMO/STINGR). The snapshot can be empty
// right after a refresh window, so a failure here is not fatal.
function _loadBulkSchedule() {
  if (_bulkSchedule) return Promise.resolve(_bulkSchedule);
  if (_loadingBulk) return _loadingBulk;
  _loadingBulk = _get(API + '/schedulelist', 'bulk schedule').then(function (body) {
    var d = _decodeApiResponse(body);
    var map = {};
    var cats = (d && d.categories) || [];
    for (var i = 0; i < cats.length; i++) {
      var chs = cats[i].channels || [];
      for (var j = 0; j < chs.length; j++) {
        if (chs[j].channelId && chs[j].mediaStaticUrl) map[String(chs[j].channelId)] = chs[j].mediaStaticUrl;
      }
    }
    _bulkSchedule = map;
    _loadingBulk = null;
    return map;
  }).catch(function () {
    _loadingBulk = null;
    return {};
  });
  return _loadingBulk;
}

function _currentProgram(sched) {
  var progs = (sched && sched.programs) || [];
  if (!progs.length) return null;
  var now = Date.now();
  for (var i = 0; i < progs.length; i++) {
    var end = Date.parse(progs[i].endDateTime || '');
    if (!isNaN(end) && end > now) return progs[i];
  }
  return progs[0];
}

function _detailFrom(ch, sched) {
  var prog = _currentProgram(sched);
  var d = {
    id: 'lgchannels:ch:' + ch.id,
    title: ch.title,
    url: _chanUrl(ch),
    type: 'movie',
    description: prog && prog.description
      ? _trim(prog.description)
      : (ch.title + ' — live channel on LG Channels'),
    episodes: [{
      id: 'lgchannels:ep:' + ch.id,
      number: 1,
      title: prog ? ('Live: ' + _trim(prog.programTitle || ch.title)) : 'Live',
      url: _playUrl(ch)
    }]
  };
  if (sched && sched.channelLogoUrl) d.cover = sched.channelLogoUrl;
  if (prog && prog.thumbnailUrl) d.cover = prog.thumbnailUrl;
  if (prog && prog.imageUrl) d.cover = prog.imageUrl;
  return d;
}

function getDetail(url, opts) {
  var m = /^lgchannels:\/\/channel\/(.+)$/.exec(String(url || ''));
  if (!m) return Promise.reject(new Error('LG Channels: bad url'));
  var id = decodeURIComponent(m[1]);
  return _find(id).then(function (ch) {
    return _schedule(id).then(function (sched) {
      return _detailFrom(ch, sched);
    }).catch(function () {
      return _detailFrom(ch, null);
    });
  });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) { return d.episodes || []; });
}

// Strip the ads.* query string (placeholder values) from a
// mediaStaticUrl; the bare master plays clean.
function _cleanMediaUrl(raw) {
  var clean = String(raw || '').split('?')[0];
  if (clean.indexOf('https://') !== 0) throw new Error('LG Channels: bad stream url');
  return clean;
}

function _probeMaster(clean) {
  return _withTimeout(
    fetch(clean, { headers: HEADERS }).then(function (r) {
      if (!r.ok) throw new Error('LG Channels: stream unavailable (HTTP ' + r.status + ')');
      return r.text();
    }),
    25000, 'stream probe').then(function (body) {
    if (body.indexOf('#EXTM3U') === -1) {
      throw new Error('LG Channels: stream unavailable (bad playlist)');
    }
    return [{ url: clean, quality: 'Auto', container: 'hls', headers: HEADERS }];
  });
}

function getVideoSources(episodeUrl, opts) {
  var m = /^lgchannels:\/\/play\/([^/]+)\/(.+)$/.exec(String(episodeUrl || ''));
  if (!m) return Promise.reject(new Error('LG Channels: bad episode url'));
  var provider = decodeURIComponent(m[1]);
  var id = decodeURIComponent(m[2]);
  return _schedule(id).then(function (sched) {
    if (sched && sched.mediaStaticUrl) return _probeMaster(_cleanMediaUrl(sched.mediaStaticUrl));
    return _loadBulkSchedule().then(function (map) {
      if (map[id]) return _probeMaster(_cleanMediaUrl(map[id]));
      if (provider === 'PLT') {
        // Pluto stitcher: the LG channelId is the Pluto channel UUID.
        var pluto = 'https://service-stitcher.clusters.pluto.tv/v1/stitch/embed/hls/channel/' +
          encodeURIComponent(id) +
          '/master.m3u8?deviceType=web&deviceMake=web&deviceModel=web&deviceVersion=1.0.0&appVersion=1.0.0&deviceId=lgchannels&sid=lgchannels&deviceDNT=0';
        return _probeMaster(pluto);
      }
      throw new Error('LG Channels: no stream for this channel right now');
    });
  });
}
