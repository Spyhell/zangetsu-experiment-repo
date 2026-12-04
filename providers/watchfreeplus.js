// VIZIO WatchFree+ source for the Zangetsu app.
// Backend: the public WatchFree+ site (free, no login, no DRM on live
// channels). Catalog = the curated rails on the live-tv-channels page
// (Featured / News + Opinion / Movies / TV / Crime — 56 unique channels,
// verified 2026-12-04: 10/10 sampled rail channels embed a live stream).
// The site's sitemap lists 558 channel URLs but most are STALE: sampled
// sitemap-only entries (NFL Channel, MST3K, CBC News, Filmrise Sci-Fi...)
// return a bare 32KB shell with no stream data and appear nowhere on the
// site's current pages, so the sitemap is NOT used as the catalog.
//   GET https://www.watchfreeplus.com/live-tv-channels
//   -> JSON-LD ItemList rails with channel page URLs; hero RSC items
//      also carry real titles + logo URLs for enrichment.
// Stream: each channel page embeds a direct HLS master in
// `liveStreamUrl` (MediaTailor / Wurl / Amagi hosts). The MediaTailor
// URLs carry an ads query string with {ADID}/{TARGETOPT} placeholders
// that 400s — the query MUST be stripped before playback. Verified
// end to end 2026-12-04: AMC Thrillers (MediaTailor master 200,
// 216p-1080p + EN subtitles, 0 EXT-X-KEY), ION (Wurl/Transmit 200),
// Grit XTRA (Wurl 200), Newsmax2 (Amagi 302 -> follows to playlist),
// + 10/10 rail samples (Love Nature, LiveNOW from FOX, ION Mystery,
// Forensic Files, Jail, ...).
// On-demand movies/shows are NOT included: their JWPlayer streams are
// FairPlay-DRM (EXT-X-SESSION-KEY skd://fairplay-license.vudrm.tech),
// which the app cannot play. US service — playback from India is
// unverified on the phone.
// Same FAST pattern as Samsung TV Plus v1.0.0 / Xumo Play v1.0.0:
// home rows are the site's own rails with NO row ids (app client-side
// lazy fallback paginates), one single-episode 'Live' entry per channel,
// type 'movie' throughout. ES5 only.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'watchfreeplus';

var CHANNELS_PAGE = 'https://www.watchfreeplus.com/live-tv-channels';
var SITE = 'https://www.watchfreeplus.com';
var LOGO = 'https://images.vizio.com/api/imageid/1647651943/600/130?quality=80';
var UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';
var HEADERS = {
  'User-Agent': UA,
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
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
      reject(new Error('WatchFree+: timeout: ' + label));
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
        if (!r.ok) throw new Error('WatchFree+: HTTP ' + r.status + ' for ' + url);
        return r.text();
      }),
    30000, label || url);
}

function _trim(s) { return String(s == null ? '' : s).trim(); }

// Words that stay uppercase in slug-derived titles.
var ACRONYMS = {
  amc: 'AMC', fox: 'FOX', bbc: 'BBC', nfl: 'NFL', ion: 'ION', mst3k: 'MST3K',
  oan: 'OAN', cbc: 'CBC', nbc: 'NBC', cbs: 'CBS', abc: 'ABC', espn: 'ESPN',
  tnt: 'TNT', tbs: 'TBS', usa: 'USA', xtra: 'XTRA', tv: 'TV', fyi: 'FYI',
  qvc: 'QVC', hsn: 'HSN', pbs: 'PBS', cnn: 'CNN', msnbc: 'MSNBC',
  vh1: 'VH1', mtv: 'MTV', cmt: 'CMT', bet: 'BET', we: 'WE', up: 'UP',
  ufc: 'UFC', wwe: 'WWE', mlb: 'MLB', nba: 'NBA', nhl: 'NHL', pga: 'PGA',
  fubo: 'Fubo', av: 'AV', hd: 'HD', fm: 'FM', am: 'AM', uk: 'UK', us: 'US'
};

