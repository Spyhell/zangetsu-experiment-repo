// RTPA (rtpa.es) — Radiotelevisión del Principado de Asturias (Spain).
// Catalog: SSR program cards on /tpa-programas (~447 programs,
// data-enalacarta=1 = on-demand available). Episodes + streams:
// JSON API /api/muestra_json_vod.php?id_programa=<id>&fin=1000;
// each VOD carries a tokenized clear HLS master in its `url` field.
// Newest ~6 tokens have empty host_allow (no Referer; segment Range
// 206 verified 2026-12-26), older ones are host_allow rtpa.es, so
// every source carries a Referer header. Episodes capped at the
// 50 most recent (fin=50; fin=1000 payload is ~2 MB).
var BASE = 'https://www.rtpa.es';
var UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

function getInfo() {
  return { name: 'RTPA', lang: 'es', baseUrl: BASE,
    logo: 'https://www.rtpa.es/favicon.ico',
    type: 'movie', version: '1.0.0' };
}

function httpGet(url, attempt, extraHeaders) {
  attempt = attempt || 0;
  var headers = { 'User-Agent': UA };
  if (extraHeaders) { for (var k in extraHeaders) headers[k] = extraHeaders[k]; }
  return fetch(url, { headers: headers }).then(function (r) {
    if (!r.ok) throw new Error('HTTP ' + r.status + ' for ' + url);
    return r.body;
  }).catch(function (e) {
    if (attempt < 2 && String(e && e.message).indexOf('HTTP ') !== 0) {
      return httpGet(url, attempt + 1, extraHeaders);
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
  var map = { 'à':'a','á':'a','è':'e','é':'e','í':'i','ï':'i','ò':'o','ó':'o',
    'ú':'u','ü':'u','ç':'c','ñ':'n','’':"'",'‘':"'" };
  var out = '';
  for (var i = 0; i < s.length; i++) out += (map[s[i]] !== undefined ? map[s[i]] : s[i]);
  return out;
}

function parseCatalog(html) {
  var items = [], seen = {};
  // <article class="program-card" x-data="{ programUrl:
  // './tpa-programa-todos:<Title>_<id>.html', ...}" data-enalacarta="1"
  // ... <img src="https://www.rtpa.es/fotos//..." alt="Ver el detalle de X">
  var chunks = String(html).split('<article class="program-card"');
  for (var i = 1; i < chunks.length; i++) {
    var c = chunks[i];
    var m = c.match(/programUrl: '\.\/tpa-programa-todos:(.+?)_(\d+)\.html'/);
    if (!m) continue;
    if (c.indexOf('data-enalacarta="1"') === -1) continue;
    var id = m[2];
    if (seen[id]) continue;
    seen[id] = 1;
    var img = c.match(/<img src="(https:\/\/www\.rtpa\.es\/fotos\/[^"]+)"/);
    items.push({ id: 'prog-' + id, title: decodeEntities(m[1]),
      url: 'rtpa://prog/' + id, type: 'movie',
      cover: img ? img[1] : undefined, _pid: id });
  }
  return items;
}

function catalog() {
  return httpGet(BASE + '/tpa-programas').then(parseCatalog);
}

function stripPrivate(items) {
  return items.map(function (it) {
    return { id: it.id, title: it.title, url: it.url, type: it.type, cover: it.cover };
  });
}

function getHome(opts) {
  return catalog().then(function (items) {
    var rows = [];
    // Current-season programs first (data-actual order is site order);
    // keep it simple: first 40 as highlights, then the full A-Z list.
    if (items.length) rows.push({ title: 'Programas', items: stripPrivate(items.slice(0, 40)) });
    if (items.length > 40) rows.push({ title: 'Todos los programas', items: stripPrivate(items) });
    return rows;
  });
}

function search(query, page, opts) {
  var q = fold(query).trim();
  if (!q) return Promise.resolve([]);
  return catalog().then(function (items) {
    var hits = [];
    for (var i = 0; i < items.length; i++) {
      if (fold(items[i].title).indexOf(q) !== -1) hits.push(items[i]);
    }
    return stripPrivate(hits);
  });
}

function progIdOf(url) {
  var m = String(url).match(/(\d+)$/);
  return m ? m[1] : '';
}

function vodList(pid, fin) {
  var url = BASE + '/api/muestra_json_vod.php?desde_web=yes&id_programa=' + pid + '&fin=' + (fin || 1000);
  return httpGet(url).then(function (body) {
    var data = JSON.parse(body);
    var vods = (data && data.VOD) || [];
    return vods.filter(function (v) {
      return String(v.titulo_original || '').toLowerCase().indexOf('vertical') === -1;
    });
  });
}

function getDetail(url, opts) {
  var pid = progIdOf(url);
  return vodList(pid, 5).then(function (vods) {
    var v = vods[0] || {};
    return { id: url, title: decodeEntities(v.nombre_programa || 'RTPA'),
      url: url, type: 'movie',
      cover: v.url_imagen || undefined,
      description: decodeEntities(v.sinopsis || '') || undefined, year: null };
  });
}

function getEpisodes(url, opts) {
  var pid = progIdOf(url);
  return vodList(pid, 50).then(function (vods) {
    if (!vods.length) throw new Error('No on-demand episodes for program ' + pid);
    // API returns newest first; present oldest-first. Episode URL is
    // self-contained: program id + generated video id, re-resolved
    // fresh in getVideoSources (stream token expires).
    var eps = vods.slice().reverse().map(function (v, i) {
      var title = decodeEntities((v.nombre_programa || '') + ' ' + (v.titulo || ''));
      var num = parseInt(v.capitulo, 10);
      return { id: String(v.id_generado), title: title || ('Episode ' + (i + 1)),
        url: 'rtpa://vod/' + pid + '/' + v.id_generado,
        number: isNaN(num) ? i + 1 : num,
        thumbnail: v.url_imagen || undefined };
    });
    return eps;
  });
}

function getVideoSources(episodeUrl) {
  var m = String(episodeUrl).match(/^rtpa:\/\/vod\/(\d+)\/(\d+)$/);
  if (!m) throw new Error('Bad RTPA episode url: ' + episodeUrl);
  return vodList(m[1], 50).then(function (vods) {
    var v = null;
    for (var i = 0; i < vods.length; i++) {
      if (String(vods[i].id_generado) === m[2]) { v = vods[i]; break; }
    }
    if (!v && vods.length) v = vods[0];
    if (!v || !v.url) throw new Error('No stream URL for this episode');
    // `url` token has empty host_allow (no Referer). Master is muxed
    // (avc1+mp4a in variants, no separate audio rendition sampled);
    // still check for multiple audio languages before labeling.
    return httpGet(v.url, 0, { 'Referer': BASE + '/' }).then(function (master) {
      var langs = {}, lm, lre = /#EXT-X-MEDIA:TYPE=AUDIO[^\n]*LANGUAGE="([^"]+)"/g;
      while ((lm = lre.exec(master)) !== null) langs[lm[1]] = 1;
      var audios = Object.keys(langs).length;
      var out = [{ url: v.url, container: 'hls',
        label: audios > 1 ? 'Auto (HLS, multi-audio)' : 'Auto (HLS)',
        headers: { 'Referer': BASE + '/' } }];
      var vre = /#EXT-X-STREAM-INF:[^\n]*RESOLUTION=\d+x(\d+)[^\n]*\n(https?:\/\/[^\s]+)/g, vm;
      var variants = [];
      while ((vm = vre.exec(master)) !== null) {
        variants.push({ h: parseInt(vm[1], 10), url: vm[2] });
      }
      variants.sort(function (a, b) { return b.h - a.h; });
      for (var j = 0; j < variants.length; j++) {
        out.push({ url: variants[j].url, container: 'hls',
          quality: variants[j].h + 'p', label: 'HLS ' + variants[j].h + 'p',
          headers: { 'Referer': BASE + '/' } });
      }
      return out;
    }).catch(function () {
      return [{ url: v.url, container: 'hls', label: 'Auto (HLS)',
        headers: { 'Referer': BASE + '/' } }];
    });
  });
}
