/* BYUtv (byutv.org) — free family TV/movies, no login, no ads.
 * Chain (traced 2026-12-07 from the Nuxt entry chunk + live API):
 *   GET https://api.byub.org/location
 *     (headers Content-Type: text/plain, x-byub-clientversion)
 *     -> {country, region, timeZone} — the web client maps
 *        US/AS/GU/MP/PR/UM/VI -> x-byub-location: us, else global.
 *        We mirror that exactly, so rights windows apply per-user:
 *        e.g. Heartland is US-only (global search returns ~nothing,
 *        media 403), Studio C / The Chosen are global+us.
 *   All other calls need headers: x-byub-client (public web apiKey
 *   byutv-web-dk94tsvophi, shipped in window.__NUXT__.config),
 *   x-byub-device/session (any uuid), x-byub-location,
 *   x-byub-clientversion, x-byub-isauthenticated: false,
 *   x-byub-offset (required, minutes), Accept-Language.
 *   Search:  GET api.byub.org/views/v2/public/search
 *              ?searchTerm=&limit=25&nextCursor=&property=byutv
 *   Page:    GET api.byub.org/views/v2/public/pages/<alias|showId>
 *              -> sections[].lists[] (season lists on show pages)
 *   List:    GET api.byub.org/views/v2/public/lists/<type>/<listId>
 *              ?limit=30 -> items[] (display.standard/hover)
 *   Content: GET api.byub.org/views/v2/public/content/<sourceId>
 *              -> content{title,...}, mediaId (episodes/movies)
 *   Media:   GET api.byub.org/media/v1/public/media/<mediaId>
 *              ?provider=verizon&assetType=hls1
 *              -> assets[hls1].url = signed Uplynk HLS master
 *                 (content.uplynk.com/ext/<oid>/<contentId>.m3u8?sig=)
 * Stream verified 2026-12-07: Heartland S15E5 "Blood and Water"
 * (00eb49ba-...) media 200, Uplynk master 200 (360p-1080p, EN subs
 * track in master), 720p variant 200, first .ts segment 206.
 * Variant playlists use standard AES-128 HLS keys (EXT-X-KEY
 * check2 URI, no Widevine on the HLS asset) — ExoPlayer plays it.
 * type: movie, lang: en, version 1.0.0 */
'use strict';

var _SITE = 'https://www.byutv.org';
var _UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
var _VIEWS = 'https://api.byub.org/views/v2/public';
var _MEDIA = 'https://api.byub.org/media/v1/public/media/';

