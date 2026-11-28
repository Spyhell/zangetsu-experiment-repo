// Popcornflix (popcornflix.com) — free ad-supported movies + TV series, no login.
// Backend: Future Today / ifood.tv API (appId=9, siteId=236 — the Popcornflix
// tenant; same platform family as the live Fawesome source). Verified 2026-11-25:
//   recipes.php?searchType=search&keys=<q> -> results[] (20/page, count up to 100).
//     Movies (item_type 'movie'): video_url is a direct clear .mp4 (drm=0,
//     HTTP 206 verified), cc_path = subtitles, main_picture poster.
//     Series (item_type 'tvshow'): video_url empty; url = listoflist link.
//   shows.php?searchType=listoflist&keys=<nodeId> -> channels = seasons
//     (each with a feed URL + season_no).
//   Season feed (recipes.php?searchType=new-qid&keys=<qid>) -> results[] =
//     episodes, each with video_url (clear .mp4, drm=0), episode no, cc_path.
//   shows.php?searchType=popular -> 100 movie subcategories (home rows).
// No security-token header is needed for the siteId=236 tenant (verified:
// all calls above succeed with no token header). DRM items (drm=1) filtered out.
// 2026-11-26: the hardcoded auth-token=1217575 started returning 5002
// "Unauthorized access" on EVERY call (was intermittent on 2026-11-25) — the
// token expired/rotated. Bare requests (no auth-token param at all) return
// status ok with 50 results, so the token is dropped entirely; do NOT re-add it.
var PF_API = 'https://rapi01.ifood.tv/';
var PF_API2 = 'https://rapi.ifood.tv/';
var PF_APP = 9;
var PF_SITE = 236;
var PF_VER = 'sv9.0';
var PF_SITE_URL = 'https://www.popcornflix.com/';
var PF_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

function getInfo() {
  return { name: 'Popcornflix', lang: 'en', baseUrl: PF_SITE_URL,
           logo: PF_SITE_URL + 'favicon.ico', type: 'movie', version: '1.0.0' };
}

function _sleep(ms) {
  if (typeof setTimeout !== 'function') return Promise.resolve();
  return new Promise(function (res) { setTimeout(res, ms); });
}

function _raceTimeout(promise, ms) {
  if (typeof setTimeout !== 'function' || typeof Promise === 'undefined' || !Promise.race) return promise;
  var t;
  var timeout = new Promise(function (resolve) { t = setTimeout(function () { resolve(null); }, ms); });
  return Promise.race([promise, timeout]).then(function (v) {
    try { if (typeof clearTimeout === 'function') clearTimeout(t); } catch (e) {}
    return v;
  });
}

function _fail(msg) { return Promise.reject(new Error('Popcornflix: ' + msg)); }

function _api(path, host) {
  var sep = path.indexOf('?') >= 0 ? '&' : '?';
  return (host || PF_API) + path + sep + 'appId=' + PF_APP + '&siteId=' + PF_SITE +
    '&version=' + PF_VER;
}

// The recipes.php/shows.php endpoints intermittently answer 5002
// "Unauthorized access" to a bare request and succeed on an identical
// retry seconds later (observed 2026-11-25), so _getJson retries
// API-level status:'fail' responses with backoff. NOTE: do NOT send a
// `token:` header here — the getSecurityToken.php token (56-char wrapped
// shape) makes rapi01.ifood.tv reset the connection (UND_ERR_SOCKET on
// every attempt, 2026-11-25), while bare requests succeed; the siteId=236
// tenant needs no token at all.
function _getJson(url, attempt) {
  attempt = attempt || 1;
  var p = fetch(url, { headers: { 'User-Agent': PF_UA, 'Referer': PF_SITE_URL, 'Accept': 'application/json' } })
    .then(function (r) {
      if (!r || !r.ok) throw new Error('HTTP ' + (r ? r.status : 'none'));
      return r.json();
    }).then(function (j) {
      if (j && j.status === 'fail') {
        var code = (j.data && j.data.code) || '?';
        throw new Error('api fail ' + code);
      }
      return j;
    });
  return _raceTimeout(p, 20000).then(function (j) {
    if (j === null || j === undefined) throw new Error('timeout');
    return j;
  }).catch(function (e) {
    if (attempt >= 4) throw e;
    return _sleep(1500).then(function () { return _getJson(url, attempt + 1); });
  });
}

function _isPlayable(it) {
  return !!(it && it.video_url && /^https?:\/\//i.test(it.video_url) &&
    it.drm !== 1 && it.drm !== '1');
}

function _year(it) {
  if (!it || !it.release_date) return null;
  var m = /(19|20)\d{2}/.exec(String(it.release_date));
  return m ? m[0] : null;
}

function _cover(it) {
  if (!it) return null;
  return it.main_picture || it.picture || it.hd_image || it.sd_image || null;
}

