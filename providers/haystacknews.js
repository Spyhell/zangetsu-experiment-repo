// Haystack News — free ad-supported news clips (US local + world).
//
// Backend: plain SSR HTML scraping of https://www.haystack.tv (SvelteKit).
// The direct API (api.haystack.tv) is 401 anonymously — do NOT use it.
// Every page embeds its items in a `const data = [...]` script as JS-object
// literals: title, slug, shareUrl, snapshot720Url, publishedDate and
// mediaFiles.adaptive.url = direct CloudFront master m3u8 (no DRM, no
// Referer/Auth needed). Two item shapes exist (home playlist vs search /
// detail) but in both the title/slug precede mediaFiles, so parsing anchors
// on each master m3u8 and looks backwards for the nearest title/slug.
//   home:   GET https://www.haystack.tv/                     -> 10 items
//   search: GET https://www.haystack.tv/results?search_query=<q> -> 10 items
//   detail: GET https://www.haystack.tv/v/<slug>           -> main clip first
// Streams are short news clips; the master m3u8 carries 480p+720p renditions
// and an English subtitle group. Home has no paging (10 latest only).
// ES5 only.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'haystacknews';

var _BASE = 'https://www.haystack.tv';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// Timer-safe timeout: race only when BOTH timers exist, else return the
// bare promise and rely on the app's own per-call timeout (the phone JS
// runtime lacks clearTimeout in some builds — see AnimeAlbTV v1.0.2).
function _raceTimeout(p, ms) {
  if (typeof setTimeout !== 'function' || typeof clearTimeout !== 'function') {
    return p;
  }
  var t;
  var timer = new Promise(function (resolve, reject) {
    t = setTimeout(function () { reject(new Error('Haystack News: timed out')); }, ms);
  });
  return Promise.race([p, timer]).then(function (v) {
    clearTimeout(t);
    return v;
  }, function (e) {
    clearTimeout(t);
    throw e;
  });
}

