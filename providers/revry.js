/* Revry (revry.com) — free LGBTQ+ movies & series, guest mode, no login.
 * Backend: SOTT / backstage-api.com. Anonymous headers only
 * (X-Device-ID uuid + X-Service-ID + X-Application-ID from the site's
 * startup prefetch; config guestMode.allowWatchContent=true).
 * Chain: GET /pages/<homeRef>?includeItems=false -> sections[].playlistId
 *   -> GET /playlists/<id>?offset=0&size=16 -> items[] (movie|series)
 *   GET /search?q=<query> -> items[]
 *   GET /media/movies/<id> | /media/series/<id> -> detail
 *   GET /media/series/<id>/episodes?size=300 -> items[] (episode)
 *   GET /media/<movies|episodes>/<id>/editions -> pick full edition with
 *     {type:'hls', drm:'unencrypted'}
 *   GET /media/<...>/<id>/stream?editionId=&type=hls&drm=unencrypted
 *     -> {url: Akamai HLS master, drm:'unencrypted'}
 * DRM NOTE: part of the licensed catalog (e.g. Trick, Cowboys) only has
 * FairPlay/Widevine editions — those titles list but cannot play in-app;
 * getVideoSources rejects with a plain DRM message for them. Originals
 * and much of the movie catalog are unencrypted (verified 2026-12-07:
 * King Of Drag S1E4 + Mapplethorpe, master/variant/segment HTTP 200,
 * variants to 1080p, no EXT-X-KEY).
 * type: movie, lang: en, version 1.0.0 */
'use strict';

var _SITE = 'https://revry.com';
var _API = 'https://backstage-api.com';
var _HOME_PAGE = 'Roo6OJgBRmhhPrSd4nBw';
var _UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

function getInfo() {
  return {
    name: 'Revry',
    lang: 'en',
    baseUrl: _SITE,
    logo: 'https://revry.com/icons/favicon.ico',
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
    else s += hex.charAt(Math.floor(Math.random() * 16));
  }
  return s;
}
var _deviceId = _uuid();

function _headers() {
  return {
    'User-Agent': _UA,
    'Accept': 'application/json',
    'Content-Type': 'application/json',
    'Accept-Language': 'en',
    'X-Device-ID': _deviceId,
    'X-Device-Type': 'web',
    'X-Service-ID': '0f7df5f0-d19e-11ef-8f78-d97d2702e67c',
    'X-Application-ID': '86ec0a90-d345-11ef-b549-c3f611f19132',
    'Origin': _SITE,
    'Referer': _SITE + '/'
  };
}

function _getJsonOnce(path) {
  var url = _API + path;
  return _withTimeout(fetch(url, { headers: _headers() }), 25000, 'GET ' + path)
    .then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status + ' for ' + path);
      return r.json();
    });
}

function _getJson(path) {
  /* backstage-api intermittently drops connections (socket closed
   * mid-body observed from VM); one retry before giving up. */
  return _getJsonOnce(path).then(null, function (e) {
    if (String(e && e.message).indexOf('HTTP 4') === 0) throw e;
    return _getJsonOnce(path);
  });
}

function _image(images, keys) {
  if (!images) return null;
  for (var i = 0; i < keys.length; i++) {
    var arr = images[keys[i]];
    if (arr && arr.length) {
      var best = null;
      for (var j = 0; j < arr.length; j++) {
        if (arr[j] && arr[j].url) {
          if (!best) best = arr[j];
          var w = arr[j].size && arr[j].size.width;
          if (w && w >= 426 && w <= 960) return arr[j].url;
        }
      }
      if (best) return best.url;
    }
  }
  return null;
}

function _toItem(v) {
  if (!v || !v.id || !v.label) return null;
  if (v.type !== 'movie' && v.type !== 'series') return null;
  var item = {
    id: 'revry-' + v.id,
    title: String(v.label),
    url: 'revry://' + v.type + '/' + v.id,
    type: 'movie'
  };
  var c = _image(v.images, ['poster', 'still', 'square', 'background', 'highlight']);
  if (c) item.cover = c;
  var b = _image(v.images, ['background', 'highlight']);
  if (b) item.banner = b;
  return item;
}

function _items(list) {
  var out = [];
  var seen = {};
  for (var i = 0; i < (list || []).length; i++) {
    var it = _toItem(list[i]);
    if (it && !seen[it.id]) { seen[it.id] = 1; out.push(it); }
  }
  return out;
}

function getHome(opts) {
  return _getJson('/pages/' + _HOME_PAGE + '?includeItems=false').then(function (sections) {
    var want = ['Trending Movies', 'Trending Series', 'Most Popular This Week', 'New Movies and TV Shows', 'Movies', 'Shows'];
    var picked = [];
    var i, j;
    for (i = 0; i < want.length && picked.length < 3; i++) {
      for (j = 0; j < (sections || []).length; j++) {
        if (sections[j].label === want[i] && sections[j].playlistId) {
          picked.push(sections[j]);
          break;
        }
      }
    }
    if (!picked.length) {
      for (i = 0; i < (sections || []).length && picked.length < 3; i++) {
        if (sections[i].playlistId) picked.push(sections[i]);
      }
    }
    if (!picked.length) throw new Error('Revry: no home sections');
    var jobs = [];
    for (i = 0; i < picked.length; i++) {
      (function (sec) {
        jobs.push(_getJson('/playlists/' + sec.playlistId + '?offset=0&size=16')
          .then(function (d) {
            return { title: String(sec.label || 'Revry'), items: _items(d && d.items) };
          }, function () { return null; }));
      })(picked[i]);
    }
    return Promise.all(jobs).then(function (rows) {
      var out = [];
      for (var k = 0; k < rows.length; k++) {
        if (rows[k] && rows[k].items.length) out.push(rows[k]);
      }
      if (!out.length) throw new Error('Revry: empty home');
      return out;
    });
  });
}

