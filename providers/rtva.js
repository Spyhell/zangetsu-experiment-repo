// RTVA (rtva.ad) - Radio i Televisio d'Andorra, Andorran public
// broadcaster, free, no login. Catalog: __NEXT_DATA__ JSON on
// /a-la-carta (episode_video entries, Catalan news/magazine).
// Stream: episode page embeds clear HLS master on
// vodsg.rtva.hiway.media/vod/<id>/hls/manifest.m3u8 (separate
// audio rendition in master, so master returned as-is; segment
// Range 206 verified 2026-12-29, no Referer needed). Some
// catalog entries are radio/audio-only; those throw a plain
// error at play time and known radio slugs are filtered out.
var BASE = 'https://www.rtva.ad';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';
var catalogCache = null;
var AUDIO_SLUGS = ['avui-sera-un-bon-dia', 'les-coses-grans',
  'el-cafe-amb', 'l-editorial'];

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
  return withTimeout(fetch(url, { headers: { 'User-Agent': UA, 'Referer': BASE + '/a-la-carta' } }), 25000)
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
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ')
    .replace(/^\s+|\s+$/g, '');
}
function isAudioSlug(slug) {
  for (var i = 0; i < AUDIO_SLUGS.length; i++) {
    if (slug.indexOf(AUDIO_SLUGS[i]) >= 0) return true;
  }
  return false;
}
function collect(node, into, out) {
  if (!node || typeof node !== 'object') return;
  if (Object.prototype.toString.call(node) === '[object Array]') {
    for (var i = 0; i < node.length; i++) collect(node[i], into, out);
    return;
  }
  if (node.slug && node.title && node.type === 'episode_video' &&
      String(node.slug).indexOf('/programes/') === 0 &&
      !into[node.slug] && !isAudioSlug(String(node.slug))) {
    into[node.slug] = 1;
    out.push({
      slug: String(node.slug), title: cleanText(node.title),
      cover: node.main_image ? String(node.main_image) : ''
    });
  }
  for (var k in node) collect(node[k], into, out);
}
function catalog() {
  if (catalogCache) return Promise.resolve(catalogCache);
  return fetchText(BASE + '/a-la-carta').then(function (h) {
    var m = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(h);
    if (!m) throw new Error('RTVA: catalog data missing');
    var data = JSON.parse(m[1]);
    var out = [];
    collect(data, {}, out);
    if (!out.length) throw new Error('RTVA: catalog empty');
    catalogCache = out;
    return out;
  });
}
function videoItem(v) {
  return {
    id: v.slug.replace('/programes/', ''), title: v.title, type: 'movie',
    url: 'rtva://ep' + v.slug, cover: v.cover || null
  };
}
function getInfo() {
  return {
    name: 'RTVA', lang: 'ca', baseUrl: BASE,
    logo: 'https://mediaverse.rtva.hiway.media/image/2025/04/30/6811d43d/Logo-RTVA-web.png',
    type: 'movie', version: '1.0.0'
  };
}
function getHome(opts) {
  return catalog().then(function (list) {
    var rows = [];
    var latest = list.slice(0, 60);
    if (latest.length) rows.push({ title: 'A la carta', items: latest.map(videoItem) });
    if (list.length > 60) {
      rows.push({ title: 'More programmes', items: list.slice(60, 120).map(videoItem) });
    }
    return rows;
  });
}
function search(query, page, opts) {
  return catalog().then(function (list) {
    var q = norm(query);
    if (!q) return [];
    var exact = [], part = [];
    list.forEach(function (v) {
      var hay = norm(v.title) + ' ' + norm(v.slug.replace(/-/g, ' '));
      if (hay.indexOf(q) === 0) exact.push(v);
      else if (hay.indexOf(q) >= 0) part.push(v);
    });
    return exact.concat(part).slice(0, 40).map(videoItem);
  });
}
function parseUrl(url) {
  var m = /^rtva:\/\/ep(\/programes\/.+)$/.exec(String(url || ''));
  if (!m) throw new Error('RTVA: bad url ' + url);
  return m[1];
}
function getDetail(url, opts) {
  var path = parseUrl(url);
  return catalog().then(function (list) {
    var found = null;
    list.forEach(function (v) { if (v.slug === path) found = v; });
    var title = found ? found.title : path.replace('/programes/', '').replace(/-/g, ' ');
    var cover = found ? (found.cover || null) : null;
    return {
      id: path.replace('/programes/', ''), title: title,
      url: url, type: 'movie', cover: cover,
      description: 'RTVA (Andorra) programme episode',
      episodes: [{
        id: path.replace('/programes/', ''), title: title,
        url: url, number: 1, thumbnail: cover
      }]
    };
  }).catch(function () {
    var title = path.replace('/programes/', '').replace(/-/g, ' ');
    return {
      id: path.replace('/programes/', ''), title: title,
      url: url, type: 'movie', cover: null,
      episodes: [{
        id: path.replace('/programes/', ''), title: title,
        url: url, number: 1, thumbnail: null
      }]
    };
  });
}
function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) { return d.episodes || []; });
}
function getVideoSources(episodeUrl) {
  var path = parseUrl(episodeUrl);
  return fetchText(BASE + path).then(function (h) {
    var flat = h.replace(/\\\//g, '/');
    var m = /https:\/\/vodsg\.rtva\.hiway\.media\/vod\/\d+\/hls\/manifest\.m3u8[^" ]*/.exec(flat);
    if (!m) {
      throw new Error('RTVA: no video stream on this page (audio-only or geo-restricted)');
    }
    return [{ url: m[0], quality: '720p', label: 'HLS', container: 'hls' }];
  });
}
