// Aaj Tak (aajtak.in) - Hindi news programmes (Vardaat, Dangal,
// Black & White, Halla Bol, Seedhi Baat...) + latest videos,
// free, no login. Catalog: SSR anchors on /programmes (21 shows)
// and /videos; episodes are SSR anchors on each programme page.
// Stream: video page embeds clear HLS master + 720p MP4 on
// video-aajtak.tosshub.com (muxed audio, segment Range 206
// verified 2026-12-29, no Referer needed). No subtitles sampled.
var BASE = 'https://www.aajtak.in';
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
    .replace(/&zwj;|&zwnj;/g, '');
}
function cleanText(html) {
  return decodeEntities(String(html || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
}
function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ')
    .replace(/^\s+|\s+$/g, '');
}
function og(html, prop) {
  var m = new RegExp('property="og:' + prop + '" content="([^"]*)"').exec(html);
  return m ? cleanText(m[1]) : '';
}
// Video anchors: <a title="..." href="https://www.aajtak.in/.../video/...">
function parseVideos(html) {
  var into = {}, out = [], m;
  var re = /<a\s+title="([^"]*)"\s+href="(https:\/\/www\.aajtak\.in\/[^"]*\/video\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  while ((m = re.exec(html)) !== null) {
    var url = m[2];
    if (into[url]) continue;
    var title = cleanText(m[1]);
    if (!title) continue;
    var img = /data-src="([^"]+)"/.exec(m[3]);
    into[url] = 1;
    out.push({ url: url, title: title, cover: img ? decodeEntities(img[1]) : '' });
  }
  return out;
}
function parseProgrammes(html) {
  var into = {}, out = [], m;
  var re = /<a[^>]+href="https:\/\/www\.aajtak\.in\/programmes\/([a-z0-9-]+)"[^>]*>([\s\S]*?)<\/a>/g;
  while ((m = re.exec(html)) !== null) {
    var slug = m[1];
    if (slug === 'videos' || into[slug]) continue;
    var title = cleanText(m[2]);
    if (!title || title.length > 60) continue;
    into[slug] = 1;
    out.push({ slug: slug, title: title });
  }
  return out;
}
function catalog() {
  if (catalogCache) return Promise.resolve(catalogCache);
  return Promise.all([
    fetchText(BASE + '/programmes'),
    fetchText(BASE + '/videos').catch(function () { return ''; })
  ]).then(function (pages) {
    var shows = parseProgrammes(pages[0]);
    var videos = parseVideos(pages[1]);
    if (!shows.length && !videos.length) throw new Error('Aaj Tak: catalog empty');
    catalogCache = { shows: shows, videos: videos };
    return catalogCache;
  });
}
function showItem(s) {
  return {
    id: 'show-' + s.slug, title: s.title, type: 'movie',
    url: 'aajtak://show/' + s.slug, cover: null
  };
}
function videoItem(v) {
  var idm = /-(\d{6,})-/.exec(v.url);
  return {
    id: 'vid-' + (idm ? idm[1] : v.url), title: v.title, type: 'movie',
    url: 'aajtak://ep' + v.url.substring(BASE.length),
    cover: v.cover || null
  };
}
function getInfo() {
  return {
    name: 'Aaj Tak', lang: 'hi', baseUrl: BASE,
    logo: 'https://akm-img-a-in.tosshub.com/aajtak/resource/img/aajtak-logo-153X116-v2.png',
    type: 'movie', version: '1.0.0'
  };
}
function getHome(opts) {
  return catalog().then(function (c) {
    var rows = [];
    if (c.shows.length) {
      rows.push({ title: 'Programmes', items: c.shows.slice(0, 60).map(showItem) });
    }
    if (c.videos.length) {
      rows.push({ title: 'Latest Videos', items: c.videos.slice(0, 60).map(videoItem) });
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
      var hay = norm(s.slug.replace(/-/g, ' ')) + ' ' + norm(s.title);
      if (hay.indexOf(q) >= 0) out.push(showItem(s));
    });
    c.videos.forEach(function (v) {
      var hay = norm(v.title) + ' ' + norm(v.url.replace(/-/g, ' '));
      if (hay.indexOf(q) >= 0) out.push(videoItem(v));
    });
    return out.slice(0, 40);
  });
}
function parseUrl(url) {
  var s = String(url || '');
  var m = /^aajtak:\/\/show\/([a-z0-9-]+)$/.exec(s);
  if (m) return { kind: 'show', slug: m[1] };
  m = /^aajtak:\/\/ep(\/.+)$/.exec(s);
  if (m) return { kind: 'ep', path: m[1] };
  throw new Error('Aaj Tak: bad url ' + url);
}
function episodesForShow(slug) {
  return fetchText(BASE + '/programmes/' + slug).then(function (h) {
    var vids = parseVideos(h);
    return vids.slice(0, 60).map(function (v, i) {
      var it = videoItem(v);
      return {
        id: it.id, title: v.title, url: it.url,
        number: i + 1, thumbnail: v.cover || null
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
      var eps = res[0], title = p.slug.replace(/-/g, ' ');
      res[1].shows.forEach(function (s) { if (s.slug === p.slug) title = s.title; });
      return {
        id: 'show-' + p.slug,
        title: title,
        url: url, type: 'movie', cover: null,
        description: 'Aaj Tak programme: ' + p.slug.replace(/-/g, ' '),
        episodes: eps
      };
    });
  }
  return fetchText(BASE + p.path).then(function (h) {
    var title = og(h, 'title') || cleanText((/<title[^>]*>([^<]+)/.exec(h) || [])[1] || 'Aaj Tak');
    var idm = /-(\d{6,})-/.exec(p.path);
    return {
      id: 'vid-' + (idm ? idm[1] : p.path), title: title,
      url: url, type: 'movie', cover: og(h, 'image') || null,
      description: og(h, 'description') || null,
      episodes: [{
        id: 'vid-' + (idm ? idm[1] : p.path), title: title,
        url: url, number: 1, thumbnail: og(h, 'image') || null
      }]
    };
  });
}
function getEpisodes(url, opts) {
  var p = parseUrl(url);
  if (p.kind === 'show') return episodesForShow(p.slug);
  return getDetail(url, opts).then(function (d) { return d.episodes || []; });
}
function getVideoSources(episodeUrl) {
  var p = parseUrl(episodeUrl);
  if (p.kind !== 'ep') throw new Error('Aaj Tak: pick an episode');
  return fetchText(BASE + p.path).then(function (h) {
    var flat = h.replace(/\\\//g, '/');
    var out = [], seen = {};
    var re = /https:\/\/video-aajtak\.tosshub\.com\/[^" ]+\.m3u8/g, m;
    while ((m = re.exec(flat)) !== null) {
      if (seen[m[0]]) continue;
      seen[m[0]] = 1;
      out.push({ url: m[0], quality: '720p', label: 'HLS', container: 'hls' });
    }
    re = /https:\/\/video-aajtak\.tosshub\.com\/[^" ]+_720\.mp4/g;
    while ((m = re.exec(flat)) !== null) {
      if (seen[m[0]]) continue;
      seen[m[0]] = 1;
      out.push({ url: m[0], quality: '720p', label: 'MP4 720p', container: 'mp4' });
    }
    if (!out.length) throw new Error('Aaj Tak: no stream on this page');
    return out;
  });
}
