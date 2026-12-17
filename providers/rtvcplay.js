// RTVCPlay (rtvcplay.co) — Colombian public TV (RTVC / Senal Colombia),
// free, no login. Catalog API: cms.rtvcplay.co/api/v1/taxonomy_term/
// categories/<id> (contents[]), production detail /api/v1/node/
// production/<id> (widgets seasonList chapters; unitary movies carry
// resource.video.assetid), episode /api/v1/node/video/<id> ->
// base_url_hls clear Wowza HLS (smil:<assetid>.smil/playlist.m3u8,
// variants 250k-5M, no DRM; master->variant->segment verified).
// Note: productions carry geoblocking [{value:'co'}] metadata, but the
// HLS CDN serves clear from non-CO IPs (VM-verified); India unverified.
var CMS = 'https://cms.rtvcplay.co';
var BASE = 'https://rtvcplay.co';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';
var CATS = [
  { id: 4073, title: 'Peliculas de ficcion' },
  { id: 7, title: 'Series de ficcion' },
  { id: 4, title: 'Peliculas documentales' },
  { id: 6, title: 'Series documentales' },
  { id: 4982, title: 'Franja Memoria' },
  { id: 4417, title: 'Innovadores' }
];
var catalogCache = null;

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
  return withTimeout(fetch(url, { headers: { 'User-Agent': UA, 'Accept': 'application/json',
                                             'Referer': BASE + '/' } }), 25000)
    .then(function (r) {
      if (!r || !r.ok) throw new Error('HTTP ' + (r ? r.status : '?') + ' ' + url);
      return r.body;
    })
    .catch(function (e) {
      if (attempt < 2 && !/^HTTP 4/.test(String(e && e.message))) {
        return fetchText(url, attempt + 1);
      }
      throw e;
    });
}
function fetchJson(url) {
  return fetchText(url).then(function (t) { return JSON.parse(t); });
}
function stripTags(s) {
  return String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}
function coverOf(c) {
  try {
    if (c.image && c.image.poster && c.image.poster.path) return c.image.poster.path;
    if (c.image && c.image.cover && c.image.cover.path) return c.image.cover.path;
  } catch (e) {}
  return null;
}
function toItem(c) {
  return { id: String(c.id), title: stripTags(c.title) || 'RTVCPlay',
           url: 'rtvc://production/' + c.id, type: 'movie', cover: coverOf(c) };
}
function category(id) {
  return fetchJson(CMS + '/api/v1/taxonomy_term/categories/' + id)
    .then(function (d) { return (d && d.contents) || []; });
}
function catalog() {
  if (catalogCache) return Promise.resolve(catalogCache);
  var jobs = [];
  for (var i = 0; i < CATS.length; i++) jobs.push(category(CATS[i].id));
  return Promise.all(jobs).then(function (lists) {
    catalogCache = lists;
    return lists;
  });
}

