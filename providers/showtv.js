// Show TV (showtv.com.tr) - Turkish TV (Ciner), free, no login.
// Catalog: /diziler + /diziler/arsivdeki-diziler SSR tanitim cards
// (current + archive dramas; programs/clips not exposed). Episodes:
// full tum_bolumler list on the tanitim page. Stream: episode-page
// player config media.m3u8 -> clear HLS master (vmcdn.ciner.com.tr,
// muxed 240p-1080p variants expanded best-first; master returned +
// multi-audio labelled if separate audio renditions ever appear).
// No subtitles exposed by the site.
var BASE = 'https://www.showtv.com.tr';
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
function parseCatalog(html, into) {
  var re = /<a[^>]+href="\/dizi\/tanitim\/([a-z0-9-]+)\/(\d+)"[^>]*title="([^"]+)"[^>]*>[\s\S]{0,400}?<img src="([^"]+)"/g;
  var m;
  while ((m = re.exec(html)) !== null) {
    if (into[m[1]]) continue;
    into[m[1]] = { slug: m[1], showId: m[2], title: cleanText(m[3]), cover: decodeEntities(m[4]) };
  }
  var re2 = /<a[^>]+title="([^"]+)"[^>]+href="\/dizi\/tanitim\/([a-z0-9-]+)\/(\d+)"[^>]*>[\s\S]{0,600}?<img src="([^"]+)"/g;
  while ((m = re2.exec(html)) !== null) {
    if (into[m[2]]) continue;
    into[m[2]] = { slug: m[2], showId: m[3], title: cleanText(m[1]), cover: decodeEntities(m[4]) };
  }
  return into;
}
function catalog() {
  if (catalogCache) return Promise.resolve(catalogCache);
  var pages = ['/diziler', '/diziler/arsivdeki-diziler'];
  return Promise.all(pages.map(function (p) {
    return fetchText(BASE + p).catch(function () { return ''; });
  })).then(function (htmls) {
    var into = {};
    for (var i = 0; i < htmls.length; i++) parseCatalog(htmls[i], into);
    var out = [];
    for (var slug in into) out.push(into[slug]);
    if (!out.length) throw new Error('Show TV: catalog empty');
    catalogCache = out;
    return out;
  });
}
function showItem(s) {
  return {
    id: s.slug, title: s.title, type: 'movie',
    url: 'showtv://show/' + s.slug + '/' + s.showId, cover: s.cover || null
  };
}
function getInfo() {
  return {
    name: 'Show TV', lang: 'tr', baseUrl: BASE,
    logo: 'https://www.showtv.com.tr/favicon.ico',
    type: 'movie', version: '1.0.0'
  };
}
function getHome(opts) {
  return catalog().then(function (list) {
    var rows = [];
    rows.push({ title: 'Diziler', items: list.slice(0, 40).map(showItem) });
    if (list.length > 40) {
      rows.push({ title: 'Daha Fazla', items: list.slice(40, 80).map(showItem) });
    }
    return rows;
  });
}
function search(query, page, opts) {
  return catalog().then(function (list) { return searchCatalog(list, query, showItem); });
}
function parseUrl(url) {
  var m = /^showtv:\/\/(show|ep)\/(.+)$/.exec(String(url || ''));
  if (!m) throw new Error('Show TV: bad url ' + url);
  return { kind: m[1], rest: m[2] };
}
function getDetail(url, opts) {
  var p = parseUrl(url);
  var parts = p.rest.split('/');
  return fetchText(BASE + '/dizi/tanitim/' + parts[0] + '/' + parts[1]).then(function (h) {
    var title = og(h, 'title').replace(/\s*\|.*$/, '');
    return {
      id: parts[0], title: title || parts[0],
      url: 'showtv://show/' + parts[0] + '/' + parts[1],
      type: 'movie', cover: og(h, 'image') || null,
      description: og(h, 'description'), year: null
    };
  });
}
function getEpisodes(url, opts) {
  var p = parseUrl(url);
  var parts = p.rest.split('/');
  return fetchText(BASE + '/dizi/tanitim/' + parts[0] + '/' + parts[1]).then(function (h) {
    var re = /href="\/dizi\/tum_bolumler\/([a-z0-9-]+-sezon-(\d+)-bolum-(\d+)-izle)\/(\d+)"/g;
    var into = {};
    var m;
    while ((m = re.exec(h)) !== null) {
      if (into[m[4]]) continue;
      var season = parseInt(m[2], 10);
      var num = parseInt(m[3], 10);
      into[m[4]] = {
        id: m[4],
        number: season * 1000 + num,
        title: 'Sezon ' + season + ' Bolum ' + num,
        url: 'showtv://ep/' + m[1] + '/' + m[4]
      };
    }
    var out = [];
    for (var k in into) out.push(into[k]);
    if (!out.length) throw new Error('Show TV: no episodes for ' + parts[0]);
    out.sort(function (a, b) { return a.number - b.number; });
    return out;
  });
}
function getVideoSources(episodeUrl) {
  var p = parseUrl(episodeUrl);
  if (p.kind !== 'ep') throw new Error('Show TV: not an episode url');
  var parts = p.rest.split('/');
  var pageUrl = BASE + '/dizi/tum_bolumler/' + parts[0] + '/' + parts[1];
  return fetchText(pageUrl).then(function (h) {
    var plain = decodeEntities(h);
    var m = /"m3u8":\[\{"label":"[^"]*","src":"(https:[^"]+\.m3u8[^"]*)"/.exec(plain) ||
            /(https:\/\/[^\s"'\\]+\.m3u8[^\s"'\\]*)/.exec(plain);
    if (m) return expandHls(m[1], 'Show TV');
    var mp4 = /"contentUrl":"(https:[^"]+\.mp4[^"]*)"/.exec(plain);
    if (mp4) {
      return [{ url: mp4[1], label: 'Show TV', container: 'mp4', subtitles: [] }];
    }
    throw new Error('Show TV: no stream on episode page (may be region or login restricted)');
  });
}