function _titleFromSlug(slug) {
  var parts = String(slug || '').split('-');
  var out = [];
  for (var i = 0; i < parts.length; i++) {
    var w = parts[i];
    if (!w) continue;
    if (ACRONYMS[w]) { out.push(ACRONYMS[w]); continue; }
    if (/^[a-z0-9]+$/.test(w) && w.length <= 2 && i > 0) { out.push(w.toUpperCase()); continue; }
    out.push(w.charAt(0).toUpperCase() + w.slice(1));
  }
  return out.join(' ') || 'WatchFree+ Channel';
}

// Parse the live-tv-channels page into rails:
// [{name, channels: [{id, slug, title, pageUrl, cover}]}].
// Rails come from the JSON-LD ItemList blocks (curated groups, in page
// order); hero RSC items enrich real titles + logo URLs where present.
function _parseChannelsPage(text) {
  var rails = [], seen = {}, enriched = {};
  // Hero RSC items: {\"id\":\"N\",\"title\":\"...\",\"logoUrl\":\"/api/...\"}
  // NOTE: the value class allows \uXXXX escapes but NOT generic \. so
  // that an escaped quote \" still terminates the match (a generic \\.
  // alternative swallows \" and over-matches across the whole payload).
  var er = /\\"id\\":\\"(\d+)\\",\\"title\\":\\"((?:[^"\\]|\\u[0-9a-fA-F]{4})*)\\",\\"description\\":\\"((?:[^"\\]|\\u[0-9a-fA-F]{4})*)\\",\\"logoUrl\\":\\"((?:[^"\\]|\\u[0-9a-fA-F]{4})*)\\"/g;
  var em;
  while ((em = er.exec(text)) !== null) {
    enriched[em[1]] = {
      title: em[2].replace(/\\u0026/g, '&'),
      logo: em[4].replace(/\\u0026/g, '&')
    };
  }
  // JSON-LD rails: {\"@type\":\"ItemList\",...,\"name\":\"...\",\"itemListElement\":[...]}
  var rr = /\\"@type\\":\\"ItemList\\",\\"@id\\":\\"[^"\\]+#carousel-[^"\\]*\\",\\"name\\":\\"([^"\\]*)\\",\\"numberOfItems\\":\d+,\\"itemListElement\\":\[([\s\S]*?)\]\}/g;
  var rm;
  while ((rm = rr.exec(text)) !== null) {
    var name = rm[1].replace(/\\u0026/g, '&');
    var channels = [];
    var ur = /live-tv-channels\/(\d+)\/([^"\\]+)/g;
    var um;
    while ((um = ur.exec(rm[2])) !== null) {
      var id = um[1];
      if (seen[id]) continue;
      seen[id] = true;
      var slug = um[2];
      var enr = enriched[id];
      var ch = {
        id: id, slug: slug,
        title: enr ? enr.title : _titleFromSlug(slug),
        pageUrl: SITE + '/live-tv-channels/' + id + '/' + slug,
        group: name
      };
      if (enr && enr.logo) ch.cover = 'https://images.vizio.com' + enr.logo;
      channels.push(ch);
    }
    if (channels.length) rails.push({ name: name, channels: channels });
  }
  return rails;
}

var _rails = null;
var _channels = null;
var _loading = null;

function _load() {
  if (_channels) return Promise.resolve(_channels);
  if (_loading) return _loading;
  _loading = _get(CHANNELS_PAGE, 'channels page').then(function (text) {
    var rails = _parseChannelsPage(text);
    if (!rails.length) throw new Error('WatchFree+: empty channel list');
    var chs = [];
    for (var i = 0; i < rails.length; i++) {
      for (var j = 0; j < rails[i].channels.length; j++) chs.push(rails[i].channels[j]);
    }
    _rails = rails;
    _channels = chs;
    _loading = null;
    return _channels;
  }).catch(function (e) {
    _loading = null;
    throw e;
  });
  return _loading;
}

function _chanUrl(ch) { return 'watchfreeplus://channel/' + ch.id + '/' + ch.slug; }

function _item(ch) {
  var it = {
    id: 'watchfreeplus:ch:' + ch.id,
    title: ch.title,
    url: _chanUrl(ch),
    type: 'movie'
  };
  if (ch.cover) it.cover = ch.cover;
  return it;
}

function getInfo() {
  return {
    name: 'VIZIO WatchFree+', lang: 'en',
    baseUrl: SITE + '/',
    logo: LOGO,
    type: 'movie', version: '1.0.0'
  };
}

function getHome(page, opts) {
  return _load().then(function () {
    var rows = [];
    for (var i = 0; i < _rails.length; i++) {
      var items = [];
      for (var j = 0; j < _rails[i].channels.length; j++) {
        items.push(_item(_rails[i].channels[j]));
      }
      if (items.length) rows.push({ title: 'WatchFree+: ' + _rails[i].name, items: items });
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
      var ch = channels[i];
      if (ch.title.toLowerCase().indexOf(q) !== -1 ||
          ch.slug.indexOf(q.replace(/[^a-z0-9-]/g, '')) !== -1 ||
          ch.group.toLowerCase().indexOf(q) !== -1) {
        out.push(_item(ch));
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
    throw new Error('WatchFree+: channel not found');
  });
}

function _detailFromPage(ch, html) {
  var d = {
    id: 'watchfreeplus:ch:' + ch.id,
    title: ch.title,
    url: _chanUrl(ch),
    type: 'movie',
    description: ch.group + ' — live channel on VIZIO WatchFree+',
    episodes: [{
      id: 'watchfreeplus:ep:' + ch.id,
      number: 1,
      title: 'Live',
      url: 'watchfreeplus://play/' + ch.id + '/' + ch.slug
    }]
  };
  if (html) {
    var dm = /"description":"((?:[^"\\]|\\u[0-9a-fA-F]{4})*)"/.exec(html);
    if (dm && dm[1]) d.description = dm[1].replace(/\\u0026/g, '&');
    var im = /"image":"(https:\/\/images\.vizio\.com[^"\\]*)"/.exec(html);
    if (im && im[1]) d.cover = im[1];
  }
  return d;
}

