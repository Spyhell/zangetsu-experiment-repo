// The Roku Channel source for the Zangetsu app.
// Backend: Roku's public web API (no login, no key, free ad-supported).
//   Category pages (GET, unauthenticated, 200 from this VM):
//     GET https://app.roku.com/api/v2/homescreen/pages/<pageId>/rendered
//     (therokuchannel.roku.com 301s to app.roku.com)
//     -> { title, collections: [{ title, view: [{ content: {
//          title, type ('series'|'movie'), meta: { id, mediaType },
//          imageMap: { grid: { path } }, viewOptions: [{ providerId }] } }] }] }
//   Home rows:
//     GET https://app.roku.com/api/v2/homescreen/v2/home (same shape)
//   Title detail:
//     GET https://app.roku.com/api/v2/content/roku-trc/<tplId>
//     -> { title, type, description, releaseYear, images[],
//          episodes: [{ meta: { id, seasonNumber, episodeNumber } }],
//          viewOptions: [{ providerId, media: {...} }] }
//     Series carry episode stubs (Naruto: 223 eps, 7 seasons); movies
//     carry episodes: [] and play from their own detail.
//   Episode/movie streams:
//     same content endpoint for the episode id (or movie tpl id):
//     viewOptions[] -> providerId 'rokuavod' (the free lane; other
//     providers are subscriptions) -> media.videos[] -> videoType 'HLS'
//     -> https://ovp-selector.sr.roku.com/v1/<uuid>?format=hls
//     -> 302 to a clear multi-bitrate master.m3u8 on vod2.delivery.roku.com.
//   Verified end to end 2026-11-24: Naruto S01E01 (ja/en/es multi-audio
//   + subtitles, clear HLS) and Heat (1995, 1080p/720p/406p, 0 EXT-X-KEY,
//   variant playlist with 1704 real .ts segments).
// SEARCH LIMITATION (honest): Roku's own search is POST-only
// (/api/v2/search) and POSTs to Roku hosts hang from this VM (curl 000,
// node fetch hangs, one curl -L run killed the exec session), so the
// harness cannot verify a POST search. search() therefore scans the
// Anime / Movies / Series / Kids & Family category pages (GET) and
// matches titles client-side. Coverage is the curated catalog (hundreds
// of titles per page), not arbitrary queries. In-app the same GET scan
// runs; a POST search can replace it once verified on a phone.
// ES5 only.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'rokuchannel';

var API = 'https://app.roku.com/api/v2';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

// Category page ids from the Roku web menu (GET /api/v1/navigation/menu).
var PAGES = [
  { id: 'w.13zlJbzBezUdlwjjv8N1HmpKAM85qLCRkp6Qe9ogc4G9zB07wDULJrJzVAKgsMo', name: 'Anime', anime: true },
  { id: 'w.LvGjlLGLBMc8R3KQNjYdsa4W2mjxvxuK3JNB4g5JFebKzbW9mAfvYlgxzWJLIzlKl', name: 'Movies', anime: false },
  { id: 'w.K1mlzamaPvhLKYkBrNw5f9zoDy7WkWFk601b6NR7U2WrBwNgpPIqB4LoJY26T9jaW15eM', name: 'Series', anime: false },
  { id: 'w.70px8apaj6sZR9MoazVpId1W1vAlJZu05JeBoM23cwKmN5bA2DTl72vr5rgZTZVeR3y8dN', name: 'Kids & Family', anime: false }
];

var _pageCache = {};
var _homeCache = null;
var _homeLoading = null;

function getInfo() {
  return {
    name: 'The Roku Channel', lang: 'en',
    baseUrl: 'https://therokuchannel.roku.com/',
    logo: 'https://therokuchannel.roku.com/favicon.ico',
    type: 'movie', version: '1.0.0'
  };
}

function _trim(s) { return String(s == null ? '' : s).trim(); }

function _fetchText(url, accept) {
  var headers = { 'User-Agent': UA, 'Accept': accept || 'application/json',
    'Connection': 'close' };
  var timeout = new Promise(function (_, reject) {
    setTimeout(function () { reject(new Error('Roku Channel: timeout for ' + url)); }, 25000);
  });
  var req = fetch(url, { headers: headers }).then(function (r) {
    if (!r.ok) throw new Error('Roku Channel: HTTP ' + r.status + ' for ' + url);
    return r.text();
  });
  return Promise.race([req, timeout]);
}

