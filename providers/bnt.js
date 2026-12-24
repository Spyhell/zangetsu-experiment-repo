// BNT (bnt.bg) - Bulgarian National Television, free, no login.
// Catalog: /bnt{1,2,3,4}/{shows,movies} SSR cards (~140 titles:
// Panorama, Brazdi, classic Bulgarian films...). Show page
// /bg/a/<slug> lists episodes as last-transmission-box slides and/or
// news-box archive cards (/news/<slug>-<id>news.html); movie pages
// carry the film directly. Stream: direct clear MP4
// (bnt.bg/f/video/o/...) in the video-js data-setup on the episode
// page. Single Bulgarian audio, no subtitles exposed by the site.
var BASE = 'https://bnt.bg';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';
var catalogCache = null;
var LANES = [
  { path: '/bnt1/shows', row: 'BNT 1 Shows' },
  { path: '/bnt1/movies', row: 'BNT 1 Movies' },
  { path: '/bnt2/shows', row: 'BNT 2 Shows' },
  { path: '/bnt2/movies', row: 'BNT 2 Movies' },
  { path: '/bnt3/shows', row: 'BNT 3 Shows' },
  { path: '/bnt3/movies', row: 'BNT 3 Movies' },
  { path: '/bnt4/shows', row: 'BNT 4 Shows' },
  { path: '/bnt4/movies', row: 'BNT 4 Movies' }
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
    .replace(/&bdquo;/g, '"').replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&ndash;|&mdash;/g, '-').replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}
