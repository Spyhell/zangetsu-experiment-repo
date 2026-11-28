/* Classic Cartoons — public-domain classic animation from archive.org.
 * Popeye, Betty Boop, and other public-domain cartoon shorts.
 * Search + metadata via archive.org JSON APIs, direct MP4 streams, no login.
 * type: anime, lang: en, version 1.0.0 */
'use strict';

var _SITE = 'https://archive.org';
var _UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

function getInfo() {
  return {
    name: 'Classic Cartoons',
    lang: 'en',
    baseUrl: _SITE,
    logo: _SITE + '/favicon.ico',
    type: 'anime',
    version: '1.0.1'
  };
}

function _getJson(url) {
  return fetch(url, { headers: { 'User-Agent': _UA, 'Accept': 'application/json', 'Connection': 'close' } }).then(function (r) {
    if (!r.ok) throw new Error('HTTP ' + r.status + ' for ' + url);
    return r.json();
  });
}

function _idOf(url) {
  var m = /^cc:\/\/\/(?:toon|watch)\/(.+)$/.exec(url || '');
  return m ? m[1] : null;
}

function _cover(identifier) {
  return _SITE + '/services/img/' + identifier;
}

function _yearStr(v) {
  if (v == null) return null;
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') { var t = v.trim(); return t ? t : null; }
  return null;
}

function _descStr(v) {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (v instanceof Array) return v.join('\n\n');
  return String(v);
}

function _docToItem(doc) {
  var identifier = doc.identifier;
  if (!identifier) return null;
  return {
    id: 'cc://' + identifier,
    title: doc.title || identifier,
    url: 'cc:///toon/' + identifier,
    type: 'anime',
    cover: _cover(identifier),
    year: _yearStr(doc.year)
  };
}

function _searchApi(query, start, rows) {
  var q = 'title:(' + query + ') AND collection:classic_cartoons AND mediatype:movies';
  var url = _SITE + '/advancedsearch.php?q=' + encodeURIComponent(q) +
    '&fl[]=identifier&fl[]=title&fl[]=year' +
    '&rows=' + rows + '&start=' + start + '&output=json';
  return _getJson(url).then(function (d) {
    var docs = (((d || {}).response || {}).docs) || [];
    var items = [];
    for (var i = 0; i < docs.length; i++) {
      var it = _docToItem(docs[i]);
      if (it) items.push(it);
    }
    return items;
  });
}

function search(query, page, opts) {
  var p = page && page > 0 ? page : 1;
  var rows = 20;
  return _searchApi(query, (p - 1) * rows, rows);
}

function _homeRow(title, sort, rows) {
  var q = 'collection:classic_cartoons AND mediatype:movies';
  var url = _SITE + '/advancedsearch.php?q=' + encodeURIComponent(q) +
    '&fl[]=identifier&fl[]=title&fl[]=year' +
    '&rows=' + rows + '&sort[]=' + encodeURIComponent(sort) + '&output=json';
  return _getJson(url).then(function (d) {
    var docs = (((d || {}).response || {}).docs) || [];
    var items = [];
    for (var i = 0; i < docs.length; i++) {
      var it = _docToItem(docs[i]);
      if (it) items.push(it);
    }
    return { title: title, items: items };
  });
}

function getHome(opts) {
  return Promise.all([
    _homeRow('Most Downloaded', 'downloads desc', 20),
    _homeRow('Recently Added', 'addeddate desc', 20)
  ]);
}

function _metadata(identifier) {
  return _getJson(_SITE + '/metadata/' + encodeURIComponent(identifier));
}

function getDetail(url, opts) {
  var identifier = _idOf(url);
  if (!identifier) return Promise.reject(new Error('bad url: ' + url));
  return _metadata(identifier).then(function (d) {
    var meta = (d || {}).metadata || {};
    var title = meta.title || identifier;
    var epUrl = 'cc:///watch/' + identifier;
    return {
      id: 'cc://' + identifier,
      title: title,
      url: 'cc:///toon/' + identifier,
      type: 'anime',
      year: _yearStr(meta.year),
      cover: _cover(identifier),
      description: _descStr(meta.description),
      episodes: [{ id: epUrl, title: title, url: epUrl, number: 1 }]
    };
  });
}

function getEpisodes(url, opts) {
  var identifier = _idOf(url);
  if (!identifier) return Promise.reject(new Error('bad url: ' + url));
  return _metadata(identifier).then(function (d) {
    var meta = (d || {}).metadata || {};
    return [{
      id: 'cc:///watch/' + identifier,
      title: meta.title || identifier,
      url: 'cc:///watch/' + identifier,
      number: 1
    }];
  });
}

function _guessQuality(name) {
  var n = (name || '').toLowerCase();
  if (/2160|4k|uhd/.test(n)) return '2160p';
  if (/1080/.test(n)) return '1080p';
  if (/720|512kb/.test(n)) return '720p';
  if (/480/.test(n)) return '480p';
  if (/360/.test(n)) return '360p';
  return undefined;
}

/* 2026-11-23: 'Connection: close' — archive.org closes keep-alive sockets after a response; a reused socket dies with UND_ERR_SOCKET on the next request in the same process (verified: metadata 200, download fetch UND_ERR_SOCKET, 206 with Connection: close). */
/* archive.org/download/<id>/<file> answers 302 -> a dn*.archive.org node.
 * Resolve it here with a 2-byte ranged request and hand the player the
 * direct CDN URL. Falls back to the plain download URL if the resolve fails. */
function _resolveDirect(dlUrl) {
  return fetch(dlUrl, {
    headers: { 'User-Agent': _UA, 'Range': 'bytes=0-1', 'Connection': 'close' }
  }).then(function (r) {
    return (r && r.url) ? r.url : dlUrl;
  }, function () { return dlUrl; });
}

function _encPath(name) {
  return name.split('/').map(function (seg) { return encodeURIComponent(seg); }).join('/');
}

function getVideoSources(episodeUrl) {
  var identifier = _idOf(episodeUrl);
  if (!identifier) return Promise.reject(new Error('bad url: ' + episodeUrl));
  return _metadata(identifier).then(function (d) {
    var files = (d || {}).files || [];
    var mp4s = [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      var name = f.name || '';
      if (/\.mp4$/i.test(name)) mp4s.push({ name: name, size: parseInt(f.size || '0', 10) || 0 });
    }
    if (!mp4s.length) throw new Error('no mp4 files for ' + identifier);
    // Prefer the small 512kb derivatives (fast to start); then largest first.
    var small = mp4s.filter(function (f) { return /512kb/i.test(f.name); });
    var pool = small.length ? small : mp4s;
    pool.sort(function (a, b) { return b.size - a.size; });
    var jobs = [];
    for (var j = 0; j < Math.min(pool.length, 3); j++) {
      (function (fname) {
        var q = _guessQuality(fname);
        var dlUrl = _SITE + '/download/' + identifier + '/' + _encPath(fname);
        jobs.push(_resolveDirect(dlUrl).then(function (directUrl) {
          var src = { url: directUrl, container: 'mp4', label: 'Archive.org' };
          if (q) src.quality = q;
          return src;
        }));
      })(pool[j].name);
    }
    return Promise.all(jobs);
  });
}