function getInfo() {
  return {
    name: 'BYUtv',
    lang: 'en',
    baseUrl: _SITE,
    logo: 'https://www.byutv.org/byutv/icon.png',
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

function _uuid() {
  var s = '';
  var hex = '0123456789abcdef';
  for (var i = 0; i < 36; i++) {
    if (i === 8 || i === 13 || i === 18 || i === 23) s += '-';
    else if (i === 14) s += '4';
    else if (i === 19) s += hex.charAt(8 + Math.floor(Math.random() * 4));
    else s += hex.charAt(Math.floor(Math.random() * 16));
  }
  return s;
}
var _device = _uuid();
var _session = _uuid();

var _locCache = null;
function _location() {
  if (_locCache) return Promise.resolve(_locCache);
  var headers = {
    'User-Agent': _UA,
    'Content-Type': 'text/plain',
    'x-byub-client': 'byutv-web-dk94tsvophi',
    'x-byub-clientversion': '5.70.0',
    'Referer': _SITE + '/'
  };
  return _withTimeout(fetch('https://api.byub.org/location', { headers: headers }), 15000, 'location')
    .then(function (r) { return r.text(); })
    .then(function (t) {
      var loc = 'global';
      try {
        var d = JSON.parse(t);
        var c = String(d.country || '').toUpperCase();
        if (/^(US|AS|GU|MP|PR|UM|VI)$/.test(c)) loc = 'us';
      } catch (e) { /* plain "us" body when headers differ */ 
        if (String(t).indexOf('us') !== -1) loc = 'us';
      }
      _locCache = loc;
      return loc;
    }, function () {
      _locCache = 'global';
      return 'global';
    });
}

function _apiJson(url) {
  return _location().then(function (loc) {
    var headers = {
      'User-Agent': _UA,
      'Accept': 'application/json',
      'Referer': _SITE + '/',
      'Origin': _SITE,
      'Accept-Language': 'en',
      'x-byub-client': 'byutv-web-dk94tsvophi',
      'x-byub-device': _device,
      'x-byub-session': _session,
      'x-byub-location': loc,
      'x-byub-clientversion': '5.70.0',
      'x-byub-isauthenticated': 'false',
      'x-byub-offset': '360',
      'x-byub-timezone': 'America/Chicago'
    };
    function attempt() {
      return _withTimeout(fetch(url, { headers: headers }), 25000, 'GET ' + url)
        .then(function (r) {
          return r.text().then(function (t) {
            if (!r.ok) throw new Error('BYUtv HTTP ' + r.status + ' for ' + url + ': ' + String(t).slice(0, 160));
            return JSON.parse(t);
          });
        });
    }
    /* api.byub.org intermittently drops Node connections from this VM
     * (UND_ERR_SOCKET seen 2026-12-07); one retry before giving up. */
    return attempt().then(null, function (e) {
      if (e && /HTTP 4/.test(String(e.message || e))) throw e;
      return attempt();
    });
  });
}

function _textOf(arr) {
  if (!arr || !arr.length) return null;
  var v = arr[0] && arr[0].value;
  return v ? String(v) : null;
}

function _display(item) {
  var d = (item && item.display) || {};
  return d.standard || d.hover || d.portrait || {};
}
function _hover(item) {
  var d = (item && item.display) || {};
  return d.hover || d.standard || d.portrait || {};
}

function _titleOf(item) {
  var t = _textOf(_display(item).title) || _textOf(_hover(item).title);
  if (t) return t;
  var tg = _display(item).targets || _hover(item).targets;
  if (tg && tg.length && tg[0].sourceTitle) return String(tg[0].sourceTitle);
  var img = _display(item).images && _display(item).images.primary;
  if (img && img.altText) return String(img.altText);
  return null;
}

function _coverOf(item) {
  var img = _display(item).images && _display(item).images.primary;
  if (!img) img = _hover(item).images && _hover(item).images.primary;
  if (img && img.baseUrl && img.imageId) return img.baseUrl + '/' + img.imageId + '/1280x720.webp';
  return null;
}

var _KEEP = { show: 1, oneoff: 1, episode: 1, movie: 1 };

function _toItem(item) {
  if (!item || !item.sourceId || !_KEEP[item.sourceType]) return null;
  var title = _titleOf(item);
  if (!title) return null;
  var out = {
    id: 'byutv-' + item.sourceId,
    title: title,
    url: 'byutv://' + item.sourceType + '/' + item.sourceId,
    type: 'movie'
  };
  var c = _coverOf(item);
  if (c) out.cover = c;
  return out;
}

function _itemsFrom(list) {
  var out = [];
  var seen = {};
  for (var i = 0; i < (list || []).length; i++) {
    var it = _toItem(list[i]);
    if (it && !seen[it.id]) { seen[it.id] = 1; out.push(it); }
  }
  return out;
}

function _collectLists(node, out) {
  if (!node) return;
  if (Object.prototype.toString.call(node) === '[object Array]') {
    for (var i = 0; i < node.length; i++) _collectLists(node[i], out);
    return;
  }
  if (typeof node === 'object') {
    if (node.type && /-list$/.test(node.type) && node.id) out.push(node);
    for (var k in node) {
      if (Object.prototype.hasOwnProperty.call(node, k)) _collectLists(node[k], out);
    }
  }
}

function _fetchList(list, limit) {
  var url = _VIEWS + '/lists/' + encodeURIComponent(list.type) + '/' +
    encodeURIComponent(list.id) + '?limit=' + (limit || 30);
  return _apiJson(url).then(function (d) { return (d && d.items) || []; });
}

function _pool(jobs, width) {
  var results = new Array(jobs.length);
  var next = 0;
  function worker() {
    if (next >= jobs.length) return Promise.resolve();
    var i = next++;
    return jobs[i]().then(function (v) { results[i] = v; return worker(); });
  }
  var workers = [];
  for (var w = 0; w < Math.min(width, jobs.length); w++) workers.push(worker());
  return Promise.all(workers).then(function () { return results; });
}

function getHome(opts) {
  return _apiJson(_VIEWS + '/pages/shows').then(function (page) {
    var lists = [];
    _collectLists(page && page.sections, lists);
    var want = ['Top Shows', 'Movies', 'comedy', 'Drama'];
    var picked = [];
    for (var w = 0; w < want.length; w++) {
      for (var i = 0; i < lists.length; i++) {
        if (lists[i].title === want[w] && lists[i].type === 'content-list') { picked.push(lists[i]); break; }
      }
    }
    if (!picked.length) picked = lists.slice(0, 3);
    var jobs = [];
    for (var j = 0; j < picked.length; j++) {
      (function (list) {
        jobs.push(function () { return _fetchList(list, 20).then(function (items) {
          return { title: list.title, items: _itemsFrom(items) };
        }, function () { return null; }); });
      })(picked[j]);
    }
    return _pool(jobs, 3).then(function (rows) {
      var out = [];
      for (var r = 0; r < rows.length; r++) {
        if (rows[r] && rows[r].items.length) out.push(rows[r]);
      }
      if (!out.length) throw new Error('BYUtv: home lists empty');
      return out;
    });
  });
}

function search(query, page, opts) {
  var cursor = ((page || 1) - 1) * 25;
  if (cursor < 0) cursor = 0;
  var url = _VIEWS + '/search?searchTerm=' + encodeURIComponent(query || '') +
    '&limit=25&nextCursor=' + cursor + '&property=byutv';
  return _apiJson(url).then(function (d) {
    var results = (d && d.results) || [];
    var raw = [];
    for (var i = 0; i < results.length; i++) raw.push(results[i].result);
    return _itemsFrom(raw);
  });
}

function _parseUrl(url) {
  var m = /byutv:\/\/([a-z]+)\/([0-9a-fA-F-]{36})/.exec(String(url || ''));
  if (m) return { kind: m[1], id: m[2] };
  var g = /([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})/.exec(String(url || ''));
  return g ? { kind: 'episode', id: g[1] } : null;
}

var _epCache = {};
function _episodesForShow(showId) {
  if (_epCache[showId]) return _epCache[showId];
  var p = _apiJson(_VIEWS + '/pages/' + showId).then(function (page) {
    var lists = [];
    _collectLists(page && page.sections, lists);
    var seasons = [];
    for (var i = 0; i < lists.length; i++) {
      if (/^Season \d+$/.test(lists[i].title || '') && lists[i].type === 'content-list') seasons.push(lists[i]);
    }
    if (!seasons.length) {
      /* Some shows expose a single episode list instead of seasons. */
      for (var j = 0; j < lists.length; j++) {
        if (/episode/i.test(lists[j].title || '') && lists[j].type === 'content-list') seasons.push(lists[j]);
      }
    }
    seasons.sort(function (a, b) {
      var na = parseInt(String(a.title).replace(/[^0-9]/g, ''), 10) || 0;
      var nb = parseInt(String(b.title).replace(/[^0-9]/g, ''), 10) || 0;
      return na - nb;
    });
    var jobs = [];
    for (var s = 0; s < seasons.length; s++) {
      (function (list, idx) {
        jobs.push(function () { return _fetchList(list, 40).then(function (items) {
          return { idx: idx, title: list.title, items: items };
        }, function () { return { idx: idx, title: list.title, items: [] }; }); });
      })(seasons[s], s);
    }
    return _pool(jobs, 6).then(function (parts) {
      parts.sort(function (a, b) { return a.idx - b.idx; });
      var eps = [];
      var n = 0;
      for (var a = 0; a < parts.length; a++) {
        for (var b = 0; b < parts[a].items.length; b++) {
          var it = parts[a].items[b];
          if (!it || !it.sourceId) continue;
          if (it.sourceType && it.sourceType !== 'episode' && it.sourceType !== 'oneoff' && it.sourceType !== 'bonus') continue;
          var title = _titleOf(it) || ('Episode ' + (n + 1));
          var info = _textOf(_display(it).primaryInfo) || '';
          var em = /Episode (\d+)/.exec(info);
          n++;
          var ep = {
            id: 'byutv-ep-' + it.sourceId,
            title: (parts.length > 1 ? parts[a].title + ' - ' : '') + title,
            url: 'byutv://episode/' + it.sourceId,
            number: em ? parseInt(em[1], 10) : n
          };
          var c = _coverOf(it);
          if (c) ep.thumbnail = c;
          eps.push(ep);
        }
      }
      return eps;
    });
  });
  _epCache[showId] = p;
  return p;
}

function _singleEpisode(id, title) {
  return [{
    id: 'byutv-ep-' + id,
    title: title || 'Watch',
    url: 'byutv://episode/' + id,
    number: 1
  }];
}

function getEpisodes(url, opts) {
  var p = _parseUrl(url);
  if (!p) return Promise.reject(new Error('BYUtv: bad url ' + url));
  if (p.kind === 'show') {
    return _episodesForShow(p.id).then(function (eps) {
      if (eps.length) return eps;
      return _singleEpisode(p.id, 'Watch');
    });
  }
  return Promise.resolve(_singleEpisode(p.id, 'Watch'));
}

function getDetail(url, opts) {
  var p = _parseUrl(url);
  if (!p) return Promise.reject(new Error('BYUtv: bad url ' + url));
  return _apiJson(_VIEWS + '/content/' + p.id).then(function (d) {
    var content = (d && d.content) || {};
    var title = content.title || _titleOf(d) || 'BYUtv';
    var detail = {
      id: 'byutv-' + p.id,
      title: String(title),
      url: 'byutv://' + p.kind + '/' + p.id,
      type: 'movie',
      description: content.longDescription || content.shortDescription || null,
      year: content.airDate ? String(content.airDate).slice(0, 4) : null
    };
    var c = _coverOf(d);
    if (c) detail.cover = c;
    var epsJob = (p.kind === 'show')
      ? _episodesForShow(p.id)
      : Promise.resolve(_singleEpisode(p.id, String(title)));
    return epsJob.then(function (eps) {
      detail.episodes = eps.length ? eps : _singleEpisode(p.id, String(title));
      return detail;
    }, function () {
      detail.episodes = _singleEpisode(p.id, String(title));
      return detail;
    });
  });
}

function getVideoSources(episodeUrl) {
  var p = _parseUrl(episodeUrl);
  if (!p) return Promise.reject(new Error('BYUtv: bad episode url ' + episodeUrl));
  return _apiJson(_VIEWS + '/content/' + p.id).then(function (d) {
    var mediaId = d && d.mediaId;
    if (!mediaId) throw new Error('BYUtv: no mediaId for ' + p.id + ' (not playable in this region?)');
    return _apiJson(_MEDIA + mediaId + '?provider=verizon&assetType=hls1');
  }).then(function (media) {
    var assets = (media && media.assets) || [];
    var out = [];
    for (var i = 0; i < assets.length; i++) {
      var a = assets[i];
      if (a && a.assetType === 'hls1' && a.url) {
        out.push({
          url: a.url,
          quality: '1080p',
          label: 'BYUtv HLS (auto, up to 1080p)',
          container: 'hls',
          headers: { 'Referer': _SITE + '/', 'User-Agent': _UA }
        });
      }
    }
    if (!out.length) throw new Error('BYUtv: no HLS asset returned');
    return out;
  });
}
