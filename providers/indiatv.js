// India TV (indiatvnews.com/video) - Indian shows Aap Ki Adalat,
// Aaj Ki Baat, Originals + latest news videos, free, no login.
// Catalog: SSR anchors on /video and show pages. Stream: episode
// page iframe streamUrl -> clear HLS master on Akamai
// (vod-indiatv.akamaized.net, muxed 240p-1080p, segment Range
// 206 TS sync verified 2026-12-31, no Referer). Single audio.
var BASE = 'https://www.indiatvnews.com';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';
var SHOWS = [
  { slug: 'aap-ki-adalat', title: 'Aap Ki Adalat' },
  { slug: 'aaj-ki-baat', title: 'Aaj Ki Baat' },
  { slug: 'originals', title: 'Originals' },
  { slug: 'news', title: 'News Videos' }
];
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
  return withTimeout(fetch(url, { headers: { 'User-Agent': UA, 'Referer': BASE + '/video' } }), 25000)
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
    .replace(/&#x([0-9a-fA-F]+);/g, function (m, hex) { return String.fromCharCode(parseInt(hex, 16)); })
    .replace(/&#(\d+);/g, function (m, dec) { return String.fromCharCode(parseInt(dec, 10)); })
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ');
}
function cleanText(html) {
  return decodeEntities(String(html || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
}
function norm(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
}
function og(html, prop) {
  var m = new RegExp('property="og:' + prop + '" content="([^"]*)"').exec(html);
  return m ? cleanText(m[1]) : '';
}
function parseEpisodes(html) {
  var out = [], seen = {}, m;
  var re = /<a[^>]+href="(https:\/\/www\.indiatvnews\.com\/video\/[a-z-]+\/[^"]+-\d+)"[^>]*>([\s\S]*?)<\/a>/g;
  while ((m = re.exec(html)) !== null) {
    var url = decodeEntities(m[1]);
    if (seen[url]) continue;
    var title = cleanText(m[2]);
    if (!title || title.length < 8) {
      var alt = /alt="([^"]+)"/.exec(m[2]);
      title = alt ? cleanText(alt[1]) : '';
    }
    if (!title || title.length < 8) continue;
    seen[url] = 1;
    var img = /(?:src|data-src)="([^"]+)"/.exec(m[2]);
    out.push({ url: url, title: title, cover: img ? decodeEntities(img[1]) : '' });
  }
  return out;
}
function catalog() {
  if (catalogCache) return Promise.resolve(catalogCache);
  return fetchText(BASE + '/video').then(function (h) {
    var videos = parseEpisodes(h);
    if (!videos.length) throw new Error('India TV: catalog empty');
    catalogCache = { videos: videos };
    return catalogCache;
  });
}
function showItem(s) {
  return {
    id: 'show-' + s.slug, title: s.title, type: 'movie',
    url: 'indiatv://show/' + s.slug, cover: null
  };
}
function videoItem(v) {
  var idm = /-(\d+)$/.exec(v.url);
  return {
    id: 'vid-' + (idm ? idm[1] : v.url), title: v.title, type: 'movie',
    url: 'indiatv://ep' + v.url.substring(BASE.length),
    cover: v.cover || null
  };
}
function getInfo() {
  return {
    name: 'India TV', lang: 'hi', baseUrl: BASE,
    logo: 'https://www.indiatvnews.com/favicon.ico',
    type: 'movie', version: '1.0.0'
  };
}
function getHome(opts) {
  return catalog().then(function (c) {
    return [
      { title: 'Shows', items: SHOWS.map(showItem) },
      { title: 'Latest Videos', items: c.videos.slice(0, 60).map(videoItem) }
    ];
  });
}
function search(query, page, opts) {
  return catalog().then(function (c) {
    var q = norm(query);
    if (!q) return [];
    var out = [];
    SHOWS.forEach(function (s) {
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
  var m = /^indiatv:\/\/show\/([a-z-]+)$/.exec(s);
  if (m) return { kind: 'show', slug: m[1] };
  m = /^indiatv:\/\/ep(\/.+)$/.exec(s);
  if (m) return { kind: 'ep', path: m[1] };
  throw new Error('India TV: bad url ' + url);
}
function episodesForShow(slug) {
  return fetchText(BASE + '/video/' + slug).then(function (h) {
    var eps = parseEpisodes(h).filter(function (v) {
      return v.url.indexOf('/video/' + slug + '/') >= 0;
    });
    return eps.slice(0, 60).map(function (v, i) {
      var it = videoItem(v);
      return { id: it.id, title: v.title, url: it.url, number: i + 1, thumbnail: v.cover || null };
    });
  });
}
function getDetail(url, opts) {
  var p = parseUrl(url);
  if (p.kind === 'show') {
    return episodesForShow(p.slug).then(function (eps) {
      var title = p.slug.replace(/-/g, ' ');
      SHOWS.forEach(function (s) { if (s.slug === p.slug) title = s.title; });
      if (!eps.length) throw new Error('India TV: no episodes listed for ' + title);
      return {
        id: 'show-' + p.slug, title: title, url: url, type: 'movie',
        cover: eps[0].thumbnail || null,
        description: 'India TV show: ' + title,
        episodes: eps
      };
    });
  }
  return fetchText(BASE + p.path).then(function (h) {
    var title = og(h, 'title') || cleanText((/<title[^>]*>([^<]+)/.exec(h) || [])[1] || 'India TV');
    var idm = /-(\d+)$/.exec(p.path);
    var id = 'vid-' + (idm ? idm[1] : p.path);
    return {
      id: id, title: title, url: url, type: 'movie',
      cover: og(h, 'image') || null,
      description: og(h, 'description') || null,
      episodes: [{ id: id, title: title, url: url, number: 1, thumbnail: og(h, 'image') || null }]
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
  if (p.kind !== 'ep') throw new Error('India TV: pick an episode');
  return fetchText(BASE + p.path).then(function (h) {
    var m = /streamUrl=(\/\/[^&"]+\.m3u8)/.exec(h) ||
            /streamUrl=(https:[^&"]+\.m3u8)/.exec(h);
    if (!m) throw new Error('India TV: no HLS stream on page');
    var master = decodeEntities(m[1]);
    if (master.indexOf('//') === 0) master = 'https:' + master;
    return fetchText(master).then(function (pl) {
      var out = [{ url: master, label: 'HLS Auto', container: 'hls' }];
      var lines = pl.split('\n'), base = master.substring(0, master.lastIndexOf('/') + 1);
      for (var i = 0; i < lines.length; i++) {
        var rm = /RESOLUTION=\d+x(\d+)/.exec(lines[i]);
        if (rm && lines[i + 1] && lines[i + 1].indexOf('#') !== 0) {
          var v = lines[i + 1].replace(/\s/g, '');
          out.push({
            url: v.indexOf('http') === 0 ? v : base + v,
            label: rm[1] + 'p', quality: rm[1] + 'p', container: 'hls'
          });
        }
      }
      return out;
    }).catch(function () {
      return [{ url: master, label: 'HLS', container: 'hls' }];
    });
  });
}
