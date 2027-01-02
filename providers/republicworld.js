// Republic World (republicworld.com/videos) - Indian news videos
// (India, politics, entertainment, global, sports), free, no login.
// Catalog: SSR category pages carrying long_heading + JWPlayer
// video:{id,type:"JWP",image}. Stream: cdn.jwplayer.com/v2/media/<id>
// clear HLS master + MP4 180p-720p (muxed audio, segment Range 206
// TS sync verified 2027-01-01, no Referer). Single audio sampled.
var BASE = 'https://www.republicworld.com';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';
var CATS = [
  { path: '/videos', title: 'Latest Videos' },
  { path: '/videos/india', title: 'India' },
  { path: '/videos/politics', title: 'Politics' },
  { path: '/videos/entertainment', title: 'Entertainment' },
  { path: '/videos/global', title: 'Global' },
  { path: '/videos/sports', title: 'Sports' }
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
function parseVideos(html, catTitle) {
  var out = [], seen = {}, m;
  var re = /long_heading:"([^"]{5,220})"[\s\S]{0,900}?video:\{id:"([A-Za-z0-9]{6,12})",type:"JWP",duration:"[^"]*",image:"([^"]*)"/g;
  while ((m = re.exec(html)) !== null) {
    if (seen[m[2]]) continue;
    seen[m[2]] = 1;
    var title = cleanText(m[1]);
    if (!title) continue;
    out.push({ jwid: m[2], title: title, cover: decodeEntities(m[3]), cat: catTitle });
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
        if (!seen[v.jwid]) { seen[v.jwid] = 1; all.push(v); }
      });
    });
    if (!all.length) throw new Error('Republic World: catalog empty');
    catalogCache = { rows: rows, all: all };
    return catalogCache;
  });
}
function videoItem(v) {
  return {
    id: 'vid-' + v.jwid, title: v.title, type: 'movie',
    url: 'republicworld://ep/' + v.jwid,
    cover: v.cover || null
  };
}
function getInfo() {
  return {
    name: 'Republic World', lang: 'en', baseUrl: BASE,
    logo: 'https://img.republicworld.com/all_images/republiclogo-1731495470288-file.jpeg?w=196&h=196&format=auto',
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
      var hay = norm(v.cat) + ' ' + norm(v.title);
      if (hay.indexOf(q) >= 0) out.push(videoItem(v));
    });
    return out.slice(0, 40);
  });
}
function parseUrl(url) {
  var m = /^republicworld:\/\/ep\/([A-Za-z0-9]{6,12})$/.exec(String(url || ''));
  if (m) return m[1];
  throw new Error('Republic World: bad url ' + url);
}
function jwMedia(jwid) {
  return fetchText('https://cdn.jwplayer.com/v2/media/' + jwid).then(function (body) {
    var d = JSON.parse(body);
    var p = d && d.playlist && d.playlist[0];
    if (!p) throw new Error('Republic World: no JW media ' + jwid);
    return p;
  });
}
function getDetail(url, opts) {
  var jwid = parseUrl(url);
  return jwMedia(jwid).then(function (p) {
    var title = cleanText(p.title || 'Republic World');
    var cover = p.image || ('https://cdn.jwplayer.com/thumbs/' + jwid + '-720.jpg');
    return {
      id: 'vid-' + jwid, title: title, url: url, type: 'movie',
      cover: cover,
      description: p.description ? cleanText(p.description) : null,
      episodes: [{ id: 'vid-' + jwid, title: title, url: url, number: 1, thumbnail: cover }]
    };
  });
}
function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) { return d.episodes || []; });
}
function getVideoSources(episodeUrl) {
  var jwid = parseUrl(episodeUrl);
  return jwMedia(jwid).then(function (p) {
    var subs = [];
    (p.tracks || []).forEach(function (t) {
      if (t && t.file && (t.kind === 'captions' || t.kind === 'subtitles')) {
        subs.push({ url: t.file, lang: 'en', label: t.label || 'English' });
      }
    });
    var out = [];
    (p.sources || []).forEach(function (s) {
      if (!s || !s.file) return;
      if (String(s.type || '').indexOf('mpegurl') >= 0 || /\.m3u8/.test(s.file)) {
        out.push({ url: s.file, label: 'HLS Auto', container: 'hls', subtitles: subs });
      } else if (String(s.type || '') === 'video/mp4') {
        var label = s.label || (s.height ? s.height + 'p' : 'MP4');
        out.push({ url: s.file, label: label, quality: label, container: 'mp4', subtitles: subs });
      }
    });
    if (!out.length) throw new Error('Republic World: no streams for ' + jwid);
    return out;
  });
}
