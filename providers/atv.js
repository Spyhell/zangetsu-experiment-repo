// ATV (atv.com.tr) - Turkish TV (Turkuvaz), free, no login.
// Catalog: /diziler (current) + /eski-diziler (classics) SSR cards
// (~160 dramas). Episodes: full list on /<slug>/bolumler.
// Stream: episode-page JSON-LD contentUrl -> direct clear MP4
// (erbvr/ercdn, up to 1080p). No subtitles exposed by the site.
var BASE = 'https://www.atv.com.tr';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';
var catalogCache = null;
var SKIP = { 'canli-yayin': 1, 'diziler': 1, 'eski-diziler': 1, 'programlar': 1 };

function withTimeout(p, ms) {
  if (typeof setTimeout !== 'function' || typeof clearTimeout !== 'function') return p;
  return new Promise(function (resolve, reject) {
    var t = setTimeout(function () { reject(new Error('timeout')); }, ms);
    p.then(function (v) { clearTimeout(t); resolve(v); },
           function (e) { clearTimeout(t); reject(e); });
  });
}
function delay(ms) {
  if (typeof setTimeout !== 'function') return Promise.resolve();
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}
function fetchText(url, attempt) {
  attempt = attempt || 0;
  return withTimeout(fetch(url, { headers: { 'User-Agent': UA, 'Referer': BASE + '/' } }), 25000)
    .then(function (r) {
      if (!r || !r.ok) throw new Error('HTTP ' + (r ? r.status : '?') + ' ' + url);
      return r.body;
    })
    .catch(function (e) {
      // atv.com.tr's F5 wall 403s intermittently per-request (verified
      // 2026-12-22: same URL alternates 403/200); retry 403/429/5xx and
      // network errors a couple of times before giving up.
      var msg = String(e && e.message);
      var retryable = !/^HTTP /.test(msg) || /^HTTP (403|429|5\d\d)/.test(msg);
      if (attempt < 2 && retryable) {
        return delay(600 * (attempt + 1)).then(function () {
          return fetchText(url, attempt + 1);
        });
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
function titleCase(s) {
  // Card titles are ALL-CAPS Turkish; soften for display.
  return String(s || '').toLowerCase().replace(/(^|\s)(\S)/g, function (m, sp, ch) {
    return sp + ch.toUpperCase();
  });
}
function og(html, prop) {
  var m = new RegExp('property="og:' + prop + '" content="([^"]*)"').exec(html);
  return m ? cleanText(m[1]) : '';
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
  var re = /<a[^>]+href="\/([a-z0-9-]+)"[^>]*>([\s\S]*?)<\/a>/g;
  var m;
  while ((m = re.exec(html)) !== null) {
    var slug = m[1];
    if (SKIP[slug] || into[slug]) continue;
    var img = /(?:src|data-src)="([^"]+)"/.exec(m[2]);
    if (!img) continue;
    var title = cleanText(m[2])
      .replace(/^İZLE\s+/i, '')
      .replace(/\s+(Pazartesi|Salı|Çarşamba|Perşembe|Cuma|Cumartesi|Pazar)\s*-\s*\d{1,2}:\d{2}$/i, '');
    if (!title || title.length > 80) continue;
    into[slug] = { slug: slug, title: titleCase(title), cover: decodeEntities(img[1]) };
  }
  return into;
}
function catalog() {
  if (catalogCache) return Promise.resolve(catalogCache);
  var pages = ['/diziler', '/eski-diziler'];
  return Promise.all(pages.map(function (p) {
    return fetchText(BASE + p).catch(function () { return ''; });
  })).then(function (htmls) {
    var into = {};
    for (var i = 0; i < htmls.length; i++) parseCatalog(htmls[i], into);
    var out = [];
    for (var slug in into) out.push(into[slug]);
    if (!out.length) throw new Error('ATV: catalog empty');
    catalogCache = out;
    return out;
  });
}
function showItem(s) {
  return {
    id: s.slug, title: s.title, type: 'movie',
    url: 'atv://show/' + s.slug, cover: s.cover || null
  };
}
function getInfo() {
  return {
    name: 'ATV', lang: 'tr', baseUrl: BASE,
    logo: 'https://www.atv.com.tr/favicon.ico',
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
      rows.push({ title: 'Klasikler', items: list.slice(80, 160).map(showItem) });
    }
    return rows;
  });
}
function search(query, page, opts) {
  return catalog().then(function (list) { return searchCatalog(list, query, showItem); });
}
function parseUrl(url) {
  var m = /^atv:\/\/(show|ep)\/(.+)$/.exec(String(url || ''));
  if (!m) throw new Error('ATV: bad url ' + url);
  return { kind: m[1], rest: m[2] };
}
function getDetail(url, opts) {
  var p = parseUrl(url);
  var slug = p.rest.split('/')[0];
  return fetchText(BASE + '/' + slug).then(function (h) {
    var title = og(h, 'title').replace(/\s*\|.*$/, '');
    return {
      id: slug, title: title || slug,
      url: 'atv://show/' + slug,
      type: 'movie', cover: og(h, 'image') || null,
      description: og(h, 'description'), year: null
    };
  });
}
function getEpisodes(url, opts) {
  var p = parseUrl(url);
  var slug = p.rest.split('/')[0];
  return fetchText(BASE + '/' + slug + '/bolumler').then(function (h) {
    var re = new RegExp('href="/' + slug + '/(\\d+)-bolum/izle"', 'g');
    var into = {};
    var m;
    while ((m = re.exec(h)) !== null) {
      var num = parseInt(m[1], 10);
      if (into[num]) continue;
      into[num] = {
        id: slug + '-' + num,
        number: num,
        title: num + '. Bolum',
        url: 'atv://ep/' + slug + '/' + num
      };
    }
    var out = [];
    for (var k in into) out.push(into[k]);
    if (!out.length) throw new Error('ATV: no episodes for ' + slug);
    out.sort(function (a, b) { return a.number - b.number; });
    return out;
  });
}
function getVideoSources(episodeUrl) {
  var p = parseUrl(episodeUrl);
  if (p.kind !== 'ep') throw new Error('ATV: not an episode url');
  var parts = p.rest.split('/');
  var pageUrl = BASE + '/' + parts[0] + '/' + parts[1] + '-bolum/izle';
  return fetchText(pageUrl).then(function (h) {
    var plain = decodeEntities(h);
    var m = /"contentUrl":"(https:[^"]+\.mp4[^"]*)"/.exec(plain) ||
            /(https:\/\/[^\s"'\\]+\.mp4[^\s"'\\]*)/.exec(plain);
    if (m) {
      var q = /_(\d{3,4})p(?:_|$|\.)/.exec(m[1]);
      return [{
        url: m[1], label: 'ATV' + (q ? ' ' + q[1] + 'p' : ''),
        quality: q ? q[1] + 'p' : undefined,
        container: 'mp4', subtitles: []
      }];
    }
    var hls = /(https:\/\/[^\s"'\\]+\.m3u8[^\s"'\\]*)/.exec(plain);
    if (hls) {
      return [{ url: hls[1], label: 'ATV', container: 'hls', subtitles: [] }];
    }
    throw new Error('ATV: no stream on episode page (may be region or login restricted)');
  });
}
