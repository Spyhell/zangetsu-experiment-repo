// RIK (tv.rik.cy) — Cyprus Broadcasting Corporation public TV.
// Catalog/search: SSR show-info-popup cards on category + /search/?query=
// pages. Episodes: show page overlay cards (/show/<slug>/episode/<id>/,
// paginated ?page=N). Stream: episode page JWPlayer playlist "file"
// direct clear MP4 on v6.cloudskep.com (Range 206 verified 2026-12-27,
// no Referer needed).
var BASE = 'https://tv.rik.cy';
var UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

function getInfo() {
  return { name: 'RIK', lang: 'el', baseUrl: BASE,
    logo: BASE + '/static/img/favicons/apple-touch-icon.png',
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

// Popup cards: id="show-info-popup-<id>-<slug>" ... <img src=cover>
// ... <h1 ...>Title</h1>
function parseShows(html) {
  var items = [], seen = {};
  var re = /id="show-info-popup-\d+-([a-z0-9-]+)"([\s\S]*?)(?=id="show-info-popup-|<\/body>)/g;
  var m;
  while ((m = re.exec(html)) !== null) {
    var slug = m[1];
    if (seen[slug]) continue;
    var img = m[2].match(/<img src="([^"]+)"/);
    var h1 = m[2].match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
    var title = h1 ? decodeEntities(h1[1].replace(/<[^>]+>/g, ' ')) : '';
    if (!title) continue;
    seen[slug] = 1;
    items.push({ id: 'show-' + slug, title: title,
      url: 'rik://show/' + slug, type: 'movie',
      cover: img ? img[1] : undefined });
  }
  return items;
}

function categoryShows(cat) {
  return httpGet(BASE + '/category/' + cat + '/').then(parseShows)
    .catch(function () { return []; });
}

function getHome(opts) {
  var cats = [
    { slug: 'ekpompes-2024-2025', title: 'Εκπομπές (Shows)' },
    { slug: 'seires', title: 'Σειρές (Series)' },
    { slug: 'psukhagogia', title: 'Ψυχαγωγία (Entertainment)' },
    { slug: 'ntokimanter', title: 'Ντοκιμαντέρ (Documentaries)' }
  ];
  var rows = [];
  var chain = Promise.resolve();
  cats.forEach(function (c) {
    chain = chain.then(function () {
      return categoryShows(c.slug).then(function (items) {
        if (items.length) rows.push({ title: c.title, items: items });
      });
    });
  });
  return chain.then(function () {
    if (!rows.length) throw new Error('No catalog rows from RIK');
    return rows;
  });
}

function search(query, page, opts) {
  var q = String(query || '').trim();
  if (!q) return Promise.resolve([]);
  return httpGet(BASE + '/search/?query=' + encodeURIComponent(q))
    .then(function (html) {
      var items = parseShows(html);
      if (items.length) return items;
      // Fallback: client-side filter over the main shows catalog.
      var needle = q.toLowerCase();
      return categoryShows('ekpompes-2024-2025').then(function (all) {
        return all.filter(function (it) {
          return it.title.toLowerCase().indexOf(needle) !== -1 ||
            it.url.indexOf(needle.replace(/\s+/g, '-')) !== -1;
        });
      });
    });
}

function slugOf(url) {
  if (String(url).indexOf('rik://show/') === 0) return String(url).slice(11);
  var m = String(url).match(/\/show\/([a-z0-9-]+)/);
  return m ? m[1] : '';
}

function getDetail(url, opts) {
  var slug = slugOf(url);
  return httpGet(BASE + '/show/' + slug + '/').then(function (html) {
    var t = html.match(/<title>([^<]*)<\/title>/);
    var img = html.match(/property="og:image" content="([^"]*)"/);
    var desc = html.match(/<p data-block-key="[^"]*">([\s\S]*?)<\/p>/);
    return { id: url, title: t ? decodeEntities(t[1]) : slug, url: url,
      type: 'movie', cover: img && img[1] ? img[1] : undefined,
      description: desc ? decodeEntities(desc[1].replace(/<[^>]+>/g, ' ')) : undefined,
      year: null };
  });
}

function parseEpisodes(html, slug) {
  var eps = [], seen = {};
  var re = new RegExp('has-link-overlay">\\s*<a href="(/show/' + slug +
    '/episode/(\\d+)/)"></a>([\\s\\S]*?)(?=has-link-overlay">|</section>)', 'g');
  var m;
  while ((m = re.exec(html)) !== null) {
    if (seen[m[2]]) continue;
    seen[m[2]] = 1;
    var img = m[3].match(/<img[^>]*src="([^"]+)"/);
    var h5 = m[3].match(/<h5[^>]*>([\s\S]*?)<\/h5>/);
    eps.push({ id: slug + '/' + m[2],
      title: h5 ? decodeEntities(h5[1].replace(/<[^>]+>/g, ' ')) : ('Episode ' + m[2]),
      url: BASE + m[1], number: 0,
      thumbnail: img ? img[1] : undefined });
  }
  return eps;
}

function getEpisodes(url, opts) {
  var slug = slugOf(url);
  var all = [], seen = {};
  function page(n) {
    var u = BASE + '/show/' + slug + '/' + (n > 1 ? '?page=' + n : '');
    return httpGet(u).then(function (html) {
      var eps = parseEpisodes(html, slug);
      var added = 0;
      eps.forEach(function (e) {
        if (!seen[e.id]) { seen[e.id] = 1; all.push(e); added++; }
      });
      var hasNext = html.indexOf('?page=' + (n + 1)) !== -1;
      if (hasNext && added && n < 4) return page(n + 1);
      return null;
    }).catch(function () { return null; });
  }
  return page(1).then(function () {
    if (!all.length) throw new Error('No episodes found for ' + slug);
    all.reverse(); // site lists newest first
    all.forEach(function (e, i) { e.number = i + 1; });
    return all;
  });
}

function getVideoSources(episodeUrl) {
  return httpGet(episodeUrl).then(function (html) {
    var out = [];
    var re = /"file":\s*"(https?:\/\/[^"]+\.(?:mp4|m3u8)[^"]*)"/g;
    var m, seen = {};
    while ((m = re.exec(html)) !== null) {
      var u = m[1].replace(/\\u0026/g, '&').replace(/\\\//g, '/');
      if (seen[u]) continue;
      seen[u] = 1;
      out.push({ url: u,
        container: u.indexOf('.m3u8') !== -1 ? 'hls' : 'mp4',
        label: u.indexOf('.m3u8') !== -1 ? 'HLS' : 'MP4' });
    }
    if (!out.length) throw new Error('No direct stream on episode page');
    return out;
  });
}
