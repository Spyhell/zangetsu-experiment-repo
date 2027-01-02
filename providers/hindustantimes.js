// Hindustan Times (hindustantimes.com/videos) - Indian news videos,
// free, no login. Catalog: SSR /videos pages 1-3, story JSON carrying
// fullImage + story url + title + video.url clear HLS master on
// videos.hindustantimes.com (muxed audio, variants expanded, segment
// Range 206 TS sync verified 2027-01-01, no Referer). Single audio
// sampled. Detail page carries no stream, so the master URL rides in
// the opaque episode url alongside the story path.
var BASE = 'https://www.hindustantimes.com';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';
var PAGES = [
  { path: '/videos', title: 'Latest Videos' },
  { path: '/videos/page-2', title: 'More Videos' },
  { path: '/videos/page-3', title: 'Earlier Videos' }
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
    .replace(/\\u([0-9a-fA-F]{4})/g, function (m, hex) { return String.fromCharCode(parseInt(hex, 16)); })
    .replace(/&#x([0-9a-fA-F]+);/g, function (m, hex) { return String.fromCharCode(parseInt(hex, 16)); })
    .replace(/&#(\d+);/g, function (m, dec) { return String.fromCharCode(parseInt(dec, 10)); })
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ').replace(/\\\//g, '/');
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
  var re = /"fullImage":"([^"]{0,220})"[\s\S]{0,1500}?"url":"(\/videos\/[^"]{1,220}\.html)"[\s\S]{0,2500}?"title":"([^"]{5,220})","itemsToShow":0[\s\S]{0,800}?"video":\{"url":"(https:[^"]+\.m3u8)"/g;
  while ((m = re.exec(html)) !== null) {
    if (seen[m[2]]) continue;
    seen[m[2]] = 1;
    var title = cleanText(m[3]);
    if (!title) continue;
    out.push({
      path: decodeEntities(m[2]), title: title,
      cover: decodeEntities(m[1]), master: decodeEntities(m[4]), cat: catTitle
    });
  }
  return out;
}
function catalog() {
  if (catalogCache) return Promise.resolve(catalogCache);
  return Promise.all(PAGES.map(function (c) {
    return fetchText(BASE + c.path)
      .then(function (h) { return { cat: c, videos: parseVideos(h, c.title) }; })
      .catch(function () { return { cat: c, videos: [] }; });
  })).then(function (rows) {
    var all = [], seen = {};
    rows.forEach(function (r) {
      r.videos.forEach(function (v) {
        if (!seen[v.path]) { seen[v.path] = 1; all.push(v); }
      });
    });
    if (!all.length) throw new Error('Hindustan Times: catalog empty');
    catalogCache = { rows: rows, all: all };
    return catalogCache;
  });
}
function videoItem(v) {
  var idm = /-(\d+)\.html$/.exec(v.path);
  return {
    id: 'vid-' + (idm ? idm[1] : v.path), title: v.title, type: 'movie',
    url: 'hindustantimes://ep' + v.path + '|' + v.master,
    cover: v.cover || null
  };
}
function getInfo() {
  return {
    name: 'Hindustan Times', lang: 'en', baseUrl: BASE,
    logo: 'https://www.hindustantimes.com/res/images/logo.png',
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
      var hay = norm(v.title) + ' ' + norm(v.path.replace(/-/g, ' '));
      if (hay.indexOf(q) >= 0) out.push(videoItem(v));
    });
    return out.slice(0, 40);
  });
}
function parseUrl(url) {
  var m = /^hindustantimes:\/\/ep(\/videos\/[^|]+)\|(https:[^|]+\.m3u8)$/.exec(String(url || ''));
  if (m) return { path: m[1], master: m[2] };
  throw new Error('Hindustan Times: bad url ' + url);
}
function slugTitle(path) {
  var s = path.replace(/^\/videos\//, '').replace(/-\d+\.html$/, '').replace(/-/g, ' ');
  return s.charAt(0).toUpperCase() + s.substring(1);
}
function getDetail(url, opts) {
  var p = parseUrl(url);
  var idm = /-(\d+)\.html$/.exec(p.path);
  var id = 'vid-' + (idm ? idm[1] : p.path);
  return fetchText(BASE + p.path).then(function (h) {
    var title = og(h, 'title') || slugTitle(p.path);
    var cover = og(h, 'image') || null;
    return {
      id: id, title: title, url: url, type: 'movie',
      cover: cover,
      description: og(h, 'description') || null,
      episodes: [{ id: id, title: title, url: url, number: 1, thumbnail: cover }]
    };
  }).catch(function () {
    var title = slugTitle(p.path);
    return {
      id: id, title: title, url: url, type: 'movie',
      cover: null, description: null,
      episodes: [{ id: id, title: title, url: url, number: 1, thumbnail: null }]
    };
  });
}
function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) { return d.episodes || []; });
}
function getVideoSources(episodeUrl) {
  var p = parseUrl(episodeUrl);
  var master = p.master;
  return fetchText(master).then(function (pl) {
    var out = [{ url: master, label: 'HLS Auto', container: 'hls' }];
    var lines = pl.split('\n'), base = master.substring(0, master.lastIndexOf('/') + 1);
    for (var i = 0; i < lines.length; i++) {
      var rm = /RESOLUTION=(\d+)x(\d+)/.exec(lines[i]);
      if (rm && lines[i + 1] && lines[i + 1].indexOf('#') !== 0) {
        var v = lines[i + 1].replace(/\s/g, '');
        var h = parseInt(rm[2], 10), w = parseInt(rm[1], 10);
        var label = (h >= w ? rm[1] + 'x' + rm[2] : rm[2] + 'p');
        out.push({
          url: v.indexOf('http') === 0 ? v : base + v,
          label: label, quality: (h >= w ? rm[1] : rm[2]) + 'p', container: 'hls'
        });
      }
    }
    return out;
  }).catch(function () {
    return [{ url: master, label: 'HLS', container: 'hls' }];
  });
}