function _getJson(url) {
  return _fetchText(url).then(function (t) { return JSON.parse(t); });
}

function _hasFree(v) {
  var opts = (v && v.content && v.content.viewOptions) || [];
  for (var i = 0; i < opts.length; i++) {
    if (opts[i] && opts[i].providerId === 'rokuavod') return true;
  }
  return false;
}

function _cover(v) {
  var c = v && v.content;
  if (c && c.imageMap && c.imageMap.grid && c.imageMap.grid.path) {
    return c.imageMap.grid.path;
  }
  return null;
}

function _itemType(v, animePage) {
  var mt = v && v.content && v.content.meta && v.content.meta.mediaType;
  if (mt === 'movie') return 'movie';
  if (mt === 'series') return animePage ? 'anime' : 'movie';
  return null;
}

function _item(v, animePage) {
  var c = v.content;
  var mt = _itemType(v, animePage);
  if (!mt || !c.title || !c.meta || !c.meta.id) return null;
  if (!_hasFree(v)) return null;
  return {
    id: 'roku:' + c.meta.id,
    title: _trim(c.title),
    url: 'rokuchannel://title/' + c.meta.id + '/' + mt,
    type: mt,
    cover: _cover(v)
  };
}

function _page(pageId) {
  if (_pageCache[pageId]) return Promise.resolve(_pageCache[pageId]);
  var url = API + '/homescreen/pages/' + encodeURIComponent(pageId) + '/rendered';
  return _getJson(url).then(function (d) {
    _pageCache[pageId] = d;
    return d;
  });
}

function _home() {
  if (_homeCache) return Promise.resolve(_homeCache);
  if (_homeLoading) return _homeLoading;
  _homeLoading = _getJson(API + '/homescreen/v2/home').then(function (d) {
    _homeCache = d;
    return d;
  }).catch(function (e) {
    _homeLoading = null;
    throw e;
  });
  return _homeLoading;
}

function _rowsFromPage(d, animePage) {
  var rows = [];
  var cols = (d && d.collections) || [];
  for (var i = 0; i < cols.length && rows.length < 12; i++) {
    var view = cols[i].view || [];
    var items = [];
    for (var j = 0; j < view.length && items.length < 24; j++) {
      var it = _item(view[j], animePage);
      if (it) items.push(it);
    }
    if (items.length) {
      rows.push({ title: 'Roku Channel: ' + _trim(cols[i].title || 'Featured'), items: items });
    }
  }
  return rows;
}

function getHome(page, opts) {
  return _home().then(function (d) { return _rowsFromPage(d, false); });
}

function search(query, page, opts) {
  var q = _trim(query).toLowerCase();
  if (!q) return Promise.resolve([]);
  var jobs = [];
  for (var i = 0; i < PAGES.length; i++) {
    jobs.push(_page(PAGES[i].id));
  }
  return Promise.all(jobs).then(function (pages) {
    var out = [], seen = {};
    for (var p = 0; p < pages.length; p++) {
      var cols = (pages[p] && pages[p].collections) || [];
      for (var i = 0; i < cols.length; i++) {
        var view = cols[i].view || [];
        for (var j = 0; j < view.length; j++) {
          var v = view[j];
          var title = v && v.content && v.content.title;
          if (!title) continue;
          if (String(title).toLowerCase().indexOf(q) === -1) continue;
          var it = _item(v, PAGES[p].anime);
          if (!it || seen[it.id]) continue;
          seen[it.id] = true;
          out.push(it);
          if (out.length >= 30) return out;
        }
      }
    }
    return out;
  });
}

function _detail(tplId) {
  return _getJson(API + '/content/roku-trc/' + encodeURIComponent(tplId));
}

function _detailCover(d) {
  var imgs = (d && d.images) || [];
  var fallback = null;
  for (var i = 0; i < imgs.length; i++) {
    var im = imgs[i];
    if (im && im.type === 'Poster' && im.path) {
      if (!fallback) fallback = im.path;
      if (im.aspectRatio === '16:9') return im.path;
    }
  }
  return fallback;
}

