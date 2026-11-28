// Einthusan — South Asian cinema (Tamil/Hindi/Telugu/Malayalam/Kannada).
// Backend: https://einthusan.tv — licensed free tier, no login.
// Browse/search pages are server-rendered; watch pages carry a
// data-mp4-link (direct MP4, signature expires in ~2h, so getVideoSources
// fetches a fresh watch page on every play). The link host is a rotating
// bare IP; the page itself also publishes the same file on
// cdn3.einthusan.io, so the host is rewritten to cdn3 (verified: Range
// fetch returns 206 + ftypisom bytes). No cookies needed: watch/browse
// pages return 200 with the mp4 link even without a session.
// Search: /movie/results/?find=Search&query=<q>&lang=<lang>
// ES5 only.

var SITE = 'https://einthusan.tv';
var CDN = 'https://cdn3.einthusan.io';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

var LANGS = [
  { lang: 'tamil', label: 'Tamil' },
  { lang: 'hindi', label: 'Hindi' },
  { lang: 'telugu', label: 'Telugu' },
  { lang: 'malayalam', label: 'Malayalam' },
  { lang: 'kannada', label: 'Kannada' }
];

function getInfo() {
  return {
    name: 'Einthusan',
    lang: 'en',
    baseUrl: SITE,
    logo: SITE + '/etc/favicon-32x32.png',
    type: 'movie',
    version: '1.0.0'
  };
}

function _get(url) {
  return fetch(url, { headers: {
    'User-Agent': UA, 'Referer': SITE + '/', 'Accept': 'text/html',
    // The site's edge closes keep-alive sockets; Node's undici reuses the
    // dead socket ("other side closed") on repeat calls. Fresh connection
    // per call fixes it in Node; the app's fetch bridge ignores it.
    'Connection': 'close'
  } }).then(function (r) {
    if (!r.ok) throw new Error('Einthusan: HTTP ' + r.status + ' for ' + url);
    return r.body || '';
  });
}

function _absCover(src) {
  src = String(src || '').trim();
  if (!src) return '';
  if (src.indexOf('//') === 0) return 'https:' + src;
  if (src.indexOf('http') === 0) return src;
  return SITE + (src.charAt(0) === '/' ? '' : '/') + src;
}

