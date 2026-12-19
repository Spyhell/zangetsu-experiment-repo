// ERR Jupiter (jupiter.err.ee) - Estonian public TV (ERR), free, no login.
// Catalog/search/detail via services.err.ee JSON API. Own productions are
// clear HLS (vod.err.ee, up to 1080p, restrictions drm:false/geoBlock:false);
// acquired films/series carry drm:true+geoBlock:true and are reported as
// such instead of returning an unplayable stream.
var BASE = 'https://jupiter.err.ee';
var API = 'https://services.err.ee';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';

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
function fetchJson(url) {
  return fetchText(url).then(function (t) { return JSON.parse(t); });
}
function cleanText(html) {
  return String(html || '').replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ')
    .replace(/^\s+|\s+$/g, '');
}
function coverOf(c) {
  var pools = [c.verticalPhotos, c.photos, c.horizontalPhotos, c.squarePhotos];
  for (var i = 0; i < pools.length; i++) {
    var p = pools[i];
    if (p && p.length && p[0]) {
      if (p[0].photoUrlBase) return p[0].photoUrlBase;
      if (p[0].photoUrlOriginal) return p[0].photoUrlOriginal;
      var types = p[0].photoTypes || {};
      for (var k in types) {
        if (types[k] && types[k].url) return types[k].url;
      }
    }
  }
  return null;
}
function itemOf(c) {
  return {
    id: 'content-' + c.id,
    title: cleanText(c.heading || c.subHeading || 'ERR Jupiter'),
    type: 'movie',
    url: 'errjupiter://content/' + c.id,
    cover: coverOf(c)
  };
}
function contentPage(id) {
  return fetchJson(API + '/api/v2/vodContent/getContentPageData?contentId=' + id +
    '&rootId=3905&page=jupiter').then(function (d) {
    if (!d || !d.data || !d.data.mainContent) throw new Error('ERR: no content ' + id);
    return d.data;
  });
}
function flattenEpisodes(node, out, seen) {
  if (!node || typeof node !== 'object') return;
  if (node.contents && node.contents.length) {
    for (var i = 0; i < node.contents.length; i++) {
      var c = node.contents[i];
      if (c && c.id && !seen[c.id]) {
        seen[c.id] = 1;
        out.push(c);
      }
    }
  }
  var items = node.items;
  if (items && items.length) {
    for (var j = 0; j < items.length; j++) flattenEpisodes(items[j], out, seen);
  }
}

