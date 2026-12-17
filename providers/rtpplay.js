// RTP Play (rtp.pt/play) — Portuguese public TV (RTP), free, no login.
// Catalog: SSR search pages (/play/pesquisa?q=) + home carousel.
// Episodes: programme page episode cards. Stream: episode page embeds
// the clear HLS master base64-obfuscated in `var f = {hls: atob(...)}`
// (last assignment wins; earlier ones are decoys). Master is single
// variant 720p typical, no DRM (verified master->variant->segment).
var BASE = 'https://www.rtp.pt';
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
  return withTimeout(fetch(url, { headers: { 'User-Agent': UA, 'Referer': BASE + '/play/' } }), 25000)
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
function decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&oacute;/g, 'o').replace(/&aacute;/g, 'a').replace(/&eacute;/g, 'e')
    .replace(/&iacute;/g, 'i').replace(/&uacute;/g, 'u').replace(/&ccedil;/g, 'c')
    .replace(/&atilde;/g, 'a').replace(/&otilde;/g, 'o').replace(/&agrave;/g, 'a')
    .replace(/&ecirc;/g, 'e').replace(/&ocirc;/g, 'o').replace(/&acirc;/g, 'a')
    .replace(/&nbsp;/g, ' ');
}
function stripTags(s) {
  return decodeEntities(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}
function abs(u) {
  if (!u) return null;
  u = decodeEntities(u);
  if (u.indexOf('//') === 0) return 'https:' + u;
  if (u.indexOf('http') === 0) return u;
  return BASE + u;
}
// Programme cards on search pages: <a href="/play/p<id>/<slug>"> img alt=title
function parseProgrammes(html) {
  var items = [], seen = {};
  var re = /<a[^>]+href="(\/play\/p\d+\/[^"\/]+)"[^>]*>([\s\S]*?)<\/a>/g, m;
  while ((m = re.exec(html)) !== null) {
    var path = m[1];
    if (seen[path]) continue;
    var img = m[2].match(/<img[^>]+src="([^"]+)"[^>]*alt="([^"]*)"/) ||
              m[2].match(/<img[^>]+alt="([^"]*)"[^>]*src="([^"]+)"/);
    var title = '';
    var cover = null;
    if (img) {
      if (img[1].indexOf('http') === 0 || img[1].indexOf('//') === 0) { cover = abs(img[1]); title = img[2]; }
      else { title = img[1]; cover = abs(img[2]); }
    }
    title = stripTags(title);
    if (!title) {
      var txt = stripTags(m[2]);
      title = txt.split(/ RTP| temporada| \|/)[0].trim();
    }
    if (!title) continue;
    seen[path] = 1;
    items.push({ id: path, title: title, url: path, type: 'movie', cover: cover });
  }
  return items;
}
function searchPage(q) {
  return fetchText(BASE + '/play/pesquisa?q=' + encodeURIComponent(q))
    .then(function (html) { return parseProgrammes(html); });
}