function _lang(it) {
  if (!it) return 'en';
  return it.content_language_iso2 || (it.content_language === 'es' ? 'es' : 'en');
}

function _norm(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function _exactTitle(items, title) {
  var want = _norm(title);
  var i, norm;
  for (i = 0; i < items.length; i++) {
    norm = _norm(items[i].title);
    if (norm && norm === want) return items[i];
  }
  return items[0] || null;
}

// Dedupe search results by node id, preferring the English entry when a
// title exists in several languages (e.g. 'True Justice - En español').
function _dedupe(items) {
  var seen = {};
  var out = [];
  var i, it, key;
  for (i = 0; i < items.length; i++) {
    it = items[i];
    if (!it || !it.node_id) continue;
    key = String(it.node_id);
    if (seen[key]) {
      if (_lang(it) === 'en' && _lang(seen[key]) !== 'en') {
        out[out.indexOf(seen[key])] = it;
        seen[key] = it;
      }
      continue;
    }
    seen[key] = it;
    out.push(it);
  }
  return out;
}

// Title search: recipes.php returns the titles themselves (movies carry
// video_url; series carry a listoflist url and no video_url).
function _searchTitles(q) {
  return _getJson(_api('recipes.php?searchType=search&keys=' + encodeURIComponent(q)))
    .then(function (j) {
      if (!j || j.status === 'fail') return [];
      return _dedupe(j.results || []);
    });
}

function _listoflistUrl(nodeId) {
  return _api('shows.php?searchType=listoflist&keys=' + encodeURIComponent(nodeId) +
    '&sort_type=&order=&deviceModel=&deviceId=&parent=&akp=Home-Search-' +
    encodeURIComponent(nodeId) + '&gridstyle=flat-movie&userType=new&baction-key=&bepisode=', PF_API2);
}

function _seasonEpisodes(feedUrl) {
  return _getJson(feedUrl).then(function (j) {
    return (j && j.results) || [];
  });
}

// Resolve one search item to a MediaItem, confirming series playability
// (listoflist -> first season feed -> first playable episode).
function _resolveItem(it) {
  if (!it) return Promise.resolve(null);
  if (_isPlayable(it)) {
    return Promise.resolve({ id: 'popcornflix-m-' + it.node_id, title: String(it.title),
      url: 'popcornflix://m/' + it.node_id + '/' + encodeURIComponent(it.title),
      type: 'movie', cover: _cover(it), year: _year(it),
      description: it.description || null });
  }
  // Series: confirm a playable episode exists before listing it.
  return _getJson(_listoflistUrl(it.node_id)).then(function (j) {
    var channels = (j && j.channels) || {};
    var seasons = [];
    var k;
    for (k in channels) if (channels.hasOwnProperty(k)) seasons.push(channels[k]);
    seasons.sort(function (a, b) { return (parseInt(a.season_no, 10) || 0) - (parseInt(b.season_no, 10) || 0); });
    if (!seasons.length || !seasons[0].feed) return null;
    return _seasonEpisodes(seasons[0].feed).then(function (eps) {
      var i;
      for (i = 0; i < eps.length; i++) if (_isPlayable(eps[i])) break;
      if (i >= eps.length) return null;
      return { id: 'popcornflix-s-' + it.node_id, title: String(it.title),
        url: 'popcornflix://s/' + it.node_id + '/' + encodeURIComponent(it.title),
        type: 'movie', cover: _cover(it), year: _year(it),
        description: it.description || null };
    });
  }).then(null, function () { return null; });
}

function getHome(opts) {
  return _getJson(_api('shows.php?searchType=popular')).then(function (j) {
    var channels = (j && j.channels) || {};
    var subs = [];
    var k;
    for (k in channels) if (channels.hasOwnProperty(k)) subs.push(channels[k]);
    if (!subs.length) return _fail('home empty');
    var top = subs.slice(0, 8);
    var jobs = [];
    var i;
    for (i = 0; i < top.length; i++) {
      (function (sc) {
        jobs.push(_searchTitles(sc.title).then(function (items) {
          var it = _exactTitle(items, sc.title);
          return _resolveItem(it);
        }).then(null, function () { return null; }));
      })(top[i]);
    }
    return Promise.all(jobs).then(function (items) {
      var out = [];
      var k2;
      for (k2 = 0; k2 < items.length; k2++) if (items[k2]) out.push(items[k2]);
      if (!out.length) return _fail('home empty');
      return [{ title: 'Popular Movies', items: out }];
    });
  });
}

function search(query, page, opts) {
  var q = String(query || '').trim();
  if (!q) return _fail('empty query');
  return _searchTitles(q).then(function (items) {
    if (!items.length) return _fail('no results');
    var top = items.slice(0, 8);
    var jobs = [];
    var i;
    for (i = 0; i < top.length; i++) jobs.push(_resolveItem(top[i]));
    return Promise.all(jobs).then(function (resolved) {
      var out = [];
      var k;
      for (k = 0; k < resolved.length; k++) if (resolved[k]) out.push(resolved[k]);
      if (!out.length) return _fail('no results');
      return out;
    });
  });
}

function _episode(it, num) {
  var v = encodeURIComponent(it.video_url || '');
  var c = encodeURIComponent(it.cc_path || '');
  var l = encodeURIComponent(_lang(it));
  return { id: 'popcornflix-e-' + it.id, title: String(it.title),
           url: 'popcornflix://v/' + v + '|' + c + '|' + l,
           number: num, thumbnail: _cover(it) };
}

function _detailForMovie(title) {
  return _searchTitles(title).then(function (items) {
    var it = _exactTitle(items, title);
    if (!it || !_isPlayable(it)) return null;
    return { detail: it, episodes: [_episode(it, 1)] };
  });
}

function _detailForSeries(nodeId, title) {
  return _getJson(_listoflistUrl(nodeId)).then(function (j) {
    var channels = (j && j.channels) || {};
    var seasons = [];
    var k;
    for (k in channels) if (channels.hasOwnProperty(k)) seasons.push(channels[k]);
    seasons.sort(function (a, b) { return (parseInt(a.season_no, 10) || 0) - (parseInt(b.season_no, 10) || 0); });
    if (!seasons.length) return null;
    var jobs = [];
    var i;
    for (i = 0; i < seasons.length; i++) {
      if (seasons[i].feed) jobs.push(_seasonEpisodes(seasons[i].feed));
    }
    return Promise.all(jobs).then(function (lists) {
      var eps = [];
      var n = 0;
      var i2, j2, it, num;
      for (i2 = 0; i2 < lists.length; i2++) {
        var list = lists[i2] || [];
        list.sort(function (a, b) { return (parseInt(a.episode, 10) || 0) - (parseInt(b.episode, 10) || 0); });
        for (j2 = 0; j2 < list.length; j2++) {
          it = list[j2];
          if (!_isPlayable(it)) continue;
          n++;
          eps.push(_episode(it, n));
        }
      }
      if (!eps.length) return null;
      var first = null;
      for (i2 = 0; i2 < lists.length && !first; i2++)
        for (j2 = 0; j2 < (lists[i2] || []).length; j2++)
          if (_isPlayable(lists[i2][j2])) { first = lists[i2][j2]; break; }
      return { detail: first, episodes: eps };
    });
  });
}

function _detailFrom(url) {
  var s = String(url || '');
  var m = /^popcornflix:\/\/s\/(\d+)\/(.+)$/.exec(s);
  if (m) {
    return _detailForSeries(m[1], decodeURIComponent(m[2])).then(function (r) {
      if (!r || !r.episodes.length) return _fail('no episodes');
      return { id: 'popcornflix-s-' + m[1], title: decodeURIComponent(m[2]),
               url: s, type: 'movie', cover: _cover(r.detail),
               description: (r.detail && r.detail.description) || null,
               year: _year(r.detail), episodes: r.episodes };
    });
  }
  m = /^popcornflix:\/\/m\/(\d+)\/(.+)$/.exec(s);
  if (m) {
    return _detailForMovie(decodeURIComponent(m[2])).then(function (r) {
      if (!r || !r.episodes.length) return _fail('no episodes');
      return { id: 'popcornflix-m-' + m[1], title: decodeURIComponent(m[2]),
               url: s, type: 'movie', cover: _cover(r.detail),
               description: (r.detail && r.detail.description) || null,
               year: _year(r.detail), episodes: r.episodes };
    });
  }
  return _fail('bad detail url');
}

function getDetail(url, opts) {
  return _detailFrom(url);
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) { return d.episodes || []; });
}

function getVideoSources(episodeUrl) {
  var s = String(episodeUrl || '');
  var m = /^popcornflix:\/\/v\/([^|]*)\|?([^|]*)\|?(.*)$/.exec(s);
  if (!m) return _fail('bad episode url');
  var video = '';
  var cc = '';
  var lang = 'en';
  try { video = decodeURIComponent(m[1]); } catch (e) { video = m[1]; }
  try { cc = decodeURIComponent(m[2] || ''); } catch (e) { cc = m[2] || ''; }
  try { lang = decodeURIComponent(m[3] || 'en') || 'en'; } catch (e) { lang = 'en'; }
  if (!/^https?:\/\//i.test(video)) return _fail('bad video url');
  var out = { url: video, label: 'Popcornflix',
              container: /\.m3u8(\?|$)/i.test(video) ? 'hls' : 'mp4',
              headers: { 'Referer': PF_SITE_URL, 'User-Agent': PF_UA } };
  if (cc && /^https?:\/\//i.test(cc))
    out.subtitles = [{ url: cc, lang: lang, label: lang === 'es' ? 'Spanish' : 'English' }];
  return Promise.resolve([out]);
}
