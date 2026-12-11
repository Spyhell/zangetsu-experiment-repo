// DonghuaStream source for the Zangetsu app.
// Backend: donghuastream.org (donghua, multiple subtitles). Free,
// no login. Single audio (Chinese) + multi-language subs via
// Dailymotion caption tracks (exposed with lang). No multi-audio.
//   Home:   GET / -> article.bs cards (/anime/<slug>/, title, cover)
//           plus latest-episode links mapped to their series.
//   Search: GET /?s=<q> -> same cards (sidebar noise filtered by
//           requiring the card title to match a query word when
//           possible).
//   Detail: GET /anime/<slug>/ -> og meta + episode list
//           (.epl-num / .epl-title, descending; re-sorted ascending).
//   Stream: episode page server <option> values are base64 iframe
//           HTML (Dailymotion / Rumble / OK.ru). Two resolvable
//           lanes returned, same pattern as AnimeKhor/DonghuaNation:
//           1. OK.ru embed URL (app-side extractVideo host class).
//           2. Dailymotion metadata HLS Auto last (best lane) with
//              caption tracks + v1st cookie header harvested from
//              the manifest dmV1st param. cdndirector master 403s
//              datacenter IPs (known class) — phone is the verdict.
//   Verified 2026-12-10: Perfect World detail (177 episode rows),
//     A Good Day to Ascend ep23 servers (DM k6sXYTq4wuOjRINo6bM
//     metadata HLS + fr/es/pt/ru/tr/pl/ar/bn/fa/id subs; OK.ru
//     16525947374259 embed; Rumble v7h8bai).
// ES5 only.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'donghuastream';

var SITE = 'https://donghuastream.org';
var UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';

function getInfo() {
  return {
    name: 'DonghuaStream', lang: 'en',
    baseUrl: SITE,
    logo: SITE + '/wp-content/uploads/2023/05/Donghua-Stream--scaled.jpeg',
    type: 'anime', version: '1.0.0'
  };
}

function _trim(s) { return String(s == null ? '' : s).trim(); }
function _enc(s) { return encodeURIComponent(String(s == null ? '' : s)); }

function _decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&#039;|&#39;|&#8217;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ').replace(/&raquo;/g, '»')
    .replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(parseInt(n, 10)); });
}

