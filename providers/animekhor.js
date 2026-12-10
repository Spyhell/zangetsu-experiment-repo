// AnimeKhor source for the Zangetsu app.
// Backend: animekhor.org (WordPress donghua catalog, EN + Indonesian
// subtitles). Free, no login.
//   Home:   GET / -> latest episode cards; series slug derived from the
//           episode slug (strip -episode-N-...), deduped. Plus the
//           /donghua-series/ listing when it parses.
//   Search: GET /?s=<q> -> /anime/<slug>/ cards (title + cover).
//   Detail: GET /anime/<slug>/ -> episode links
//           /<slug>-episode-<n>-subtitles-english-indonesian/.
//   Stream: episode page server <option> values are base64 iframe HTML
//           (Dailymotion, OK.ru, Rumble, Filemoon, Abyss, ...). Two
//           resolvable lanes are returned:
//           1. OK.ru embed URL (app-side extractVideo host class, same
//              pattern as Lucifer Donghua).
//           2. Dailymotion: GET dailymotion.com/player/metadata/video/<id>
//              -> qualities.auto signed HLS master + caption tracks
//              (same pattern as DonghuaNation v1.0.3, incl. v1st cookie
//              header harvested from the manifest dmV1st param;
//              cdndirector 403s datacenter IPs, phone is the verdict).
//           Dailymotion Auto is returned last (best lane).
//   Verified 2026-12-09: Sword Of Coming detail (26 eps), ep 26 servers
//   (DM k3yb9ru88MIlrkCllxK -> metadata HLS + Indonesian subs; OK.ru
//   8691814062963 embed 200). DM master itself 403s from the build VM
//   (known cdndirector datacenter block).
// ES5 only.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'animekhor';

var SITE = 'https://animekhor.org';
var UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';

function getInfo() {
  return {
    name: 'AnimeKhor', lang: 'en',
    baseUrl: SITE,
    logo: SITE + '/wp-content/uploads/2022/02/cropped-logo-192x192.png',
    type: 'anime', version: '1.0.0'
  };
}

function _trim(s) { return String(s == null ? '' : s).trim(); }
function _enc(s) { return encodeURIComponent(String(s == null ? '' : s)); }
function _dec(s) {
  try { return decodeURIComponent(String(s || '')); } catch (e) { return String(s || ''); }
}

function _decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&#039;|&#39;|&#8217;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&#8211;/g, '-').replace(/&#8212;/g, '-').replace(/&hellip;/g, '...')
    .replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(parseInt(n, 10)); });
}

