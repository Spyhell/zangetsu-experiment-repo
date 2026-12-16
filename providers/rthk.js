// RTHK (rthk.hk) — Hong Kong public broadcaster, free, no login.
// Home SSR lists programmes (dtt31 Cantonese + dtt32 English channels);
// programme pages list episodes; episode pages embed a clear Akamai
// HLS master (multi-audio tracks + Chinese subtitle track in master).
var BASE = 'https://www.rthk.hk';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';
var homeCache = null;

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
  return withTimeout(fetch(url, { headers: { 'User-Agent': UA, 'Referer': BASE + '/tv' } }), 25000)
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
function decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(parseInt(n, 10)); })
    .replace(/\s+/g, ' ').trim();
}
function stripTags(s) {
  return decodeEntities(String(s || '').replace(/<[^>]+>/g, ' '));
}
// url format: rthk://<channel>/<slug>
function parseProgUrl(url) {
  var m = String(url || '').match(/rthk:\/\/(dtt\d+)\/([a-z0-9_]+)/i);
  if (m) return { channel: m[1], slug: m[2] };
  var m2 = String(url || '').match(/\/(dtt\d+)\/programme\/([a-z0-9_]+)/i);
  if (m2) return { channel: m2[1], slug: m2[2] };
  return null;
}
function progItem(channel, slug, title, cover) {
  return {
    id: channel + '/' + slug,
    title: title || slug,
    url: 'rthk://' + channel + '/' + slug,
    type: 'movie',
    cover: cover || ('https://apip01.rthk.hk/assets/images/rthk/dtt31/' + slug + '/programme_photo_m.jpg')
  };
}
function homeProgrammes() {
  if (homeCache) return Promise.resolve(homeCache);
  return fetchText(BASE + '/tv').then(function (html) {
    var out = [];
    var seen = {};
    var re = /<a href="https:\/\/www\.rthk\.hk\/tv\/(dtt\d+)\/programme\/([a-z0-9_]+)\/">\s*<img alt="([^"]*)" src="([^"]+)"/gi;
    var m;
    while ((m = re.exec(html)) !== null) {
      var key = m[1] + '/' + m[2];
      if (seen[key]) continue;
      seen[key] = 1;
      out.push({ channel: m[1], slug: m[2], title: decodeEntities(m[3]), cover: m[4] });
    }
    homeCache = out;
    return out;
  });
}

