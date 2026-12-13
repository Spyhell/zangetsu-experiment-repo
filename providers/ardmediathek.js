// ARD Mediathek source for the Zangetsu app.
// Backend: ardmediathek.de public page-gateway JSON API - no key, no login.
//   Home:   GET api.ardmediathek.de/page-gateway/pages/ard/home?embedded=true
//           widgets[] with teasers (rows without id, lazy fallback).
//   Search: GET .../pages/ard/search?searchString=<q>&embedded=true
//           vodResults + showResults teasers.
//   Detail: teaser links.target.href verbatim. Show/grouping pages carry
//           gridlist teasers (= episodes); item pages carry a
//           player_ondemand widget.
//   Stream: player_ondemand.mediaCollection.embedded.streams[] - clear HLS
//           (application/vnd.apple.mpegurl) + progressive MP4, per audio
//           kind (standard / audio-description / speech-optimized exposed
//           as separate labelled sources = multi-audio), webvtt subtitles
//           with lang. geoblocked / blockedByLoginOnly titles throw a
//           clear message instead of a dead stream. Sampled streams are
//           /weltweit/ (worldwide); India playback unverified - DE-only
//           titles self-filter via geoblocked at stream time.
// ES5 only.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'ardmediathek';

var API = 'https://api.ardmediathek.de/page-gateway';
var SITE = 'https://www.ardmediathek.de';
var UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';

function getInfo() {
  return {
    name: 'ARD Mediathek', lang: 'de',
    baseUrl: SITE,
    logo: SITE + '/favicon.ico',
    type: 'movie', version: '1.0.0'
  };
}

function _trim(s) { return String(s == null ? '' : s).trim(); }
function _enc(s) { return encodeURIComponent(String(s == null ? '' : s)); }
function _dec(s) {
  try { return decodeURIComponent(String(s || '')); } catch (e) { return String(s || ''); }
}

// Timer-safe withTimeout: race only when BOTH timers exist.
function _withTimeout(promise, ms, label) {
  if (typeof setTimeout !== 'function' || typeof clearTimeout !== 'function') return promise;
  var t = null;
  var timer = new Promise(function (_, rej) {
    t = setTimeout(function () { rej(new Error('ARD Mediathek: timeout ' + label)); }, ms);
  });
  return Promise.race([promise, timer]).then(function (v) {
    clearTimeout(t); return v;
  }, function (e) { clearTimeout(t); throw e; });
}

function _getJson(url) {
  var headers = { 'User-Agent': UA, 'Accept': 'application/json', 'Connection': 'close' };
  return _withTimeout(fetch(url, { headers: headers }), 30000, url).then(function (r) {
    if (!r.ok) throw new Error('ARD Mediathek: HTTP ' + r.status + ' ' + url);
    return r.json();
  });
}

function _cover(t) {
  var imgs = t.images || {};
  var im = imgs.aspect16x9 || imgs['16x9'] || imgs.aspect1x1 || imgs['1x1'] || null;
  if (!im || !im.src) return null;
  return String(im.src).replace('{width}', '640');
}

function _kindOf(t) {
  var c = t.coreAssetType || '';
  if (c === 'EPISODE' || c === 'SINGLE' || c === 'CLIP') return 'video';
  if (c.indexOf('SERIES') !== -1 || c === 'SHOW') return 'show';
  return null;
}

// Item urls self-contained: ardmediathek://<kind>?href=&t=&c=
function _toItem(t) {
  if (!t || !t.id) return null;
  var kind = _kindOf(t);
  if (!kind) return null;
  var href = t.links && t.links.target && t.links.target.href;
  if (!href) return null;
  var title = _trim(t.longTitle || t.mediumTitle || '');
  if (!title) return null;
  // Skip audio-description / sign-language duplicate teasers in listings;
  // those audio kinds are exposed as stream labels on the main title.
  if (/\((Audiodeskription|Gebärdensprache)\)\s*$/.test(title)) return null;
  var cover = _cover(t);
  return {
    id: 'ardmediathek:' + kind + ':' + t.id,
    title: title,
    url: 'ardmediathek://' + kind + '?href=' + _enc(href) +
      '&t=' + _enc(title) + '&c=' + _enc(cover || ''),
    type: 'movie',
    cover: cover || undefined
  };
}

