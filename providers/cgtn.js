// CGTN (cgtn.com/video) - English news/documentary videos
// (World Now, Cool China, Facts Tell, Unboxing China, Youth
// Vision, CGTN Shorts), free, no login. Catalog: SSR cards on
// /video grouped by section heading (data-label titles). Each
// item is a single video: detail/episode page is the
// news.cgtn.com article, which embeds a clear HLS master
// (video.cgtn.com, muxed audio verified CODECS avc1+mp4a, no
// EXT-X-KEY; master returned as-is if separate audio renditions
// ever appear). No subtitles exposed on sampled pages.
var BASE = 'https://www.cgtn.com';
var NEWS = 'https://news.cgtn.com';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';
var catalogCache = null;
var SECTIONS = ['WORLD NOW', 'COOL CHINA', 'FACTS TELL',
  'UNBOXING CHINA', 'YOUTH VISION', 'CGTN SHORTS',
  'MORE FROM CGTN VIDEOS'];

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
  return String(s || '').toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ')
    .replace(/^\s+|\s+$/g, '');
}
function og(html, prop) {
  var m = new RegExp('property="og:' + prop + '" content="([^"]*)"').exec(html);
  return m ? cleanText(m[1]) : '';
}
function parseCatalog(html) {
  // Section boundaries by heading position; cards carry data-label.
  var marks = [];
  SECTIONS.forEach(function (name) {
    var idx = html.indexOf('>' + name + '</h2>');
    if (idx >= 0) marks.push({ name: name, idx: idx });
  });
  marks.sort(function (a, b) { return a.idx - b.idx; });
  function rowAt(pos) {
    var row = 'CGTN Videos';
    marks.forEach(function (mk) { if (pos >= mk.idx) row = mk.name; });
    return row;
  }
  var into = {};
  var re = /<a href="(https:\/\/news\.cgtn\.com\/news\/[^"]+\/p\.html)"[^>]*data-label="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  var m;
  while ((m = re.exec(html)) !== null) {
    var url = m[1];
    if (into[url]) continue;
    var title = cleanText(m[2]);
    if (!title) continue;
    var img = /<img[^>]+data-src="([^"]+)"/.exec(m[3]) ||
              /<img[^>]+src="([^"]+)"/.exec(m[3]);
    into[url] = {
      url: url, title: title, row: rowAt(m.index),
      cover: img ? decodeEntities(img[1]) : ''
    };
  }
  var out = [];
  for (var k in into) out.push(into[k]);
  return out;
}
function catalog() {
  if (catalogCache) return Promise.resolve(catalogCache);
  return fetchText(BASE + '/video').then(function (h) {
    var list = parseCatalog(h);
    if (!list.length) throw new Error('CGTN: catalog empty');
    catalogCache = list;
    return list;
  });
}
function itemId(url) {
  var m = /-([A-Za-z0-9]+)\/p\.html$/.exec(url);
  return m ? m[1] : url;
}
function videoItem(v) {
  return {
    id: itemId(v.url), title: v.title, type: 'movie',
    url: 'cgtn://ep' + v.url.substring(NEWS.length),
    cover: v.cover || null
  };
}
function getInfo() {
  return {
    name: 'CGTN', lang: 'en', baseUrl: BASE,
    logo: BASE + '/favicon.ico',
    type: 'movie', version: '1.0.0'
  };
}
function getHome(opts) {
  return catalog().then(function (list) {
    var rows = [];
    SECTIONS.forEach(function (name) {
      var items = list.filter(function (v) { return v.row === name; });
      if (items.length) {
        rows.push({ title: name, items: items.slice(0, 60).map(videoItem) });
      }
    });
    if (!rows.length && list.length) {
      rows.push({ title: 'CGTN Videos', items: list.slice(0, 60).map(videoItem) });
    }
    return rows;
  });
}
function search(query, page, opts) {
  return catalog().then(function (list) {
    var q = norm(query);
    if (!q) return [];
    var exact = [], prefix = [], part = [];
    list.forEach(function (v) {
      var t = norm(v.title);
      if (t === q) exact.push(v);
      else if (t.indexOf(q) === 0) prefix.push(v);
      else if (t.indexOf(q) >= 0) part.push(v);
    });
    return exact.concat(prefix).concat(part).slice(0, 40).map(videoItem);
  });
}
function parseUrl(url) {
  var m = /^cgtn:\/\/ep(\/news\/.+\/p\.html)$/.exec(String(url || ''));
  if (!m) throw new Error('CGTN: bad url ' + url);
  return m[1];
}
function getDetail(url, opts) {
  var path = parseUrl(url);
  return fetchText(NEWS + path).then(function (h) {
    return {
      id: itemId(path), title: og(h, 'title') || 'CGTN Video',
      url: 'cgtn://ep' + path,
      type: 'movie', cover: og(h, 'image') || null,
      description: og(h, 'description'), year: null
    };
  });
}
function getEpisodes(url, opts) {
  var path = parseUrl(url);
  return fetchText(NEWS + path).then(function (h) {
    return [{
      id: itemId(path), number: 1,
      title: og(h, 'title') || 'CGTN Video',
      url: 'cgtn://ep' + path,
      thumbnail: og(h, 'image') || null
    }];
  });
}
function expandHls(masterUrl, label) {
  return fetchText(masterUrl).then(function (pl) {
    if (/#EXT-X-MEDIA:TYPE=AUDIO/.test(pl)) {
      var audio = String(pl).match(/#EXT-X-MEDIA:TYPE=AUDIO/g);
      var lbl = label + (audio && audio.length > 1 ? ' (multi-audio)' : '');
      return [{ url: masterUrl, label: lbl, container: 'hls' }];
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
      return [{ url: masterUrl, label: label, container: 'hls' }];
    }
    variants.sort(function (a, b) { return b.bw - a.bw; });
    return variants.map(function (v) {
      return {
        url: v.url,
        quality: v.height ? v.height + 'p' : undefined,
        label: label + (v.height ? ' ' + v.height + 'p' : ''),
        container: 'hls'
      };
    });
  }).catch(function () {
    return [{ url: masterUrl, label: label, container: 'hls' }];
  });
}
function getVideoSources(episodeUrl) {
  var path = parseUrl(episodeUrl);
  return fetchText(NEWS + path).then(function (h) {
    var m = /https:\/\/video[a-z]*\.cgtn\.com\/[^"'\s]+\.m3u8/.exec(h);
    if (!m) throw new Error('CGTN: no HLS source on episode page');
    return expandHls(m[0], 'CGTN');
  });
}
