// Sky News Arabia (skynewsarabia.com) - Arabic news programmes
// (altasiea, newsroom, counterattack, alsabah...), free, no login.
// Catalog: SSR /program (programme slugs + latest episodes);
// programme page SSR episode anchors + embedded headline JSON.
// Stream: clear HLS master (muxed 360/480/720) at
// media.skynewsarabia.com/vod/smil:<id>.smil/<id>.m3u8 plus direct
// MP4s <id>_720.mp4 / <id>_480.mp4 (Range 206 + ftyp verified
// 2026-12-30, no Referer needed). Single audio sampled.
var BASE = 'https://www.skynewsarabia.com';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';
var catalogCache = null;

function withTimeout(p, ms) {
  if (typeof setTimeout !== 'function' || typeof clearTimeout !== 'function') return p;
  return new Promise(function (resolve, reject) {
    var t = setTimeout(function () { reject(new Error('timeout')); }, ms);
    p.then(function (v) { clearTimeout(t); resolve(v); },
           function (e) { clearTimeout(t); reject(e); });
  });
}
function fetchText(url, attempt) {
  attempt = attempt || 0;
  return withTimeout(fetch(url, { headers: { 'User-Agent': UA, 'Referer': BASE + '/' } }), 25000)
    .then(function (r) {
      if (!r || !r.ok) throw new Error('HTTP ' + (r ? r.status : '?') + ' ' + url);
      return r.body;
    })
    .catch(function (e) {
      if (attempt < 1 && !/^HTTP 4/.test(String(e && e.message))) {
        return fetchText(url, attempt + 1);
      }
      throw e;
    });
}
function decodeEntities(s) {
  return String(s || '')
    .replace(/&#x([0-9a-fA-F]+);/g, function (m, hex) {
      return String.fromCharCode(parseInt(hex, 16));
    })
    .replace(/&#(\d+);/g, function (m, dec) {
      return String.fromCharCode(parseInt(dec, 10));
    })
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ');
}
function cleanText(html) {
  return decodeEntities(String(html || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
}
function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff ]/g, ' ').replace(/\s+/g, ' ')
    .replace(/^\s+|\s+$/g, '');
}
function unescapeJsonStr(s) {
  try { return JSON.parse('"' + String(s).replace(/"/g, '\\"') + '"'); }
  catch (e) { return String(s).replace(/\\\//g, '/'); }
}
// Programme links: /program/<slug>-<arabic> ; episode links:
// /program/<slug>/[<sub>/]<id>-<arabic>
function parsePrograms(html) {
  var seen = {}, out = [], m;
  var re = /href="(?:https:\/\/www\.skynewsarabia\.com)?\/program\/([a-z_]+)-([^"\/]+)"/g;
  while ((m = re.exec(html)) !== null) {
    var slug = m[1];
    if (seen[slug]) continue;
    seen[slug] = 1;
    var ar = m[2];
    try { ar = decodeURIComponent(ar); } catch (e) {}
    out.push({ slug: slug, title: slug.replace(/_/g, ' ') + ' ' + ar });
  }
  return out;
}
function headlineMap(html) {
  var map = {}, m;
  var re = /"id":"(\d{6,})","revision"[\s\S]{0,400}?"headline":"((?:[^"\\]|\\.)*)"/g;
  while ((m = re.exec(html)) !== null) {
    if (!map[m[1]]) map[m[1]] = unescapeJsonStr(m[2]);
  }
  return map;
}
function parseEpisodes(html, onlySlug) {
  var heads = headlineMap(html);
  var seen = {}, out = [], m;
  var re = /<a[^>]+href="(?:https:\/\/www\.skynewsarabia\.com)?\/program\/([a-z_]+)\/(?:[a-z_]+\/)?(\d{6,})-[^"]*"[^>]*>([\s\S]*?)<\/a>/g;
  while ((m = re.exec(html)) !== null) {
    var slug = m[1], id = m[2];
    if (onlySlug && slug !== onlySlug) continue;
    if (seen[id]) continue;
    seen[id] = 1;
    var title = heads[id] || cleanText(m[3])
      .replace(/^\d{1,2}:\d{2}\s*/, '')
      .replace(/يعرض الآن/g, '')
      .replace(/\s*l\s*\d{1,2}\s+\S+(?:\s+\d{4})?\s*$/, '')
      .replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
    if (!title) title = slug.replace(/_/g, ' ') + ' ' + id;
    out.push({ id: id, slug: slug, title: title });
  }
  return out;
}
function catalog() {
  if (catalogCache) return Promise.resolve(catalogCache);
  return fetchText(BASE + '/program').then(function (h) {
    var shows = parsePrograms(h);
    var eps = parseEpisodes(h, null);
    if (!shows.length) throw new Error('Sky News Arabia: catalog empty');
    catalogCache = { shows: shows, eps: eps };
    return catalogCache;
  });
}
function showItem(s) {
  return {
    id: 'show-' + s.slug, title: s.title, type: 'movie',
    url: 'skynewsarabia://show/' + s.slug, cover: null
  };
}
function epItem(e) {
  return {
    id: 'ep-' + e.id, title: e.title, type: 'movie',
    url: 'skynewsarabia://ep/' + e.id, cover: null
  };
}
function getInfo() {
  return {
    name: 'Sky News Arabia', lang: 'ar', baseUrl: BASE,
    logo: 'https://www.skynewsarabia.com/asset/1643203816/20.3.0/assets/img/sna_logo/header_logo_color.svg',
    type: 'movie', version: '1.0.0'
  };
}
function getHome(opts) {
  return catalog().then(function (c) {
    var rows = [{ title: 'Programmes', items: c.shows.slice(0, 60).map(showItem) }];
    if (c.eps.length) {
      rows.push({ title: 'Latest Episodes', items: c.eps.slice(0, 60).map(epItem) });
    }
    return rows;
  });
}
function search(query, page, opts) {
  return catalog().then(function (c) {
    var q = norm(query);
    if (!q) return [];
    var out = [];
    c.shows.forEach(function (s) {
      var hay = norm(s.slug.replace(/_/g, ' ')) + ' ' + norm(s.title);
      if (hay.indexOf(q) >= 0) out.push(showItem(s));
    });
    c.eps.forEach(function (e) {
      var hay = norm(e.slug.replace(/_/g, ' ')) + ' ' + norm(e.title);
      if (hay.indexOf(q) >= 0) out.push(epItem(e));
    });
    return out.slice(0, 40);
  });
}
function parseUrl(url) {
  var s = String(url || '');
  var m = /^skynewsarabia:\/\/show\/([a-z_]+)$/.exec(s);
  if (m) return { kind: 'show', slug: m[1] };
  m = /^skynewsarabia:\/\/ep\/(\d+)$/.exec(s);
  if (m) return { kind: 'ep', id: m[1] };
  throw new Error('Sky News Arabia: bad url ' + url);
}
function episodesForShow(slug) {
  return fetchText(BASE + '/program/' + slug).then(function (h) {
    var eps = parseEpisodes(h, slug);
    if (!eps.length) eps = parseEpisodes(h, null);
    return eps.slice(0, 60).map(function (e, i) {
      return {
        id: 'ep-' + e.id, title: e.title,
        url: 'skynewsarabia://ep/' + e.id,
        number: i + 1, thumbnail: null
      };
    });
  });
}
function getDetail(url, opts) {
  var p = parseUrl(url);
  if (p.kind === 'show') {
    return Promise.all([
      episodesForShow(p.slug),
      catalog().catch(function () { return { shows: [] }; })
    ]).then(function (res) {
      var title = p.slug.replace(/_/g, ' ');
      res[1].shows.forEach(function (s) { if (s.slug === p.slug) title = s.title; });
      if (!res[0].length) throw new Error('Sky News Arabia: no episodes for ' + p.slug);
      return {
        id: 'show-' + p.slug, title: title, url: url, type: 'movie',
        cover: null,
        description: 'Sky News Arabia programme: ' + title,
        episodes: res[0]
      };
    });
  }
  return Promise.resolve({
    id: 'ep-' + p.id, title: 'Sky News Arabia episode ' + p.id,
    url: url, type: 'movie', cover: null, description: null,
    episodes: [{
      id: 'ep-' + p.id, title: 'Episode ' + p.id,
      url: url, number: 1, thumbnail: null
    }]
  });
}
function getEpisodes(url, opts) {
  var p = parseUrl(url);
  if (p.kind === 'show') return episodesForShow(p.slug);
  return getDetail(url, opts).then(function (d) { return d.episodes || []; });
}
function getVideoSources(episodeUrl) {
  var p = parseUrl(episodeUrl);
  if (p.kind !== 'ep') throw new Error('Sky News Arabia: pick an episode');
  var id = p.id;
  return Promise.resolve([
    {
      url: 'https://media.skynewsarabia.com/vod/smil:' + id + '.smil/' + id + '.m3u8',
      quality: '720p', label: 'HLS', container: 'hls'
    },
    {
      url: 'https://media.skynewsarabia.com/vod/' + id + '/' + id + '_720.mp4',
      quality: '720p', label: 'MP4 720p', container: 'mp4'
    },
    {
      url: 'https://media.skynewsarabia.com/vod/' + id + '/' + id + '_480.mp4',
      quality: '480p', label: 'MP4 480p', container: 'mp4'
    }
  ]);
}
