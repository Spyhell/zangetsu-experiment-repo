// Al Jazeera (aljazeera.com/videos) - English news/documentary
// shows (Fault Lines, 101 East, Inside Story, Witness...), free,
// no login. Catalog: SSR show links on /videos/ + sub-catalogs.
// Episodes: /video/<show>/YYYY/MM/DD/<slug> cards on the show page.
// Stream: episode-page JSON-LD embedUrl -> Brightcove account/player
// + videoId; policy key scraped live from the player index.min.js,
// then edge.api.brightcove.com playback API -> clear HLS master
// (muxed audio verified; master returned as-is if separate audio
// renditions ever appear) + progressive MP4 renditions + VTT
// captions (en-GB) as subtitles.
var BASE = 'https://www.aljazeera.com';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';
var catalogCache = null;
var policyKeyCache = {};
var CATALOG_PAGES = [
  { path: '/videos/', row: 'Al Jazeera Shows' },
  { path: '/videos/tv-shows/', row: 'TV Shows' },
  { path: '/videos/documentary/', row: 'Documentaries' },
  { path: '/videos/digital-series/', row: 'Digital Series' }
];

function withTimeout(p, ms) {
  if (typeof setTimeout !== 'function' || typeof clearTimeout !== 'function') return p;
  return new Promise(function (resolve, reject) {
    var t = setTimeout(function () { reject(new Error('timeout')); }, ms);
    p.then(function (v) { clearTimeout(t); resolve(v); },
           function (e) { clearTimeout(t); reject(e); });
  });
}
function fetchText(url, headers, attempt) {
  attempt = attempt || 0;
  var h = { 'User-Agent': UA, 'Referer': BASE + '/videos/' };
  if (headers) { for (var k in headers) h[k] = headers[k]; }
  return withTimeout(fetch(url, { headers: h }), 25000)
    .then(function (r) {
      if (!r || !r.ok) throw new Error('HTTP ' + (r ? r.status : '?') + ' ' + url);
      return r.body;
    })
    .catch(function (e) {
      if (attempt < 1 && !/^HTTP 4/.test(String(e && e.message))) {
        return fetchText(url, headers, attempt + 1);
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
function titleize(slug) {
  return slug.replace(/-\d+$/, '').split('-').map(function (w) {
    return w ? w.charAt(0).toUpperCase() + w.substring(1) : w;
  }).join(' ');
}
function og(html, prop) {
  var m = new RegExp('property="og:' + prop + '" content="([^"]*)"').exec(html);
  return m ? cleanText(m[1]) : '';
}
function parseShows(html, row) {
  var into = {};
  var re = /<a[^>]+href="\/video\/([a-z0-9][a-z0-9-]*)\/"[^>]*>([\s\S]*?)<\/a>/g;
  var m;
  while ((m = re.exec(html)) !== null) {
    var slug = m[1];
    if (into[slug]) continue;
    var title = cleanText(m[2]);
    // Anchor text is the show name on program-source links; episode
    // cards reuse the show href with long titles, so prefer short
    // text and fall back to the slug.
    if (!title || title.length > 40) title = titleize(slug);
    into[slug] = { slug: slug, title: title, row: row, cover: '' };
  }
  // Covers: playlist-item article img sits next to the show link.
  var artRe = /<article[^>]*>([\s\S]*?)<\/article>/g;
  while ((m = artRe.exec(html)) !== null) {
    var block = m[1];
    var showM = /href="\/video\/([a-z0-9][a-z0-9-]*)\/"/.exec(block);
    var imgM = /<img[^>]+src="([^"]+)"/.exec(block);
    if (showM && imgM && into[showM[1]] && !into[showM[1]].cover) {
      var src = decodeEntities(imgM[1]);
      into[showM[1]].cover = src.indexOf('http') === 0 ? src : BASE + src;
    }
  }
  var out = [];
  for (var slug2 in into) out.push(into[slug2]);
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
        if (seen[item.slug]) return;
        seen[item.slug] = 1;
        out.push(item);
      });
    });
    if (!out.length) throw new Error('Al Jazeera: catalog empty');
    catalogCache = out;
    return out;
  });
}
function showItem(s) {
  return {
    id: s.slug, title: s.title, type: 'movie',
    url: 'aljazeera://show/' + s.slug, cover: s.cover || null
  };
}
function getInfo() {
  return {
    name: 'Al Jazeera', lang: 'en', baseUrl: BASE,
    logo: 'https://www.aljazeera.com/favicon.ico',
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
      var slug = norm(s.slug.replace(/-/g, ' '));
      if (t === q || slug === q) exact.push(s);
      else if (t.indexOf(q) === 0 || slug.indexOf(q) === 0) prefix.push(s);
      else if (t.indexOf(q) >= 0 || slug.indexOf(q) >= 0) part.push(s);
    });
    return exact.concat(prefix).concat(part).slice(0, 40).map(showItem);
  });
}
function parseUrl(url) {
  var m = /^aljazeera:\/\/(show|ep)\/(.+)$/.exec(String(url || ''));
  if (!m) throw new Error('Al Jazeera: bad url ' + url);
  return { kind: m[1], rest: m[2] };
}
function getDetail(url, opts) {
  var p = parseUrl(url);
  var slug = p.rest.split('/')[0];
  return fetchText(BASE + '/video/' + slug + '/').then(function (h) {
    var title = og(h, 'title').replace(/\s*\|\s*Video\s*\|\s*Al Jazeera\s*$/, '');
    return {
      id: slug, title: title || titleize(slug),
      url: 'aljazeera://show/' + slug,
      type: 'movie', cover: og(h, 'image') || null,
      description: og(h, 'description'), year: null
    };
  });
}
function getEpisodes(url, opts) {
  var p = parseUrl(url);
  var slug = p.rest.split('/')[0];
  return fetchText(BASE + '/video/' + slug + '/').then(function (h) {
    var into = {};
    var re = /<h3 class="gc__title"><a[^>]+href="(\/video\/[^"]+?\/(\d{4})\/(\d{1,2})\/(\d{1,2})\/[^"]+)"[^>]*>([\s\S]*?)<\/a><\/h3>/g;
    var m;
    while ((m = re.exec(h)) !== null) {
      if (into[m[1]]) continue;
      into[m[1]] = {
        path: m[1],
        date: m[2] + '-' + ('0' + m[3]).slice(-2) + '-' + ('0' + m[4]).slice(-2),
        title: cleanText(m[5])
      };
    }
    var list = [];
    for (var k in into) list.push(into[k]);
    if (!list.length) throw new Error('Al Jazeera: no episodes for ' + slug);
    list.sort(function (a, b) {
      return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0);
    });
    return list.map(function (e, i) {
      return {
        id: e.path, number: i + 1,
        title: e.title + ' (' + e.date + ')',
        url: 'aljazeera://ep' + e.path
      };
    });
  });
}
function policyKey(account, player) {
  var cacheKey = account + '/' + player;
  if (policyKeyCache[cacheKey]) return Promise.resolve(policyKeyCache[cacheKey]);
  var url = 'https://players.brightcove.net/' + account + '/' + player +
            '_default/index.min.js';
  return fetchText(url).then(function (js) {
    var m = /BCpk[A-Za-z0-9_-]+/.exec(js);
    if (!m) throw new Error('Al Jazeera: policy key not found');
    policyKeyCache[cacheKey] = m[0];
    return m[0];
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
            url: (next.indexOf('http') === 0 ? next : base + next).replace(/^http:\/\//, 'https://'),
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
  if (p.kind !== 'ep') throw new Error('Al Jazeera: not an episode url');
  return fetchText(BASE + '/' + p.rest).then(function (h) {
    var embed = /players\.brightcove\.net\/(\d+)\/([A-Za-z0-9]+)_default\/index\.html\?videoId=(\d+)/
      .exec(decodeEntities(h));
    if (!embed) throw new Error('Al Jazeera: no Brightcove embed on episode page');
    var account = embed[1], player = embed[2], videoId = embed[3];
    return policyKey(account, player).then(function (pk) {
      var api = 'https://edge.api.brightcove.com/playback/v1/accounts/' +
                account + '/videos/' + videoId;
      return fetchText(api, { 'Accept': 'application/json;pk=' + pk });
    }).then(function (body) {
      var data = JSON.parse(body);
      var subtitles = [];
      (data.text_tracks || []).forEach(function (t) {
        if (t.kind !== 'captions' && t.kind !== 'subtitles') return;
        var src = t.src || '';
        if (src.indexOf('http://') === 0) src = 'https://' + src.substring(7);
        if (!src) return;
        subtitles.push({
          url: src,
          lang: t.srclang || 'en',
          label: t.label || t.srclang || 'English'
        });
      });
      var hls = null;
      var mp4s = [];
      (data.sources || []).forEach(function (s) {
        if (!s.src || s.src.indexOf('https://') !== 0) return;
        if (s.type === 'application/x-mpegURL' && !hls) hls = s.src;
        if (s.container === 'MP4') mp4s.push(s);
      });
      mp4s.sort(function (a, b) { return (b.height || 0) - (a.height || 0); });
      var mp4Streams = mp4s.map(function (s) {
        return {
          url: s.src,
          quality: s.height ? s.height + 'p' : undefined,
          label: 'Al Jazeera MP4' + (s.height ? ' ' + s.height + 'p' : ''),
          container: 'mp4', subtitles: subtitles
        };
      });
      if (hls) {
        return expandHls(hls, 'Al Jazeera', subtitles).then(function (streams) {
          return streams.concat(mp4Streams);
        });
      }
      if (mp4Streams.length) return mp4Streams;
      throw new Error('Al Jazeera: no playable sources (may be region restricted)');
    });
  });
}