function search(query, page, opts) {
  var q = String(query || '').trim();
  if (!q) return [];
  var offset = ((page || 1) - 1) * 24;
  return _getJson('/search?q=' + encodeURIComponent(q) + '&offset=' + offset + '&size=24')
    .then(function (d) { return _items(d && d.items); });
}

function _parse(url) {
  var m = /revry:\/\/(movie|series|episode)\/(.+)$/.exec(String(url || ''));
  return m ? { kind: m[1], id: m[2] } : null;
}

function _episodesFor(p) {
  if (p.kind === 'movie') {
    return Promise.resolve([{
      id: 'revry-ep-' + p.id, title: 'Play',
      url: 'revry://episode/' + p.id, number: 1
    }]);
  }
  return _getJson('/media/series/' + encodeURIComponent(p.id) + '/episodes?size=300')
    .then(function (d) {
      var eps = ((d && d.items) || []).slice();
      eps.sort(function (a, b) {
        var sa = a.seasonNumber || 0, sb = b.seasonNumber || 0;
        if (sa !== sb) return sa - sb;
        return (a.episodeNumber || 0) - (b.episodeNumber || 0);
      });
      var out = [];
      for (var i = 0; i < eps.length; i++) {
        var e = eps[i];
        if (!e.id) continue;
        var label = String(e.label || ('Episode ' + (i + 1)));
        if (e.seasonNumber != null && e.episodeNumber != null) {
          label = 'S' + e.seasonNumber + ' E' + e.episodeNumber + ' - ' + label;
        }
        var ep = {
          id: 'revry-ep-' + e.id,
          title: label,
          url: 'revry://episode/' + e.id,
          number: i + 1
        };
        var th = _image(e.images, ['still', 'square', 'background']);
        if (th) ep.thumbnail = th;
        out.push(ep);
      }
      return out;
    });
}

function getDetail(url, opts) {
  var p = _parse(url);
  if (!p || p.kind === 'episode') return Promise.reject(new Error('Revry: bad url ' + url));
  var plural = p.kind === 'movie' ? 'movies' : 'series';
  return _getJson('/media/' + plural + '/' + encodeURIComponent(p.id)).then(function (v) {
    return _episodesFor(p).then(function (eps) {
      var detail = {
        id: 'revry-' + v.id,
        title: String(v.label || 'Revry'),
        url: url,
        type: 'movie',
        description: v.description || v.shortDescription || null,
        year: v.year != null ? String(v.year) : null,
        episodes: eps
      };
      var c = _image(v.images, ['poster', 'still', 'square', 'background', 'highlight']);
      if (c) detail.cover = c;
      var b = _image(v.images, ['background', 'highlight']);
      if (b) detail.banner = b;
      return detail;
    });
  });
}

function getEpisodes(url, opts) {
  var p = _parse(url);
  if (!p || p.kind === 'episode') return Promise.reject(new Error('Revry: bad url ' + url));
  return _episodesFor(p);
}

function getVideoSources(episodeUrl) {
  var p = _parse(episodeUrl);
  if (!p) return Promise.reject(new Error('Revry: bad url ' + episodeUrl));
  /* Movie "Play" episodes carry the movie id; series episodes carry the
   * episode id. Try episodes first for series ids, movies for movie ids:
   * the editions call 404s/empties on the wrong kind, so probe both. */
  var kinds = ['episodes', 'movies'];
  function tryKind(idx) {
    if (idx >= kinds.length) {
      return Promise.reject(new Error('Revry: no unencrypted edition (DRM-only title?)'));
    }
    var kind = kinds[idx];
    return _getJson('/media/' + kind + '/' + encodeURIComponent(p.id) + '/editions')
      .then(function (editions) {
        var chosen = null;
        var list = editions || [];
        for (var i = 0; i < list.length; i++) {
          var ed = list[i];
          if (ed.editionType && ed.editionType !== 'full') continue;
          if (ed.blocked) continue;
          var streams = ed.streams || [];
          for (var j = 0; j < streams.length; j++) {
            if (streams[j].type === 'hls' && streams[j].drm === 'unencrypted') {
              chosen = ed;
              break;
            }
          }
          if (chosen) break;
        }
        if (!chosen) return tryKind(idx + 1);
        var path = '/media/' + kind + '/' + encodeURIComponent(p.id) +
          '/stream?editionId=' + encodeURIComponent(chosen.id) +
          '&type=hls&drm=unencrypted';
        return _getJson(path).then(function (s) {
          if (!s || !s.url || s.url.indexOf('http') !== 0) {
            throw new Error('Revry: no stream url');
          }
          var src = { url: s.url, quality: '1080p', label: 'Revry', container: 'hls' };
          var subs = [];
          var raw = chosen.subtitles || [];
          for (var k = 0; k < raw.length; k++) {
            var sources = raw[k].sources || [];
            if (sources.length && sources[0].src && raw[k].language) {
              subs.push({
                url: sources[0].src,
                lang: String(raw[k].language),
                label: String(raw[k].label || raw[k].language)
              });
            }
          }
          if (subs.length) src.subtitles = subs;
          return [src];
        });
      }, function () { return tryKind(idx + 1); });
  }
  return tryKind(0);
}
