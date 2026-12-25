// STVR (stvr.sk/televizia/archiv) - Slovak public TV archive
// (Duel, Vrazdy v dolinach, Pecie cele Slovensko, films, docs...),
// free, no login. Catalog: SSR data-item-name cards on the archive
// home + category pages. Episodes: GET /json/tv/archiv?e=1&s=<showId>
// (1000/page, ascending; for huge shows only the newest page is
// listed). Stream: GET /json/archive5f.json?id=<episodeId> -> clear
// HLS master (muxed audio verified, no EXT-X-KEY; master returned
// as-is if separate audio renditions ever appear) + Slovak VTT
// captions as subtitles. NOTE: the JSON echoes the caller IP and
// the master carries an auth token; playback verified from the VM
// but may be Slovak/EU-restricted - India unverified.
var BASE = 'https://www.stvr.sk';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';
var catalogCache = null;
var CATALOG_PAGES = [
  { path: '/televizia/archiv', row: 'STVR Archiv' },
  { path: '/televizia/archiv/filmy', row: 'Filmy' },
  { path: '/televizia/archiv/serialy', row: 'Serialy' },
  { path: '/televizia/archiv/zabava', row: 'Zabava' },
  { path: '/televizia/archiv/spravodajstvo', row: 'Spravodajstvo' },
  { path: '/televizia/archiv/publicistika', row: 'Publicistika' },
  { path: '/televizia/archiv/sport', row: 'Sport' },
  { path: '/televizia/archiv/dokument', row: 'Dokument' },
  { path: '/televizia/archiv/hudba', row: 'Hudba' },
  { path: '/televizia/archiv/vzdelavanie', row: 'Vzdelavanie' }
];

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
  return withTimeout(fetch(url, { headers: { 'User-Agent': UA, 'Referer': BASE + '/televizia/archiv' } }), 25000)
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
    .replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}