function _parseUrl(url) {
  var m = /^ardmediathek:\/\/([^?]+)\?(.*)$/.exec(String(url || ''));
  if (!m) return null;
  var q = {};
  var parts = (m[2] || '').split('&');
  for (var i = 0; i < parts.length; i++) {
    var kv = parts[i].split('=');
    if (kv[0]) q[kv[0]] = _dec(kv.slice(1).join('='));
  }
  return { kind: m[1], q: q };
}

function getHome(opts) {
  return _getJson(API + '/pages/ard/home?embedded=true').then(function (d) {
    var rows = [];
    var widgets = (d && d.widgets) || [];
    for (var i = 0; i < widgets.length && rows.length < 8; i++) {
      var w = widgets[i];
      if (!w || !w.title || !w.teasers || !w.teasers.length) continue;
      var items = [], seen = {};
      for (var j = 0; j < w.teasers.length && items.length < 20; j++) {
        var it = _toItem(w.teasers[j]);
        if (it && !seen[it.id]) { seen[it.id] = true; items.push(it); }
      }
      if (items.length >= 3) rows.push({ title: _trim(w.title), items: items });
    }
    if (!rows.length) throw new Error('ARD Mediathek: home came back empty');
    return rows;
  });
}

function search(query, page, opts) {
  var q = _trim(query);
  if (!q) return Promise.resolve([]);
  return _getJson(API + '/pages/ard/search?searchString=' + _enc(q) + '&embedded=true')
    .then(function (d) {
      var out = [], seen = {};
      var lists = [(d && d.vodResults) || [], (d && d.showResults) || []];
      for (var i = 0; i < lists.length; i++) {
        for (var j = 0; j < lists[i].length && out.length < 30; j++) {
          var it = _toItem(lists[i][j]);
          if (it && !seen[it.id]) { seen[it.id] = true; out.push(it); }
        }
      }
      return out;
    });
}

function _showEpisodes(href) {
  return _getJson(href).then(function (d) {
    var eps = [], seen = {};
    var widgets = (d && d.widgets) || [];
    for (var i = 0; i < widgets.length; i++) {
      var teasers = (widgets[i] && widgets[i].teasers) || [];
      for (var j = 0; j < teasers.length && eps.length < 100; j++) {
        var t = teasers[j];
        if (!t || _kindOf(t) !== 'video') continue;
        var it = _toItem(t);
        if (!it || seen[it.id]) continue;
        seen[it.id] = true;
        eps.push({
          id: 'ardmediathek:ep:' + t.id,
          number: eps.length + 1,
          title: it.title,
          url: it.url,
          thumbnail: it.cover || undefined
        });
      }
      if (eps.length) break;
    }
    return eps;
  });
}

function _singleEpisode(p) {
  return [{
    id: 'ardmediathek:ep:' + (p.q.href || ''),
    number: 1,
    title: p.q.t || 'Watch',
    url: 'ardmediathek://video?href=' + _enc(p.q.href || '') +
      '&t=' + _enc(p.q.t || '') + '&c=' + _enc(p.q.c || '')
  }];
}

function getDetail(url, opts) {
  var p = _parseUrl(url);
  if (!p || !p.q.href) return Promise.reject(new Error('ARD Mediathek: bad url'));
  var base = {
    id: 'ardmediathek:' + p.kind + ':' + p.q.href,
    title: p.q.t || 'ARD Mediathek',
    url: url,
    type: 'movie',
    cover: p.q.c || undefined
  };
  if (p.kind === 'show') {
    return _showEpisodes(p.q.href).then(function (eps) {
      base.episodes = eps;
      return base;
    });
  }
  base.episodes = _singleEpisode(p);
  return Promise.resolve(base);
}

