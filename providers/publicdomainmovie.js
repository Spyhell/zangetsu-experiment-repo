// Public Domain Movies — classic public-domain films for Zangetsu.
//
// Chain (verified live from this VM, 2026-11-16):
//   The site's own search route 403s from this VM, so search/home run off
//   public paths that do answer 200:
//   - Search: GET https://publicdomainmovie.net/sitemap.xml (354 KB, 4,104
//     /movie/<slug> URLs) — fetched once, cached in memory, filtered by
//     query substring on the slug.
//   - Home: category pages /feature_movies, /comedy_movies,
//     /drama_and_romance, /science_fiction_and_horror, /cartoons — each
//     lists /movie/<slug> links.
//   - Detail: GET /movie/<slug> — <title> for the real title, first
//     /wikimedia.php?id= image for the poster, movie.php?id=<archiveId>
//     for the archive.org identifier.
//   - Streams: archive.org metadata API
//     https://archive.org/metadata/<archiveId> -> .mp4 files -> direct
//     https://archive.org/download/<id>/<file> URLs (same pattern as the
//     in-repo prelinger/silentfilms providers). Prefer *_512kb.mp4.
//   Fallback if the metadata API fails: the site's own movie.php URL
//   (302 -> archive.org/download -> storage host; players follow 302s).
//   No login, no DRM, no token. Titles are slug-derived until getDetail
//   supplies the real title.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'publicdomainmovie';

var SITE = 'https://publicdomainmovie.net';
var SITEMAP = SITE + '/sitemap.xml';
var META = 'https://archive.org/metadata/';
var DL = 'https://archive.org/download/';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';

function getInfo() {
  return { name: 'Public Domain Movies', lang: 'en', baseUrl: SITE,
    logo: SITE + '/misc/favicon.ico', type: 'movie', version: '1.0.0' };
}

// ── Helpers ─────────────────────────────────────────────────────────────────
function _fetchText(url) {
  return fetch(url, { headers: { 'User-Agent': UA } })
    .then(function (r) { return String((r && r.body) || ''); });
}
function _titleFromSlug(slug) {
  var s = String(slug || '');
  // Drop the site's duplicate-disambiguator suffix ('beat-the-devil-0').
  s = s.replace(/-(0|1)$/, '');
  var parts = s.split('-'), out = [], i, w;
  for (i = 0; i < parts.length; i++) {
    w = parts[i];
    if (!w) continue;
    out.push(w.charAt(0).toUpperCase() + w.slice(1));
  }
  return out.join(' ') || s;
}
function _itemFromSlug(slug) {
  if (!slug) return null;
  return { id: slug, title: _titleFromSlug(slug),
    url: 'publicdomainmovie://movie/' + slug, cover: null,
    type: 'movie', sourceId: SOURCE_ID };
}
function _slugsFromHtml(html) {
  var re = /\/movie\/([a-z0-9][a-z0-9-]*)/gi, m, seen = {}, out = [];
  while ((m = re.exec(String(html || ''))) !== null) {
    if (!seen[m[1]]) { seen[m[1]] = 1; out.push(m[1]); }
  }
  return out;
}

// ── Sitemap (search index) ──────────────────────────────────────────────────
var _sitemapCache = null;
function _sitemap() {
  if (_sitemapCache) return Promise.resolve(_sitemapCache);
  return _fetchText(SITEMAP).then(function (xml) {
    var slugs = _slugsFromHtml(xml);
    if (!slugs.length) throw new Error('PublicDomainMovie: empty sitemap');
    _sitemapCache = slugs;
    return slugs;
  });
}

function search(query, page, opts) {
  var q = String(query || '').trim().toLowerCase();
  if (!q) return Promise.resolve([]);
  var words = q.split(/[\s-]+/).filter(function (w) { return w.length > 1; });
  if (!words.length) words = [q];
  return _sitemap().then(function (slugs) {
    var out = [], i, j, slug, hay, ok;
    for (i = 0; i < slugs.length; i++) {
      slug = slugs[i];
      hay = slug.toLowerCase();
      ok = true;
      for (j = 0; j < words.length; j++) {
        if (hay.indexOf(words[j]) === -1) { ok = false; break; }
      }
      if (ok) {
        var it = _itemFromSlug(slug);
        if (it) out.push(it);
        if (out.length >= 50) break;
      }
    }
    return out;
  }).catch(function () { return []; });
}

function getHome(opts) {
  var cats = [
    ['Feature Movies', '/feature_movies'],
    ['Comedy', '/comedy_movies'],
    ['Drama & Romance', '/drama_and_romance'],
    ['Sci-Fi & Horror', '/science_fiction_and_horror'],
    ['Cartoons', '/cartoons']
  ];
  var rows = [];
  var jobs = cats.map(function (c) {
    return _fetchText(SITE + c[1]).then(function (html) {
      var slugs = _slugsFromHtml(html).slice(0, 20), items = [], i, it;
      for (i = 0; i < slugs.length; i++) {
        it = _itemFromSlug(slugs[i]);
        if (it) items.push(it);
      }
      if (items.length) rows.push({ title: c[0], items: items });
    }).catch(function () {});
  });
  return Promise.all(jobs).then(function () {
    // Keep the site's category order.
    var order = {};
    for (var i = 0; i < cats.length; i++) order[cats[i][0]] = i;
    rows.sort(function (a, b) { return order[a.title] - order[b.title]; });
    return rows;
  });
}

