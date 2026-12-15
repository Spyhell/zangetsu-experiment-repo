// 3Cat source for the Zangetsu app.
// Backend: 3Cat / CCMA (Catalan public TV, 3cat.cat) public JSON APIs —
// no key, no login.
//   Home rows: GET https://api.ccma.cat/videos?_format=json
//     &geolocalitzacio=TOTS&ordre=-data_publicacio&tipus_contingut=PPD
//     [&canal=PUC_TV3|PUC_33|PUC_TV3EI]  (TOTS = not geo-blocked;
//     ESPANYA/CATALUNYA titles are excluded everywhere)
//   Search:    GET https://api.ccma.cat/cercador/tot?_format=json
//     &text=<q>&tipologia=DTY_VIDEO_MM — search has no geo field, so
//     hits are geo-filtered via the media endpoint (geo must be TOTS).
//   Stream:    GET https://api-media.ccma.cat/pvideo/media.jsp
//     ?media=video&version=0s&idint=<id>&profile=pc&format=dm
//     -> media.url[] direct MP4s (720p/576p/360p, clear, range-verified
//     206 on 2026-12-14; DASH .mpd entries skipped) + subtitols[]
//     VTT tracks exposed with lang when present. Single audio (Catalan).
// Free public-broadcaster catalog. India playback unverified (TOTS
// titles are worldwide by design). ES5 only.

var API = 'https://api.ccma.cat';
var MEDIA = 'https://api-media.ccma.cat/pvideo/media.jsp';
var SITE = 'https://www.3cat.cat';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

