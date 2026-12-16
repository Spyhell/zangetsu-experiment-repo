// RaiPlay (raiplay.it) — Italian public TV (RAI), free, no login.
// Catalog: /index.json blocks; only items WITHOUT Italy/Europe
// geoprotection are listed (nogeo lane plays worldwide).
// Detail/episodes: /programmi/<slug>.json -> ContentSet json.
// Stream: video json -> mediapolisvod relinker (output=64) -> signed
// clear HLS (multiaudio master; variants + subtitle tracks exposed).
var BASE = 'https://www.raiplay.it';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';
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
  return withTimeout(fetch(url, { headers: { 'User-Agent': UA, 'Referer': BASE + '/' } }), 25000)
    .then(function (r) {
      if (!r || !r.ok) throw new Error('HTTP ' + (r ? r.status : '?') + ' ' + url);
      return r.body;
    })
    .catch(function (e) {
      // Site intermittently closes connections; retry transient failures.
      if (attempt < 2 && !/^HTTP 4/.test(String(e && e.message))) {
        return fetchText(url, attempt + 1);
      }
      throw e;
    });
}
function fetchJson(url) {
  return fetchText(url).then(function (t) { return JSON.parse(t); });
}
function isGeo(it) {
  var r = it && it.rights_management && it.rights_management.rights &&
          it.rights_management.rights.geoprotection;
  return !!(r && (r.italy || r.europe));
}
function imgUrl(images) {
  if (!images) return null;
  var p = images.portrait || images.landscape || images.square || '';
  if (!p) return null;
  return p.indexOf('http') === 0 ? p : BASE + p;
}
function toItem(it) {
  return {
    id: String(it.path_id),
    title: String(it.name || 'RaiPlay'),
    url: String(it.path_id),
    type: 'movie',
    cover: imgUrl(it.images)
  };
}
function catalog() {
  if (catalogCache) return Promise.resolve(catalogCache);
  return fetchJson(BASE + '/index.json').then(function (d) {
    var blocks = [];
    var all = [];
    var seen = {};
    var contents = (d && d.contents) || [];
    for (var i = 0; i < contents.length; i++) {
      var b = contents[i];
      var items = [];
      var list = b.contents || [];
      for (var j = 0; j < list.length; j++) {
        var it = list[j];
        if (!it || it.type !== 'RaiPlay Programma Item' || !it.path_id || isGeo(it)) continue;
        items.push(it);
        if (!seen[it.path_id]) { seen[it.path_id] = 1; all.push(it); }
      }
      if (items.length) blocks.push({ name: String(b.name || ''), items: items });
    }
    catalogCache = { blocks: blocks, all: all };
    return catalogCache;
  });
}
function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/[àáâä]/g, 'a').replace(/[èéêë]/g, 'e').replace(/[ìíîï]/g, 'i')
    .replace(/[òóôö]/g, 'o').replace(/[ùúûü]/g, 'u').replace(/['’]/g, '');
}

function getInfo() {
  return {
    name: 'RaiPlay', lang: 'it', baseUrl: BASE,
    logo: BASE + '/favicon.ico', type: 'movie', version: '1.0.0'
  };
}
function getHome(opts) {
  var want = ['Da Non Perdere', 'Top 10 RaiPlay', 'Film', 'Serie italiane',
    'Serie internazionali', 'Documentari', 'Crime - Delitti e Misteri',
    'Intrattenimento', 'Bambini', 'Musica italiana'];
  return catalog().then(function (cat) {
    var rows = [];
    for (var i = 0; i < want.length && rows.length < 6; i++) {
      for (var j = 0; j < cat.blocks.length; j++) {
        if (cat.blocks[j].name === want[i] && cat.blocks[j].items.length >= 3) {
          var items = [];
          var seen = {};
          for (var k = 0; k < cat.blocks[j].items.length && items.length < 20; k++) {
            var it = cat.blocks[j].items[k];
            if (seen[it.path_id]) continue;
            seen[it.path_id] = 1;
            items.push(toItem(it));
          }
          rows.push({ title: want[i], items: items });
          break;
        }
      }
    }
    if (!rows.length && cat.all.length) {
      rows.push({ title: 'RaiPlay', items: cat.all.slice(0, 20).map(toItem) });
    }
    return rows;
  });
}
function search(query, page, opts) {
  var q = norm(query).trim();
  if (!q) return Promise.resolve([]);
  return catalog().then(function (cat) {
    var out = [];
    for (var i = 0; i < cat.all.length && out.length < 30; i++) {
      if (norm(cat.all[i].name).indexOf(q) !== -1) out.push(toItem(cat.all[i]));
    }
    if (out.length) return out;
    // Slug guess: /programmi/<query-without-spaces>.json
    var slug = q.replace(/[^a-z0-9]/g, '');
    if (!slug) return out;
    return fetchJson(BASE + '/programmi/' + slug + '.json').then(function (d) {
      if (d && d.name && d.path_id) {
        return [{ id: String(d.path_id), title: String(d.name),
                  url: String(d.path_id), type: 'movie', cover: null }];
      }
      return out;
    }).catch(function () { return out; });
  });
}
function programJson(url) {
  var u = String(url || '');
  if (u.indexOf('http') !== 0) u = BASE + u;
  return fetchJson(u);
}
function episodesFromProgram(d) {
  var blocks = (d && d.blocks) || [];
  var setPath = null;
  // Prefer an "Episodi" block, else first block with a set.
  for (var i = 0; i < blocks.length; i++) {
    var sets = blocks[i].sets || [];
    if (sets.length && /episodi/i.test(String(blocks[i].name || ''))) {
      setPath = sets[0].path_id; break;
    }
  }
  if (!setPath) {
    for (var j = 0; j < blocks.length; j++) {
      var s2 = blocks[j].sets || [];
      if (s2.length) { setPath = s2[0].path_id; break; }
    }
  }
  if (!setPath) {
    if (d && d.first_item_path) {
      return Promise.resolve([{
        id: String(d.first_item_path), title: String(d.first_item_play_label || d.name || 'Video'),
        url: String(d.first_item_path), number: 1
      }]);
    }
    return Promise.resolve([]);
  }
  return fetchJson(BASE + setPath).then(function (set) {
    var items = (set && set.items) || [];
    var out = [];
    for (var i = 0; i < items.length && out.length < 60; i++) {
      var it = items[i];
      if (!it || !it.path_id || isGeo(it)) continue;
      var num = parseInt(it.episode, 10);
      out.push({
        id: String(it.path_id),
        title: String(it.episode_title || it.name || ('Episodio ' + (i + 1))),
        url: String(it.path_id),
        number: isNaN(num) ? (i + 1) : num,
        thumbnail: imgUrl(it.images)
      });
    }
    return out;
  });
}
function getDetail(url, opts) {
  return programJson(url).then(function (d) {
    var info = (d && d.program_info) || {};
    return episodesFromProgram(d).then(function (eps) {
      return {
        id: String((d && d.path_id) || url),
        title: String((d && d.name) || info.name || 'RaiPlay'),
        url: String(url),
        type: 'movie',
        cover: eps.length ? (eps[0].thumbnail || null) : null,
        description: String(info.description || ''),
        year: info.year ? String(info.year) : null,
        episodes: eps
      };
    });
  });
}
function getEpisodes(url, opts) {
  return programJson(url).then(episodesFromProgram);
}
function getVideoSources(episodeUrl) {
  var u = String(episodeUrl || '');
  if (u.indexOf('http') !== 0) u = BASE + u;
  return fetchJson(u).then(function (d) {
    var contentUrl = d && d.video && d.video.content_url;
    if (!contentUrl) throw new Error('no content_url');
    var relinker = contentUrl + (contentUrl.indexOf('?') === -1 ? '?' : '&') + 'output=64';
    return fetchText(relinker).then(function (xml) {
      if (/<geoprotection>Y<\/geoprotection>/.test(xml)) {
        throw new Error('geoprotected title');
      }
      var m = xml.match(/<url type="content">\s*<!\[CDATA\[([^\]]+)\]\]>/);
      if (!m) throw new Error('relinker gave no stream');
      var master = m[1].trim();
      var subs = [];
      var sl = (d.video && (d.video.subtitleList || d.video.subtitlesArray)) || [];
      for (var i = 0; i < sl.length; i++) {
        var s = sl[i];
        var surl = s && (s.url || s.src || s.path);
        if (surl) {
          subs.push({ url: String(surl), lang: String(s.lang || s.language || 'it'),
                      label: String(s.label || s.name || 'Italiano') });
        }
      }
      // Expand master variants so quality + subtitle tracks are exposed.
      return fetchText(master).then(function (pl) {
        var q = '';
        var qi = master.indexOf('?');
        if (qi !== -1) q = master.substring(qi);
        // Strip query before finding the directory: the signed acl=
        // value itself contains '/' characters.
        var masterPath = qi !== -1 ? master.substring(0, qi) : master;
        var baseDir = masterPath.substring(0, masterPath.lastIndexOf('/') + 1);
        var lines = pl.split('\n');
        var sources = [];
        var subTracks = subs.slice();
        for (var i = 0; i < lines.length; i++) {
          var line = lines[i].trim();
          if (line.indexOf('#EXT-X-MEDIA:TYPE=SUBTITLES') === 0) {
            var um = line.match(/URI="([^"]+)"/);
            var lm = line.match(/LANGUAGE="([^"]+)"/);
            var nm = line.match(/NAME="([^"]+)"/);
            if (um) {
              subTracks.push({
                url: um[1].indexOf('http') === 0 ? um[1] : baseDir + um[1] + q,
                lang: lm ? lm[1] : 'it', label: nm ? nm[1] : 'Italiano'
              });
            }
          } else if (line.indexOf('#EXT-X-STREAM-INF') === 0) {
            var rm = line.match(/RESOLUTION=\d+x(\d+)/);
            var next = (lines[i + 1] || '').trim();
            if (next && next.charAt(0) !== '#') {
              sources.push({
                url: next.indexOf('http') === 0 ? next : baseDir + next + q,
                quality: rm ? (rm[1] + 'p') : undefined,
                label: 'RaiPlay' + (rm ? ' ' + rm[1] + 'p' : ''),
                container: 'hls',
                headers: { 'Referer': BASE + '/', 'User-Agent': UA },
                subtitles: subTracks.length ? subTracks : undefined
              });
            }
          }
        }
        if (!sources.length) {
          sources.push({ url: master, label: 'RaiPlay HLS', container: 'hls',
            headers: { 'Referer': BASE + '/', 'User-Agent': UA },
            subtitles: subTracks.length ? subTracks : undefined });
        }
        // Best quality first.
        sources.sort(function (a, b) {
          return (parseInt(b.quality, 10) || 0) - (parseInt(a.quality, 10) || 0);
        });
        return sources;
      }).catch(function () {
        return [{ url: master, label: 'RaiPlay HLS', container: 'hls',
          headers: { 'Referer': BASE + '/', 'User-Agent': UA },
          subtitles: subs.length ? subs : undefined }];
      });
    });
  });
}
