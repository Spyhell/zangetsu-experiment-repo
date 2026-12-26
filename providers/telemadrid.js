// Telemadrid (telemadrid.es) — Madrid regional public TV (Spain).
// Catalog: SSR VideoObject cards on /television/, /programas/ and
// the home page (program episodes/clips, e.g. La noche golfa,
// Madrid directo, 120 minutos). Each card is one playable video.
// Stream: episode page carries a Brightcove embed (account
// 6416060453001); policy key is read live from the player config,
// then the Brightcove Playback API returns clear HLS (separate
// audio rendition -> master as-is) + MP4 renditions.
var BASE = 'https://www.telemadrid.es';
var UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
var bcKeyCache = {};

function getInfo() {
  return { name: 'Telemadrid', lang: 'es', baseUrl: BASE,
    logo: 'https://static.telemadrid.es/telemadrid/public/file/2026/0915/12/apple-touch-icon-telemadrid.png',
    type: 'movie', version: '1.0.0' };
}

function httpGet(url, headers, attempt) {
  var h = { 'User-Agent': UA };
  if (headers) { for (var k in headers) h[k] = headers[k]; }
  attempt = attempt || 0;
  return fetch(url, { headers: h }).then(function (r) {
    if (!r.ok) throw new Error('HTTP ' + r.status + ' for ' + url);
    return r.body;
  }).catch(function (e) {
    // Site/proxy occasionally drops the socket mid-body; retry twice.
    if (attempt < 2 && String(e && e.message).indexOf('HTTP ') !== 0) {
      return httpGet(url, headers, attempt + 1);
    }
    throw e;
  });
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(parseInt(n, 10)); })
    .replace(/\s+/g, ' ').trim();
}

function fold(s) {
  s = String(s || '').toLowerCase();
  var map = { 'à':'a','á':'a','â':'a','è':'e','é':'e','ê':'e','í':'i','ï':'i',
    'ò':'o','ó':'o','ô':'o','ú':'u','ü':'u','ç':'c','ñ':'n','’':"'",'‘':"'" };
  var out = '';
  for (var i = 0; i < s.length; i++) out += (map[s[i]] !== undefined ? map[s[i]] : s[i]);
  return out;
}

