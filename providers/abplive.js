// ABP Live (news.abplive.com/videos) - Indian news videos
// (news, entertainment, sports, business), free, no login.
// Catalog: SSR video cards on /videos + category pages carrying
// data-title/data-poster/data-url/data-hls. Stream: clear HLS
// master on CloudFront (muxed audio 240p-1080p, segment Range
// 206 TS sync verified 2026-12-31, no Referer). Single audio.
var BASE = 'https://news.abplive.com';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';
var CATS = [
  { path: '/videos', title: 'Latest Videos' },
  { path: '/videos/entertainment', title: 'Entertainment' },
  { path: '/videos/sports', title: 'Sports' },
  { path: '/videos/business', title: 'Business' }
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
  return withTimeout(fetch(url, { headers: { 'User-Agent': UA, 'Referer': BASE + '/videos' } }), 25000)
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
function parseVideos(html, catTitle) {
  var out = [], seen = {}, m;
  var re = /data-title="([^"]*)" data-poster="([^"]*)"[^>]*?data-url="(https:\/\/news\.abplive\.com\/videos\/[^"]+)" data-hls="(https:[^"]+\.m3u8)"/g;
  while ((m = re.exec(html)) !== null) {
    var url = decodeEntities(m[3]);
    if (seen[url]) continue;
    seen[url] = 1;
    var title = cleanText(m[1]);
    if (!title) continue;
    out.push({ url: url, title: title, cover: decodeEntities(m[2]), cat: catTitle });
  }
  return out;
}
function catalog() {
  if (catalogCache) return Promise.resolve(catalogCache);
  return Promise.all(CATS.map(function (c) {
    return fetchText(BASE + c.path)
      .then(function (h) { return { cat: c, videos: parseVideos(h, c.title) }; })
      .catch(function () { return { cat: c, videos: [] }; });
  })).then(function (rows) {
    var all = [], seen = {};
    rows.forEach(function (r) {
      r.videos.forEach(function (v) {
        if (!seen[v.url]) { seen[v.url] = 1; all.push(v); }
      });
    });
    if (!all.length) throw new Error('ABP Live: catalog empty');
    catalogCache = { rows: rows, all: all };
    return catalogCache;
  });
}
function videoItem(v) {
  var idm = /-(\d+)$/.exec(v.url);
  return {
    id: 'vid-' + (idm ? idm[1] : v.url), title: v.title, type: 'movie',
    url: 'abplive://ep' + v.url.substring(BASE.length),
    cover: v.cover || null
  };
}
function getInfo() {
  return {
    name: 'ABP Live', lang: 'en', baseUrl: BASE,
    logo: 'https://cdn.abplive.com/logo/live_600x60_bg.png',
    type: 'movie', version: '1.0.0'
  };
}
function getHome(opts) {
  return catalog().then(function (c) {
    var rows = [];
    c.rows.forEach(function (r) {
      if (r.videos.length) {
        rows.push({ title: r.cat.title, items: r.videos.slice(0, 60).map(videoItem) });
      }
    });
    return rows;
  });
}
function search(query, page, opts) {
  return catalog().then(function (c) {
    var q = norm(query);
    if (!q) return [];
    var out = [];
    c.all.forEach(function (v) {
      var hay = norm(v.cat) + ' ' + norm(v.title) + ' ' + norm(v.url.replace(/-/g, ' '));
      if (hay.indexOf(q) >= 0) out.push(videoItem(v));
    });
    return out.slice(0, 40);
  });
}
function parseUrl(url) {
  var m = /^abplive:\/\/ep(\/.+)$/.exec(String(url || ''));
  if (m) return { path: m[1] };
  throw new Error('ABP Live: bad url ' + url);
}
function getDetail(url, opts) {
  var p = parseUrl(url);
  return fetchText(BASE + p.path).then(function (h) {
    var title = og(h, 'title') || cleanText((/<title[^>]*>([^<]+)/.exec(h) || [])[1] || 'ABP Live');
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
  return getDetail(url, opts).then(function (d) { return d.episodes || []; });
}
function getVideoSources(episodeUrl) {
  var p = parseUrl(episodeUrl);
  return fetchText(BASE + p.path).then(function (h) {
    var m = /"contentUrl":"(https:[^"]+\.m3u8)"/.exec(h) ||
            /(https:\/\/[^" ]+\.m3u8)/.exec(h);
    if (!m) throw new Error('ABP Live: no HLS stream on page');
    var master = decodeEntities(m[1]).replace(/\\\//g, '/');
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
