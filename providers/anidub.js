// AniDUB source for the Zangetsu app.
// Backend: online.anidub.com (Russian-dub anime, DLE catalog). Free,
// no login. Single audio (Russian dub), no multi-audio on site.
//   Home/Search: server-rendered .th-item cards (title + poster).
//     Search: GET /index.php?do=search&subaction=search&story=<q>
//     (English titles are indexed, e.g. "black clover", "naruto").
//   Detail: GET /<id>-<slug>.html -> h1 (RU) + h3 (EN), og:image,
//     og:description, and an embedded player iframe
//     (https://player.<rotating-host>/index.php?v=/sN/<hash>&playlist).
//     The player page embeds window.PLAYER_CONTEXT with the full
//     episode list (link/label/poster per episode).
//   Stream: GET <player-origin>/vid.php?v=<episode link> returns a
//     clear HLS master (720p + 480p variants, signed CDN URLs minted
//     per request). Returning the vid.php URL itself means signing
//     happens fresh at play time; variant URLs 403 if reused stale.
//   Verified 2026-12-10: Black Clover S2 detail -> player context
//     episodes; vid.php master -> variant (no EXT-X-KEY) -> segment
//     200, fetched back-to-back.
// ES5 only.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'anidub';

var SITE = 'https://online.anidub.com';
var UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';

function getInfo() {
  return {
    name: 'AniDUB', lang: 'ru',
    baseUrl: SITE,
    logo: SITE + '/templates/kinolife-blue/images/online-logo.png',
    type: 'anime', version: '1.0.0'
  };
}

function _trim(s) { return String(s == null ? '' : s).trim(); }
function _enc(s) { return encodeURIComponent(String(s == null ? '' : s)); }

function _decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&#039;|&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(parseInt(n, 10)); });
}

function _stripTags(s) {
  return _decodeEntities(String(s || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ').trim();
}

function _abs(u) {
  u = _trim(_decodeEntities(u));
  if (!u) return '';
  if (u.indexOf('//') === 0) return 'https:' + u;
  if (u.indexOf('http://') === 0 || u.indexOf('https://') === 0) return u;
  if (u.charAt(0) === '/') return SITE + u;
  return SITE + '/' + u;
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
  var p = attempt().catch(function () { return attempt(); });
  // Timer-safe: only race when both timer fns exist (phone-build lesson).
  if (typeof setTimeout === 'function' && typeof clearTimeout === 'function') {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { reject(new Error('timeout: ' + url)); }, 25000);
      p.then(function (v) { clearTimeout(t); resolve(v); },
             function (e) { clearTimeout(t); reject(e); });
    });
  }
  return p;
}

function _cleanTitle(t) {
  return _trim(t.replace(/\s*\[[^\]]*\]\s*$/, ''));
}

function _parseCards(html) {
  var items = [];
  var seen = {};
  var re = /<a[^>]+class="th-in"[^>]+href="([^"]+)"([\s\S]*?)<\/a>/g;
  var m;
  while ((m = re.exec(html)) !== null) {
    var href = _abs(m[1]);
    var block = m[2];
    if (!/\.html($|\?)/.test(href) || seen[href]) continue;
    var tm = block.match(/class="th-title"[^>]*>([\s\S]*?)<\/div>/);
    var title = tm ? _cleanTitle(_stripTags(tm[1])) : '';
    if (!title) continue;
    var im = block.match(/<img[^>]+src="([^"]+)"/);
    seen[href] = true;
    items.push({
      id: href, title: title, url: href, type: 'anime',
      cover: im ? _abs(im[1]) : undefined,
      dubBadge: 'DUB'
    });
  }
  return items;
}

function getHome(opts) {
  return _fetchText(SITE + '/', SITE + '/').then(function (html) {
    var latest = _parseCards(html);
    return _fetchText(SITE + '/page/2/', SITE + '/').then(function (html2) {
      var more = _parseCards(html2);
      var rows = [];
      if (latest.length) rows.push({ title: 'Latest (RU Dub)', items: latest });
      if (more.length) rows.push({ title: 'More Anime', items: more });
      return rows;
    }).catch(function () {
      return latest.length ? [{ title: 'Latest (RU Dub)', items: latest }] : [];
    });
  });
}

function search(query, page, opts) {
  var q = _trim(query);
  if (!q) return Promise.resolve([]);
  var url = SITE + '/index.php?do=search&subaction=search&story=' + _enc(q);
  return _fetchText(url, SITE + '/').then(function (html) {
    return _parseCards(html);
  });
}

