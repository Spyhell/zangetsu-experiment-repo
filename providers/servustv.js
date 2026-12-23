// ServusTV (servustv.com) - Austrian TV (Red Bull), free, no login.
// Catalog: /de home SSR dehydrated JSON cards (~95 playable videos:
// documentaries, talk, news magazines; each card is one video).
// Stream: Red Bull play-service HLS master constructed per asset id
// (play.redbull.com/main/v1/stv/de/us/personal_computer/http/<id>.m3u8)
// - audio is a separate EXT-X-MEDIA rendition, so the master is
// returned as-is, never video-only variants (multi-audio labelled
// if more than one audio rendition ever appears).
// No subtitles exposed in the card JSON.
var BASE = 'https://www.servustv.com';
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
  return withTimeout(fetch(url, { headers: { 'User-Agent': UA, 'Referer': BASE + '/de' } }), 25000)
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
    .replace(/\\u([0-9a-fA-F]{4})/g, function (m, hex) {
      return String.fromCharCode(parseInt(hex, 16));
    })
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
    .replace(/[ä]/g, 'a').replace(/[ö]/g, 'o').replace(/[ü]/g, 'u')
    .replace(/[ß]/g, 'ss').replace(/[àáâ]/g, 'a').replace(/[èéê]/g, 'e')
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ');
}
function expandHls(masterUrl, label) {
  return fetchText(masterUrl).then(function (pl) {
    if (/#EXT-X-MEDIA:TYPE=AUDIO/.test(pl)) {
      var audio = String(pl).match(/#EXT-X-MEDIA:TYPE=AUDIO/g);
      var lbl = label + (audio && audio.length > 1 ? ' (multi-audio)' : '');
      return [{ url: masterUrl, label: lbl, container: 'hls', subtitles: [] }];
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
            url: next.indexOf('http') === 0 ? next : base + next,
            height: res ? parseInt(res[1], 10) : 0,
            bw: bw ? parseInt(bw[1], 10) : 0
          });
        }
      }
    }
    if (!variants.length) {
      return [{ url: masterUrl, label: label, container: 'hls', subtitles: [] }];
    }
    variants.sort(function (a, b) { return b.bw - a.bw; });
    return variants.map(function (v) {
      return {
        url: v.url,
        quality: v.height ? v.height + 'p' : undefined,
        label: label + (v.height ? ' ' + v.height + 'p' : ''),
        container: 'hls', subtitles: []
      };
    });
  }).catch(function () {
    return [{ url: masterUrl, label: label, container: 'hls', subtitles: [] }];
  });
}
function catalog() {
  if (catalogCache) return Promise.resolve(catalogCache);
  return fetchText(BASE + '/de').then(function (h) {
    var u = String(h).replace(/\\"/g, '"');
    var into = {};
    var re = /"id":"(AA[A-Z0-9]{18,22})","long_description":"((?:[^"\\]|\\.)*)"/g;
    var m;
    while ((m = re.exec(u)) !== null) {
      if (into[m[1]]) continue;
      var seg = u.substring(m.index, m.index + 8000);
      if (seg.indexOf('"playable":true') === -1) continue;
      var t = /"title":"((?:[^"\\]|\\.)*)"/.exec(seg);
      if (!t) continue;
      var show = /"show_name":"((?:[^"\\]|\\.)*)"/.exec(seg);
      var desc = /"short_description":"((?:[^"\\]|\\.)*)"/.exec(seg);
      into[m[1]] = {
        id: m[1],
        title: cleanText(t[1].replace(/\\"/g, '"')),
        show: show ? cleanText(show[1].replace(/\\"/g, '"')) : '',
        description: desc ? cleanText(desc[1].replace(/\\"/g, '"')) : cleanText(m[2].replace(/\\"/g, '"')),
        cover: 'https://resources.redbull.tv/' + m[1] +
          '/rbtv_display_art_portrait/f_webp,c_fill,w_390,h_585,q_60?namespace=stv&refresh=true'
      };
    }
    var out = [];
    for (var id in into) out.push(into[id]);
    if (!out.length) throw new Error('ServusTV: catalog empty');
    catalogCache = out;
    return out;
  });
}
function item(v) {
  return {
    id: v.id, title: v.title, type: 'movie',
    url: 'servustv://video/' + v.id, cover: v.cover || null
  };
}
function getInfo() {
  return {
    name: 'ServusTV', lang: 'de', baseUrl: BASE,
    logo: 'https://www.servustv.com/favicon.ico',
    type: 'movie', version: '1.0.0'
  };
}
function getHome(opts) {
  return catalog().then(function (list) {
    var rows = [];
    rows.push({ title: 'ServusTV On', items: list.slice(0, 40).map(item) });
    if (list.length > 40) {
      rows.push({ title: 'Mehr entdecken', items: list.slice(40, 80).map(item) });
    }
    if (list.length > 80) {
      rows.push({ title: 'Noch mehr', items: list.slice(80, 120).map(item) });
    }
    return rows;
  });
}
function search(query, page, opts) {
  return catalog().then(function (list) {
    var q = norm(query).replace(/^\s+|\s+$/g, '');
    if (!q) return [];
    var exact = [], prefix = [], part = [];
    for (var i = 0; i < list.length; i++) {
      var t = norm(list[i].title);
      var s = norm(list[i].show);
      if (t === q || s === q) exact.push(list[i]);
      else if (t.indexOf(q) === 0 || s.indexOf(q) === 0) prefix.push(list[i]);
      else if (t.indexOf(q) >= 0 || s.indexOf(q) >= 0) part.push(list[i]);
    }
    return exact.concat(prefix).concat(part).slice(0, 40).map(item);
  });
}
function parseUrl(url) {
  var m = /^servustv:\/\/(video|ep)\/(AA[A-Z0-9]{18,22})$/.exec(String(url || ''));
  if (!m) throw new Error('ServusTV: bad url ' + url);
  return { kind: m[1], id: m[2] };
}
function findVideo(id) {
  return catalog().then(function (list) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return { id: id, title: id, show: '', description: '', cover: null };
  });
}
function getDetail(url, opts) {
  var p = parseUrl(url);
  return findVideo(p.id).then(function (v) {
    return {
      id: v.id, title: v.title,
      url: 'servustv://video/' + v.id,
      type: 'movie', cover: v.cover || null,
      description: v.description || '', year: null
    };
  });
}
function getEpisodes(url, opts) {
  var p = parseUrl(url);
  return findVideo(p.id).then(function (v) {
    return [{
      id: v.id, number: 1, title: v.title,
      url: 'servustv://ep/' + v.id, thumbnail: v.cover || null
    }];
  });
}
function getVideoSources(episodeUrl) {
  var p = parseUrl(episodeUrl);
  var master = 'https://play.redbull.com/main/v1/stv/de/us/personal_computer/http/' +
    p.id + '.m3u8?device_group=group_5';
  return expandHls(master, 'ServusTV');
}
