// Kanal D (kanald.com.tr) - Turkish TV (Demiroren), free, no login.
// Catalog: /diziler + /programlar + /diziler/arsiv SSR poster cards
// (slug + title + cover). Episodes: /<slug>/bolumler?page=N SSR cards
// (latest ~90 exposed, pages 1-3). Stream: episode page JSON-LD
// contentUrl -> clear HLS master (kanaldvod.duhnet.tv, muxed variants
// 360p-1080p, expanded best-first). No subtitles exposed by the site.
var BASE = 'https://www.kanald.com.tr';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';
var catalogCache = null;
var SKIP = {
  'kanal-dnin-renkli-dunyasi-ekranda-uygulamasinda': 1, 'diziler': 1,
  'programlar': 1, 'haber': 1, 'canli-yayin': 1, 'foto-galeri': 1,
  'foto-galeriler': 1, 'evde-sinema': 1, 'sinemalar': 1, 'uygulamalarimiz': 1,
  'yayin-akisi': 1, 'kunye': 1, 'iletisim': 1, 'yardim': 1, 'reklam': 1,
  'basvurular': 1, 'yemek-tarifleri': 1, 'kisisel-verilerin-korunmasi': 1,
  'dizi-fragmanlari': 1, 'uydu-frekanslari': 1
};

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
function parseCatalog(html, into) {
  var re = /href="\/([a-z0-9-]+)"[^>]*>\s*(?:<[^>]+>\s*)*<img src="([^"]+)"[^>]*alt="([^"]*)"/g;
  var m;
  while ((m = re.exec(html)) !== null) {
    var slug = m[1];
    var title = cleanText(m[3]);
    if (!title || SKIP[slug] || into[slug]) continue;
    into[slug] = { slug: slug, title: title, cover: m[2] };
  }
  return into;
}
function catalog() {
  if (catalogCache) return Promise.resolve(catalogCache);
  var pages = ['/diziler', '/programlar', '/diziler/arsiv'];
  return Promise.all(pages.map(function (p) {
    return fetchText(BASE + p).catch(function () { return ''; });
  })).then(function (htmls) {
    var into = {};
    for (var i = 0; i < htmls.length; i++) parseCatalog(htmls[i], into);
    var out = [];
    for (var slug in into) out.push(into[slug]);
    if (!out.length) throw new Error('Kanal D: catalog empty');
    catalogCache = out;
    return out;
  });
}
function showItem(s) {
  return {
    id: s.slug, title: s.title, type: 'movie',
    url: 'kanald://show/' + s.slug, cover: s.cover || null
  };
}

function getInfo() {
  return {
    name: 'Kanal D', lang: 'tr', baseUrl: BASE,
    logo: 'https://static.kanald.com.tr/images/favicon.ico',
    type: 'movie', version: '1.0.0'
  };
}
function getHome(opts) {
  return catalog().then(function (list) {
    var rows = [];
    rows.push({ title: 'Diziler ve Programlar', items: list.slice(0, 40).map(showItem) });
    if (list.length > 40) {
      rows.push({ title: 'Daha Fazla', items: list.slice(40, 80).map(showItem) });
    }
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
      if (t === q) exact.push(list[i]);
      else if (t.indexOf(q) === 0) prefix.push(list[i]);
      else if (t.indexOf(q) >= 0 || norm(list[i].slug.replace(/-/g, ' ')).indexOf(q) >= 0) part.push(list[i]);
    }
    return exact.concat(prefix).concat(part).slice(0, 40).map(showItem);
  });
}
function parseUrl(url) {
  var m = /^kanald:\/\/(show|ep)\/(.+)$/.exec(String(url || ''));
  if (!m) throw new Error('Kanal D: bad url ' + url);
  return { kind: m[1], rest: m[2] };
}
function og(html, prop) {
  var m = new RegExp('property="og:' + prop + '" content="([^"]*)"').exec(html);
  return m ? cleanText(m[1]) : '';
}
function getDetail(url, opts) {
  var p = parseUrl(url);
  var slug = p.rest.split('/')[0];
  return fetchText(BASE + '/' + slug).then(function (h) {
    var title = og(h, 'title').replace(/\s*İzle.*$/, '');
    return {
      id: slug, title: title || slug, url: 'kanald://show/' + slug,
      type: 'movie', cover: og(h, 'image') || null,
      description: og(h, 'description'), year: null
    };
  });
}
function parseEpisodes(html, slug, into) {
  var re = new RegExp('href="/' + slug + '/bolumler/([a-z0-9-]+)"', 'g');
  var m;
  while ((m = re.exec(html)) !== null) {
    var epSlug = m[1];
    if (into[epSlug]) continue;
    var num = /-(\d+)-bolum$/.exec(epSlug);
    into[epSlug] = {
      id: epSlug,
      number: num ? parseInt(num[1], 10) : 0,
      title: epSlug.replace(/-/g, ' '),
      url: 'kanald://ep/' + slug + '/' + epSlug
    };
  }
  return into;
}
function getEpisodes(url, opts) {
  var p = parseUrl(url);
  var slug = p.rest.split('/')[0];
  var urls = [1, 2, 3].map(function (n) {
    return BASE + '/' + slug + '/bolumler?page=' + n +
      '&orderby=StartDate%20desc,EpisodeNumber%20desc';
  });
  return Promise.all(urls.map(function (u) {
    return fetchText(u).catch(function () { return ''; });
  })).then(function (htmls) {
    var into = {};
    for (var i = 0; i < htmls.length; i++) parseEpisodes(htmls[i], slug, into);
    var out = [];
    for (var k in into) out.push(into[k]);
    if (!out.length) {
      // Fallback: episode links on the show page itself.
      return fetchText(BASE + '/' + slug).then(function (h) {
        var into2 = parseEpisodes(h, slug, {});
        var out2 = [];
        for (var k2 in into2) out2.push(into2[k2]);
        if (!out2.length) throw new Error('Kanal D: no episodes for ' + slug);
        return finishEpisodes(out2);
      });
    }
    return finishEpisodes(out);
  });
}
function finishEpisodes(out) {
  var max = 0;
  for (var i = 0; i < out.length; i++) {
    if (out[i].number > max) max = out[i].number;
  }
  for (var j = 0; j < out.length; j++) {
    // 'son-bolum' (latest episode) carries no number; it is the newest.
    if (!out[j].number) out[j].number = max + 1;
  }
  out.sort(function (a, b) { return a.number - b.number; });
  return out;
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
function getVideoSources(episodeUrl) {
  var p = parseUrl(episodeUrl);
  if (p.kind !== 'ep') throw new Error('Kanal D: not an episode url');
  var parts = p.rest.split('/');
  var pageUrl = BASE + '/' + parts[0] + '/bolumler/' + parts[1];
  return fetchText(pageUrl).then(function (h) {
    var m = /"contentUrl":"(https:[^"]+\.m3u8[^"]*)"/.exec(h) ||
            /(https:\/\/[^\s"'\\]+\.m3u8[^\s"'\\]*)/.exec(h);
    if (!m) {
      throw new Error('Kanal D: no stream on episode page (may be region or login restricted)');
    }
    return expandHls(m[1].replace(/&amp;/g, '&'), 'Kanal D');
  });
}