function getInfo() {
  return { name: 'RTVCPlay', lang: 'es', baseUrl: BASE,
           logo: 'https://rtvcplay-v2.s3-accelerate.amazonaws.com/s3fs-public/2021-06/rtvcplay.jpeg',
           type: 'movie', version: '1.0.0' };
}
function getHome(opts) {
  return catalog().then(function (lists) {
    var rows = [];
    for (var i = 0; i < CATS.length; i++) {
      var items = [];
      var list = lists[i] || [];
      for (var j = 0; j < list.length && items.length < 40; j++) items.push(toItem(list[j]));
      if (items.length) rows.push({ title: CATS[i].title, items: items });
    }
    return rows;
  });
}
function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/[áàä]/g, 'a').replace(/[éèë]/g, 'e').replace(/[íìï]/g, 'i')
    .replace(/[óòö]/g, 'o').replace(/[úùü]/g, 'u').replace(/ñ/g, 'n');
}
function search(query, page, opts) {
  var q = norm(query).trim();
  return catalog().then(function (lists) {
    var out = [], seen = {};
    for (var i = 0; i < lists.length; i++) {
      var list = lists[i] || [];
      for (var j = 0; j < list.length; j++) {
        if (seen[list[j].id]) continue;
        if (norm(list[j].title).indexOf(q) !== -1) {
          seen[list[j].id] = 1;
          out.push(toItem(list[j]));
          if (out.length >= 40) return out;
        }
      }
    }
    return out;
  });
}
function prodId(url) {
  var m = String(url).match(/production\/(\d+)/);
  return m ? m[1] : String(url);
}
function episodesOf(d) {
  var eps = [];
  var widgets = d.widgets || [];
  for (var i = 0; i < widgets.length; i++) {
    var w = widgets[i];
    if (!w || w.type !== 'seasonList') continue;
    var seasons = w.contents || [];
    for (var s = 0; s < seasons.length; s++) {
      var chapters = (seasons[s] && seasons[s].contents) || [];
      for (var c = 0; c < chapters.length && eps.length < 60; c++) {
        var ch = chapters[c];
        var num = parseInt(ch.chapter_number, 10);
        eps.push({
          id: String(ch.id),
          title: stripTags(ch.title) + (ch.subtitle ? ' - ' + stripTags(ch.subtitle) : ''),
          url: 'rtvc://video/' + ch.id,
          number: isNaN(num) ? eps.length + 1 : num,
          thumbnail: coverOf(ch)
        });
      }
    }
  }
  if (!eps.length && d.resource && d.resource.video && d.resource.video.assetid) {
    eps.push({ id: String(d.resource.video.assetid),
               title: stripTags(d.title) || 'Ver ahora',
               url: 'rtvc://asset/' + d.resource.video.assetid,
               number: 1 });
  }
  return eps;
}
function detailCover(d) {
  try {
    var img = d.resource && d.resource.image;
    if (img && img.cover_desktop && img.cover_desktop.path) return img.cover_desktop.path;
    if (img && img.cover_mobile && img.cover_mobile.path) return img.cover_mobile.path;
  } catch (e) {}
  return null;
}
function getDetail(url, opts) {
  var id = prodId(url);
  return fetchJson(CMS + '/api/v1/node/production/' + id).then(function (d) {
    return {
      id: String(d.id),
      title: stripTags(d.title) || 'RTVCPlay',
      url: 'rtvc://production/' + d.id,
      type: 'movie',
      cover: detailCover(d),
      description: stripTags(d.longDescription || d.description || ''),
      episodes: episodesOf(d)
    };
  });
}
function getEpisodes(url, opts) {
  var id = prodId(url);
  return fetchJson(CMS + '/api/v1/node/production/' + id)
    .then(function (d) { return episodesOf(d); });
}
function resolveUrl(base, rel) {
  if (/^https?:\/\//.test(rel)) return rel;
  if (rel.indexOf('//') === 0) return 'https:' + rel;
  var i = base.lastIndexOf('/');
  return base.slice(0, i + 1) + rel;
}
function expandMaster(master) {
  return fetchText(master).then(function (pl) {
    var sources = [];
    var lines = pl.split('\n');
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (line.indexOf('#EXT-X-STREAM-INF:') === 0) {
        var bw = line.match(/BANDWIDTH=(\d+)/);
        var res = line.match(/RESOLUTION=\d+x(\d+)/);
        var next = (lines[i + 1] || '').trim();
        if (next && next.charAt(0) !== '#') {
          var mbps = bw ? Math.round(parseInt(bw[1], 10) / 100000) / 10 : null;
          sources.push({
            url: resolveUrl(master, next),
            quality: res ? res[1] + 'p' : undefined,
            label: 'RTVCPlay' + (res ? ' ' + res[1] + 'p' : (mbps ? ' ' + mbps + ' Mbps' : '')),
            container: 'hls',
            headers: { 'Referer': BASE + '/' }
          });
        }
      }
    }
    if (!sources.length) {
      sources.push({ url: master, label: 'RTVCPlay', container: 'hls',
                     headers: { 'Referer': BASE + '/' } });
    }
    // Best first.
    sources.reverse();
    return sources;
  }).catch(function () {
    return [{ url: master, label: 'RTVCPlay', container: 'hls',
              headers: { 'Referer': BASE + '/' } }];
  });
}
function getVideoSources(episodeUrl) {
  var u = String(episodeUrl);
  var asset = u.match(/asset\/([\w-]+)/);
  if (asset) {
    return expandMaster('https://streaming.rtvc.gov.co/RTVCPlay-vod/smil:' +
                        asset[1] + '.smil/playlist.m3u8');
  }
  var vid = u.match(/video\/(\d+)/);
  if (!vid) return Promise.reject(new Error('bad episode url ' + u));
  return fetchJson(CMS + '/api/v1/node/video/' + vid[1]).then(function (d) {
    var master = d.base_url_hls ||
      (d.video && d.video.assetid
        ? 'https://streaming.rtvc.gov.co/RTVCPlay-vod/smil:' + d.video.assetid + '.smil/playlist.m3u8'
        : null);
    if (!master) throw new Error('no stream for video ' + vid[1]);
    return expandMaster(master);
  });
}
