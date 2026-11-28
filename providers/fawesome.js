// Fawesome (fawesome.tv) — free ad-supported movies + TV series, no login.
// Backend: Future Today / ifood.tv API (appId=2, siteId=898 — the FilmRise
// movies catalog; siteId=40 is the separate Kids app). Verified 2026-11-19:
//   shows.php?searchType=popular        -> 100 movie subcategories
//   shows.php?searchType=search&keys=<q> -> up to 50 matching subcategories
//   recipes.php?searchType=search&keys=<title> -> feed items; first item is
//     the exact title, rest are same-genre recommendations. Each item:
//     video_url = CloudFront HLS master (.m3u8, hi/xlo variants), drm=0,
//     streamFormat='hls', cc_path = SRT subtitles, hd_image poster.
//   Series: subcategory feed is recipes.php?searchType=new-qid&keys=<season_id>
//     and returns exactly that show's episodes (season/episode fields set).
// DRM items (drm=1, Widevine) are filtered out — only clear HLS is listed.
var FA_API = 'https://rapi.ifood.tv/';
var FA_APP = 2;
var FA_SITE = 898;
var FA_TOKEN = '1217563';
var FA_VER = 'sv7.0';
var FA_SITE_URL = 'https://fawesome.tv/';
var FA_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

function getInfo() {
  return { name: 'Fawesome', lang: 'en', baseUrl: FA_SITE_URL,
           logo: FA_SITE_URL + 'favicon.ico', type: 'movie', version: '1.0.0' };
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

function _fail(msg) { return Promise.reject(new Error('Fawesome: ' + msg)); }

function _api(path) {
  var sep = path.indexOf('?') >= 0 ? '&' : '?';
  return FA_API + path + sep + 'appId=' + FA_APP + '&siteId=' + FA_SITE +
    '&auth-token=' + FA_TOKEN + '&version=' + FA_VER;
}

function _getJson(url, attempt) {
  attempt = attempt || 1;
  var p = fetch(url, { headers: { 'User-Agent': FA_UA, 'Referer': FA_SITE_URL, 'Accept': 'application/json' } })
    .then(function (r) {
      if (!r || !r.ok) throw new Error('HTTP ' + (r ? r.status : 'none'));
      return r.json();
    });
  return _raceTimeout(p, 20000).then(function (j) {
    if (j === null || j === undefined) throw new Error('timeout');
    return j;
  }).catch(function (e) {
    if (attempt >= 2) throw e;
    return _sleep(400).then(function () { return _getJson(url, attempt + 1); });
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
  return it.hd_image || it.sd_image || it.xhd_image || null;
}

function _exactTitle(items, title) {
  var want = String(title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  var i, norm;
  for (i = 0; i < items.length; i++) {
    norm = String(items[i].title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (norm && norm === want) return items[i];
  }
  return items[0] || null;
}

// Feed for a movie title: first item is the exact title, rest are
// same-genre recommendations (filtered to the exact title by callers).
function _feedByTitle(title) {
  return _getJson(_api('recipes.php?searchType=search&keys=' + encodeURIComponent(title)))
    .then(function (j) {
      var items = (j && j.feed && j.feed.items) || [];
      return items;
    });
}

function _feedBySeason(seasonId) {
  return _getJson(_api('recipes.php?searchType=new-qid&keys=' + encodeURIComponent(seasonId)))
    .then(function (j) {
      return (j && j.feed && j.feed.items) || [];
    });
}

// Build a MediaItem from one subcategory of shows.php (popular / search).
// Series subcategories carry a new-qid feed with a season id; movie
// subcategories carry an empty-keys post feed, so resolve via title search.
function _resolveSubcat(sc) {
  var title = sc && sc.title;
  if (!title) return Promise.resolve(null);
  var feed = String((sc && sc.feed) || '');
  var m = /searchType=new-qid&keys=(\d+)/i.exec(feed);
  var p;
  if (m) {
    p = _feedBySeason(m[1]).then(function (items) {
      var it = items[0] || null;
      if (!it || !_isPlayable(it)) return null;
      return _seriesItem(it, m[1], title, sc);
    });
  } else {
    p = _feedByTitle(title).then(function (items) {
      var it = _exactTitle(items, title);
      if (!it || !_isPlayable(it)) return null;
      return _movieItem(it, sc);
    });
  }
  return p.then(null, function () { return null; });
}

function _movieItem(it, sc) {
  return { id: 'fawesome-m-' + it.uid, title: String(it.title),
           url: 'fawesome://t/' + encodeURIComponent(it.title),
           type: 'movie', cover: _cover(it), year: _year(it),
           description: (sc && sc.description) || it.description || null };
}

function _seriesItem(it, seasonId, title, sc) {
  return { id: 'fawesome-s-' + seasonId, title: String(title),
           url: 'fawesome://s/' + seasonId + '/' + encodeURIComponent(title),
           type: 'movie', cover: _cover(it), year: _year(it),
           description: (sc && sc.description) || null };
}

function getHome(opts) {
  return _getJson(_api('shows.php?searchType=popular')).then(function (j) {
    var subs = (j && j.subcategories) || [];
    if (!subs.length) return _fail('home empty');
    var top = subs.slice(0, 10);
    var jobs = [];
    var i;
    for (i = 0; i < top.length; i++) jobs.push(_resolveSubcat(top[i]));
    return Promise.all(jobs).then(function (items) {
      var out = [];
      var k;
      for (k = 0; k < items.length; k++) if (items[k]) out.push(items[k]);
      if (!out.length) return _fail('home empty');
      return [{ title: 'Popular Movies', items: out }];
    });
  });
}

function search(query, page, opts) {
  var q = String(query || '').trim();
  if (!q) return _fail('empty query');
  return _getJson(_api('shows.php?searchType=search&keys=' + encodeURIComponent(q)))
    .then(function (j) {
      var subs = (j && j.subcategories) || [];
      if (!subs.length) return _fail('no results');
      var top = subs.slice(0, 8);
      var jobs = [];
      var i;
      for (i = 0; i < top.length; i++) jobs.push(_resolveSubcat(top[i]));
      return Promise.all(jobs).then(function (items) {
        var out = [];
        var k;
        for (k = 0; k < items.length; k++) if (items[k]) out.push(items[k]);
        if (!out.length) return _fail('no results');
        return out;
      });
    });
}

function _episodesForMovie(title) {
  return _feedByTitle(title).then(function (items) {
    var it = _exactTitle(items, title);
    if (!it || !_isPlayable(it)) return null;
    return { detail: it, episodes: [_episode(it, 1)] };
  });
}

function _episodesForSeries(seasonId) {
  return _feedBySeason(seasonId).then(function (items) {
    var eps = [];
    var i, it, n;
    for (i = 0; i < items.length; i++) {
      it = items[i];
      if (!_isPlayable(it)) continue;
      n = parseInt(it.episode, 10);
      eps.push(_episode(it, isNaN(n) ? (i + 1) : n));
    }
    if (!eps.length) return null;
    eps.sort(function (a, b) { return a.number - b.number; });
    return { detail: items[0], episodes: eps };
  });
}

function _episode(it, num) {
  var v = encodeURIComponent(it.video_url || '');
  var c = encodeURIComponent(it.cc_path || '');
  return { id: 'fawesome-e-' + it.uid, title: String(it.title),
           url: 'fawesome://v/' + v + '|' + c,
           number: num, thumbnail: _cover(it) };
}

function _detailFrom(title, seasonId) {
  var p = seasonId ? _episodesForSeries(seasonId) : _episodesForMovie(title);
  return p.then(function (r) {
    if (!r || !r.episodes.length) return _fail('no episodes');
    var it = r.detail;
    var url = seasonId
      ? 'fawesome://s/' + seasonId + '/' + encodeURIComponent(title)
      : 'fawesome://t/' + encodeURIComponent(title);
    return { id: (seasonId ? 'fawesome-s-' + seasonId : 'fawesome-m-' + it.uid),
             title: String(title), url: url, type: 'movie',
             cover: _cover(it), description: it.description || null,
             year: _year(it), episodes: r.episodes };
  });
}

function getDetail(url, opts) {
  var s = String(url || '');
  var m = /^fawesome:\/\/s\/(\d+)\/(.+)$/.exec(s);
  if (m) return _detailFrom(decodeURIComponent(m[2]), m[1]);
  m = /^fawesome:\/\/t\/(.+)$/.exec(s);
  if (m) return _detailFrom(decodeURIComponent(m[1]), null);
  return _fail('bad detail url');
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) { return d.episodes || []; });
}

function getVideoSources(episodeUrl) {
  var s = String(episodeUrl || '');
  var m = /^fawesome:\/\/v\/([^|]*)\|?(.*)$/.exec(s);
  if (!m) return _fail('bad episode url');
  var video = '';
  var cc = '';
  try { video = decodeURIComponent(m[1]); } catch (e) { video = m[1]; }
  try { cc = decodeURIComponent(m[2] || ''); } catch (e) { cc = m[2] || ''; }
  if (!/^https?:\/\//i.test(video)) return _fail('bad video url');
  var out = { url: video, label: 'Fawesome', container: 'hls',
              headers: { 'Referer': FA_SITE_URL, 'User-Agent': FA_UA } };
  if (cc && /^https?:\/\//i.test(cc))
    out.subtitles = [{ url: cc, lang: 'en', label: 'English' }];
  return Promise.resolve([out]);
}
