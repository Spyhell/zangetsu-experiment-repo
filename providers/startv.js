// Star TV (startv.com.tr) - Turkish TV (Dogus), free, no login.
// Catalog: /dizi SSR poster cards (~100 dramas). Episodes:
// /dizi/<slug>/bolumler SSR links (latest ~49 exposed). Stream:
// episode-page dyg:tags referenceId -> DYG player video_info API
// (same public player key the site bundle ships) -> signed clear
// HLS (mncdn, muxed variants expanded best-first; master returned +
// multi-audio labelled if separate audio renditions ever appear).
// API geo field is "global" on sampled episodes; a missing flavor
// throws a plain region message. No subtitles exposed by the site.
var BASE = 'https://www.startv.com.tr';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';
var catalogCache = null;
var DYG_KEY = 'NtvApiSecret2014*';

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
  var re = /href="\/dizi\/([a-z0-9-]+)"[^>]*><figure[^>]*><img alt="([^"]*)"[^>]*src="([^"]+)"/g;
  var m;
  while ((m = re.exec(html)) !== null) {
    var title = cleanText(m[2]);
    if (!title || into[m[1]]) continue;
    into[m[1]] = { slug: m[1], title: title, cover: decodeEntities(m[3]) };
  }
  return into;
}
function catalog() {
  if (catalogCache) return Promise.resolve(catalogCache);
  return fetchText(BASE + '/dizi').then(function (h) {
    var into = parseCatalog(h, {});
    var out = [];
    for (var slug in into) out.push(into[slug]);
    if (!out.length) throw new Error('Star TV: catalog empty');
    catalogCache = out;
    return out;
  });
}
function showItem(s) {
  return {
    id: s.slug, title: s.title, type: 'movie',
    url: 'startv://show/' + s.slug, cover: s.cover || null
  };
}
function getInfo() {
  return {
    name: 'Star TV', lang: 'tr', baseUrl: BASE,
    logo: 'https://media.startv.com.tr/star-tv/images/favicon.ico',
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
  var m = /^startv:\/\/(show|ep)\/(.+)$/.exec(String(url || ''));
  if (!m) throw new Error('Star TV: bad url ' + url);
  return { kind: m[1], rest: m[2] };
}
function getDetail(url, opts) {
  var p = parseUrl(url);
  var slug = p.rest.split('/')[0];
  return fetchText(BASE + '/dizi/' + slug).then(function (h) {
    var title = og(h, 'title').replace(/\s*İzle.*$/, '').replace(/\s*\|.*$/, '');
    return {
      id: slug, title: title || slug, url: 'startv://show/' + slug,
      type: 'movie', cover: og(h, 'image') || null,
      description: og(h, 'description'), year: null
    };
  });
}
function getEpisodes(url, opts) {
  var p = parseUrl(url);
  var slug = p.rest.split('/')[0];
  return fetchText(BASE + '/dizi/' + slug + '/bolumler').then(function (h) {
    var re = new RegExp('href="/dizi/' + slug + '/bolumler/([a-z0-9-]+)"', 'g');
    var into = {};
    var m;
    while ((m = re.exec(h)) !== null) {
      var epSlug = m[1];
      if (into[epSlug]) continue;
      var num = /^(\d+)-bolum/.exec(epSlug);
      into[epSlug] = {
        id: epSlug,
        number: num ? parseInt(num[1], 10) : 0,
        title: epSlug.replace(/-/g, ' '),
        url: 'startv://ep/' + slug + '/' + epSlug
      };
    }
    var out = [];
    for (var k in into) out.push(into[k]);
    if (!out.length) throw new Error('Star TV: no episodes for ' + slug);
    out.sort(function (a, b) { return a.number - b.number; });
    return out;
  });
}
function getVideoSources(episodeUrl) {
  var p = parseUrl(episodeUrl);
  if (p.kind !== 'ep') throw new Error('Star TV: not an episode url');
  var parts = p.rest.split('/');
  var pageUrl = BASE + '/dizi/' + parts[0] + '/bolumler/' + parts[1];
  return fetchText(pageUrl).then(function (h) {
    var ref = null;
    var tags = /property="dyg:tags" content="([^"]*)"/.exec(h);
    if (tags) {
      var fields = tags[1].split(',');
      for (var i = 0; i < fields.length; i++) {
        if (/^[a-f0-9]{24}$/.test(fields[i])) ref = fields[i];
      }
    }
    if (!ref) {
      var m = /referenceId\\?":\\?"([a-f0-9]{24})"/.exec(h);
      if (m) ref = m[1];
    }
    if (!ref) throw new Error('Star TV: no video reference on episode page');
    var api = 'https://dygvideo.dygdigital.com/api/video_info?akamai=true' +
      '&PublisherId=1&ReferenceId=StarTv_' + ref +
      '&SecretKey=' + encodeURIComponent(DYG_KEY);
    return fetchText(api);
  }).then(function (body) {
    var data = null;
    try { data = JSON.parse(body); } catch (e) { data = null; }
    var hls = data && data.data && data.data.flavors && data.data.flavors.hls;
    if (!hls) {
      throw new Error('Star TV: no stream returned (may be region restricted)');
    }
    return expandHls(hls, 'Star TV');
  });
}