function _stripTags(s) {
  return _decodeEntities(String(s || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ').trim();
}

// Timer-safe withTimeout (AnimeAlbTV lesson): race only when both exist.
function _withTimeout(promise, ms, label) {
  if (typeof setTimeout !== 'function' || typeof clearTimeout !== 'function') return promise;
  var t = null;
  var timer = new Promise(function (_, rej) {
    t = setTimeout(function () { rej(new Error('AnimeKhor: timeout ' + label)); }, ms);
  });
  return Promise.race([promise, timer]).then(function (v) {
    clearTimeout(t); return v;
  }, function (e) { clearTimeout(t); throw e; });
}

function _get(url, referer) {
  var headers = { 'User-Agent': UA, 'Connection': 'close' };
  if (referer) headers['Referer'] = referer;
  return _withTimeout(fetch(url, { headers: headers }), 25000, url)
    .then(function (r) {
      if (!r.ok) throw new Error('AnimeKhor: HTTP ' + r.status + ' ' + url);
      return r.text();
    });
}

function _getJson(url, referer) {
  var headers = { 'User-Agent': UA, 'Connection': 'close' };
  if (referer) headers['Referer'] = referer;
  return _withTimeout(fetch(url, { headers: headers }), 25000, url)
    .then(function (r) {
      if (!r.ok) throw new Error('AnimeKhor: HTTP ' + r.status + ' ' + url);
      return r.json();
    });
}

// Pure-JS base64 decode (app runtime may lack atob).
function _b64decode(s) {
  var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  var out = '', buf = 0, bits = 0;
  s = String(s || '').replace(/[^A-Za-z0-9+/=]/g, '');
  for (var i = 0; i < s.length; i++) {
    var c = s.charAt(i);
    if (c === '=') break;
    var v = chars.indexOf(c);
    if (v === -1) continue;
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode((buf >> bits) & 255);
    }
  }
  return out;
}

function _item(slug, title, cover) {
  return {
    id: 'animekhor:' + slug,
    title: _trim(title),
    url: 'animekhor://series/' + slug +
      '?t=' + _enc(title) + '&c=' + _enc(cover || ''),
    type: 'anime',
    cover: cover || undefined,
    dubBadge: 'SUB'
  };
}

function _parseUrl(url) {
  var m = /^animekhor:\/\/series\/([^?]+)(?:\?(.*))?$/.exec(String(url || ''));
  if (!m) return null;
  var q = {};
  var parts = (m[2] || '').split('&');
  for (var i = 0; i < parts.length; i++) {
    var kv = parts[i].split('=');
    if (kv[0]) q[kv[0]] = _dec(kv[1] || '');
  }
  return { slug: m[1], q: q };
}

// Parse /anime/<slug>/ cards (search + listing pages).
function _parseSeriesCards(html) {
  var out = [], seen = {};
  var re = /<a href="https:\/\/animekhor\.org\/anime\/([a-z0-9-]+)\/"[^>]*title="([^"]+)"[\s\S]{0,900}?<img src="([^"]+)"/g;
  var m;
  while ((m = re.exec(html)) !== null) {
    if (seen[m[1]]) continue;
    seen[m[1]] = true;
    out.push(_item(m[1], _decodeEntities(m[2]), _decodeEntities(m[3])));
  }
  return out;
}

// Parse latest-episode cards on the home page into series items.
function _parseLatestCards(html) {
  var out = [], seen = {};
  var re = /<a href="https:\/\/animekhor\.org\/([a-z0-9-]+?)-episode-\d+[^"]*"[^>]*title="([^"]+?)(?: Episode \d+[^"]*)?"[\s\S]{0,900}?<img src="([^"]+)"/g;
  var m;
  while ((m = re.exec(html)) !== null) {
    if (seen[m[1]]) continue;
    seen[m[1]] = true;
    out.push(_item(m[1], _decodeEntities(m[2]), _decodeEntities(m[3])));
  }
  return out;
}

function getHome(opts) {
  return Promise.all([
    _get(SITE + '/').catch(function () { return ''; }),
    _get(SITE + '/anime/').catch(function () { return ''; })
  ]).then(function (pages) {
    var rows = [];
    var latest = _parseLatestCards(pages[0]);
    if (latest.length) rows.push({ title: 'Latest Episodes', items: latest });
    var series = _parseSeriesCards(pages[1]);
    if (series.length) rows.push({ title: 'All Series', items: series });
    if (!rows.length) throw new Error('AnimeKhor: home came back empty');
    return rows;
  });
}

function search(query, page, opts) {
  var q = _trim(query);
  if (!q) return Promise.resolve([]);
  return _get(SITE + '/?s=' + _enc(q)).then(function (html) {
    return _parseSeriesCards(html).slice(0, 30);
  });
}

function _episodesFromDetail(slug, html) {
  var eps = [], seen = {};
  var re = /href="https:\/\/animekhor\.org\/([a-z0-9-]+-episode-(\d+)[^"]*)"/g;
  var m;
  while ((m = re.exec(html)) !== null) {
    var num = parseInt(m[2], 10);
    if (seen[num]) continue;
    seen[num] = true;
    eps.push({
      id: 'animekhor:ep:' + slug + ':' + num,
      number: num,
      title: 'Episode ' + num,
      url: 'animekhor://ep/' + m[1]
    });
  }
  eps.sort(function (a, b) { return a.number - b.number; });
  return eps;
}

function getDetail(url, opts) {
  var p = _parseUrl(url);
  if (!p) return Promise.reject(new Error('AnimeKhor: bad url'));
  return _get(SITE + '/anime/' + p.slug + '/').then(function (html) {
    var title = p.q.t || p.slug;
    var tm = /property="og:title" content="([^"]+)"/.exec(html);
    if (tm) title = _decodeEntities(tm[1]).replace(/\s*-\s*AnimeKhor\s*$/, '');
    var cover = p.q.c || null;
    var cm = /property="og:image" content="([^"]+)"/.exec(html);
    if (cm) cover = _decodeEntities(cm[1]);
    var desc = null;
    var dm = /property="og:description" content="([^"]+)"/.exec(html);
    if (dm) desc = _decodeEntities(dm[1]);
    return {
      id: 'animekhor:' + p.slug,
      title: _trim(title),
      url: url,
      type: 'anime',
      cover: cover || undefined,
      description: desc || undefined,
      episodes: _episodesFromDetail(p.slug, html)
    };
  });
}