function _get(url) {
  return _raceTimeout(fetch(url, {
    headers: { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml' }
  }).then(function (r) {
    if (!r.ok) throw new Error('Haystack News: HTTP ' + r.status);
    return r.text();
  }), 20000).catch(function (e) {
    // One retry: mobile/VM networks sometimes reset a large transfer
    // mid-body (observed on the results page); GETs are idempotent.
    return _raceTimeout(fetch(url, {
      headers: { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml' }
    }).then(function (r) {
      if (!r.ok) throw new Error('Haystack News: HTTP ' + r.status);
      return r.text();
    }), 20000);
  });
}

function _trim(s) { return String(s == null ? '' : s).replace(/^\s+|\s+$/g, ''); }

// Decode JS string escapes (\", \\, \/, \n, \uXXXX) found in the data script.
function _unescape(s) {
  return String(s).replace(/\\(u[0-9a-fA-F]{4}|.)/g, function (m, e) {
    if (e.charAt(0) === 'u') return String.fromCharCode(parseInt(e.slice(1), 16));
    if (e === 'n') return '\n';
    if (e === 't') return '\t';
    if (e === 'r') return '\r';
    return e;
  });
}

// Last match of `re` in `text`, or null. `re` must not be global.
function _last(text, re) {
  var m = null, cur;
  var g = new RegExp(re.source, 'g');
  while ((cur = g.exec(text)) !== null) m = cur;
  return m;
}

// Parse every embedded stream item in a Haystack page. Anchors on each
// `mediaFiles:{adaptive:{url:"..._master.m3u8"}` and reads the fields that
// precede it (title/slug are always before mediaFiles in both shapes).
function _parseItems(html) {
  var out = [];
  var seen = {};
  var re = /mediaFiles:\{adaptive:\{url:"([^"]+_master\.m3u8)"/g;
  var m;
  while ((m = re.exec(html)) !== null) {
    var master = m[1];
    var back = html.slice(Math.max(0, m.index - 5000), m.index);
    var fwd = html.slice(m.index, m.index + 3000);
    var tm = _last(back, /title:"((?:\\.|[^"\\])*)"/);
    var sm = _last(back, /slug:"([^"]+)"/);
    if (!tm || !sm) continue;
    var title = _unescape(_trim(tm[1]));
    var slug = sm[1];
    if (!title || !slug || seen[slug]) continue;
    seen[slug] = true;
    var share = _last(back, /shareUrl:"(https:\/\/www\.haystack\.tv\/v\/[^"]+)"/)
      || _last(fwd, /shareUrl:"(https:\/\/www\.haystack\.tv\/v\/[^"]+)"/);
    var url = share ? share[1] : _BASE + '/v/' + slug;
    var cover = null;
    var snap = _last(back, /snapshot720Url:"([^"]+)"/)
      || _last(back, /snapshotUrl:"([^"]+)"/);
    if (snap) {
      cover = snap[1];
    } else {
      var th = _last(back, /thumbnail:\{"720":"([^"]+)"/);
      if (th) cover = 'https://img.haystack.tv/v1/720x405/haystack-thumbnails/' + th[1];
    }
    var year = null;
    var dm = _last(back, /publishedDate:"(\d{4})-\d{2}-\d{2}/);
    if (dm) year = dm[1];
    var station = null;
    var am = _last(back, /author:"([^"]+)"/);
    if (am) {
      station = am[1];
    } else {
      var cm = _last(fwd, /channel:\{name:"([^"]+)",title:"((?:\\.|[^"\\])*)"/);
      if (cm) station = _unescape(cm[2]);
    }
    var dur = null;
    var du = _last(back, /duration:([\d.]+)/);
    if (du) dur = parseFloat(du[1]);
    var subs = [];
    var cc = _last(back, /cc:\[\{label:"([^"]*)",lang:"([^"]*)",type:"vtt",url:"([^"]+)"\]/);
    if (cc && cc[3]) subs.push({ url: cc[3], lang: cc[2] || 'en', label: cc[1] || 'English' });
    out.push({
      id: slug, title: title, url: url, type: 'movie',
      cover: cover, year: year,
      _master: master, _station: station, _dur: dur, _subs: subs
    });
  }
  return out;
}

function _toItem(it) {
  return { id: it.id, title: it.title, url: it.url, type: 'movie', cover: it.cover || undefined, year: it.year || null };
}

function _toEpisode(it) {
  return { id: it.id, title: it.title, url: it._master, number: 1, thumbnail: it.cover || undefined };
}

function _detailOf(it) {
  var desc = null;
  if (it._station) desc = 'From ' + it._station;
  if (it._dur) desc = (desc ? desc + '  |  ' : '') + Math.round(it._dur / 60) + ' min';
  return {
    id: it.id, title: it.title, url: it.url, type: 'movie',
    cover: it.cover || undefined, description: desc, year: it.year || null,
    episodes: [_toEpisode(it)]
  };
}

function getInfo() {
  return {
    name: 'Haystack News', lang: 'en', baseUrl: _BASE,
    logo: _BASE + '/favicon.ico', type: 'movie', version: '1.0.0'
  };
}

function getHome(opts) {
  return _get(_BASE + '/').then(function (html) {
    var items = _parseItems(html);
    if (!items.length) throw new Error('Haystack News: no headlines on home page');
    return [{ title: 'Top Stories', items: items.map(_toItem) }];
  });
}

function search(query, page, opts) {
  var q = _trim(query);
  if (!q) return Promise.resolve([]);
  return _get(_BASE + '/results?search_query=' + encodeURIComponent(q))
    .then(function (html) { return _parseItems(html).map(_toItem); });
}

function getDetail(url, opts) {
  return _get(url).then(function (html) {
    var items = _parseItems(html);
    if (!items.length) throw new Error('Haystack News: clip not found');
    return _detailOf(items[0]);
  });
}

function getEpisodes(url, opts) {
  return _get(url).then(function (html) {
    var items = _parseItems(html);
    if (!items.length) throw new Error('Haystack News: clip not found');
    return [_toEpisode(items[0])];
  });
}

function getVideoSources(episodeUrl) {
  // Episode URLs are the master m3u8 themselves — return as-is.
  if (/\.m3u8(\?|$)/i.test(String(episodeUrl || ''))) {
    return Promise.resolve([{
      url: episodeUrl, quality: 'auto', label: 'Auto',
      container: 'hls'
    }]);
  }
  // Fallback: a /v/<slug> URL — resolve the master from the detail page.
  return _get(episodeUrl).then(function (html) {
    var items = _parseItems(html);
    if (!items.length || !items[0]._master) throw new Error('Haystack News: no stream found');
    var src = { url: items[0]._master, quality: 'auto', label: 'Auto', container: 'hls' };
    if (items[0]._subs && items[0]._subs.length) src.subtitles = items[0]._subs;
    return [src];
  });
}