function _cleanTitle(t) {
  return String(t || '').replace(/&amp;/g, '&').replace(/&#039;/g, "'")
    .replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
}

// Parse movie cards out of a results page (<li> blocks with <h3> + year)
// and a browse page (featured <h2> films + showcased title links).
// Returns [{slug, lang, title, cover, year}]
function _parseList(html) {
  var out = [], seen = {}, m, i;
  function push(slug, lang, title, cover, year) {
    if (!slug || !title) return;
    var key = lang + ':' + slug;
    if (seen[key]) return;
    seen[key] = 1;
    out.push({
      slug: slug, lang: lang, title: _cleanTitle(title),
      cover: _absCover(cover), year: year ? String(year) : null
    });
  }
  // A: results page <li> — cover in block1, <h3> title, <p>YYYY<span>Lang
  var reA = /\/movie\/watch\/([A-Za-z0-9]+)\/\?lang=(\w+)"[^>]*><img[^>]*src="([^"]+)"[\s\S]{0,500}?<h3>([^<]+)<\/h3>[\s\S]{0,250}?<p>(\d{4})<span>/g;
  while ((m = reA.exec(html)) !== null) push(m[1], m[2], m[4], m[3], m[5]);
  // B: browse showcased items — cover + <a class="title">Title</a>
  var reB = /\/movie\/watch\/([A-Za-z0-9]+)\/\?lang=(\w+)"><img[^>]*src="([^"]+)"[^>]*>\s*<\/a><a[^>]*class="title"[^>]*>([^<]+)<\/a>/g;
  while ((m = reB.exec(html)) !== null) push(m[1], m[2], m[4], m[3], null);
  // C: browse featured films — movie_cover_link + <h2>Title</h2> + year
  var reC = /movie_cover_link"[^>]*href="\/movie\/watch\/([A-Za-z0-9]+)\/\?lang=(\w+)"><img[^>]*src="([^"]+)"[\s\S]{0,600}?<h2>([^<]+)<\/h2>[\s\S]{0,300}?<p>(\d{4})<span>/g;
  while ((m = reC.exec(html)) !== null) push(m[1], m[2], m[4], m[3], m[5]);
  // D: loose fallback — any watch link followed by a title link nearby
  if (!out.length) {
    var reD = /\/movie\/watch\/([A-Za-z0-9]+)\/\?lang=(\w+)"[^>]*>(?:<img[^>]*src="([^"]+)")?[\s\S]{0,400}?>([^<]{2,80})<\/a>/g;
    while ((m = reD.exec(html)) !== null) push(m[1], m[2], m[4], m[3], null);
  }
  return out;
}

function _toItem(c) {
  return {
    id: 'einthusan-' + c.lang + '-' + c.slug,
    title: c.title,
    url: 'einthusan://movie/' + c.slug + '/' + c.lang,
    type: 'movie',
    cover: c.cover || '',
    year: c.year
  };
}

function _browseRow(lg) {
  return _get(SITE + '/movie/browse/?lang=' + lg.lang).then(function (html) {
    var items = _parseList(html).slice(0, 20).map(_toItem);
    return { title: lg.label + ' Movies', items: items };
  }).catch(function () { return { title: lg.label + ' Movies', items: [] }; });
}

function getHome(opts) {
  var jobs = [];
  for (var i = 0; i < LANGS.length; i++) jobs.push(_browseRow(LANGS[i]));
  return Promise.all(jobs).then(function (rows) {
    var out = [];
    for (var j = 0; j < rows.length; j++) {
      if (rows[j].items && rows[j].items.length) out.push(rows[j]);
    }
    if (!out.length) throw new Error('Einthusan: empty home');
    return out;
  });
}

function _searchLang(q, lang) {
  var url = SITE + '/movie/results/?find=Search&query=' + encodeURIComponent(q) + '&lang=' + lang;
  return _get(url).then(function (html) {
    return _parseList(html).map(_toItem);
  }).catch(function () { return []; });
}

function search(query, page, opts) {
  var q = String(query || '').trim();
  if (!q) return Promise.resolve([]);
  // Search Tamil + Hindi + Telugu and merge (titles are per-language).
  var langs = ['tamil', 'hindi', 'telugu'];
  var chain = Promise.resolve([]), seen = {};
  langs.forEach(function (lg) {
    chain = chain.then(function (acc) {
      return _searchLang(q, lg).then(function (items) {
        for (var i = 0; i < items.length; i++) {
          if (!seen[items[i].id]) { seen[items[i].id] = 1; acc.push(items[i]); }
        }
        return acc;
      });
    });
  });
  return chain.then(function (all) { return all.slice(0, 30); });
}

function _movieOf(url) {
  var m = /einthusan:\/\/movie\/([A-Za-z0-9]+)\/(\w+)/.exec(String(url || ''));
  if (m) return { slug: m[1], lang: m[2] };
  m = /einthusan:\/\/play\/([A-Za-z0-9]+)\/(\w+)/.exec(String(url || ''));
  if (m) return { slug: m[1], lang: m[2] };
  m = /\/movie\/watch\/([A-Za-z0-9]+)\/\?lang=(\w+)/.exec(String(url || ''));
  if (m) return { slug: m[1], lang: m[2] };
  return null;
}

function _watchUrl(slug, lang) {
  return SITE + '/movie/watch/' + slug + '/?lang=' + lang;
}

function getDetail(url) {
  var mv = _movieOf(url);
  if (!mv) return Promise.reject(new Error('Einthusan: bad url ' + url));
  return _get(_watchUrl(mv.slug, mv.lang)).then(function (html) {
    var title = '', year = null, cover = '';
    var tm = /<title>([^<]*)<\/title>/i.exec(html);
    if (tm) {
      var t = _cleanTitle(tm[1]).replace(/\s*-\s*Einthusan\s*$/i, '');
      var ym = /^(.+?)\s*\((\d{4})\)/.exec(t);
      if (ym) { title = ym[1].trim(); year = ym[2]; }
      else title = t.replace(/\s+(Tamil|Hindi|Telugu|Malayalam|Kannada)\s+in\s+HD\s*$/i, '').trim();
    }
    var om = /og:image["'\s]+content=["']([^"']+)["']/i.exec(html);
    if (om) cover = _absCover(om[1]);
    if (!title) title = mv.slug;
    return {
      id: 'einthusan-' + mv.lang + '-' + mv.slug,
      title: title,
      url: 'einthusan://movie/' + mv.slug + '/' + mv.lang,
      type: 'movie',
      cover: cover,
      description: '',
      year: year,
      episodes: [{
        id: 'einthusan-play-' + mv.lang + '-' + mv.slug,
        title: title,
        url: 'einthusan://play/' + mv.slug + '/' + mv.lang,
        number: 1
      }]
    };
  });
}

function getEpisodes(url) {
  var mv = _movieOf(url);
  if (!mv) return Promise.reject(new Error('Einthusan: bad url ' + url));
  return getDetail(url).then(function (d) { return d.episodes || []; });
}

function getVideoSources(episodeUrl) {
  var mv = _movieOf(episodeUrl);
  if (!mv) return Promise.resolve([]);
  var watch = _watchUrl(mv.slug, mv.lang);
  return _get(watch).then(function (html) {
    var m = /data-mp4-link="([^"]+)"/.exec(html);
    if (!m) return [];
    var link = m[1].replace(/&amp;/g, '&').trim();
    // Rewrite the rotating bare-IP host to the site's own CDN host.
    link = link.replace(/^https?:\/\/[^\/]+/i, CDN);
    if (!/^https:\/\//.test(link)) return [];
    return [{
      url: link,
      container: 'mp4',
      quality: 'HD',
      label: 'Einthusan HD',
      headers: { 'User-Agent': UA, 'Referer': watch }
    }];
  }).catch(function () { return []; });
}
