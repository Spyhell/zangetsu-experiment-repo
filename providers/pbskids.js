/* PBS KIDS (pbskids.org) — free kids shows, full episodes, no login.
 * Backend: public content API (no auth) at content.services.pbskids.org.
 * Chain: GET /v2/kidspbsorg/home/ -> collections kids-show-spotlight +
 *   kids-programs-tier-1/2/3 (69 programs: slug/title/images)
 *   GET /v2/kidspbsorg/programs/<slug>/ -> object + collections
 *     episodes[] / clips[] (video: URI=urs.pbs.org HLS redirect,
 *     mp4=urs.pbs.org MP4 redirect, closedCaptionsMultiLanguage[])
 *   Video URI 302s to kids.pbs-video.pbs.org clear HLS master
 *   (no EXT-X-KEY; fMP4/CMAF variants to 720p; multi-audio group:
 *   English / English AD / Spanish / Spanish AD where offered, plus a
 *   subtitles group). MP4 redirect (720p) offered as fallback source.
 *   Captions exposed as WebVTT subtitles (en/es where offered).
 * Search: no public search endpoint (403 Missing Authentication Token),
 *   so search filters the home catalog locally by show title.
 * Livestream collection exists but its direct HLS 403s and the DRM
 *   variants need FairPlay/Widevine — VOD only here.
 * Verified 2026-12-08 from VM: Daniel Tiger "Snowflake Day!" master/
 *   variant/segment HTTP 200/200/206, Wild Kratts 18 episodes.
 * type: movie, lang: en, version 1.0.0 */
'use strict';

var _SITE = 'https://pbskids.org';
var _API = 'https://content.services.pbskids.org/v2/kidspbsorg';
var _UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
var _catalog = null;

function getInfo() {
  return {
    name: 'PBS KIDS',
    lang: 'en',
    baseUrl: _SITE,
    logo: 'https://pbskids.org/favicon.ico',
    type: 'movie',
    version: '1.0.0'
  };
}

function _withTimeout(promise, ms, label) {
  if (typeof setTimeout !== 'function' || typeof clearTimeout !== 'function') return promise;
  return new Promise(function (resolve, reject) {
    var done = false;
    var t = setTimeout(function () {
      if (!done) { done = true; reject(new Error('timeout: ' + label)); }
    }, ms || 20000);
    promise.then(function (v) {
      if (!done) { done = true; clearTimeout(t); resolve(v); }
    }, function (e) {
      if (!done) { done = true; clearTimeout(t); reject(e); }
    });
  });
}

function _getJson(path) {
  return _withTimeout(fetch(_API + path, {
    headers: { 'User-Agent': _UA, 'Accept': 'application/json', 'Referer': _SITE + '/' }
  }), 25000, 'GET ' + path).then(function (r) {
    if (!r.ok) throw new Error('HTTP ' + r.status + ' for ' + path);
    return r.json();
  });
}

function _toItem(p) {
  if (!p || !p.slug || !p.title) return null;
  var item = {
    id: 'pbskids-' + p.slug,
    title: String(p.title),
    url: 'pbskids://program/' + p.slug,
    type: 'movie'
  };
  var img = p.images || {};
  var cover = img.poster_2x3 || img.showcase || img.mezzanine_16x9 || img.logo;
  if (cover) item.cover = cover;
  var banner = img.banner || img.background || img.mezzanine_16x9;
  if (banner) item.banner = banner;
  return item;
}

function _items(list, seen) {
  var out = [];
  for (var i = 0; i < (list || []).length; i++) {
    var it = _toItem(list[i]);
    if (it && !seen[it.id]) { seen[it.id] = 1; out.push(it); }
  }
  return out;
}

function _loadHome() {
  return _getJson('/home/').then(function (d) {
    var cols = (d && d.collections) || {};
    function content(key) { return (cols[key] && cols[key].content) || []; }
    var seen = {};
    var rows = [];
    var featured = _items(content('kids-show-spotlight').concat(content('kids-programs-tier-1')), seen);
    if (featured.length) rows.push({ title: 'Popular Shows', items: featured });
    var more = _items(content('kids-programs-tier-2'), seen);
    if (more.length) rows.push({ title: 'More to Watch', items: more });
    var all = _items(content('kids-programs-tier-3'), seen);
    if (all.length) rows.push({ title: 'Classics & More', items: all });
    if (!rows.length) throw new Error('PBS KIDS: empty home');
    _catalog = [];
    for (var i = 0; i < rows.length; i++) {
      for (var j = 0; j < rows[i].items.length; j++) _catalog.push(rows[i].items[j]);
    }
    return rows;
  });
}

function getHome(opts) {
  return _loadHome();
}