function getEpisodes(url, opts) {
  var p = _parseUrl(url);
  if (!p) return Promise.reject(new Error('AnimeKhor: bad url'));
  return _get(SITE + '/anime/' + p.slug + '/').then(function (html) {
    return _episodesFromDetail(p.slug, html);
  });
}

function _dmStreams(videoId) {
  var metaUrl = 'https://www.dailymotion.com/player/metadata/video/' + videoId;
  return _getJson(metaUrl, SITE + '/').then(function (meta) {
    if (!meta || !meta.qualities) throw new Error('AnimeKhor: empty Dailymotion metadata');
    var subs = [];
    var subData = (meta.subtitles && meta.subtitles.data) || {};
    for (var key in subData) {
      var entry = subData[key];
      if (entry && entry.urls && entry.urls.length) {
        subs.push({
          url: String(entry.urls[0]),
          lang: key.split('-')[0],
          label: String(entry.label || key)
        });
      }
    }
    var auto = meta.qualities.auto || [];
    var autoUrl = auto.length && auto[0].url ? String(auto[0].url) : null;
    if (!autoUrl) throw new Error('AnimeKhor: Dailymotion metadata has no stream');
    var headers = { 'Referer': 'https://www.dailymotion.com/', 'User-Agent': UA };
    var refM = /[?&]dmV1st=([A-Za-z0-9]+)/.exec(autoUrl);
    if (refM) headers['Cookie'] = 'v1st=' + refM[1];
    if (meta.id) {
      headers['Referer'] = 'https://geo.dailymotion.com/player/x1nsiq.html?video=' + meta.id;
    }
    var out = {
      url: autoUrl,
      quality: 'Auto',
      label: 'Dailymotion · Auto',
      container: 'hls',
      headers: headers,
      kind: 'sub'
    };
    if (subs.length) out.subtitles = subs;
    return out;
  });
}

function getVideoSources(episodeUrl, opts) {
  var m = /^animekhor:\/\/ep\/(.+)$/.exec(String(episodeUrl || ''));
  if (!m) return Promise.reject(new Error('AnimeKhor: bad episode url'));
  var epUrl = SITE + '/' + m[1] + '/';
  return _get(epUrl, SITE + '/').then(function (html) {
    var dmId = null, okId = null;
    var re = /<option value="([A-Za-z0-9+/=]{40,})"/g;
    var om;
    while ((om = re.exec(html)) !== null) {
      var decoded = _b64decode(om[1]);
      var dmm = /dailymotion\.com\/(?:embed\/video|player\/[^"]*video=)([A-Za-z0-9_-]+)/.exec(decoded) ||
        /geo\.dailymotion\.com\/player\/[^"]*video=([A-Za-z0-9_-]+)/.exec(decoded);
      if (dmm && !dmId) dmId = dmm[1];
      var okm = /ok\.ru\/videoembed\/(\d+)/.exec(decoded);
      if (okm && !okId) okId = okm[1];
    }
    if (!dmId) {
      var direct = /geo\.dailymotion\.com\/player\/[^"]*video=([A-Za-z0-9_-]+)/.exec(html);
      if (direct) dmId = direct[1];
    }
    var out = [];
    if (okId) {
      out.push({
        url: 'https://ok.ru/videoembed/' + okId,
        quality: '720p',
        label: 'OK.ru',
        container: 'mp4',
        headers: { 'Referer': epUrl },
        kind: 'sub'
      });
    }
    if (!dmId) {
      if (!out.length) throw new Error('AnimeKhor: no playable server on episode page');
      return out;
    }
    return _dmStreams(dmId).then(function (dm) {
      out.push(dm);
      return out;
    }).catch(function () {
      if (!out.length) throw new Error('AnimeKhor: Dailymotion resolve failed');
      return out;
    });
  });
}