function getInfo() {
  return {
    name: 'ERR Jupiter', lang: 'et', baseUrl: BASE,
    logo: BASE + '/assets/icons/favicon.png', type: 'movie', version: '1.0.0'
  };
}
function getHome(opts) {
  return fetchJson(API + '/api/v2/category/getByUrl?url=v-saated&domain=jupiter.err.ee&page=jupiter')
    .then(function (d) {
      var blocks = (d && d.data && d.data.category && d.data.category.frontPage) || [];
      var rows = [];
      for (var i = 0; i < blocks.length && rows.length < 6; i++) {
        var data = blocks[i].data || [];
        var items = [];
        var seen = {};
        for (var j = 0; j < data.length && items.length < 40; j++) {
          var c = data[j];
          if (!c || !c.id || seen[c.id] || c.type === 'clip') continue;
          seen[c.id] = 1;
          items.push(itemOf(c));
        }
        if (items.length) {
          rows.push({ title: cleanText(blocks[i].header) || 'Saated', items: items });
        }
      }
      if (!rows.length) throw new Error('ERR: home empty');
      return rows;
    });
}
function search(query, page, opts) {
  var q = String(query || '').replace(/^\s+|\s+$/g, '');
  if (!q) return Promise.resolve([]);
  var options = JSON.stringify({
    phrase: q, page: page || 1, limit: 30, searchTypes: ['video']
  });
  return fetchJson(API + '/api/search/getVodContents2/?type=jupiter&options=' +
    encodeURIComponent(options)).then(function (d) {
    var contents = (d && d.video && d.video.contents) || [];
    var out = [];
    var seen = {};
    for (var i = 0; i < contents.length; i++) {
      var c = contents[i];
      if (!c || !c.id || seen[c.id]) continue;
      seen[c.id] = 1;
      out.push(itemOf(c));
    }
    return out;
  });
}
function parseUrl(url) {
  var m = /^errjupiter:\/\/content\/(\d+)$/.exec(String(url || ''));
  if (!m) throw new Error('ERR: bad url ' + url);
  return m[1];
}
function getDetail(url, opts) {
  var id = parseUrl(url);
  return contentPage(id).then(function (d) {
    var mc = d.mainContent;
    var root = mc.rootContent || {};
    return {
      id: 'content-' + id,
      title: cleanText(root.heading || mc.heading || 'ERR Jupiter'),
      url: url, type: 'movie',
      cover: coverOf(mc),
      description: cleanText(root.lead || mc.lead || ''),
      year: mc.year != null && mc.year !== '' ? String(mc.year) : null
    };
  });
}
function getEpisodes(url, opts) {
  var id = parseUrl(url);
  return contentPage(id).then(function (d) {
    var list = [];
    flattenEpisodes(d.seasonList, list, {});
    if (!list.length) list = [d.mainContent];
    var out = [];
    for (var i = 0; i < list.length && out.length < 100; i++) {
      var c = list[i];
      out.push({
        id: String(c.id),
        number: typeof c.episode === 'number' && c.episode > 0 ? c.episode : i + 1,
        title: cleanText(c.heading || 'Episode ' + (i + 1)),
        url: 'errjupiter://content/' + c.id,
        thumbnail: coverOf(c)
      });
    }
    if (!out.length) throw new Error('ERR: no episodes');
    return out;
  });
}
function abs(u) {
  u = String(u || '');
  if (u.indexOf('//') === 0) return 'https:' + u;
  return u;
}
function getVideoSources(episodeUrl) {
  var id = parseUrl(episodeUrl);
  return contentPage(id).then(function (d) {
    var medias = d.mainContent.medias || [];
    var jobs = [];
    var restricted = false;
    for (var i = 0; i < medias.length; i++) {
      var m = medias[i];
      if (!m || m.type !== 'video' || !m.src) continue;
      var r = m.restrictions || {};
      if (r.drm || r.geoBlock) { restricted = true; continue; }
      var subs = [];
      var sl = m.subtitles || [];
      for (var s = 0; s < sl.length; s++) {
        if (sl[s] && sl[s].src) {
          subs.push({
            url: abs(sl[s].src),
            lang: String(sl[s].srclang || 'et').toLowerCase(),
            label: cleanText(sl[s].name) || 'Eesti'
          });
        }
      }
      if (m.src.hls) {
        jobs.push(masterSource(abs(m.src.hls), subs));
      }
      if (m.src.file && String(m.src.file).indexOf('.mp4') >= 0) {
        jobs.push(Promise.resolve([{
          url: abs(m.src.file), label: 'ERR MP4', container: 'mp4', subtitles: subs
        }]));
      }
    }
    if (!jobs.length) {
      throw new Error(restricted
        ? 'ERR: title is DRM/geo-restricted (Estonia only)'
        : 'ERR: no stream available');
    }
    return Promise.all(jobs).then(function (lists) {
      var out = [];
      for (var j = 0; j < lists.length; j++) out = out.concat(lists[j]);
      if (!out.length) throw new Error('ERR: no playable sources');
      return out;
    });
  });
}
// Master playlist carries separate audio renditions, so return the master
// itself (not bare variants, which would be video-only) and label any
// multi-audio tracks it exposes.
function masterSource(masterUrl, subs) {
  return fetchText(masterUrl).then(function (pl) {
    var names = [];
    var re = /#EXT-X-MEDIA:TYPE=AUDIO[^\n]*NAME="([^"]+)"/g;
    var m;
    while ((m = re.exec(pl)) !== null) {
      if (names.indexOf(m[1]) < 0) names.push(m[1]);
    }
    var label = 'ERR HLS';
    if (names.length > 1) label += ' (multi-audio: ' + names.join('/') + ')';
    var heights = [];
    var re2 = /RESOLUTION=\d+x(\d+)/g;
    while ((m = re2.exec(pl)) !== null) heights.push(parseInt(m[1], 10));
    heights.sort(function (a, b) { return b - a; });
    return [{
      url: masterUrl, label: label, container: 'hls', subtitles: subs,
      quality: heights.length ? heights[0] + 'p' : undefined
    }];
  }).catch(function () {
    return [{ url: masterUrl, label: 'ERR HLS', container: 'hls', subtitles: subs }];
  });
}
