/* ARY Plus (aryplus.tv, ex-ARY ZAP) — Pakistani dramas, shows, telefilms
 * and live ARY channels, free with ads, no login.
 * Chain (traced 2026-12-08 from the web bundle + live API; GET only):
 *   All calls: https://be.aryplus.tv with header x-api-key = the public
 *   web-client key shipped in the site's own JS bundle (axios interceptor),
 *   plus Origin/Referer aryplus.tv. No user account/token involved.
 *   Home:   GET /api/v2/homev2/v2/669f5e353fe1bf91a6a4e273/
 *             -> home.homeData[] rows; Category rows carry data.series[]
 *   Detail: GET /api/series/<id> -> title/description/seriesType/
 *             drmEnabled/packageIds/seiresCDN (live + singleVideo stream)
 *   Eps:    GET /api/cdn/<seriesId> -> episode[] (ALL episodes in one
 *             response; verified Bulbulay S2 = 384 eps, limit=384)
 *             each with _id, title, videoEpNumber, videoSource (HLS),
 *             subtitles[], drmEnabled
 *   Ep:     GET /api/cdn/ep/<episodeId> -> episode.videoSource
 *   Search: the site's semantic search is POST /api/v2/search; we search
 *             the (large) home catalog client-side instead, so this
 *             source stays GET-only. GET /api/search/<q> fallback 500s.
 * DRM NOTE: part of the MOVIES row (e.g. Tich Button, Love Guru) is
 * drmEnabled:true (Widevine/FairPlay via /api/v3/drm/*) — those titles
 * are FILTERED OUT of home/search, as are packageIds (paid) titles.
 * Dramas/shows/telefilms/live channels are drmEnabled:false, packageIds:[].
 * Stream verified 2026-12-08: Rutba E1 vod.aryzap.com adp.10.m3u8 master
 * 200 (240p-2160p, EN subtitle track in master), 720p variant 200,
 * first .ts segment 206, no EXT-X-KEY. ARY Digital live main.m3u8 200
 * (240p-1080p), 720p variant 200 with live segments.
 * type: movie, lang: ur, version 1.0.0 */
'use strict';

var _SITE = 'https://aryplus.tv';
var _API = 'https://be.aryplus.tv';
var _HOME = '/api/v2/homev2/v2/669f5e353fe1bf91a6a4e273/';
var _IMG = 'https://images.aryplus.tv/';
var _UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
var _KEY = 'ak_37515186786306625012043079404171';

