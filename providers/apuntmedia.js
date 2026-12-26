// ApuntMedia (apuntmedia.es) — A Punt, Valencian public TV (Spain).
// Catalog: SSR cards on /pel-licules/ (films), /documentals/portada/
// (documentaries) and the program menu (programes). Program episodes
// live on /programes/<slug>/complets/ or .../programes/ subpages.
// Stream: episode page JSON-LD carries a Brightcove embed
// (account 6057955885001); policy key is read live from the player
// config, then the Brightcove Playback API returns clear HLS
// (AES-128 segments, separate audio rendition -> master as-is)
// + MP4 renditions + Valencian VTT captions when present.
var BASE = 'https://www.apuntmedia.es';
var UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
var bcKeyCache = {};

function getInfo() {
  return { name: 'À Punt', lang: 'ca', baseUrl: BASE,
    logo: 'https://static.apuntmedia.es/apunt/public/file/2021/1025/07/a-punt-17e865f.png',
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
    'ò':'o','ó':'o','ô':'o','ú':'u','ü':'u','ç':'c','ñ':'n','·':'','’':"'",'‘':"'" };
  var out = '';
  for (var i = 0; i < s.length; i++) out += (map[s[i]] !== undefined ? map[s[i]] : s[i]);
  return out;
}

function parseCards(html) {
  var items = [], seen = {};
  var chunks = String(html).split('<article');
  for (var i = 0; i < chunks.length; i++) {
    var m = chunks[i].match(/<a class="multimedia" href="?([^" >]+)"?[^>]*title="([^"]+)"/);
    if (!m) continue;
    var url = m[1];
    if (url.indexOf('http') !== 0) url = BASE + url;
    if (seen[url]) continue;
    seen[url] = 1;
    var cover = chunks[i].match(/(https:\/\/static\.apuntmedia\.es\/clip\/[^" ]+?_640w_0\.jpg)/) ||
                chunks[i].match(/(https:\/\/static\.apuntmedia\.es\/clip\/[^" ]+?\.jpg)/);
    items.push({ id: url, title: decodeEntities(m[2]),
      url: 'apunt://video/' + encodeURIComponent(url), type: 'movie',
      cover: cover ? cover[1] : undefined, _page: url });
  }
  return items;
}

function parsePrograms(html) {
  var items = [], seen = {};
  var re = /bmenu-menu-item__link" href="https:\/\/www\.apuntmedia\.es\/programes\/([a-z0-9-]+)\/"[^>]*>\s*<span class="bmenu-menu-item__separator">[^<]*<\/span>\s*([^<]*)/g;
  var m;
  while ((m = re.exec(html)) !== null) {
    var slug = m[1];
    if (seen[slug]) continue;
    seen[slug] = 1;
    var title = decodeEntities(m[2]);
    if (!title) title = slug.replace(/-/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); });
    items.push({ id: 'prog-' + slug, title: title,
      url: 'apunt://prog/' + slug, type: 'movie', _slug: slug });
  }
  return items;
}

function catalog() {
  return Promise.all([
    httpGet(BASE + '/pel-licules/').then(parseCards).catch(function () { return []; }),
    httpGet(BASE + '/documentals/portada/').then(parseCards).catch(function () { return []; }),
    httpGet(BASE + '/alacarta/programes-az/').then(parsePrograms).catch(function () { return []; })
  ]).then(function (parts) {
    return { films: parts[0], docs: parts[1], programs: parts[2] };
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
    if (c.programs.length) rows.push({ title: 'Programes', items: stripPrivate(c.programs) });
    if (c.films.length) rows.push({ title: 'Pel·lícules', items: stripPrivate(c.films) });
    if (c.docs.length) rows.push({ title: 'Documentals', items: stripPrivate(c.docs) });
    return rows;
  });
}

function search(query, page, opts) {
  var q = fold(query).trim();
  if (!q) return Promise.resolve([]);
  return catalog().then(function (c) {
    var all = c.programs.concat(c.films).concat(c.docs);
    var hits = [];
    for (var i = 0; i < all.length; i++) {
      if (fold(all[i].title).indexOf(q) !== -1 ||
          (all[i]._slug && fold(all[i]._slug.replace(/-/g, ' ')).indexOf(q) !== -1)) hits.push(all[i]);
    }
    return stripPrivate(hits);
  });
}

function og(html, prop) {
  var m = String(html).match(new RegExp('property="og:' + prop + '" content="([^"]*)"'));
  return m ? decodeEntities(m[1]) : '';
}

function pageUrl(url) {
  if (url.indexOf('apunt://video/') === 0) return decodeURIComponent(url.slice(14));
  if (url.indexOf('apunt://prog/') === 0) return BASE + '/programes/' + url.slice(13) + '/';
  return url;
}

function getDetail(url, opts) {
  var page = pageUrl(url);
  return httpGet(page).then(function (html) {
    var title = og(html, 'title').replace(/\s*-\s*À Punt\s*$/, '');
    return { id: url, title: title || 'À Punt', url: url, type: 'movie',
      cover: og(html, 'image') || undefined,
      description: og(html, 'description') || undefined, year: null };
  });
}

function getEpisodes(url, opts) {
  if (url.indexOf('apunt://prog/') !== 0) {
    var page = pageUrl(url);
    return httpGet(page).then(function (html) {
      var title = og(html, 'title').replace(/\s*-\s*À Punt\s*$/, '') || 'Watch';
      return [{ id: page, title: title, url: page, number: 1,
        thumbnail: og(html, 'image') || undefined }];
    });
  }
  var slug = url.slice(13);
  return httpGet(BASE + '/programes/' + slug + '/').then(function (html) {
    var subs = [], re = new RegExp('/programes/' + slug + '/([a-z-]+)/', 'g'), m;
    while ((m = re.exec(html)) !== null) {
      if (subs.indexOf(m[1]) === -1) subs.push(m[1]);
    }
    var order = ['complets', 'programes', 'especials', 'clips'];
    subs.sort(function (a, b) {
      var ia = order.indexOf(a), ib = order.indexOf(b);
      return (ia === -1 ? 9 : ia) - (ib === -1 ? 9 : ib);
    });
    function trySub(idx) {
      if (idx >= subs.length) return Promise.resolve(parseCards(html));
      return httpGet(BASE + '/programes/' + slug + '/' + subs[idx] + '/')
        .then(function (subHtml) {
          var cards = parseCards(subHtml);
          return cards.length ? cards : trySub(idx + 1);
        })
        .catch(function () { return trySub(idx + 1); });
    }
    return trySub(0);
  }).then(function (cards) {
    // Newest first on site; present oldest-first with stable numbers.
    cards = cards.slice().reverse();
    return cards.map(function (c, i) {
      return { id: c._page, title: c.title, url: c._page,
        number: i + 1, thumbnail: c.cover };
    });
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