// ── Detail + episodes ───────────────────────────────────────────────────────
function _slugOf(url) {
  var m = String(url || '').match(/publicdomainmovie:\/\/movie\/([a-z0-9][a-z0-9-]*)/i);
  return m ? m[1] : null;
}
function _archiveIdOf(url) {
  var m = String(url || '').match(/publicdomainmovie:\/\/watch\/[a-z0-9-]+\/([A-Za-z0-9_.\-]+)/i);
  return m ? m[1] : null;
}
function getDetail(url, opts) {
  var slug = _slugOf(url);
  if (!slug) return Promise.reject(new Error('PublicDomainMovie: bad url'));
  return _fetchText(SITE + '/movie/' + slug).then(function (html) {
    if (!html || html.length < 100) throw new Error('PublicDomainMovie: empty detail');
    var title = null, m = html.match(/<title>([^<]+)<\/title>/i);
    if (m) title = htmlText(m[1].replace(/\s*\|\s*Public Domain Movies\s*$/i, '')).trim();
    if (!title) title = _titleFromSlug(slug);
    var poster = null;
    var pm = html.match(/<img[^>]*src="(\/wikimedia\.php\?id=[^"]+)"/i);
    if (pm) poster = SITE + pm[1].replace(/&amp;/g, '&');
    var aid = null;
    var am = html.replace(/\\u0026/g, '&').match(/movie\.php\?id=([A-Za-z0-9_\-]+)(?:&amp;|&)type=\.mp4/i)
      || html.replace(/\\u0026/g, '&').match(/movie\.php\?id=([A-Za-z0-9_\-]+)/i);
    if (am) aid = am[1];
    var epUrl = aid
      ? 'publicdomainmovie://watch/' + slug + '/' + aid
      : 'publicdomainmovie://watch/' + slug + '/none';
    return { id: slug, title: title, url: 'publicdomainmovie://movie/' + slug,
      cover: poster, description: '', type: 'movie', sourceId: SOURCE_ID,
      year: null, status: 'completed',
      episodes: [{ id: slug, number: 1, title: title, url: epUrl }] };
  });
}
function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) { return d.episodes || []; });
}

// ── Streams ─────────────────────────────────────────────────────────────────
function getVideoSources(episodeUrl) {
  var aid = _archiveIdOf(episodeUrl);
  if (!aid || aid === 'none') {
    return Promise.reject(new Error('PublicDomainMovie: no archive id'));
  }
  // The metadata API can stall from some networks; cap it at 20s and fall
  // back to the site's own movie.php play URL instead of hanging the call.
  var metaP = _fetchText(META + aid);
  var timed = new Promise(function (resolve, reject) {
    var done = false;
    if (typeof setTimeout === 'function') {
      setTimeout(function () { if (!done) { done = true; reject(new Error('PublicDomainMovie: metadata timeout')); } }, 20000);
    }
    metaP.then(function (v) { if (!done) { done = true; resolve(v); } },
      function (e) { if (!done) { done = true; reject(e); } });
  });
  return timed.then(function (text) {
    var meta;
    try { meta = JSON.parse(text); } catch (e) { meta = null; }
    var files = (meta && meta.files) || [];
    var mp4s = [], i, f, name;
    for (i = 0; i < files.length; i++) {
      f = files[i];
      name = (f && f.name) || '';
      if (/\.mp4$/i.test(name)) mp4s.push(name);
    }
    if (!mp4s.length) throw new Error('PublicDomainMovie: no mp4 in archive');
    // Prefer the 512kb encode (stream-sized); list the rest as alternates.
    mp4s.sort(function (a, b) {
      var ap = /_512kb\.mp4$/i.test(a) ? 0 : 1;
      var bp = /_512kb\.mp4$/i.test(b) ? 0 : 1;
      return ap - bp;
    });
    var out = [];
    for (i = 0; i < mp4s.length; i++) {
      out.push({ url: DL + aid + '/' + encodeURIComponent(mp4s[i]).replace(/%2F/g, '/'),
        quality: 'Auto', label: (i === 0 ? 'MP4' : 'MP4 (alt ' + (i + 1) + ')'),
        container: 'mp4', kind: 'sub' });
    }
    return out;
  }).catch(function (e) {
    // Fallback: the site's own play URL (302 -> archive.org MP4; the
    // player follows redirects). Only if the metadata API failed.
    if (String((e && e.message) || '').indexOf('no mp4') !== -1) throw e;
    return [{ url: SITE + '/movie.php?id=' + aid + '&type=.mp4',
      quality: 'Auto', label: 'MP4', container: 'mp4', kind: 'sub' }];
  });
}