function cleanText(html) {
  return decodeEntities(String(html || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
}
function norm(s) {
  var map = {
    'á': 'a', 'ä': 'a', 'č': 'c', 'ď': 'd', 'é': 'e', 'ě': 'e',
    'í': 'i', 'ĺ': 'l', 'ľ': 'l', 'ň': 'n', 'ó': 'o', 'ô': 'o',
    'ŕ': 'r', 'ř': 'r', 'š': 's', 'ť': 't', 'ú': 'u', 'ů': 'u',
    'ý': 'y', 'ž': 'z', 'à': 'a', 'è': 'e', 'ê': 'e', 'î': 'i'
  };
  var out = String(s || '').toLowerCase();
  var res = '';
  for (var i = 0; i < out.length; i++) {
    var ch = out.charAt(i);
    res += map[ch] || ch;
  }
  return res.replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ')
    .replace(/^\s+|\s+$/g, '');
}
function og(html, prop) {
  var m = new RegExp('property="og:' + prop + '" content="([^"]*)"').exec(html);
  return m ? cleanText(m[1]) : '';
}
function parseShows(html, row) {
  var into = {};
  var re = /<a[^>]+href="\/televizia\/archiv\/(\d+)(?:\/\d+)?"[^>]*data-item-name="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  var m;
  while ((m = re.exec(html)) !== null) {
    var id = m[1];
    if (into[id]) continue;
    var title = cleanText(m[2]).replace(/^"+|"+$/g, '');
    if (!title) continue;
    var img = /<img[^>]+src="([^"]+)"/.exec(m[3]);
    into[id] = {
      id: id, title: title, row: row,
      cover: img ? decodeEntities(img[1]) : ''
    };
  }
  var out = [];
  for (var k in into) out.push(into[k]);
  return out;
}
function catalog() {
  if (catalogCache) return Promise.resolve(catalogCache);
  var jobs = CATALOG_PAGES.map(function (page) {
    return fetchText(BASE + page.path)
      .then(function (h) { return parseShows(h, page.row); })
      .catch(function () { return []; });
  });
  return Promise.all(jobs).then(function (lists) {
    var seen = {};
    var out = [];
    lists.forEach(function (list) {
      list.forEach(function (item) {
        if (seen[item.id]) return;
        seen[item.id] = 1;
        out.push(item);
      });
    });
    if (!out.length) throw new Error('STVR: catalog empty');
    catalogCache = out;
    return out;
  });
}
function showItem(s) {
  return {
    id: s.id, title: s.title, type: 'movie',
    url: 'stvr://show/' + s.id, cover: s.cover || null
  };
}
function getInfo() {
  return {
    name: 'STVR', lang: 'sk', baseUrl: BASE,
    logo: BASE + '/apple-touch-icon.png',
    type: 'movie', version: '1.0.0'
  };
}
function getHome(opts) {
  return catalog().then(function (list) {
    var rows = [];
    CATALOG_PAGES.forEach(function (page) {
      var items = list.filter(function (s) { return s.row === page.row; });
      if (items.length) {
        rows.push({ title: page.row, items: items.slice(0, 60).map(showItem) });
      }
    });
    return rows;
  });
}
function search(query, page, opts) {
  return catalog().then(function (list) {
    var q = norm(query);
    if (!q) return [];
    var exact = [], prefix = [], part = [];
    list.forEach(function (s) {
      var t = norm(s.title);
      if (t === q) exact.push(s);
      else if (t.indexOf(q) === 0) prefix.push(s);
      else if (t.indexOf(q) >= 0) part.push(s);
    });
    return exact.concat(prefix).concat(part).slice(0, 40).map(showItem);
  });
}
function parseUrl(url) {
  var m = /^stvr:\/\/(show|ep)\/(\d+)$/.exec(String(url || ''));
  if (!m) throw new Error('STVR: bad url ' + url);
  return { kind: m[1], id: m[2] };
}
function getDetail(url, opts) {
  var p = parseUrl(url);
  if (p.kind !== 'show') throw new Error('STVR: not a show url');
  return fetchText(BASE + '/televizia/archiv/' + p.id).then(function (h) {
    var title = og(h, 'title').replace(/\s*-\s*Archív STVR\s*$/, '')
      .replace(/^"+|"+$/g, '');
    return {
      id: p.id, title: title || ('STVR ' + p.id),
      url: 'stvr://show/' + p.id,
      type: 'movie', cover: og(h, 'image') || null,
      description: og(h, 'description'), year: null
    };
  });
}
function episodePage(showId, page) {
  var url = BASE + '/json/tv/archiv?e=1&s=' + showId +
            (page > 1 ? '&p=' + page : '');
  return fetchText(url).then(function (body) { return JSON.parse(body); });
}
function getEpisodes(url, opts) {
  var p = parseUrl(url);
  if (p.kind !== 'show') throw new Error('STVR: not a show url');
  return episodePage(p.id, 1).then(function (data) {
    var total = parseInt((data.paging && data.paging.results) || '0', 10);
    var size = parseInt((data.paging && data.paging.size) || '1000', 10);
    var pages = size > 0 ? Math.ceil(total / size) : 1;
    if (pages > 1) {
      // Huge archive (e.g. Duel, 2198 eps): list the newest page.
      return episodePage(p.id, pages).then(function (last) {
        return { data: last, offset: (pages - 1) * size };
      });
    }
    return { data: data, offset: 0 };
  }).then(function (res) {
    var list = (res.data.program || []).filter(function (e) { return e && e.ID; });
    if (!list.length) throw new Error('STVR: no episodes for ' + p.id);
    return list.map(function (e, i) {
      var date = String(e.air || '').substring(0, 10);
      return {
        id: String(e.ID), number: res.offset + i + 1,
        title: cleanText(e.name || 'Episode') + (date ? ' (' + date + ')' : ''),
        url: 'stvr://ep/' + e.ID,
        thumbnail: e.image || null
      };
    });
  });
}
function expandHls(masterUrl, label, subtitles) {
  return fetchText(masterUrl).then(function (pl) {
    if (/#EXT-X-MEDIA:TYPE=AUDIO/.test(pl)) {
      var audio = String(pl).match(/#EXT-X-MEDIA:TYPE=AUDIO/g);
      var lbl = label + (audio && audio.length > 1 ? ' (multi-audio)' : '');
      return [{ url: masterUrl, label: lbl, container: 'hls', subtitles: subtitles }];
    }
    var base = masterUrl.substring(0, masterUrl.lastIndexOf('/') + 1);
    var lines = String(pl).split('\n');
    var variants = [];
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].replace(/\s+$/g, '');
      if (line.indexOf('#EXT-X-STREAM-INF') === 0) {
        var res = /RESOLUTION=\d+x(\d+)/.exec(line);
        var bw = /BANDWIDTH=(\d+)/.exec(line);
        var next = (lines[i + 1] || '').replace(/\s+$/g, '');
        if (next && next.charAt(0) !== '#') {
          variants.push({
            url: next.indexOf('http') === 0 ? next : base + next,
            height: res ? parseInt(res[1], 10) : 0,
            bw: bw ? parseInt(bw[1], 10) : 0
          });
        }
      }
    }
    if (!variants.length) {
      return [{ url: masterUrl, label: label, container: 'hls', subtitles: subtitles }];
    }
    variants.sort(function (a, b) { return b.bw - a.bw; });
    return variants.map(function (v) {
      return {
        url: v.url,
        quality: v.height ? v.height + 'p' : undefined,
        label: label + (v.height ? ' ' + v.height + 'p' : ''),
        container: 'hls', subtitles: subtitles
      };
    });
  }).catch(function () {
    return [{ url: masterUrl, label: label, container: 'hls', subtitles: subtitles }];
  });
}
function getVideoSources(episodeUrl) {
  var p = parseUrl(episodeUrl);
  if (p.kind !== 'ep') throw new Error('STVR: not an episode url');
  return fetchText(BASE + '/json/archive5f.json?id=' + p.id).then(function (body) {
    var data = JSON.parse(body);
    var clip = data.clip || {};
    var subtitles = [];
    var tracks = (clip.subtitles && clip.subtitles.tracks) || [];
    tracks.forEach(function (t) {
      if (!t.src) return;
      subtitles.push({
        url: t.src.indexOf('http') === 0 ? t.src : BASE + t.src,
        lang: t.lang || 'sk',
        label: t.label || t.lang || 'Slovensky'
      });
    });
    var hls = null;
    (clip.sources || []).forEach(function (s) {
      if (!hls && s.src && s.type === 'application/x-mpegurl') hls = s.src;
    });
    if (!hls) throw new Error('STVR: no HLS source (may be region restricted)');
    return expandHls(hls, 'STVR', subtitles);
  });
}