function getInfo() {
  return { name: 'RTP Play', lang: 'pt', baseUrl: BASE + '/play/',
           logo: 'https://cdn-images.rtp.pt/play/images/apple-touch-icon.png',
           type: 'movie', version: '1.0.0' };
}
function getHome(opts) {
  var rows = [];
  return fetchText(BASE + '/play/').then(function (html) {
    var items = [], seen = {};
    var re = /<a data-action="RTPPlayHEADLINE" href="(?:https:\/\/www\.rtp\.pt)?(\/play\/p\d+\/[^"]+)"[^>]*title="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g, m;
    while ((m = re.exec(html)) !== null) {
      if (seen[m[1]] || /\/e\d*\//.test(m[1])) continue;
      var img = m[3].match(/<img[^>]+src="([^"]+)"/);
      seen[m[1]] = 1;
      items.push({ id: m[1], title: stripTags(m[2]), url: m[1], type: 'movie',
                   cover: img ? abs(img[1]) : null });
    }
    if (items.length) rows.push({ title: 'Destaques', items: items.slice(0, 30) });
    return searchPage('jornal');
  }).then(function (items) {
    if (items.length) rows.push({ title: 'Noticias', items: items.slice(0, 30) });
    return searchPage('portugal');
  }).then(function (items) {
    if (items.length) rows.push({ title: 'Portugal', items: items.slice(0, 30) });
    return searchPage('documentario');
  }).then(function (items) {
    if (items.length) rows.push({ title: 'Documentarios', items: items.slice(0, 30) });
    return rows;
  });
}
function search(query, page, opts) {
  return searchPage(query).then(function (items) { return items.slice(0, 40); });
}
function parseEpisodes(html, progPath) {
  var eps = [], seen = {};
  var re = /<a[^>]+href="(\/play\/p\d+\/e\d+\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g, m;
  while ((m = re.exec(html)) !== null) {
    if (seen[m[1]]) continue;
    if (m[2].indexOf('<img') === -1) continue;
    seen[m[1]] = 1;
    var img = m[2].match(/<img[^>]+src="([^"]+)"/);
    var txt = stripTags(m[2]);
    eps.push({ id: m[1], title: txt || 'Episodio', url: m[1],
               thumbnail: img ? abs(img[1]) : null });
  }
  // Page lists newest first; number them chronologically.
  var total = eps.length;
  for (var i = 0; i < total; i++) eps[i].number = total - i;
  return eps.slice(0, 60);
}
function getDetail(url, opts) {
  var path = String(url);
  return fetchText(BASE + path).then(function (html) {
    var t = html.match(/<meta property="og:title" content="([^"]*)"/) ||
            html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
    var img = html.match(/<meta property="og:image" content="([^"]*)"/);
    var desc = html.match(/<meta (?:name="description"|property="og:description") content="([^"]*)"/);
    return {
      id: path,
      title: t ? stripTags(t[1]) : 'RTP Play',
      url: path,
      type: 'movie',
      cover: img ? abs(img[1]) : null,
      description: desc ? stripTags(desc[1]) : null,
      episodes: parseEpisodes(html, path)
    };
  });
}
function getEpisodes(url, opts) {
  var path = String(url);
  return fetchText(BASE + path).then(function (html) {
    var eps = parseEpisodes(html, path);
    if (eps.length) return eps;
    // Single-video programme: the programme page itself is the episode.
    return [{ id: path, title: 'Ver agora', url: path, number: 1 }];
  });
}
// Pure-JS base64 decode (QuickJS app runtime may lack atob).
function b64decode(s) {
  var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  var out = '', buf = 0, bits = 0;
  s = String(s).replace(/[^A-Za-z0-9+\/]/g, '');
  for (var i = 0; i < s.length; i++) {
    buf = (buf << 6) | chars.indexOf(s.charAt(i));
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode((buf >> bits) & 255);
    }
  }
  return out;
}
function extractStream(html) {
  // Last `var f = {hls : atob(decodeURIComponent([...].join("")))}` is real.
  var re = /var f = \{hls : atob\( decodeURIComponent\(\[([^\]]+)\]\.join\(""\)\)\)/g, m, last = null;
  while ((m = re.exec(html)) !== null) last = m[1];
  if (!last) return null;
  var parts = last.match(/"([^"]*)"/g) || [];
  var enc = '';
  for (var i = 0; i < parts.length; i++) enc += parts[i].slice(1, -1);
  enc = enc.replace(/%3D/g, '=');
  var url = b64decode(enc);
  return /^https?:\/\//.test(url) ? url : null;
}
function getVideoSources(episodeUrl) {
  var path = String(episodeUrl);
  var pageUrl = path.indexOf('http') === 0 ? path : BASE + path;
  return fetchText(pageUrl).then(function (html) {
    var master = extractStream(html);
    if (!master) throw new Error('no stream found on episode page');
    // Expand master to variants (multi-audio / subtitle EXT-X-MEDIA
    // tracks stay attached to the master entry).
    return fetchText(master).then(function (pl) {
      var sources = [];
      var lines = pl.split('\n');
      var subs = [];
      var i, line;
      for (i = 0; i < lines.length; i++) {
        line = lines[i].trim();
        if (line.indexOf('#EXT-X-MEDIA:') === 0 && /TYPE=SUBTITLES/.test(line)) {
          var uri = line.match(/URI="([^"]+)"/);
          var lang = line.match(/LANGUAGE="([^"]+)"/);
          var name = line.match(/NAME="([^"]+)"/);
          if (uri) subs.push({ url: resolveUrl(master, uri[1]),
                               lang: lang ? lang[1] : 'pt',
                               label: name ? name[1] : 'Portugues' });
        }
      }
      for (i = 0; i < lines.length; i++) {
        line = lines[i].trim();
        if (line.indexOf('#EXT-X-STREAM-INF:') === 0) {
          var res = line.match(/RESOLUTION=\d+x(\d+)/);
          var next = (lines[i + 1] || '').trim();
          if (next && next.charAt(0) !== '#') {
            sources.push({ url: resolveUrl(master, next),
                           quality: res ? res[1] + 'p' : undefined,
                           label: 'RTP Play' + (res ? ' ' + res[1] + 'p' : ''),
                           container: 'hls',
                           subtitles: subs.length ? subs : undefined,
                           headers: { 'Referer': BASE + '/' } });
          }
        }
      }
      if (!sources.length) {
        sources.push({ url: master, label: 'RTP Play', container: 'hls',
                       subtitles: subs.length ? subs : undefined,
                       headers: { 'Referer': BASE + '/' } });
      }
      return sources;
    }).catch(function () {
      return [{ url: master, label: 'RTP Play', container: 'hls',
                headers: { 'Referer': BASE + '/' } }];
    });
  });
}
function resolveUrl(base, rel) {
  if (/^https?:\/\//.test(rel)) return rel;
  if (rel.indexOf('//') === 0) return 'https:' + rel;
  var i = base.lastIndexOf('/');
  return base.slice(0, i + 1) + rel;
}