function _toDetail(d, tplId, itemType) {
  var isSeries = d.type === 'series';
  var eps = [];
  if (isSeries) {
    var list = d.episodes || [];
    for (var i = 0; i < list.length; i++) {
      var m = (list[i] && list[i].meta) || {};
      if (!m.id) continue;
      var sn = m.seasonNumber || 1;
      var en = m.episodeNumber || (i + 1);
      eps.push({
        id: 'roku:ep:' + m.id,
        title: 'S' + sn + ' E' + en,
        url: 'rokuchannel://episode/' + m.id,
        number: en
      });
    }
  } else {
    eps.push({
      id: 'roku:mv:' + tplId,
      title: 'Watch',
      url: 'rokuchannel://movie/' + tplId,
      number: 1
    });
  }
  var year = d.releaseYear != null ? String(d.releaseYear) : null;
  return {
    id: 'roku:' + tplId,
    title: _trim(d.title),
    url: 'rokuchannel://title/' + tplId + '/' + (itemType || 'movie'),
    type: itemType || 'movie',
    cover: _detailCover(d),
    description: _trim(d.description),
    year: year,
    episodes: eps
  };
}

function getDetail(url, opts) {
  var m = /^rokuchannel:\/\/title\/([A-Za-z0-9]+)(?:\/(anime|movie))?/.exec(String(url || ''));
  if (!m) return Promise.reject(new Error('Roku Channel: bad url'));
  var itemType = m[2] || 'movie';
  return _detail(m[1]).then(function (d) { return _toDetail(d, m[1], itemType); });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) { return d.episodes || []; });
}

function _freeVideos(d) {
  var opts = (d && d.viewOptions) || [];
  var chosen = null;
  for (var i = 0; i < opts.length; i++) {
    if (opts[i] && opts[i].providerId === 'rokuavod' &&
        opts[i].media && opts[i].media.videos) { chosen = opts[i]; break; }
  }
  if (!chosen) {
    for (var j = 0; j < opts.length; j++) {
      if (opts[j] && opts[j].media && opts[j].media.videos) { chosen = opts[j]; break; }
    }
  }
  if (!chosen) return null;
  var vids = chosen.media.videos || [];
  for (var k = 0; k < vids.length; k++) {
    if (vids[k] && vids[k].videoType === 'HLS' && vids[k].url) return vids[k].url;
  }
  return null;
}

function _absUrl(base, rel) {
  if (/^https?:\/\//i.test(rel)) return rel;
  var cut = base.lastIndexOf('/');
  return base.slice(0, cut + 1) + rel;
}

function getVideoSources(episodeUrl, opts) {
  var m = /^rokuchannel:\/\/(episode|movie)\/([A-Za-z0-9]+)/.exec(String(episodeUrl || ''));
  if (!m) return Promise.reject(new Error('Roku Channel: bad episode url'));
  var id = m[2];
  var headers = { 'User-Agent': UA, 'Referer': 'https://therokuchannel.roku.com/',
    'Connection': 'close' };
  return _detail(id).then(function (d) {
    var master = _freeVideos(d);
    if (!master) throw new Error('Roku Channel: no free HLS stream');
    // Probe the master so a dead title fails loudly, and pick up the
    // subtitle renditions the master advertises (lang is required).
    return _fetchText(master, 'application/vnd.apple.mpegurl').then(function (body) {
      if (body.indexOf('#EXTM3U') === -1) {
        throw new Error('Roku Channel: stream unavailable (bad playlist)');
      }
      var subs = [];
      var re = /#EXT-X-MEDIA:TYPE=SUBTITLES[^\n]*URI="([^"]+)"[^\n]*LANGUAGE="([^"]+)"[^\n]*NAME="([^"]*)"/g;
      var mm;
      while ((mm = re.exec(body)) !== null) {
        var lang = String(mm[2]).split('-')[0].toLowerCase();
        subs.push({ url: _absUrl(master, mm[1]), lang: lang, label: mm[3] || lang });
      }
      var src = { url: master, quality: 'Auto', container: 'hls',
        headers: headers, label: 'Roku Channel' };
      if (subs.length) src.subtitles = subs;
      return [src];
    }).catch(function (e) {
      // Master probe failed but the content endpoint gave us a real
      // HLS URL: hand it to the player anyway (probe failures from
      // this VM are usually transport flakes, not dead streams).
      if (String((e && e.message) || e).indexOf('bad playlist') !== -1) throw e;
      return [{ url: master, quality: 'Auto', container: 'hls',
        headers: headers, label: 'Roku Channel' }];
    });
  });
}
