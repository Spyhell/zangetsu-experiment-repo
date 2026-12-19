// LRT Mediateka (lrt.lt/mediateka) - Lithuanian public TV (LRT), free,
// no login. Catalog is server-rendered into the mediateka page (600+
// records); search is client-side over that catalog. Stream via
// /servisai/stream_url/vod/media_info/?url=<record path> ->
// playlist_item.file clear HLS (stream-vod3.lrt.lt, up to 1080p).
// Lithuania-only titles return a tikLT.mp4 placeholder and are reported
// as geoblocked instead of returning it.
var BASE = 'https://www.lrt.lt';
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
  return withTimeout(fetch(url, { headers: { 'User-Agent': UA, 'Referer': BASE + '/mediateka' } }), 25000)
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
function fetchJson(url) {
  return fetchText(url).then(function (t) { return JSON.parse(t); });
}
function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/[ąàáâä]/g, 'a').replace(/[čç]/g, 'c').replace(/[ęėèéêë]/g, 'e')
    .replace(/[įìíîï]/g, 'i').replace(/[šş]/g, 's').replace(/[ųūùúûü]/g, 'u')
    .replace(/ž/g, 'z').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ');
}
function cleanText(html) {
  return String(html || '').replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ')
    .replace(/^\s+|\s+$/g, '');
}
function slugTitle(slug) {
  var t = String(slug || '').replace(/-/g, ' ');
  return t.charAt(0).toUpperCase() + t.substring(1);
}
function catalog() {
  if (catalogCache) return Promise.resolve(catalogCache);
  return fetchText(BASE + '/mediateka').then(function (h) {
    var out = [];
    var seen = {};
    // Flight-data records: "url":"/mediateka/irasas/<id>/<slug>", ...
    // "title":"..." (quotes escaped in the raw HTML).
    var re = /\\?"url\\?":\\?"(\/mediateka\/irasas\/(\d+)\/([a-z0-9-]+))\\?"[\s\S]{0,900}?\\?"title\\?":\\?"([^"\\]+)\\?"/g;
    var m;
    while ((m = re.exec(h)) !== null) {
      if (seen[m[2]]) continue;
      seen[m[2]] = 1;
      out.push({ path: m[1], id: m[2], slug: m[3], title: cleanText(m[4]) || slugTitle(m[3]) });
    }
    if (!out.length) {
      var re2 = /\/mediateka\/irasas\/(\d+)\/([a-z0-9-]+)/g;
      while ((m = re2.exec(h)) !== null) {
        if (seen[m[1]]) continue;
        seen[m[1]] = 1;
        out.push({
          path: '/mediateka/irasas/' + m[1] + '/' + m[2],
          id: m[1], slug: m[2], title: slugTitle(m[2])
        });
      }
    }
    if (!out.length) throw new Error('LRT: no catalog parsed');
    catalogCache = out;
    return out;
  });
}
function itemOf(r) {
  return {
    id: 'record-' + r.id, title: r.title, type: 'movie',
    url: 'lrtmediateka://record' + r.path
  };
}
function mediaInfo(path) {
  return fetchJson(BASE + '/servisai/stream_url/vod/media_info/?url=' +
    encodeURIComponent(path));
}
function expandHls(masterUrl, label) {
  return fetchText(masterUrl).then(function (pl) {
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
    var out = [];
    for (var j = 0; j < variants.length; j++) {
      out.push({
        url: variants[j].url,
        quality: variants[j].height ? variants[j].height + 'p' : undefined,
        label: label + (variants[j].height ? ' ' + variants[j].height + 'p' : ''),
        container: 'hls'
      });
    }
    return out;
  }).catch(function () {
    return [{ url: masterUrl, label: label, container: 'hls' }];
  });
}

function getInfo() {
  return {
    name: 'LRT Mediateka', lang: 'lt', baseUrl: BASE + '/mediateka',
    logo: BASE + '/images/favicons/apple-touch-icon-180x180.png',
    type: 'movie', version: '1.0.0'
  };
}
function getHome(opts) {
  return catalog().then(function (list) {
    var rows = [];
    var titles = ['Mediateka', 'Daugiau įrašų', 'Dar daugiau'];
    for (var i = 0; i < 3; i++) {
      var slice = list.slice(i * 40, i * 40 + 40);
      if (slice.length) rows.push({ title: titles[i], items: slice.map(itemOf) });
    }
    if (!rows.length) throw new Error('LRT: home empty');
    return rows;
  });
}
function search(query, page, opts) {
  var q = norm(query).replace(/^\s+|\s+$/g, '');
  if (!q) return Promise.resolve([]);
  return catalog().then(function (list) {
    var exact = [];
    var prefix = [];
    var part = [];
    for (var i = 0; i < list.length; i++) {
      var t = norm(list[i].title);
      var s = norm(list[i].slug.replace(/-/g, ' '));
      if (t === q || s === q) exact.push(list[i]);
      else if (t.indexOf(q) === 0 || s.indexOf(q) === 0) prefix.push(list[i]);
      else if (t.indexOf(q) >= 0 || s.indexOf(q) >= 0) part.push(list[i]);
    }
    return exact.concat(prefix).concat(part).slice(0, 40).map(itemOf);
  });
}
function parseUrl(url) {
  var m = /^lrtmediateka:\/\/record(\/mediateka\/irasas\/\d+\/[a-z0-9-]+)$/.exec(String(url || ''));
  if (!m) throw new Error('LRT: bad url ' + url);
  return m[1];
}
function getDetail(url, opts) {
  var path = parseUrl(url);
  return mediaInfo(path).then(function (d) {
    var img = d.playlist_item && d.playlist_item.image;
    return {
      id: 'record-' + (d.id || path.split('/')[3]),
      title: cleanText(d.title) || 'LRT Mediateka',
      url: url, type: 'movie',
      cover: img ? (img.indexOf('http') === 0 ? img : BASE + img) : null,
      description: cleanText(d.content || ''),
      year: null
    };
  });
}
function getEpisodes(url, opts) {
  var path = parseUrl(url);
  return mediaInfo(path).then(function (d) {
    var img = d.playlist_item && d.playlist_item.image;
    return [{
      id: String(d.id || path.split('/')[3]),
      number: 1,
      title: cleanText(d.title) || 'Video',
      url: url,
      thumbnail: img ? (img.indexOf('http') === 0 ? img : BASE + img) : null
    }];
  });
}
function getVideoSources(episodeUrl) {
  var path = parseUrl(episodeUrl);
  return mediaInfo(path).then(function (d) {
    var file = d.playlist_item && d.playlist_item.file;
    if (!file) throw new Error('LRT: no stream available');
    if (String(file).indexOf('tikLT') >= 0) {
      throw new Error('LRT: title is Lithuania-only (geoblocked)');
    }
    if (String(file).indexOf('.m3u8') >= 0) return expandHls(file, 'LRT');
    if (String(file).indexOf('.mp4') >= 0) {
      return [{ url: file, label: 'LRT MP4', container: 'mp4' }];
    }
    throw new Error('LRT: unsupported stream ' + file);
  });
}
