// IB3 (totib3.org/play/tv) — Balearic Islands public TV (Spain).
// Catalog: SSR program cards on /play/tv (~288 programs). Episodes:
// program page episode cards /play/tv/<slug>/<epcode>. Stream:
// episode page embeds a direct clear MP4 on media.ib3alacarta.com
// (no Referer needed, Range 206 verified 2026-12-26).
var BASE = 'https://totib3.org';
var UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

function getInfo() {
  return { name: 'IB3', lang: 'ca', baseUrl: BASE,
    logo: 'https://d3u5tmyuxvrrla.cloudfront.net/apple-touch-icon-192x192.png',
    type: 'movie', version: '1.0.0' };
}

function httpGet(url, attempt) {
  attempt = attempt || 0;
  return fetch(url, { headers: { 'User-Agent': UA } }).then(function (r) {
    if (!r.ok) throw new Error('HTTP ' + r.status + ' for ' + url);
    return r.body;
  }).catch(function (e) {
    if (attempt < 2 && String(e && e.message).indexOf('HTTP ') !== 0) {
      return httpGet(url, attempt + 1);
    }
    throw e;
  });
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(parseInt(n, 10)); })
    .replace(/\s+/g, ' ').trim();
}

function fold(s) {
  s = String(s || '').toLowerCase();
  var map = { 'à':'a','á':'a','è':'e','é':'e','í':'i','ï':'i','ò':'o','ó':'o',
    'ú':'u','ü':'u','ç':'c','ñ':'n','·':'','’':"'",'‘':"'" };
  var out = '';
  for (var i = 0; i < s.length; i++) out += (map[s[i]] !== undefined ? map[s[i]] : s[i]);
  return out;
}

function parseCatalog(html) {
  var items = [], seen = {};
  var re = /<a class="tarjeta" href="\/play\/tv\/([a-z0-9-]+)">([\s\S]*?)<\/a>/g;
  var m;
  while ((m = re.exec(html)) !== null) {
    var slug = m[1];
    if (seen[slug]) continue;
    var img = m[2].match(/data-src="([^"]+)"/);
    var alt = m[2].match(/alt="([^"]*)"/);
    var title = alt ? decodeEntities(alt[1]) : '';
    if (!title) continue;
    seen[slug] = 1;
    items.push({ id: 'prog-' + slug, title: title,
      url: 'ib3://prog/' + slug, type: 'movie',
      cover: img ? img[1] : undefined, _slug: slug });
  }
  return items;
}

function catalog() {
  return httpGet(BASE + '/play/tv').then(parseCatalog);
}

function stripPrivate(items) {
  return items.map(function (it) {
    return { id: it.id, title: it.title, url: it.url, type: it.type, cover: it.cover };
  });
}

function getHome(opts) {
  return catalog().then(function (items) {
    var rows = [];
    if (items.length) rows.push({ title: 'Destacats', items: stripPrivate(items.slice(0, 40)) });
    if (items.length > 40) rows.push({ title: 'Tots els programes', items: stripPrivate(items) });
    return rows;
  });
}

function search(query, page, opts) {
  var q = fold(query).trim();
  if (!q) return Promise.resolve([]);
  return catalog().then(function (items) {
    var hits = [];
    for (var i = 0; i < items.length; i++) {
      if (fold(items[i].title).indexOf(q) !== -1 ||
          fold(items[i]._slug.replace(/-/g, ' ')).indexOf(q) !== -1) hits.push(items[i]);
    }
    return stripPrivate(hits);
  });
}

function og(html, prop) {
  var m = String(html).match(new RegExp('property="og:' + prop + '" content="([^"]*)"'));
  return m ? decodeEntities(m[1]) : '';
}

function slugOf(url) {
  if (url.indexOf('ib3://prog/') === 0) return url.slice(11);
  var m = String(url).match(/\/play\/tv\/([a-z0-9-]+)/);
  return m ? m[1] : '';
}

function getDetail(url, opts) {
  var slug = slugOf(url);
  return httpGet(BASE + '/play/tv/' + slug).then(function (html) {
    var title = og(html, 'title').replace(/^tot IB3 \| /, '').split(' | ')[0];
    return { id: url, title: title || slug, url: url, type: 'movie',
      cover: og(html, 'image') || undefined,
      description: og(html, 'description') || undefined, year: null };
  });
}

function getEpisodes(url, opts) {
  var slug = slugOf(url);
  return httpGet(BASE + '/play/tv/' + slug).then(function (html) {
    var eps = [], seen = {};
    var re = new RegExp('<a href="/play/tv/' + slug + '/([^"]+)" class="tarjeta epiConDesc">\\s*<img src="([^"]*)" alt="([^"]*)"', 'g');
    var m;
    while ((m = re.exec(html)) !== null) {
      if (seen[m[1]]) continue;
      seen[m[1]] = 1;
      var num = m[1].match(/(\d+)$/);
      eps.push({ id: slug + '/' + m[1], title: decodeEntities(m[3]) || m[1],
        url: BASE + '/play/tv/' + slug + '/' + m[1],
        number: num ? parseInt(num[1], 10) : eps.length + 1,
        thumbnail: m[2] || undefined });
    }
    // Site lists newest first; present oldest-first.
    eps.reverse();
    if (!eps.length) throw new Error('No episodes found for ' + slug);
    return eps;
  });
}

function getVideoSources(episodeUrl) {
  return httpGet(episodeUrl).then(function (html) {
    var m = html.match(/https:\/\/media\.ib3alacarta\.com\/[^" ]+\.mp4/);
    if (!m) throw new Error('No direct MP4 on episode page');
    return [{ url: m[0], container: 'mp4', label: 'MP4' }];
  });
}
