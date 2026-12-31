// SKAI TV (skai.gr/tv) - Greek broadcaster shows (Happy Traveller,
// The Voice of Greece, documentaries, series, news shows), free,
// no login. Catalog: SSR /tv/shows/<category> anchors (latest
// season per show). Episodes: embedded JSON on the season page
// ("episodes":[{episode_number,id,title,img,media_item_file}]).
// Stream: Wowza clear HLS chunklist (muxed) at
// videostream.skai.gr/skaivod/_definst_/mp4:skai/<file>/chunklist.m3u8
// plus direct MP4 at rfm.skai.gr/rfm/source/<file> (segment Range
// 206 TS sync byte + MP4 ftyp verified 2026-12-30, no Referer).
// Single audio sampled; some licensed shows may be Greece-only.
var BASE = 'https://www.skai.gr';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';
var CATS = [
  { slug: 'psuchagogia', title: 'Entertainment' },
  { slug: 'seires', title: 'Series' },
  { slug: 'ntokimanter', title: 'Documentaries' },
  { slug: 'enimerosi', title: 'News Shows' },
  { slug: 'athlitika', title: 'Sports' }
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
  return withTimeout(fetch(url, { headers: { 'User-Agent': UA, 'Referer': BASE + '/tv/' } }), 25000)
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
    .replace(/[^a-z0-9\u0370-\u03ff ]/g, ' ').replace(/\s+/g, ' ')
    .replace(/^\s+|\s+$/g, '');
}
function unescapeJsonStr(s) {
  try { return JSON.parse('"' + String(s).replace(/"/g, '\\"') + '"'); }
  catch (e) { return String(s).replace(/\\\//g, '/'); }
}
function parseShows(html, cat) {
  var byKey = {}, order = [], m;
  var re = /<a[^>]+href="(\/tv\/show\/([a-z]+)\/([^"\/]+)\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  while ((m = re.exec(html)) !== null) {
    var path = m[1], showSlug = m[3];
    var key = m[2] + '/' + showSlug.toLowerCase();
    var title = cleanText(m[4]).replace(/\s*-->[\s\S]*$/, '')
      .replace(/\s*Σεζόν.*$/, '').replace(/^\s+|\s+$/g, '');
    var img = /(?:src|data-src)="(https:\/\/media\.skaitv\.gr\/[^"]+)"/.exec(m[4]);
    if (!byKey[key]) {
      byKey[key] = { path: path, slug: showSlug, cat: cat, title: '', cover: '' };
      order.push(key);
    }
    var it = byKey[key];
    if (!it.title && title && title.length < 90) it.title = title;
    if (!it.cover && img) it.cover = decodeEntities(img[1]);
  }
  var out = [];
  order.forEach(function (k) {
    var it = byKey[k];
    if (!it.title) it.title = it.slug.replace(/-/g, ' ');
    out.push(it);
  });
  return out;
}
function catalog() {
  if (catalogCache) return Promise.resolve(catalogCache);
  return Promise.all(CATS.map(function (c) {
    return fetchText(BASE + '/tv/shows/' + c.slug)
      .then(function (h) { return { cat: c, shows: parseShows(h, c.slug) }; })
      .catch(function () { return { cat: c, shows: [] }; });
  })).then(function (rows) {
    var all = [];
    rows.forEach(function (r) { all = all.concat(r.shows); });
    if (!all.length) throw new Error('SKAI TV: catalog empty');
    catalogCache = { rows: rows, all: all };
    return catalogCache;
  });
}
function showItem(s) {
  return {
    id: 'show-' + s.path, title: s.title, type: 'movie',
    url: 'skai://show' + s.path, cover: s.cover || null
  };
}
function getInfo() {
  return {
    name: 'SKAI TV', lang: 'el', baseUrl: BASE + '/tv/',
    logo: 'https://media.skaitv.gr/media/logos/logo-white.png',
    type: 'movie', version: '1.0.0'
  };
}
function getHome(opts) {
  return catalog().then(function (c) {
    var rows = [];
    c.rows.forEach(function (r) {
      if (r.shows.length) {
        rows.push({ title: r.cat.title, items: r.shows.slice(0, 60).map(showItem) });
      }
    });
    return rows;
  });
}
function search(query, page, opts) {
  return catalog().then(function (c) {
    var q = norm(query);
    if (!q) return [];
    var exact = [], rest = [];
    c.all.forEach(function (s) {
      var hay = norm(s.slug.replace(/-/g, ' ')) + ' ' + norm(s.title);
      if (hay.indexOf(q) >= 0) {
        if (norm(s.slug.replace(/-/g, ' ')).indexOf(q) === 0) exact.push(s);
        else rest.push(s);
      }
    });
    return exact.concat(rest).slice(0, 40).map(showItem);
  });
}
function parseEpisodes(html) {
  var out = [], seen = {};
  var chunks = String(html).split('"episode_number":"');
  for (var i = 1; i < chunks.length; i++) {
    var ch = chunks[i];
    var numM = /^(\d+)"/.exec(ch);
    var idM = /"id":"(\d+)","title":"((?:[^"\\]|\\.)*)"/.exec(ch);
    var fileM = /"media_item_file":"((?:[^"\\]|\\.)*)"/.exec(ch);
    if (!idM || !fileM) continue;
    var file = unescapeJsonStr(fileM[1]);
    if (!/\.mp4$/i.test(file) || seen[file]) continue;
    seen[file] = 1;
    var imgM = /"img":"((?:[^"\\]|\\.)*)"/.exec(ch);
    out.push({
      id: idM[1],
      title: unescapeJsonStr(idM[2]),
      number: numM ? parseInt(numM[1], 10) : out.length + 1,
      file: file,
      cover: imgM ? unescapeJsonStr(imgM[1]) : ''
    });
    if (out.length >= 60) break;
  }
  return out;
}
function parseUrl(url) {
  var s = String(url || '');
  var m = /^skai:\/\/show(\/tv\/show\/.+)$/.exec(s);
  if (m) return { kind: 'show', path: m[1] };
  m = /^skai:\/\/ep\/(.+)$/.exec(s);
  if (m) return { kind: 'ep', file: decodeURIComponent(m[1]) };
  throw new Error('SKAI TV: bad url ' + url);
}
function episodesForShow(path) {
  return fetchText(BASE + path).then(function (h) {
    var eps = parseEpisodes(h);
    return eps.map(function (e) {
      return {
        id: 'ep-' + e.id, title: e.title,
        url: 'skai://ep/' + encodeURIComponent(e.file),
        number: e.number, thumbnail: e.cover || null
      };
    });
  });
}
function getDetail(url, opts) {
  var p = parseUrl(url);
  if (p.kind === 'show') {
    return Promise.all([
      episodesForShow(p.path),
      catalog().catch(function () { return { all: [] }; })
    ]).then(function (res) {
      var title = p.path.split('/')[4].replace(/-/g, ' ');
      var cover = null;
      res[1].all.forEach(function (s) {
        if (s.path === p.path) { title = s.title; cover = s.cover || null; }
      });
      if (!res[0].length) {
        throw new Error('SKAI TV: no playable episodes listed for ' + title +
          ' (season may not have aired yet)');
      }
      return {
        id: 'show-' + p.path, title: title, url: url, type: 'movie',
        cover: cover,
        description: 'SKAI TV show: ' + title,
        episodes: res[0]
      };
    });
  }
  return Promise.resolve({
    id: 'ep-' + p.file, title: p.file.split('/').pop(),
    url: url, type: 'movie', cover: null, description: null,
    episodes: [{
      id: 'ep-' + p.file, title: p.file.split('/').pop(),
      url: url, number: 1, thumbnail: null
    }]
  });
}
function getEpisodes(url, opts) {
  var p = parseUrl(url);
  if (p.kind === 'show') return episodesForShow(p.path);
  return getDetail(url, opts).then(function (d) { return d.episodes || []; });
}
function getVideoSources(episodeUrl) {
  var p = parseUrl(episodeUrl);
  if (p.kind !== 'ep') throw new Error('SKAI TV: pick an episode');
  var enc = p.file.split('/').map(function (seg) {
    return encodeURIComponent(seg);
  }).join('/');
  return Promise.resolve([
    {
      url: 'https://videostream.skai.gr/skaivod/_definst_/mp4:skai/' + enc + '/chunklist.m3u8',
      label: 'HLS', container: 'hls'
    },
    {
      url: 'https://rfm.skai.gr/rfm/source/' + enc,
      label: 'MP4', container: 'mp4'
    }
  ]);
}