function cleanText(html) {
  return decodeEntities(String(html || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
}
function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/[^a-z0-9\u0400-\u04FF ]/g, ' ')
    .replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
}
function parseCards(html, row) {
  var into = {};
  var re = /<a[^>]+href="https:\/\/bnt\.bg\/bg\/a\/([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  var m;
  while ((m = re.exec(html)) !== null) {
    var slug = m[1];
    var inner = m[2];
    var img = /<img[^>]+(?:src|data-src)="([^"]+)"/.exec(inner);
    var title = cleanText(inner);
    if (!into[slug]) into[slug] = { slug: slug, title: '', cover: '', row: row };
    if (title && !into[slug].title) into[slug].title = title;
    if (img && !into[slug].cover) into[slug].cover = decodeEntities(img[1]);
  }
  var out = [];
  for (var slug2 in into) {
    if (into[slug2].title) out.push(into[slug2]);
  }
  return out;
}
function catalog() {
  if (catalogCache) return Promise.resolve(catalogCache);
  var jobs = LANES.map(function (lane) {
    return fetchText(BASE + lane.path)
      .then(function (h) { return parseCards(h, lane.row); })
      .catch(function () { return []; });
  });
  return Promise.all(jobs).then(function (lists) {
    var seen = {};
    var out = [];
    lists.forEach(function (list) {
      list.forEach(function (item) {
        if (seen[item.slug]) return;
        seen[item.slug] = 1;
        out.push(item);
      });
    });
    if (!out.length) throw new Error('BNT: catalog empty');
    catalogCache = out;
    return out;
  });
}
function showItem(s) {
  return {
    id: s.slug, title: s.title, type: 'movie',
    url: 'bnt://show/' + s.slug, cover: s.cover || null
  };
}
function getInfo() {
  return {
    name: 'BNT', lang: 'bg', baseUrl: BASE,
    logo: 'https://bnt.bg/box/img//fav/android-icon-192x192.png',
    type: 'movie', version: '1.0.0'
  };
}
function getHome(opts) {
  return catalog().then(function (list) {
    var rows = [];
    LANES.forEach(function (lane) {
      var items = list.filter(function (s) { return s.row === lane.row; });
      if (items.length) {
        rows.push({ title: lane.row, items: items.slice(0, 60).map(showItem) });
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
      var slug = norm(s.slug.replace(/-/g, ' '));
      if (t === q || slug === q) exact.push(s);
      else if (t.indexOf(q) === 0 || slug.indexOf(q) === 0) prefix.push(s);
      else if (t.indexOf(q) >= 0 || slug.indexOf(q) >= 0) part.push(s);
    });
    return exact.concat(prefix).concat(part).slice(0, 40).map(showItem);
  });
}
function parseUrl(url) {
  var m = /^bnt:\/\/(show|ep)\/(.+)$/.exec(String(url || ''));
  if (!m) throw new Error('BNT: bad url ' + url);
  return { kind: m[1], rest: m[2] };
}
function getDetail(url, opts) {
  var p = parseUrl(url);
  var slug = p.rest.split('/')[0];
  return catalog().then(function (list) {
    var found = null;
    list.forEach(function (s) { if (s.slug === slug) found = s; });
    return fetchText(BASE + '/bg/a/' + slug).then(function (h) {
      var poster = /"poster":"([^"]+)"/.exec(h);
      var titleTag = /<title>([^<]+)<\/title>/.exec(h);
      var title = found ? found.title
        : cleanText(titleTag ? titleTag[1] : slug)
            .replace(/\s*-\s*Българска национална телевизия\s*$/, '');
      return {
        id: slug, title: title || slug,
        url: 'bnt://show/' + slug,
        type: 'movie',
        cover: (found && found.cover) || (poster ? decodeEntities(poster[1]) : null),
        description: found ? found.row : '',
        year: null
      };
    });
  });
}
function getEpisodes(url, opts) {
  var p = parseUrl(url);
  var slug = p.rest.split('/')[0];
  return fetchText(BASE + '/bg/a/' + slug).then(function (h) {
    var into = {};
    var patterns = [
      /last-transmission-box[\s\S]{0,900}?href="https:\/\/bnt\.bg\/news\/([^"]+?)-(\d+)news\.html" title="([^"]+)"/g,
      /news-box[\s\S]{0,900}?href="https:\/\/bnt\.bg\/news\/([^"]+?)-(\d+)news\.html" title="([^"]+)"/g
    ];
    patterns.forEach(function (re) {
      var m;
      while ((m = re.exec(h)) !== null) {
        if (into[m[2]]) continue;
        into[m[2]] = {
          id: m[2],
          path: m[1] + '-' + m[2],
          title: cleanText(m[3])
        };
      }
    });
    var list = [];
    for (var k in into) list.push(into[k]);
    if (!list.length) {
      // Movie / single-video page: the film itself is the episode.
      if (/https:\/\/bnt\.bg\/f\/video\/[^"]+\.mp4/.test(h)) {
        var titleTag = /<title>([^<]+)<\/title>/.exec(h);
        var title = cleanText(titleTag ? titleTag[1] : slug)
          .replace(/\s*-\s*Българска национална телевизия\s*$/, '');
        return [{ id: slug, number: 1, title: title || slug, url: 'bnt://ep/@' + slug }];
      }
      throw new Error('BNT: no episodes for ' + slug);
    }
    list.sort(function (a, b) { return parseInt(a.id, 10) - parseInt(b.id, 10); });
    return list.map(function (e, i) {
      return {
        id: e.id, number: i + 1, title: e.title,
        url: 'bnt://ep/' + e.path
      };
    });
  });
}
function getVideoSources(episodeUrl) {
  var p = parseUrl(episodeUrl);
  if (p.kind !== 'ep') throw new Error('BNT: not an episode url');
  var pageUrl = p.rest.charAt(0) === '@'
    ? BASE + '/bg/a/' + p.rest.substring(1)
    : BASE + '/news/' + p.rest + 'news.html';
  return fetchText(pageUrl).then(function (h) {
    var plain = decodeEntities(h);
    var mp4 = /"src"\s*:\s*"(https:\/\/bnt\.bg\/f\/video\/[^"]+\.mp4)"/.exec(plain) ||
              /(https:\/\/bnt\.bg\/f\/video\/[^"\s]+\.mp4)/.exec(plain);
    if (!mp4) throw new Error('BNT: no stream on episode page');
    return [{ url: mp4[1], label: 'BNT', container: 'mp4', subtitles: [] }];
  });
}