function parseCards(html, seen) {
  var items = [];
  var chunks = String(html).split('<article');
  for (var i = 0; i < chunks.length; i++) {
    var m = chunks[i].match(/<a href=?(https:\/\/www\.telemadrid\.es\/programas\/[^ >"]+\.html)"? target=_self title="([^"]+)"/);
    if (!m) continue;
    if (seen[m[1]]) continue;
    seen[m[1]] = 1;
    var thumb = chunks[i].match(/content="(https:\/\/static\.telemadrid\.es\/clip\/[^"]+)" itemprop="thumbnailUrl"/);
    var prog = m[1].match(/\/programas\/([a-z0-9-]+)\//);
    items.push({ id: m[1], title: decodeEntities(m[2]),
      url: 'telemadrid://video/' + encodeURIComponent(m[1]), type: 'movie',
      cover: thumb ? thumb[1] : undefined,
      _page: m[1], _prog: prog ? prog[1].replace(/-/g, ' ') : '' });
  }
  return items;
}

function catalog() {
  // Section pages plus known program archive pages (each mixes in
  // latest cards from other programs); dedupe by video URL.
  var pages = [
    ['television', '/television/'], ['programas', '/programas/'],
    ['programas', '/programas/2/'],
    ['programas', '/programas/la-noche-golfa/'],
    ['programas', '/programas/mejor-imposible/'],
    ['programas', '/programas/madrid-directo/'],
    ['programas', '/programas/120-minutos/'],
    ['programas', '/programas/hablamos-de-madrid/'],
    ['programas', '/programas/diario-de-la-noche/'],
    ['programas', '/programas/madrid-trabaja/'],
    ['programas', '/programas/deportes-tn/'],
    ['programas', '/programas/toros-en-telemadrid/'],
    ['home', '/']
  ];
  return Promise.all(pages.map(function (p) {
    return httpGet(BASE + p[1]).then(function (html) {
      return { key: p[0], items: parseCards(html, {}) };
    }).catch(function () { return { key: p[0], items: [] }; });
  })).then(function (parts) {
    var acc = { television: [], programas: [], home: [] }, seen = {};
    parts.forEach(function (part) {
      part.items.forEach(function (it) {
        if (seen[it._page]) return;
        seen[it._page] = 1;
        acc[part.key].push(it);
      });
    });
    return acc;
  });
}

function stripPrivate(items) {
  return items.map(function (it) {
    return { id: it.id, title: it.title, url: it.url, type: it.type, cover: it.cover };
  });
}

function getHome(opts) {
  return catalog().then(function (c) {
    var rows = [];
    if (c.television.length) rows.push({ title: 'Televisión', items: stripPrivate(c.television) });
    if (c.programas.length) rows.push({ title: 'Programas', items: stripPrivate(c.programas) });
    if (c.home.length) rows.push({ title: 'Destacados', items: stripPrivate(c.home) });
    return rows;
  });
}

function search(query, page, opts) {
  var q = fold(query).trim();
  if (!q) return Promise.resolve([]);
  return catalog().then(function (c) {
    var all = c.television.concat(c.programas).concat(c.home);
    var hits = [];
    for (var i = 0; i < all.length; i++) {
      if (fold(all[i].title).indexOf(q) !== -1 ||
          fold(all[i]._prog).indexOf(q) !== -1) hits.push(all[i]);
    }
    return stripPrivate(hits);
  });
}

function og(html, prop) {
  var m = String(html).match(new RegExp('property="og:' + prop + '" content="([^"]*)"'));
  return m ? decodeEntities(m[1]) : '';
}

function pageUrl(url) {
  if (url.indexOf('telemadrid://video/') === 0) return decodeURIComponent(url.slice(19));
  return url;
}

function getDetail(url, opts) {
  var page = pageUrl(url);
  return httpGet(page).then(function (html) {
    return { id: url, title: og(html, 'title') || 'Telemadrid', url: url,
      type: 'movie', cover: og(html, 'image') || undefined,
      description: og(html, 'description') || undefined, year: null };
  });
}

function getEpisodes(url, opts) {
  var page = pageUrl(url);
  return httpGet(page).then(function (html) {
    return [{ id: page, title: og(html, 'title') || 'Watch', url: page,
      number: 1, thumbnail: og(html, 'image') || undefined }];
  });
}

function bcSources(account, player, videoId) {
  var cfgUrl = 'https://players.brightcove.net/' + account + '/' + player + '_default/config.json';
  var keyP = bcKeyCache[cfgUrl] ? Promise.resolve(bcKeyCache[cfgUrl])
    : httpGet(cfgUrl).then(function (body) {
        var m = body.match(/BCpk[A-Za-z0-9_-]+/);
        if (!m) throw new Error('Brightcove policy key not found');
        bcKeyCache[cfgUrl] = m[0];
        return m[0];
      });
  return keyP.then(function (key) {
    return fetch('https://edge.api.brightcove.com/playback/v1/accounts/' + account + '/videos/' + videoId,
      { headers: { 'User-Agent': UA, 'Accept': 'application/json;pk=' + key } })
      .then(function (r) { return r.body; });
  }).then(function (body) {
    var data = JSON.parse(body);
    if (Array.isArray(data) && data[0] && data[0].error_code) {
      throw new Error(data[0].error_subcode === 'CLIENT_GEO'
        ? 'This video is region-restricted by the broadcaster'
        : 'Playback denied: ' + (data[0].message || data[0].error_code));
    }
    var subs = [];
    var tracks = data.text_tracks || [];
    for (var i = 0; i < tracks.length; i++) {
      if (tracks[i].srclang && tracks[i].src && /\.vtt/.test(tracks[i].src)) {
        subs.push({ url: tracks[i].src.replace(/^http:/, 'https:'),
          lang: tracks[i].srclang, label: tracks[i].label || tracks[i].srclang });
      }
    }
    var hls = null, mp4s = [];
    var sources = data.sources || [];
    for (var j = 0; j < sources.length; j++) {
      var s = sources[j];
      if (!s.src || s.src.indexOf('https:') !== 0) continue;
      if (s.type === 'application/x-mpegURL' && !hls) hls = s.src;
      if (s.container === 'MP4') mp4s.push(s);
    }
    mp4s.sort(function (a, b) { return (b.height || 0) - (a.height || 0); });
    var out = [];
    function addMp4s() {
      for (var k = 0; k < mp4s.length; k++) {
        out.push({ url: mp4s[k].src, container: 'mp4',
          quality: mp4s[k].height ? mp4s[k].height + 'p' : undefined,
          label: 'MP4' + (mp4s[k].height ? ' ' + mp4s[k].height + 'p' : ''),
          subtitles: subs.length ? subs : undefined });
      }
      return out;
    }
    if (!hls) {
      if (!mp4s.length) throw new Error('No clear stream for this video');
      return addMp4s();
    }
    // Master carries a separate audio rendition: return it as-is
    // (never expand variants, that would drop the audio). Label
    // multi-audio when more than one audio rendition exists.
    return httpGet(hls).then(function (master) {
      var langs = {}, lm, lre = /#EXT-X-MEDIA:TYPE=AUDIO[^\n]*LANGUAGE="([^"]+)"/g;
      while ((lm = lre.exec(master)) !== null) langs[lm[1]] = 1;
      var audios = Object.keys(langs).length;
      out.push({ url: hls, container: 'hls',
        label: audios > 1 ? 'Auto (HLS, multi-audio)' : 'Auto (HLS)',
        subtitles: subs.length ? subs : undefined });
      return addMp4s();
    }).catch(function () {
      out.push({ url: hls, container: 'hls', label: 'Auto (HLS)',
        subtitles: subs.length ? subs : undefined });
      return addMp4s();
    });
  });
}

function getVideoSources(episodeUrl) {
  var page = pageUrl(episodeUrl);
  return httpGet(page).then(function (html) {
    var clean = html.replace(/\\\//g, '/');
    var m = clean.match(/players\.brightcove\.net\/(\d+)\/([A-Za-z0-9]+)_default\/index\.html\?videoId=(\d+)/);
    if (!m) throw new Error('No Brightcove embed on episode page');
    return bcSources(m[1], m[2], m[3]);
  });
}