function getInfo() {
  return {
    name: '3Cat', lang: 'ca',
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

// Timer-safe withTimeout: the app runtime may lack setTimeout/clearTimeout
// (AnimeAlbTV v1.0.3 lesson) — race only when BOTH exist, else bare promise.
function _withTimeout(promise, ms, label) {
  if (typeof setTimeout !== 'function' || typeof clearTimeout !== 'function') return promise;
  var t = null;
  var timer = new Promise(function (_, rej) {
    t = setTimeout(function () { rej(new Error('3Cat: timeout ' + label)); }, ms);
  });
  return Promise.race([promise, timer]).then(function (v) {
    clearTimeout(t); return v;
  }, function (e) { clearTimeout(t); throw e; });
}

function _getJson(url) {
  var headers = { 'User-Agent': UA, 'Accept': 'application/json', 'Connection': 'close' };
  return _withTimeout(fetch(url, { headers: headers }), 25000, url).then(function (r) {
    if (!r.ok) throw new Error('3Cat: HTTP ' + r.status + ' ' + url);
    return r.json();
  });
}

function _cover(o) {
  var imgs = null;
  if (o && o.imatges) {
    if (o.imatges instanceof Array) imgs = o.imatges;
    else if (o.imatges.imatge instanceof Array) imgs = o.imatges.imatge;
  }
  if (!imgs || !imgs.length) return null;
  var best = null;
  for (var i = 0; i < imgs.length; i++) {
    var im = imgs[i];
    if (!im || !im.text) continue;
    if (im.mida === 'MASTER' || im.mida === '1014x570' || im.mida === '670x378') { best = im.text; break; }
    if (!best) best = im.text;
  }
  return best;
}

function _title(o) {
  var t = _trim(o.titol || o.permatitle || '');
  var prog = _trim(o.programa || o.avantitol || '');
  if (prog && t && t.indexOf(prog) === -1 && !/^\d{2}\/\d{2}\/\d{4}$/.test(t)) {
    return prog + ' - ' + t;
  }
  return t || prog || '3Cat';
}

// Item urls are self-contained: threecat://video/<id>?t=&c=&d=
function _toItem(o) {
  if (!o || !o.id) return null;
  var title = _title(o);
  if (!title) return null;
  var cover = _cover(o) || '';
  var desc = _trim(o.entradeta || o.entradeta_promo || '');
  return {
    id: 'threecat:' + o.id,
    title: title,
    url: 'threecat://video/' + o.id + '?t=' + _enc(title) +
      '&c=' + _enc(cover) + '&d=' + _enc(desc),
    type: 'movie',
    cover: cover || undefined,
    description: desc || undefined
  };
}

function _parseUrl(url) {
  var m = /^threecat:\/\/(video|play)\/([^?]+)(?:\?(.*))?$/.exec(String(url || ''));
  if (!m) return null;
  var q = {};
  var parts = (m[3] || '').split('&');
  for (var i = 0; i < parts.length; i++) {
    var kv = parts[i].split('=');
    if (kv[0]) q[kv[0]] = _dec(kv[1] || '');
  }
  return { kind: m[1], id: m[2], q: q };
}

function _media(id) {
  return _getJson(MEDIA + '?media=video&version=0s&idint=' + _enc(id) +
    '&profile=pc&format=dm');
}

var _ROWS = [
  ['Latest Programmes', ''],
  ['TV3', '&canal=PUC_TV3'],
  ['El 33', '&canal=PUC_33'],
  ['3Cat Originals', '&canal=PUC_TV3EI']
];

function _row(title, extra) {
  var u = API + '/videos?_format=json&items_pagina=20&pagina=1' +
    '&geolocalitzacio=TOTS&ordre=-data_publicacio&tipus_contingut=PPD' + extra;
  return _getJson(u).then(function (d) {
    var items = [];
    var list = (d && d.resposta && d.resposta.items && d.resposta.items.item) || [];
    for (var i = 0; i < list.length; i++) {
      var it = _toItem(list[i]);
      if (it) items.push(it);
    }
    if (!items.length) return null;
    return { title: title, items: items };
  });
}

function getHome(opts) {
  var jobs = _ROWS.map(function (r) {
    return _row(r[0], r[1]).catch(function () { return null; });
  });
  return Promise.all(jobs).then(function (rows) {
    var out = [];
    for (var i = 0; i < rows.length; i++) if (rows[i]) out.push(rows[i]);
    if (!out.length) throw new Error('3Cat: home came back empty');
    return out;
  });
}

function search(query, page, opts) {
  var q = _trim(query);
  if (!q) return Promise.resolve([]);
  var pg = parseInt(page, 10);
  if (isNaN(pg) || pg < 1) pg = 1;
  var u = API + '/cercador/tot?_format=json&text=' + _enc(q) +
    '&tipologia=DTY_VIDEO_MM&items_pagina=20&pagina=' + pg +
    '&sdom=img&version=2.0&https=true&master=yes';
  return _getJson(u).then(function (d) {
    var list = (d && d.resposta && d.resposta.items && d.resposta.items.item) || [];
    // Search results carry no geo field and many films are ESPANYA-only;
    // verify geo=TOTS via the media endpoint before listing (cap 12).
    var cand = list.slice(0, 12);
    var jobs = cand.map(function (o) {
      return _media(o.id).then(function (m) {
        if (m && m.media && m.media.geo === 'TOTS') return _toItem(o);
        return null;
      }).catch(function () { return null; });
    });
    return Promise.all(jobs).then(function (items) {
      var out = [];
      for (var i = 0; i < items.length; i++) if (items[i]) out.push(items[i]);
      return out;
    });
  });
}

function _singleEpisode(p) {
  return [{
    id: 'threecat:ep:' + p.id,
    number: 1,
    title: 'Watch',
    url: 'threecat://play/' + p.id
  }];
}

function getDetail(url, opts) {
  var p = _parseUrl(url);
  if (!p) return Promise.reject(new Error('3Cat: bad url'));
  var base = {
    id: 'threecat:' + p.id,
    title: p.q.t || '3Cat',
    url: url,
    type: 'movie',
    cover: p.q.c || undefined,
    description: p.q.d || undefined,
    episodes: _singleEpisode(p)
  };
  return _media(p.id).then(function (m) {
    var info = (m && m.informacio) || {};
    if (info.titol) base.title = _trim(info.titol);
    if (info.descripcio) base.description = _trim(info.descripcio);
    if (m && m.imatges && m.imatges.url) base.cover = m.imatges.url;
    return base;
  }).catch(function () { return base; });
}

function getEpisodes(url, opts) {
  var p = _parseUrl(url);
  if (!p) return Promise.reject(new Error('3Cat: bad url'));
  return Promise.resolve(_singleEpisode(p));
}

function getVideoSources(episodeUrl, opts) {
  var p = _parseUrl(episodeUrl);
  if (!p) return Promise.reject(new Error('3Cat: bad episode url'));
  return _media(p.id).then(function (m) {
    if (!m || !m.media) throw new Error('3Cat: no media for this title');
    if (m.media.geo && m.media.geo !== 'TOTS') {
      throw new Error('3Cat: title is geo-blocked (' + m.media.geo + ')');
    }
    var subs = [];
    var st = m.subtitols || [];
    for (var i = 0; i < st.length; i++) {
      if (st[i] && st[i].url) {
        subs.push({
          url: st[i].url,
          lang: _trim(st[i].iso || 'ca').toLowerCase(),
          label: _trim(st[i].text || st[i].iso || 'ca')
        });
      }
    }
    var out = [];
    var urls = m.media.url || [];
    for (var j = 0; j < urls.length; j++) {
      var f = urls[j] && urls[j].file;
      if (!f || !/^https?:\/\//i.test(f)) continue;
      if (/\.mpd($|\?)/i.test(f)) continue; // DASH not playable here
      if (!/\.mp4($|\?)/i.test(f) && !/\.m3u8($|\?)/i.test(f)) continue;
      var src = {
        url: f,
        quality: _trim(urls[j].label || 'Auto'),
        container: /\.m3u8($|\?)/i.test(f) ? 'hls' : 'mp4'
      };
      if (subs.length) src.subtitles = subs;
      out.push(src);
    }
    if (!out.length) throw new Error('3Cat: no playable MP4/HLS stream');
    return out;
  });
}