function getEpisodes(url, opts) {
  var p = _parseUrl(url);
  if (!p || !p.q.href) return Promise.reject(new Error('ARD Mediathek: bad url'));
  if (p.kind === 'show') return _showEpisodes(p.q.href);
  return Promise.resolve(_singleEpisode(p));
}

function _lang(code) {
  var c = String(code || '').toLowerCase();
  if (c === 'deu' || c === 'ger') return 'de';
  if (c === 'eng') return 'en';
  return c.slice(0, 2) || 'de';
}

function getVideoSources(episodeUrl, opts) {
  var p = _parseUrl(episodeUrl);
  if (!p || !p.q.href) return Promise.reject(new Error('ARD Mediathek: bad episode url'));
  var href = p.q.href;
  if (href.indexOf('devicetype=') === -1) {
    href += (href.indexOf('?') === -1 ? '?' : '&') + 'devicetype=pc&embedded=true';
  }
  return _getJson(href).then(function (d) {
    var widgets = (d && d.widgets) || [];
    var player = null;
    for (var i = 0; i < widgets.length; i++) {
      if (widgets[i] && widgets[i].type === 'player_ondemand') { player = widgets[i]; break; }
    }
    if (!player) throw new Error('ARD Mediathek: no player for this title');
    if (player.geoblocked) throw new Error('ARD Mediathek: geo-blocked in your region');
    if (player.blockedByLoginOnly) throw new Error('ARD Mediathek: login-only / not yet released');
    var mc = player.mediaCollection && player.mediaCollection.embedded;
    if (!mc) throw new Error('ARD Mediathek: no media collection');
    if (mc.isGeoBlocked) throw new Error('ARD Mediathek: geo-blocked in your region');

    var subs = [];
    var subList = mc.subtitles || [];
    for (var s = 0; s < subList.length; s++) {
      var sources = subList[s].sources || [];
      for (var k = 0; k < sources.length; k++) {
        if (sources[k].kind === 'webvtt' && sources[k].url) {
          subs.push({
            url: sources[k].url,
            lang: _lang(subList[s].languageCode),
            label: _lang(subList[s].languageCode).toUpperCase()
          });
        }
      }
    }

    // One HLS source per audio kind (multi-audio exposed), plus best MP4.
    var out = [], seenAudio = {};
    var streams = mc.streams || [];
    var bestMp4 = null;
    for (var a = 0; a < streams.length; a++) {
      var media = (streams[a] && streams[a].media) || [];
      for (var b = 0; b < media.length; b++) {
        var m = media[b];
        if (!m || !m.url) continue;
        var audio = (m.audios && m.audios[0]) || {};
        var audioKind = audio.kind || 'standard';
        if (m.mimeType === 'application/vnd.apple.mpegurl') {
          if (seenAudio[audioKind]) continue;
          seenAudio[audioKind] = true;
          var label = audioKind === 'standard' ? 'German'
            : audioKind === 'audio-description' ? 'German (Audio Description)'
            : audioKind === 'speech-optimized' ? 'German (Clear Speech)'
            : 'German (' + audioKind + ')';
          var src = {
            url: m.url, quality: 'Auto', container: 'hls', label: label,
            
          };
          if (subs.length) src.subtitles = subs;
          out.push(src);
        } else if (m.mimeType === 'video/mp4' && audioKind === 'standard') {
          if (!bestMp4 || (m.maxVResolutionPx || 0) > (bestMp4.maxVResolutionPx || 0)) {
            bestMp4 = m;
          }
        }
      }
    }
    if (bestMp4) {
      var mp4 = {
        url: bestMp4.url,
        quality: bestMp4.forcedLabel || 'MP4',
        container: 'mp4', label: 'German MP4', 
      };
      if (subs.length) mp4.subtitles = subs;
      out.push(mp4);
    }
    if (!out.length) throw new Error('ARD Mediathek: no playable stream');
    return out;
  });
}