function getDetail(url, opts) {
  var m = /^watchfreeplus:\/\/channel\/(\d+)\/(.+)$/.exec(String(url || ''));
  if (!m) return Promise.reject(new Error('WatchFree+: bad url'));
  return _find(m[1]).then(function (ch) {
    // One fetch enriches title/description/cover from the channel page;
    // fall back to the sitemap entry if it fails.
    return _get(ch.pageUrl, 'channel page').then(function (html) {
      return _detailFromPage(ch, html);
    }).catch(function () {
      return _detailFromPage(ch, null);
    });
  });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) { return d.episodes || []; });
}

function getVideoSources(episodeUrl, opts) {
  var m = /^watchfreeplus:\/\/play\/(\d+)\/(.+)$/.exec(String(episodeUrl || ''));
  if (!m) return Promise.reject(new Error('WatchFree+: bad episode url'));
  var headers = HEADERS;
  return _find(m[1]).then(function (ch) {
    return _get(ch.pageUrl, 'channel page').then(function (html) {
      var sm = /liveStreamUrl.{0,8}(https:[^"\\]+?playlist\.m3u8[^"\\]*)/.exec(html);
      if (!sm) throw new Error('WatchFree+: no live stream on this channel page');
      // Unescape the RSC \u0026 sequences, then STRIP the ads query
      // string: MediaTailor masters 400 with the {ADID}/{TARGETOPT}
      // placeholders, and play clean without it.
      var raw = sm[1].replace(/\\u0026/g, '&');
      var clean = raw.split('?')[0];
      if (clean.indexOf('https://') !== 0) {
        throw new Error('WatchFree+: bad stream url');
      }
      // Probe the master so a dead channel fails loudly instead of
      // handing the player an unusable URL. Redirects (e.g. Amagi 302)
      // are followed by the fetch bridge.
      return _withTimeout(
        fetch(clean, { headers: headers }).then(function (r) {
          if (!r.ok) throw new Error('WatchFree+: stream unavailable (HTTP ' + r.status + ')');
          return r.text();
        }),
        30000, 'stream probe').then(function (body) {
        if (body.indexOf('#EXTM3U') === -1) {
          throw new Error('WatchFree+: stream unavailable (bad playlist)');
        }
        return [{
          url: clean,
          quality: 'Auto',
          container: 'hls',
          headers: headers
        }];
      });
    });
  });
}