function _stripTags(s) {
  return _decodeEntities(String(s || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ').trim();
}

function _fetchText(url, referer) {
  var headers = { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml,*/*' };
  if (referer) headers['Referer'] = referer;
  function attempt() {
    return fetch(url, { method: 'GET', headers: headers }).then(function (r) {
      var body = (r && typeof r.body === 'string') ? r.body : '';
      if (body) return body;
      if (r && typeof r.text === 'function') return r.text();
      return '';
    });
  }
  // Site intermittently closes sockets (0B responses); one retry.
  var p = attempt().catch(function () { return attempt(); });
  if (typeof setTimeout === 'function' && typeof clearTimeout === 'function') {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { reject(new Error('timeout: ' + url)); }, 25000);
      p.then(function (v) { clearTimeout(t); resolve(v); },
             function (e) { clearTimeout(t); reject(e); });
    });
  }
  return p;
}

function _parseCards(html) {
  var items = [];
  var seen = {};
  var re = /<a href="(https:\/\/donghuastream\.org\/anime\/[^"]+)"[^>]*title="([^"]+)"[^>]*class="tip"([\s\S]*?)<\/a>/g;
  var m;
  while ((m = re.exec(html)) !== null) {
    var href = m[1];
    if (seen[href]) continue;
    var title = _stripTags(m[2]);
    if (!title) continue;
    var im = m[3].match(/<img[^>]+src="([^"]+)"/);
    seen[href] = true;
    items.push({
      id: href, title: title, url: href, type: 'anime',
      cover: im ? _decodeEntities(im[1]) : undefined,
      dubBadge: 'SUB'
    });
  }
  return items;
}

function getHome(opts) {
  return _fetchText(SITE + '/anime/?status=&type=&order=update', SITE + '/')
    .then(function (html) {
      var latest = _parseCards(html);
      return _fetchText(SITE + '/anime/?status=&type=&order=popular', SITE + '/')
        .then(function (html2) {
          var popular = _parseCards(html2);
          var rows = [];
          if (latest.length) rows.push({ title: 'Latest Donghua', items: latest });
          if (popular.length) rows.push({ title: 'Popular Donghua', items: popular });
          return rows;
        }).catch(function () {
          return latest.length ? [{ title: 'Latest Donghua', items: latest }] : [];
        });
    });
}

function search(query, page, opts) {
  var q = _trim(query);
  if (!q) return Promise.resolve([]);
  return _fetchText(SITE + '/?s=' + _enc(q), SITE + '/').then(function (html) {
    var cards = _parseCards(html);
    var words = q.toLowerCase().split(/\s+/);
    var matched = cards.filter(function (c) {
      var t = c.title.toLowerCase();
      for (var i = 0; i < words.length; i++) {
        if (words[i] && t.indexOf(words[i]) >= 0) return true;
      }
      return false;
    });
    return matched.length ? matched : cards;
  });
}

function _episodes(html) {
  var eps = [];
  var seen = {};
  var re = /<a href="(https:\/\/donghuastream\.org\/[^"]+)"><div class="epl-num">([^<]*)<\/div><div class="epl-title">([\s\S]*?)<\/div>/g;
  var m;
  while ((m = re.exec(html)) !== null) {
    if (seen[m[1]]) continue;
    seen[m[1]] = true;
    var num = parseFloat(m[2]);
    eps.push({
      id: m[1],
      title: _stripTags(m[3]) || ('Episode ' + m[2]),
      url: m[1],
      number: isNaN(num) ? eps.length + 1 : num
    });
  }
  eps.sort(function (a, b) { return a.number - b.number; });
  return eps;
}

function _detail(url) {
  var pageUrl = String(url || '');
  if (pageUrl.indexOf('http') !== 0) pageUrl = SITE + '/' + pageUrl.replace(/^\//, '');
  return _fetchText(pageUrl, SITE + '/').then(function (html) {
    var ogT = html.match(/property="og:title"[^>]+content="([^"]+)"/);
    var ogI = html.match(/property="og:image"[^>]+content="([^"]+)"/);
    var ogD = html.match(/property="og:description"[^>]+content="([^"]*)"/);
    var title = ogT ? _stripTags(ogT[1]).replace(/\s*»\s*DonghuaStream\s*$/, '') : 'DonghuaStream';
    return {
      id: pageUrl, title: title, url: pageUrl, type: 'anime',
      cover: ogI ? _decodeEntities(ogI[1]) : undefined,
      description: ogD ? _decodeEntities(ogD[1]) : undefined,
      year: null,
      episodes: _episodes(html)
    };
  });
}

function getDetail(url, opts) { return _detail(url); }

function getEpisodes(url, opts) {
  return _detail(url).then(function (d) { return d.episodes || []; });
}

function _b64decode(s) {
  var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  var out = '';
  var buf = 0;
  var bits = 0;
  s = String(s || '').replace(/[^A-Za-z0-9+/=]/g, '');
  for (var i = 0; i < s.length; i++) {
    var c = s.charAt(i);
    if (c === '=') break;
    var v = chars.indexOf(c);
    if (v < 0) continue;
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode((buf >> bits) & 0xff);
    }
  }
  return out;
}

function _dmSources(videoId) {
  var url = 'https://www.dailymotion.com/player/metadata/video/' + _enc(videoId);
  return _fetchText(url, 'https://www.dailymotion.com/').then(function (body) {
    var data = JSON.parse(body);
    var auto = data && data.qualities && data.qualities.auto;
    if (!auto || !auto.length || !auto[0].url) return [];
    var manifest = auto[0].url;
    var subs = [];
    var subData = data.subtitles && data.subtitles.data;
    if (subData) {
      for (var lang in subData) {
        if (!Object.prototype.hasOwnProperty.call(subData, lang)) continue;
        var entry = subData[lang];
        if (entry && entry.urls && entry.urls.length) {
          subs.push({ url: entry.urls[0], lang: lang, label: entry.label || lang });
        }
      }
    }
    var headers = { 'Referer': 'https://www.dailymotion.com/', 'User-Agent': UA };
    var v1st = manifest.match(/[?&]dmV1st=([^&]+)/);
    if (v1st) headers['Cookie'] = 'v1st=' + v1st[1];
    return [{
      url: manifest,
      quality: 'Auto',
      label: 'Dailymotion Auto (multi-sub)',
      container: 'hls',
      kind: 'sub',
      headers: headers,
      subtitles: subs
    }];
  }).catch(function () { return []; });
}

function getVideoSources(episodeUrl) {
  var pageUrl = String(episodeUrl || '');
  return _fetchText(pageUrl, SITE + '/').then(function (html) {
    var embeds = [];
    var re = /<option value="([A-Za-z0-9+/=]{20,})"[^>]*>/g;
    var m;
    while ((m = re.exec(html)) !== null) {
      embeds.push(_b64decode(m[1]));
    }
    // Default player iframe (lazyloaded) as a fallback lane.
    var lazy = html.match(/data-litespeed-src="([^"]+)"/);
    if (lazy) embeds.push('<iframe src="' + _decodeEntities(lazy[1]) + '">');

    var okUrl = '';
    var dmId = '';
    for (var i = 0; i < embeds.length; i++) {
      var srcM = embeds[i].match(/src="([^"]+)"/);
      if (!srcM) continue;
      var src = _decodeEntities(srcM[1]);
      if (src.indexOf('//') === 0) src = 'https:' + src;
      var okM = src.match(/ok\.ru\/videoembed\/(\d+)/);
      if (okM && !okUrl) okUrl = 'https://ok.ru/videoembed/' + okM[1];
      var dmM = src.match(/dailymotion\.com\/(?:player\/[^?]*\?video=|embed\/video\/)([A-Za-z0-9]+)/);
      if (dmM && !dmId) dmId = dmM[1];
    }

    var out = [];
    if (okUrl) {
      out.push({
        url: okUrl, quality: 'Auto', label: 'OK.ru (EN sub)',
        container: 'hls', kind: 'sub',
        headers: { 'Referer': SITE + '/', 'User-Agent': UA }
      });
    }
    if (!dmId) return out;
    return _dmSources(dmId).then(function (dm) {
      return out.concat(dm);
    });
  });
}