function search(query, page, opts) {
  var q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  var words = q.split(/\s+/);
  function run(catalog) {
    var exact = [], partial = [];
    for (var i = 0; i < catalog.length; i++) {
      var t = catalog[i].title.toLowerCase();
      var all = true, any = false;
      for (var j = 0; j < words.length; j++) {
        if (t.indexOf(words[j]) !== -1) any = true; else all = false;
      }
      if (all) exact.push(catalog[i]);
      else if (any) partial.push(catalog[i]);
    }
    return exact.length ? exact : partial;
  }
  if (_catalog) return run(_catalog);
  return _loadHome().then(function () { return run(_catalog || []); });
}

function _slug(url) {
  var m = /pbskids:\/\/program\/(.+)$/.exec(String(url || ''));
  return m ? m[1] : null;
}

function _captions(v) {
  var out = [], seen = {};
  var list = v.closedCaptionsMultiLanguage || v.closedCaptions || [];
  for (var i = 0; i < list.length; i++) {
    var c = list[i];
    if (!c || !c.URI || !c.language) continue;
    if (String(c.format || '').toLowerCase() !== 'webvtt') continue;
    if (seen[c.language]) continue;
    seen[c.language] = 1;
    out.push([String(c.language), String(c.URI)]);
  }
  return out;
}

function _episodes(d) {
  var cols = (d && d.collections) || {};
  var eps = ((cols.episodes && cols.episodes.content) || []).slice();
  var isClips = false;
  if (!eps.length) {
    eps = ((cols.clips && cols.clips.content) || []).slice(0, 60);
    isClips = true;
  }
  eps.sort(function (a, b) {
    var da = String(a.air_date || ''), db = String(b.air_date || '');
    if (da < db) return -1;
    if (da > db) return 1;
    return 0;
  });
  var out = [];
  for (var i = 0; i < eps.length; i++) {
    var v = eps[i];
    if (!v || !v.URI) continue;
    var payload = { h: String(v.URI), m: v.mp4 ? String(v.mp4) : null, s: _captions(v) };
    var ep = {
      id: 'pbskids-ep-' + (v.id || i),
      title: String(v.title || ('Episode ' + (out.length + 1))),
      url: 'pbskids://video/' + encodeURIComponent(JSON.stringify(payload)),
      number: out.length + 1
    };
    var th = v.images && (v.images.mezzanine || v.images.poster);
    if (th) ep.thumbnail = th;
    out.push(ep);
  }
  if (!out.length) throw new Error('PBS KIDS: no playable episodes for this show');
  return out;
}

function getDetail(url, opts) {
  var slug = _slug(url);
  if (!slug) return Promise.reject(new Error('PBS KIDS: bad url ' + url));
  return _getJson('/programs/' + encodeURIComponent(slug) + '/').then(function (d) {
    var o = (d && d.object) || {};
    var detail = {
      id: 'pbskids-' + slug,
      title: String(o.title || 'PBS KIDS'),
      url: url,
      type: 'movie',
      description: o.description || o.short_description || null,
      year: null,
      episodes: _episodes(d)
    };
    var img = o.images || {};
    var cover = img.poster_2x3 || img.showcase || img.mezzanine_16x9 || img.logo;
    if (cover) detail.cover = cover;
    var banner = img.banner || img.background || img.mezzanine_16x9;
    if (banner) detail.banner = banner;
    return detail;
  });
}

function getEpisodes(url, opts) {
  var slug = _slug(url);
  if (!slug) return Promise.reject(new Error('PBS KIDS: bad url ' + url));
  return _getJson('/programs/' + encodeURIComponent(slug) + '/').then(_episodes);
}

function getVideoSources(episodeUrl) {
  var m = /pbskids:\/\/video\/(.+)$/.exec(String(episodeUrl || ''));
  if (!m) return Promise.reject(new Error('PBS KIDS: bad url ' + episodeUrl));
  var p;
  try { p = JSON.parse(decodeURIComponent(m[1])); }
  catch (e) { return Promise.reject(new Error('PBS KIDS: bad episode payload')); }
  var subs = [];
  var raw = p.s || [];
  for (var i = 0; i < raw.length; i++) {
    if (raw[i] && raw[i][0] && raw[i][1]) {
      subs.push({
        url: String(raw[i][1]),
        lang: String(raw[i][0]),
        label: raw[i][0] === 'es' ? 'Spanish' : 'English'
      });
    }
  }
  var out = [];
  if (p.h) {
    var hls = { url: String(p.h), label: 'PBS KIDS HLS', container: 'hls' };
    if (subs.length) hls.subtitles = subs;
    out.push(hls);
  }
  if (p.m) {
    var mp4 = { url: String(p.m), label: 'PBS KIDS MP4', container: 'mp4' };
    if (subs.length) mp4.subtitles = subs;
    out.push(mp4);
  }
  if (!out.length) return Promise.reject(new Error('PBS KIDS: no stream url'));
  return out;
}