function getInfo() {
  return {
    name: 'ARY Plus',
    lang: 'ur',
    baseUrl: _SITE,
    logo: 'https://images.aryplus.tv/images/ARYPlus-light-logov2.png',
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

function _headers() {
  return {
    'User-Agent': _UA,
    'Accept': 'application/json',
    'Origin': _SITE,
    'Referer': _SITE + '/',
    'x-api-key': _KEY
  };
}

function _getJsonOnce(path) {
  return _withTimeout(fetch(_API + path, { headers: _headers() }), 25000, 'GET ' + path)
    .then(function (r) {
      return r.text().then(function (t) {
        if (!r.ok) throw new Error('ARY Plus HTTP ' + r.status + ' for ' + path);
        return JSON.parse(t);
      });
    });
}

function _getJson(path) {
  return _getJsonOnce(path).then(null, function (e) {
    if (e && /HTTP 4/.test(String(e.message || e))) throw e;
    return _getJsonOnce(path);
  });
}

function _isFree(v) {
  if (!v || !v._id || !v.title) return false;
  if (v.drmEnabled === true || v.drmEnabled === 'true') return false;
  if (v.packageIds && v.packageIds.length) return false;
  return true;
}

function _coverOf(v) {
  var p = v.imagePoster || v.imageCoverBig || v.imageCoverDesktop || v.imageCoverMobile;
  if (!p) return null;
  if (/^https?:\/\//.test(p)) return p;
  return _IMG + String(p).replace(/ /g, '%20');
}

function _toItem(v) {
  if (!_isFree(v)) return null;
  var out = {
    id: 'aryplus-' + v._id,
    title: String(v.title),
    url: 'aryplus://series/' + v._id,
    type: 'movie'
  };
  var c = _coverOf(v);
  if (c) out.cover = c;
  return out;
}

var _homeCache = null;
function _homeRows() {
  if (_homeCache) return _homeCache;
  _homeCache = _getJson(_HOME).then(function (d) {
    var rows = (d && d.home && d.home.homeData) || [];
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row || row.type !== 'Category') continue;
      var series = (row.data && row.data.series) || [];
      var items = [];
      var seen = {};
      for (var j = 0; j < series.length; j++) {
        var it = _toItem(series[j]);
        if (it && !seen[it.id]) { seen[it.id] = 1; items.push(it); }
      }
      if (items.length) out.push({ title: String(row.name || 'ARY Plus'), items: items });
    }
    if (!out.length) throw new Error('ARY Plus: home catalog empty');
    return out;
  });
  return _homeCache;
}

function getHome(opts) {
  return _homeRows().then(function (rows) {
    var want = ['LIVE STREAMING', 'LATEST ON ARY PLUS', 'DRAMAS', 'TOP 10 PICKS',
      'TELEFILMS', 'COMEDY', 'EVERGREEN', 'ROMANCE'];
    var out = [];
    for (var w = 0; w < want.length; w++) {
      for (var i = 0; i < rows.length; i++) {
        if (rows[i].title === want[w]) { out.push(rows[i]); break; }
      }
    }
    return out.length ? out : rows.slice(0, 6);
  });
}

function search(query, page, opts) {
  var q = String(query || '').toLowerCase().replace(/^\s+|\s+$/g, '');
  if (!q) return Promise.resolve([]);
  return _homeRows().then(function (rows) {
    var out = [];
    var seen = {};
    var words = q.split(/\s+/);
    for (var i = 0; i < rows.length; i++) {
      for (var j = 0; j < rows[i].items.length; j++) {
        var it = rows[i].items[j];
        if (seen[it.id]) continue;
        var title = it.title.toLowerCase();
        var ok = title.indexOf(q) !== -1;
        if (!ok) {
          ok = true;
          for (var w = 0; w < words.length; w++) {
            if (title.indexOf(words[w]) === -1) { ok = false; break; }
          }
        }
        if (ok) { seen[it.id] = 1; out.push(it); }
      }
    }
    return out;
  });
}

function _seriesId(url) {
  var m = /aryplus:\/\/(?:series|ep)\/([0-9a-fA-F]{24})/.exec(String(url || ''));
  if (m) return m[1];
  var g = /([0-9a-fA-F]{24})/.exec(String(url || ''));
  return g ? g[1] : null;
}

function _episodes(seriesId, series) {
  if (series && (series.seriesType === 'live' || series.seriesType === 'singleVideo' || series.isLive)) {
    return Promise.resolve([{
      id: 'aryplus-ep-' + seriesId,
      title: series.isLive ? 'Live' : 'Watch',
      url: 'aryplus://series/' + seriesId,
      number: 1
    }]);
  }
  return _getJson('/api/cdn/' + seriesId).then(function (d) {
    var eps = (d && d.episode) || [];
    var out = [];
    for (var i = 0; i < eps.length; i++) {
      var e = eps[i];
      if (!e || !e._id) continue;
      if (e.drmEnabled === true || e.drmEnabled === 'true') continue;
      var n = parseInt(e.videoEpNumber, 10);
      var ep = {
        id: 'aryplus-ep-' + e._id,
        title: e.title ? String(e.title) : ('Episode ' + (i + 1)),
        url: 'aryplus://ep/' + e._id,
        number: isNaN(n) ? i + 1 : n
      };
      if (e.imagePath) ep.thumbnail = /^https?:\/\//.test(e.imagePath) ? e.imagePath : _IMG + String(e.imagePath).replace(/ /g, '%20');
      out.push(ep);
    }
    if (!out.length) {
      out.push({
        id: 'aryplus-ep-' + seriesId,
        title: 'Watch',
        url: 'aryplus://series/' + seriesId,
        number: 1
      });
    }
    return out;
  });
}

function getEpisodes(url, opts) {
  var id = _seriesId(url);
  if (!id) return Promise.reject(new Error('ARY Plus: bad url ' + url));
  if (String(url).indexOf('aryplus://ep/') === 0) {
    return Promise.resolve([{
      id: 'aryplus-ep-' + id, title: 'Watch', url: 'aryplus://ep/' + id, number: 1
    }]);
  }
  return _getJson('/api/series/' + id).then(function (series) {
    return _episodes(id, series);
  });
}

function getDetail(url, opts) {
  var id = _seriesId(url);
  if (!id) return Promise.reject(new Error('ARY Plus: bad url ' + url));
  return _getJson('/api/series/' + id).then(function (s) {
    if (!s || !s._id) throw new Error('ARY Plus: series not found ' + id);
    if (s.drmEnabled === true || s.drmEnabled === 'true') {
      throw new Error('ARY Plus: "' + s.title + '" is DRM-protected and cannot play in-app');
    }
    var detail = {
      id: 'aryplus-' + s._id,
      title: String(s.title || 'ARY Plus'),
      url: 'aryplus://series/' + s._id,
      type: 'movie',
      description: s.description ? String(s.description) : null,
      year: s.releaseDate ? String(s.releaseDate).slice(0, 4) : null
    };
    var c = _coverOf(s);
    if (c) detail.cover = c;
    return _episodes(id, s).then(function (eps) {
      detail.episodes = eps;
      return detail;
    });
  });
}

function _source(url, label, subtitles) {
  var out = {
    url: url,
    quality: '1080p',
    label: label,
    container: 'hls',
    headers: { 'Referer': _SITE + '/', 'User-Agent': _UA }
  };
  if (subtitles && subtitles.length) out.subtitles = subtitles;
  return out;
}

function _subsOf(e) {
  var subs = (e && e.subtitles) || [];
  var out = [];
  for (var i = 0; i < subs.length; i++) {
    var s = subs[i];
    var u = s && (s.url || s.src || s.path || s.file);
    if (!u) continue;
    if (!/^https?:\/\//.test(u)) u = _IMG + String(u).replace(/^\//, '');
    out.push({
      url: u,
      lang: String(s.lang || s.language || 'en').toLowerCase().slice(0, 2),
      label: String(s.label || s.language || 'Subtitles')
    });
  }
  return out;
}

function getVideoSources(episodeUrl) {
  var id = _seriesId(episodeUrl);
  if (!id) return Promise.reject(new Error('ARY Plus: bad episode url ' + episodeUrl));
  if (String(episodeUrl).indexOf('aryplus://ep/') === 0) {
    return _getJson('/api/cdn/ep/' + id).then(function (d) {
      var e = d && d.episode;
      if (e && e.length !== undefined && e[0]) e = e[0];
      if (!e || !e.videoSource) throw new Error('ARY Plus: no stream for episode ' + id);
      if (e.drmEnabled === true || e.drmEnabled === 'true') {
        throw new Error('ARY Plus: this episode is DRM-protected and cannot play in-app');
      }
      return [_source(e.videoSource, 'ARY Plus HLS (auto, up to 1080p+)', _subsOf(e))];
    });
  }
  return _getJson('/api/series/' + id).then(function (s) {
    if (!s) throw new Error('ARY Plus: series not found ' + id);
    if (s.drmEnabled === true || s.drmEnabled === 'true') {
      throw new Error('ARY Plus: "' + s.title + '" is DRM-protected and cannot play in-app');
    }
    var url = s.seiresCDN || s.seiresCDNWebLink;
    if (!url || !/\.m3u8/.test(url)) {
      /* Show/programme without a direct stream: fall back to episode 1. */
      return _episodes(id, s).then(function (eps) {
        if (eps.length && eps[0].url !== episodeUrl) return getVideoSources(eps[0].url);
        throw new Error('ARY Plus: no stream for ' + id);
      });
    }
    return [_source(url, s.isLive ? 'ARY Plus Live HLS (auto, up to 1080p)' : 'ARY Plus HLS (auto, up to 1080p+)', null)];
  });
}
