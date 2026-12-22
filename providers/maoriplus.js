// Maori+ (maoriplus.co.nz) - Whakaata Maori (NZ public TV), free, no login.
// Catalog: home-page SSR JSON (shows + movies, ~75 titles). Detail/episodes:
// /show/<slug> and /movie/<slug> SSR JSON (seasons -> episodes with
// brightcoveId; DRM-flagged episodes skipped). Stream: Brightcove Playback
// API (public player policy key) -> clear MP4 renditions + HLS master
// (master returned as-is: audio is a separate EXT-X-MEDIA rendition, so
// variants are never exposed video-only; HLS segments are AES-128 with a
// public key URI, MP4 is clear and listed first).
var BASE = 'https://www.maoriplus.co.nz';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';
var BC_ACCOUNT = '1614493167001';
var BC_POLICY = 'BCpkADawqM1udjJrOfsrwbRGnCtsbzTuIG7vwdI0uE1-lF_MQrHzkfE6KOqZA0jO_JK8DXOHBffQJVqt4sPTqtyOdPP5jRtTejf-wIsus0mvKR8nkuCgrvjmFLooMBrVlyiCm1M4FHwZr037FeR1ExlEFGE8Ch55K88adA';
var catalogCache = null;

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
  var h = { 'User-Agent': UA, 'Referer': BASE + '/' };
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
    .replace(/[āàáâä]/g, 'a').replace(/[ēèéêë]/g, 'e')
    .replace(/[īìíîï]/g, 'i').replace(/[ōòóôö]/g, 'o')
    .replace(/[ūùúûü]/g, 'u')
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ');
}
function og(html, prop) {
  var m = new RegExp('property="og:' + prop + '" content="([^"]*)"').exec(html);
  return m ? cleanText(m[1]) : '';
}
function unescapeJson(s) {
  return String(s || '').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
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
function catalog() {
  if (catalogCache) return Promise.resolve(catalogCache);
  return fetchText(BASE + '/').then(function (h) {
    var re = /\\"title\\":\\"([^"\\]+)\\",\\"slug\\":\\"([a-z0-9-]+)\\",\\"accedoReference\\":\\"[^"\\]*\\",\\"type\\":\\"(show|movie)\\"[\s\S]{0,900}?\\"thumbnail\\":\{\\"id\\":\\"[^"\\]*\\",\\"url\\":\\"([^"\\]+)\\"/g;
    var into = {};
    var m;
    while ((m = re.exec(h)) !== null) {
      if (into[m[2]]) continue;
      var cover = unescapeJson(m[4]);
      if (cover.charAt(0) === '/') cover = BASE + cover;
      into[m[2]] = { slug: m[2], title: unescapeJson(m[1]), kind: m[3], cover: cover };
    }
    // Fallback pass without cover requirement.
    var re2 = /\\"title\\":\\"([^"\\]+)\\",\\"slug\\":\\"([a-z0-9-]+)\\",\\"accedoReference\\":\\"[^"\\]*\\",\\"type\\":\\"(show|movie)\\"/g;
    while ((m = re2.exec(h)) !== null) {
      if (into[m[2]]) continue;
      into[m[2]] = { slug: m[2], title: unescapeJson(m[1]), kind: m[3], cover: null };
    }
    var out = [];
    for (var slug in into) out.push(into[slug]);
    if (!out.length) throw new Error('Maori+: catalog empty');
    catalogCache = out;
    return out;
  });
}
function showItem(s) {
  return {
    id: s.slug, title: s.title, type: 'movie',
    url: 'maoriplus://' + s.kind + '/' + s.slug, cover: s.cover || null
  };
}
function getInfo() {
  return {
    name: 'Maori+', lang: 'mi', baseUrl: BASE,
    logo: 'https://www.maoriplus.co.nz/favicon.ico',
    type: 'movie', version: '1.0.0'
  };
}
function getHome(opts) {
  return catalog().then(function (list) {
    var shows = [], movies = [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].kind === 'movie') movies.push(list[i]); else shows.push(list[i]);
    }
    var rows = [{ title: 'Shows', items: shows.slice(0, 40).map(showItem) }];
    if (shows.length > 40) {
      rows.push({ title: 'More Shows', items: shows.slice(40, 80).map(showItem) });
    }
    if (movies.length) {
      rows.push({ title: 'Movies', items: movies.slice(0, 40).map(showItem) });
    }
    return rows;
  });
}
function search(query, page, opts) {
  return catalog().then(function (list) { return searchCatalog(list, query, showItem); });
}
function parseUrl(url) {
  var m = /^maoriplus:\/\/(show|movie|ep)\/(.+)$/.exec(String(url || ''));
  if (!m) throw new Error('Maori+: bad url ' + url);
  return { kind: m[1], rest: m[2] };
}
function getDetail(url, opts) {
  var p = parseUrl(url);
  var slug = p.rest.split('/')[0];
  var kind = p.kind === 'movie' ? 'movie' : 'show';
  return fetchText(BASE + '/' + kind + '/' + slug).then(function (h) {
    var title = og(h, 'title').replace(/^Watch\s+/, '').replace(/\s*\|.*$/, '');
    return {
      id: slug, title: title || slug,
      url: 'maoriplus://' + kind + '/' + slug,
      type: 'movie', cover: og(h, 'image') || null,
      description: og(h, 'description'), year: null
    };
  });
}
function getEpisodes(url, opts) {
  var p = parseUrl(url);
  var slug = p.rest.split('/')[0];
  var kind = p.kind === 'movie' ? 'movie' : 'show';
  return fetchText(BASE + '/' + kind + '/' + slug).then(function (h) {
    var out = [];
    var seen = {};
    var re = /\\"slug\\":\\"(episode-\d+)\\",\\"title\\":\\"([^"\\]*)\\"[\s\S]{0,700}?\\"episodeNumber\\":(\d+),\\"seasonNumber\\":(\d+)[\s\S]{0,400}?\\"brightcoveId\\":\\"(\d+)\\",\\"drmEnabled\\":(true|false)/g;
    var m;
    while ((m = re.exec(h)) !== null) {
      if (m[6] === 'true' || seen[m[5]]) continue;
      seen[m[5]] = 1;
      var season = parseInt(m[4], 10);
      var num = parseInt(m[3], 10);
      out.push({
        id: m[5],
        number: season * 1000 + num,
        title: 'S' + season + ' E' + num + (m[2] ? ' - ' + unescapeJson(m[2]) : ''),
        url: 'maoriplus://ep/' + m[5]
      });
    }
    if (!out.length && kind === 'movie') {
      var mm = /\\"video\\":\{\\"id\\":\\"[^"\\]*\\",\\"slug\\":\\"[^"\\]*\\",\\"title\\":\\"([^"\\]*)\\"[\s\S]{0,900}?\\"brightcoveId\\":\\"(\d+)\\",\\"drmEnabled\\":(true|false)/.exec(h);
      if (mm && mm[3] !== 'true') {
        out.push({
          id: mm[2], number: 1,
          title: unescapeJson(mm[1]) || 'Movie',
          url: 'maoriplus://ep/' + mm[2]
        });
      }
    }
    if (!out.length) {
      throw new Error('Maori+: no playable episodes for ' + slug +
        ' (may be DRM or region restricted)');
    }
    out.sort(function (a, b) { return a.number - b.number; });
    return out;
  });
}
function getVideoSources(episodeUrl) {
  var p = parseUrl(episodeUrl);
  if (p.kind !== 'ep') throw new Error('Maori+: not an episode url');
  var videoId = p.rest.split('/')[0];
  var api = 'https://edge.api.brightcove.com/playback/v1/accounts/' +
    BC_ACCOUNT + '/videos/' + videoId;
  return fetchText(api, { 'Accept': 'application/json;pk=' + BC_POLICY })
    .then(function (body) {
      var data = JSON.parse(body);
      var subs = [];
      var tracks = data.text_tracks || [];
      for (var i = 0; i < tracks.length; i++) {
        var t = tracks[i];
        if (t && t.src && (t.kind === 'captions' || t.kind === 'subtitles')) {
          subs.push({
            url: String(t.src).replace(/^http:/, 'https:'),
            lang: t.srclang || t.language || 'en',
            label: t.label || t.srclang || 'Subtitles'
          });
        }
      }
      var mp4s = [], hls = null;
      var sources = data.sources || [];
      for (var j = 0; j < sources.length; j++) {
        var s = sources[j];
        if (!s || !s.src || String(s.src).indexOf('https:') !== 0) continue;
        if (s.container === 'MP4') mp4s.push(s);
        else if (s.type === 'application/x-mpegURL' && !hls) hls = s;
      }
      mp4s.sort(function (a, b) { return (b.height || 0) - (a.height || 0); });
      var out = mp4s.map(function (s) {
        return {
          url: s.src,
          quality: s.height ? s.height + 'p' : undefined,
          label: 'Maori+ MP4' + (s.height ? ' ' + s.height + 'p' : ''),
          container: 'mp4', subtitles: subs
        };
      });
      if (hls) {
        out.push({
          url: hls.src, label: 'Maori+ HLS', container: 'hls', subtitles: subs
        });
      }
      if (!out.length) {
        throw new Error('Maori+: no playable stream (may be DRM or region restricted)');
      }
      return out;
    })
    .catch(function (e) {
      if (/^HTTP (401|403|404)/.test(String(e && e.message))) {
        throw new Error('Maori+: stream unavailable (may be DRM or region restricted)');
      }
      throw e;
    });
}