function _playerIframe(html) {
  var m = html.match(/<iframe[^>]+id="playeriframe"[^>]+src="([^"]+)"/) ||
          html.match(/<iframe[^>]+src="([^"]*index\.php\?v=[^"]+)"/);
  return m ? _decodeEntities(m[1]) : '';
}

function _originOf(url) {
  var m = String(url).match(/^(https?:\/\/[^\/]+)/);
  return m ? m[1] : '';
}

function _episodesFromPlayer(playerUrl) {
  var origin = _originOf(playerUrl);
  return _fetchText(playerUrl, SITE + '/').then(function (html) {
    var eps = [];
    var re = /\{"link":"([^"]+)","key":"[^"]*","label":"([^"]*)","poster":"([^"]*)"/g;
    var m;
    var n = 0;
    while ((m = re.exec(html)) !== null) {
      n += 1;
      var numM = m[2].match(/(\d+)/);
      eps.push({
        id: origin + '|' + m[1],
        title: 'Episode ' + (numM ? parseInt(numM[1], 10) : n),
        url: origin + '|' + m[1],
        number: numM ? parseInt(numM[1], 10) : n,
        thumbnail: m[3] ? (origin + '/' + m[3].replace(/^\//, '')) : undefined
      });
    }
    if (!eps.length) {
      // Single-video (movie) player: v param is the only episode.
      var vm = playerUrl.match(/[?&]v=([^&]+)/);
      if (vm) {
        var link = vm[1];
        try { link = decodeURIComponent(link); } catch (e) {}
        eps.push({
          id: origin + '|' + link, title: 'Watch',
          url: origin + '|' + link, number: 1
        });
      }
    }
    return eps;
  });
}

function _detail(url) {
  var pageUrl = _abs(url);
  return _fetchText(pageUrl, SITE + '/').then(function (html) {
    var h1s = html.match(/<h1[^>]*>[\s\S]*?<\/h1>/g) || [];
    var title = '';
    for (var i = 0; i < h1s.length; i++) {
      var t = _stripTags(h1s[i]);
      if (t && t.toLowerCase().indexOf('anidub') < 0) { title = t; break; }
    }
    if (!title) {
      var ogT = html.match(/property="og:title"[^>]+content="([^"]+)"/);
      title = ogT ? _stripTags(ogT[1]).replace(/\s+смотреть онлайн.*$/, '') : 'AniDUB';
    }
    var h3s = html.match(/<h3[^>]*>[\s\S]*?<\/h3>/g) || [];
    var en = '';
    for (var j = 0; j < h3s.length; j++) {
      var e = _stripTags(h3s[j]);
      if (e && e !== 'Информация') { en = e; break; }
    }
    title = _cleanTitle(title.replace(/\s*»[\s\S]*$/, ''));
    if (en && en !== title && title.indexOf(en) < 0) title = title + ' / ' + en;
    var og = html.match(/property="og:image"[^>]+content="([^"]+)"/);
    var desc = html.match(/property="og:description"[^>]+content="([^"]*)"/);
    var yearM = html.match(/xfsearch\/year\/(\d{4})\//);
    var player = _playerIframe(html);
    var base = {
      id: pageUrl, title: title, url: pageUrl, type: 'anime',
      cover: og ? _abs(og[1]) : undefined,
      description: desc ? _decodeEntities(desc[1]) : undefined,
      year: yearM ? String(yearM[1]) : null,
      episodes: []
    };
    if (!player) return base;
    return _episodesFromPlayer(player).then(function (eps) {
      base.episodes = eps;
      return base;
    }).catch(function () { return base; });
  });
}

function getDetail(url, opts) { return _detail(url); }

function getEpisodes(url, opts) {
  return _detail(url).then(function (d) { return d.episodes || []; });
}

function getVideoSources(episodeUrl) {
  var s = String(episodeUrl || '');
  var sep = s.indexOf('|');
  if (sep < 0) return Promise.resolve([]);
  var origin = s.substring(0, sep);
  var link = s.substring(sep + 1);
  if (!origin || !link) return Promise.resolve([]);
  return Promise.resolve([{
    url: origin + '/vid.php?v=' + _enc(link),
    quality: '720p',
    label: 'AniDUB Auto (720p/480p, RU dub)',
    container: 'hls',
    kind: 'dub',
    headers: { 'Referer': origin + '/', 'User-Agent': UA }
  }]);
}
