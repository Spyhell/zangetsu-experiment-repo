// TV8 (tv8.com.tr) - Turkish TV (Acun Medya), free, no login.
// Catalog: /programlar SSR cards (~110 programs: MasterChef Turkiye,
// Survivor, Yemekteyiz, dramas...). Episodes: own-slug -video.htm
// links on the program page (promos/tanitimi filtered out when full
// episodes exist). Stream: episode-page JSON-LD/player config ->
// signed clear HLS master (video-cdn.tv8.com.tr, muxed variants
// expanded best-first; master returned + multi-audio labelled if
// separate audio renditions ever appear) + 480p MP4 fallback.
// No subtitles exposed by the site.
var BASE = 'https://www.tv8.com.tr';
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
    .replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}
function cleanText(html) {
  return decodeEntities(String(html || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
}
function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/[ç]/g, 'c').replace(/[ğ]/g, 'g').replace(/[ıi̇]/g, 'i')
    .replace(/[ö]/g, 'o').replace(/[ş]/g, 's').replace(/[ü]/g, 'u')
    .replace(/[àáâä]/g, 'a').replace(/[èéêë]/g, 'e')
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ');
}
function og(html, prop) {
  var m = new RegExp('property="og:' + prop + '" content="([^"]*)"').exec(html);
  return m ? cleanText(m[1]) : '';
}
function expandHls(masterUrl, label) {
  return fetchText(masterUrl).then(function (pl) {
    if (/#EXT-X-MEDIA:TYPE=AUDIO/.test(pl)) {
      var audio = String(pl).match(/#EXT-X-MEDIA:TYPE=AUDIO/g);
      var lbl = label + (audio && audio.length > 1 ? ' (multi-audio)' : '');
      return [{ url: masterUrl, label: lbl, container: 'hls', subtitles: [] }];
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
      return [{ url: masterUrl, label: label, container: 'hls', subtitles: [] }];
    }
    variants.sort(function (a, b) { return b.bw - a.bw; });
    return variants.map(function (v) {
      return {
        url: v.url,
        quality: v.height ? v.height + 'p' : undefined,
        label: label + (v.height ? ' ' + v.height + 'p' : ''),
        container: 'hls', subtitles: []
      };
    });
  }).catch(function () {
    return [{ url: masterUrl, label: label, container: 'hls', subtitles: [] }];
  });
}
function searchCatalog(list, query, itemFn) {
  var q = norm(query).replace(/^\s+|\s+$/g, '');
  if (!q) return [];
  var exact = [], prefix = [], part = [];
  for (var i = 0; i < list.length; i++) {
    var t = norm(list[i].title);
    if (t === q) exact.push(list[i]);
    else if (t.indexOf(q) === 0) prefix.push(list[i]);
    else if (t.indexOf(q) >= 0 || norm(list[i].slug.replace(/-/g, ' ')).indexOf(q) >= 0) part.push(list[i]);
  }
  return exact.concat(prefix).concat(part).slice(0, 40).map(itemFn);
}
var SKIP = { programlar: 1, diziler: 1, 'canli-yayin': 1, 'ana-sayfa': 1 };
function catalog() {
  if (catalogCache) return Promise.resolve(catalogCache);
  return fetchText(BASE + '/programlar').then(function (h) {
    var into = {};
    var re = /href="\/([a-z0-9][a-z0-9-]{2,50})"[^>]*>(?:(?!<\/a>)[\s\S]){0,600}?<img[^>]+(?:src|data-src)="([^"]+)"[^>]*alt="([^"]*)"/g;
    var m;
    while ((m = re.exec(h)) !== null) {
      if (SKIP[m[1]] || into[m[1]]) continue;
      var title = cleanText(m[3]);
      if (!title) continue;
      into[m[1]] = { slug: m[1], title: title, cover: decodeEntities(m[2]) };
    }
    var out = [];
    for (var slug in into) out.push(into[slug]);
    if (!out.length) throw new Error('TV8: catalog empty');
    catalogCache = out;
    return out;
  });
}
function showItem(s) {
  return {
    id: s.slug, title: s.title, type: 'movie',
    url: 'tv8://show/' + s.slug, cover: s.cover || null
  };
}
function getInfo() {
  return {
    name: 'TV8', lang: 'tr', baseUrl: BASE,
    logo: 'https://www.tv8.com.tr/assets/images/tv8-logo.png',
    type: 'movie', version: '1.0.0'
  };
}
function getHome(opts) {
  return catalog().then(function (list) {
    var rows = [];
    rows.push({ title: 'Programlar', items: list.slice(0, 40).map(showItem) });
    if (list.length > 40) {
      rows.push({ title: 'Daha Fazla', items: list.slice(40, 80).map(showItem) });
    }
    if (list.length > 80) {
      rows.push({ title: 'Arsiv', items: list.slice(80, 120).map(showItem) });
    }
    return rows;
  });
}
function search(query, page, opts) {
  return catalog().then(function (list) { return searchCatalog(list, query, showItem); });
}
function parseUrl(url) {
  var m = /^tv8:\/\/(show|ep)\/(.+)$/.exec(String(url || ''));
  if (!m) throw new Error('TV8: bad url ' + url);
  return { kind: m[1], rest: m[2] };
}
function getDetail(url, opts) {
  var p = parseUrl(url);
  var slug = p.rest.split('/')[0];
  return fetchText(BASE + '/' + slug).then(function (h) {
    var title = og(h, 'title').replace(/\s*-\s*TV8\s*$/, '');
    return {
      id: slug, title: title || slug,
      url: 'tv8://show/' + slug,
      type: 'movie', cover: og(h, 'image') || null,
      description: og(h, 'description'), year: null
    };
  });
}
function getEpisodes(url, opts) {
  var p = parseUrl(url);
  var slug = p.rest.split('/')[0];
  return fetchText(BASE + '/' + slug).then(function (h) {
    var re = new RegExp('href="/' + slug + '/([a-z0-9-]+-(\\d+)-video\\.htm)"[^>]*?(?:aria-label="([^"]*)")?', 'g');
    var into = {};
    var m;
    while ((m = re.exec(h)) !== null) {
      if (into[m[2]]) continue;
      into[m[2]] = {
        id: m[2],
        path: '/' + slug + '/' + m[1],
        promo: /tanitim/.test(m[1]),
        title: m[3] ? cleanText(m[3]) : cleanText(m[1].replace(/-/g, ' '))
      };
    }
    var all = [];
    for (var k in into) all.push(into[k]);
    var full = all.filter(function (e) { return !e.promo; });
    var list = full.length ? full : all;
    if (!list.length) throw new Error('TV8: no episodes for ' + slug);
    list.sort(function (a, b) { return parseInt(a.id, 10) - parseInt(b.id, 10); });
    return list.map(function (e, i) {
      return {
        id: e.id, number: i + 1, title: e.title,
        url: 'tv8://ep' + e.path
      };
    });
  });
}
function getVideoSources(episodeUrl) {
  var p = parseUrl(episodeUrl);
  if (p.kind !== 'ep') throw new Error('TV8: not an episode url');
  return fetchText(BASE + '/' + p.rest).then(function (h) {
    var plain = decodeEntities(h);
    var m3u8 = /(https:\/\/[^\s"'\\]+\.m3u8[^\s"'\\]*)/.exec(plain);
    var mp4 = /"contentUrl":"(https:[^"]+\.mp4[^"]*)"/.exec(plain) ||
              /(https:\/\/[^\s"'\\]+-\d+p\.mp4[^\s"'\\]*)/.exec(plain);
    if (m3u8) {
      return expandHls(m3u8[1], 'TV8').then(function (streams) {
        if (mp4) {
          var q = /-(\d+p)\.mp4/.exec(mp4[1]);
          streams.push({
            url: mp4[1], quality: q ? q[1] : undefined,
            label: 'TV8 MP4' + (q ? ' ' + q[1] : ''),
            container: 'mp4', subtitles: []
          });
        }
        return streams;
      });
    }
    if (mp4) {
      return [{ url: mp4[1], label: 'TV8', container: 'mp4', subtitles: [] }];
    }
    throw new Error('TV8: no stream on episode page (may be region or login restricted)');
  });
}