function getInfo() {
  return {
    name: 'RTHK', lang: 'zh', baseUrl: BASE,
    logo: BASE + '/favicon.ico', type: 'movie', version: '1.0.0'
  };
}
function getHome(opts) {
  return homeProgrammes().then(function (list) {
    var en = [];
    var zh = [];
    for (var i = 0; i < list.length; i++) {
      var it = progItem(list[i].channel, list[i].slug, list[i].title, list[i].cover);
      if (list[i].channel === 'dtt32') en.push(it); else zh.push(it);
    }
    var rows = [];
    if (zh.length) rows.push({ title: 'RTHK TV 31', items: zh.slice(0, 24) });
    if (en.length) rows.push({ title: 'RTHK TV 32 (English)', items: en.slice(0, 24) });
    if (zh.length > 24) rows.push({ title: 'More Programmes', items: zh.slice(24, 48) });
    return rows;
  });
}
function search(query, page, opts) {
  var q = String(query || '').toLowerCase().trim();
  if (!q) return Promise.resolve([]);
  return homeProgrammes().then(function (list) {
    var out = [];
    for (var i = 0; i < list.length && out.length < 30; i++) {
      if (list[i].title.toLowerCase().indexOf(q) !== -1 ||
          list[i].slug.indexOf(q.replace(/\s+/g, '')) !== -1) {
        out.push(progItem(list[i].channel, list[i].slug, list[i].title, list[i].cover));
      }
    }
    if (out.length) return out;
    // Slug guess on both channels.
    var slug = q.replace(/[^a-z0-9_]/g, '');
    if (!slug) return out;
    return fetchText(BASE + '/tv/dtt31/programme/' + slug + '/').then(function (html) {
      if (html.indexOf('/programme/' + slug + '/episode/') !== -1) {
        var tm = html.match(/<title>[^|]*\|([^<]+)<\/title>/);
        return [progItem('dtt31', slug, tm ? decodeEntities(tm[1]) : slug, null)];
      }
      return out;
    }).catch(function () { return out; });
  });
}
function programmePage(url) {
  var p = parseProgUrl(url);
  if (!p) return Promise.reject(new Error('bad programme url'));
  return fetchText(BASE + '/tv/' + p.channel + '/programme/' + p.slug + '/')
    .then(function (html) { return { p: p, html: html }; });
}
function episodesFromHtml(p, html) {
  var out = [];
  var seen = {};
  var re = new RegExp('href="https://www\\.rthk\\.hk/tv/' + p.channel +
    '/programme/' + p.slug + '/episode/(\\d+)"[^>]*>([\\s\\S]*?)</a>', 'gi');
  var m;
  while ((m = re.exec(html)) !== null) {
    var title = stripTags(m[2]);
    if (!title || title === '收看' || seen[m[1]]) continue;
    seen[m[1]] = 1;
    out.push({
      id: p.channel + '/' + p.slug + '/' + m[1],
      title: title,
      url: 'rthk://' + p.channel + '/' + p.slug + '/episode/' + m[1],
      number: out.length + 1
    });
    if (out.length >= 60) break;
  }
  return out;
}
function getDetail(url, opts) {
  return programmePage(url).then(function (r) {
    var tm = r.html.match(/<title>[^|]*\|([^<]+)<\/title>/);
    var dm = r.html.match(/<meta name="description" content="([^"]*)"/i) ||
             r.html.match(/<meta property="og:description" content="([^"]*)"/i);
    var eps = episodesFromHtml(r.p, r.html);
    return {
      id: r.p.channel + '/' + r.p.slug,
      title: tm ? decodeEntities(tm[1]) : r.p.slug,
      url: String(url),
      type: 'movie',
      cover: 'https://apip01.rthk.hk/assets/images/rthk/dtt31/' + r.p.slug + '/programme_photo_m.jpg',
      description: dm ? decodeEntities(dm[1]) : '',
      year: null,
      episodes: eps
    };
  });
}
function getEpisodes(url, opts) {
  return programmePage(url).then(function (r) {
    return episodesFromHtml(r.p, r.html);
  });
}
function getVideoSources(episodeUrl) {
  var m = String(episodeUrl || '').match(/rthk:\/\/(dtt\d+)\/([a-z0-9_]+)\/episode\/(\d+)/i);
  if (!m) return Promise.reject(new Error('bad episode url'));
  var pageUrl = BASE + '/tv/' + m[1] + '/programme/' + m[2] + '/episode/' + m[3];
  return fetchText(pageUrl).then(function (html) {
    var mm = html.match(/https:\/\/[a-z0-9.-]+\.akamaized\.net\/[^"'\s]+\.m3u8/i) ||
             html.match(/https:\/\/[^"'\s]+\.m3u8/i);
    if (!mm) throw new Error('no stream on episode page');
    var master = mm[0];
    // Expand variants; master carries multi-audio + subtitle tracks.
    return fetchText(master).then(function (pl) {
      var baseDir = master.substring(0, master.lastIndexOf('/') + 1);
      var lines = pl.split('\n');
      var sources = [];
      var subs = [];
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        if (line.indexOf('#EXT-X-MEDIA:TYPE=SUBTITLES') === 0) {
          var um = line.match(/URI="([^"]+)"/);
          var lm = line.match(/LANGUAGE="([^"]+)"/);
          var nm = line.match(/NAME="([^"]+)"/);
          if (um) {
            subs.push({
              url: um[1].indexOf('http') === 0 ? um[1] : baseDir + um[1],
              lang: lm ? lm[1].toLowerCase() : 'zh',
              label: nm ? nm[1] : 'Chinese'
            });
          }
        } else if (line.indexOf('#EXT-X-STREAM-INF') === 0) {
          var rm = line.match(/RESOLUTION=\d+x(\d+)/);
          var next = (lines[i + 1] || '').trim();
          if (next && next.charAt(0) !== '#') {
            sources.push({
              url: next.indexOf('http') === 0 ? next : baseDir + next,
              quality: rm ? (rm[1] + 'p') : undefined,
              label: 'RTHK' + (rm ? ' ' + rm[1] + 'p' : ''),
              container: 'hls',
              headers: { 'Referer': BASE + '/', 'User-Agent': UA },
              subtitles: subs.length ? subs : undefined
            });
          }
        }
      }
      if (!sources.length) {
        return [{ url: master, label: 'RTHK HLS', container: 'hls',
          headers: { 'Referer': BASE + '/', 'User-Agent': UA },
          subtitles: subs.length ? subs : undefined }];
      }
      // Attach subs collected after variants too, best quality first.
      for (var j = 0; j < sources.length; j++) {
        if (subs.length) sources[j].subtitles = subs;
      }
      sources.sort(function (a, b) {
        return (parseInt(b.quality, 10) || 0) - (parseInt(a.quality, 10) || 0);
      });
      return sources;
    }).catch(function () {
      return [{ url: master, label: 'RTHK HLS', container: 'hls',
        headers: { 'Referer': BASE + '/', 'User-Agent': UA } }];
    });
  });
}
