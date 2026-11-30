// Plex (watch.plex.tv) — free movies on Plex.
// Movies-only v1.0.0: TV shows are listed by Plex search but need untraced
// children fetches, so search returns movies only. Search/home parse the
// server-rendered (RSC flight) pages; playback is non-DRM VOD HLS only —
// DRM titles (e.g. Blade, Avengers Grimm) are filtered out in
// getVideoSources via the VOD metadata drm flag.
var BASE = 'https://watch.plex.tv';
var DISCOVER = 'https://discover.provider.plex.tv';
var VOD = 'https://vod.provider.plex.tv';
var CLIENT_ID = '9f2c1e4a-7b3d-4a1f-8c2e-5d6a7b8c9d0e';
var _token = null;
var _tokenPromise = null;

function getInfo() {
  return { name: 'Plex', lang: 'en', baseUrl: BASE,
    logo: 'https://watch.plex.tv/favicon.ico', type: 'movie', version: '1.0.0' };
}

function reqHeaders(extra) {
  var h = { 'Connection': 'close' };
  if (extra) { for (var k in extra) h[k] = extra[k]; }
  return h;
}

// Un-escape the RSC flight payload: quotes are escaped up to 3 levels deep
// (\\\"), \uXXXX sequences stay as \uXXXX in the raw HTML.
function unesc(s) {
  s = String(s || '');
  s = s.replace(/\\{3}"/g, '"');
  s = s.replace(/\\"/g, '"');
  s = s.replace(/\\{1,2}u([0-9a-fA-F]{4})/g, function (m, h) {
    return String.fromCharCode(parseInt(h, 16));
  });
  s = s.replace(/\\\//g, '/');
  return s;
}

function prettyHub(h) {
  var words = String(h || 'featured').split('-'), out = [], i, w;
  for (i = 0; i < words.length; i++) {
    w = words[i];
    if (w) out.push(w.charAt(0).toUpperCase() + w.slice(1));
  }
  return out.join(' ') || 'Featured';
}

// Parse the SSR search page (RSC flight payload). Each result card ends with
// _component":"SearchResultCard" and carries metadata.guid (ratingKey),
// title, artwork image and a locations[] array. Only "Free On Demand"
// (locations id "vod") movies are playable via Plex VOD, so only those
// are returned.
function parseSearchItems(html) {
  var s = unesc(html);
  var parts = s.split('SearchResultCard');
  var out = [], seen = {}, i, c, g, key, tm, title, sm, slug, am, cover;
  for (i = 0; i < parts.length - 1; i++) {
    c = parts[i];
    g = /"guid":"plex:\/\/(movie|show)\/([0-9a-f]+)"/.exec(c);
    if (!g || g[1] !== 'movie') continue;
    if (c.indexOf('"locations":[{"id":"vod"') < 0) continue;
    key = g[2];
    if (seen[key]) continue;
    seen[key] = 1;
    tm = /"metadata":\{"guid":"[^"]*","title":"([^"]*)"/.exec(c);
    title = tm ? tm[1] : null;
    if (!title || title === '$undefined') {
      var t2 = /"title":"([^"$][^"]*)"/.exec(c);
      title = t2 ? t2[1] : null;
    }
    if (!title) continue;
    slug = null;
    var re = /\/movie\/([a-z0-9-]+)/g;
    while ((sm = re.exec(c)) !== null) { slug = sm[1]; }
    if (!slug) continue;
    am = /"image":\{"url":"(https?:[^"]+)"/.exec(c);
    cover = am ? am[1] : null;
    out.push({ id: 'plex:' + key, title: title,
      url: 'plex://movie/' + slug + '/' + key, type: 'movie', cover: cover });
    if (out.length >= 30) break;
  }
  return out;
}

// Parse the SSR home page. Hub tiles are ArtworkTile components; each tile
// carries a goToMovie action (movie slug), a label (title), an image and a
// metrics contextGroupId hub.home.<slug>. Items without a goToMovie action
// (shows, trailers, UGC) are skipped — movies only.
function parseHome(html) {
  var s = unesc(html);
  var parts = s.split('_component":"ArtworkTile"');
  var byHub = {}, order = [], i, c, m, slug, title, lm, tm, im, img, hm, hub, j, dup;
  for (i = 0; i < parts.length - 1; i++) {
    c = parts[i];
    m = /"id":"goToMovie"[^}]{0,300}?"link":\{"url":"\/movie\/([a-z0-9-]+)"/.exec(c);
    if (!m) continue;
    slug = m[1];
    // Title is serialized right after the _component marker (start of the
    // next segment); "label" in this segment is an action label, not a title.
    tm = /^\s*,?\s*"title":"([^"$][^"]*)"/.exec(parts[i + 1]);
    title = tm ? tm[1] : null;
    if (!title) {
      lm = /"label":"([^"$][^"]*)"/.exec(c);
      title = lm ? lm[1] : null;
    }
    if (!title) continue;
    im = /"image":\{"url":"(https?:[^"]+)"/.exec(c);
    img = im ? im[1] : null;
    hm = /contextGroupId":"hub\.home\.([a-z0-9-]+)"/.exec(c);
    hub = hm ? hm[1] : 'featured';
    if (!byHub[hub]) { byHub[hub] = []; order.push(hub); }
    dup = false;
    for (j = 0; j < byHub[hub].length; j++) {
      if (byHub[hub][j].slug === slug) { dup = true; break; }
    }
    if (dup) continue;
    byHub[hub].push({ slug: slug, title: title, img: img });
  }
  var rows = [];
  for (i = 0; i < order.length; i++) {
    hub = order[i];
    var items = [];
    for (j = 0; j < byHub[hub].length && j < 20; j++) {
      var it = byHub[hub][j];
      items.push({ id: 'plex:home:' + it.slug, title: it.title,
        url: 'plex://movie/' + it.slug + '/', type: 'movie', cover: it.img });
    }
    if (items.length) rows.push({ title: prettyHub(hub), items: items });
  }
  return rows;
}

function getHome(opts) {
  return fetch(BASE + '/', { headers: reqHeaders() }).then(function (r) {
    if (!r.ok) throw new Error('plex home HTTP ' + r.status);
    return r.text();
  }).then(function (html) {
    var rows = parseHome(html);
    if (rows.length) return rows;
    // Fallback: home SSR had no movie tiles (e.g. layout change) — serve
    // one row of free Christmas movies from search instead of an empty home.
    return search('christmas', 1, {}).then(function (items) {
      if (!items.length) return [];
      return [{ title: 'Free Movies on Plex', items: items }];
    });
  });
}

function search(query, page, opts) {
  if (page && page > 1) return Promise.resolve([]);
  var q = String(query || '').trim();
  if (!q) return Promise.resolve([]);
  return fetch(BASE + '/search?query=' + encodeURIComponent(q),
    { headers: reqHeaders() }).then(function (r) {
    if (!r.ok) throw new Error('plex search HTTP ' + r.status);
    return r.text();
  }).then(function (html) {
    return parseSearchItems(html);
  });
}

// url forms: plex://movie/<slug>/<ratingKey> (search), plex://movie/<slug>/
// (home, key resolved from the title page), plex://ep/<ratingKey>.
function parseUrl(url) {
  var u = String(url || '');
  var m = /^plex:\/\/movie\/([a-z0-9-]+)\/?([0-9a-f]*)$/.exec(u);
  if (m) return { slug: m[1], key: m[2] || null };
  var e = /^plex:\/\/ep\/([0-9a-f]+)$/.exec(u);
  if (e) return { slug: null, key: e[1] };
  return { slug: null, key: null };
}

function resolveKey(slug) {
  return fetch(BASE + '/movie/' + slug, { headers: reqHeaders() })
    .then(function (r) {
      if (!r.ok) throw new Error('plex title page HTTP ' + r.status);
      return r.text();
    }).then(function (html) {
      var s = unesc(html);
      var g = /"guid":"plex:\/\/movie\/([0-9a-f]+)"/.exec(s);
      if (g) return g[1];
      var k = /"ratingKey":"([0-9a-f]+)"/.exec(s);
      if (k) return k[1];
      throw new Error('plex: no ratingKey for ' + slug);
    });
}

function discoverMeta(key) {
  // Some titles 401 without a token ("You must provide a token!") while
  // others answer anonymously — always send the anon token.
  return mintToken().then(function (token) {
    return fetch(DISCOVER + '/library/metadata/' + key,
      { headers: reqHeaders({ 'X-Plex-Token': token, 'Accept': 'application/json' }) })
      .then(function (r) {
        if (!r.ok) throw new Error('plex discover HTTP ' + r.status);
        return r.json();
      }).then(function (j) {
        var md = j && j.MediaContainer && j.MediaContainer.Metadata &&
          j.MediaContainer.Metadata[0];
        if (!md) throw new Error('plex: no discover metadata for ' + key);
        return md;
      });
  });
}

function getDetail(url, opts) {
  var p = parseUrl(url);
  var keyP = p.key ? Promise.resolve(p.key)
    : (p.slug ? resolveKey(p.slug) : Promise.reject(new Error('plex: bad url ' + url)));
  return keyP.then(function (key) {
    return discoverMeta(key).then(function (md) {
      return { id: 'plex:' + key, title: md.title || '', url: url,
        type: 'movie', cover: md.thumb || null,
        description: md.summary || null,
        year: md.year != null ? String(md.year) : null };
    });
  });
}

function getEpisodes(url, opts) {
  var p = parseUrl(url);
  var keyP = p.key ? Promise.resolve(p.key)
    : (p.slug ? resolveKey(p.slug) : Promise.reject(new Error('plex: bad url ' + url)));
  return keyP.then(function (key) {
    return [{ id: 'plex:ep:' + key, title: 'Movie',
      url: 'plex://ep/' + key, number: 1 }];
  });
}

function mintToken() {
  if (_token) return Promise.resolve(_token);
  if (_tokenPromise) return _tokenPromise;
  _tokenPromise = fetch('https://plex.tv/api/v2/users/anonymous', {
    method: 'POST',
    headers: reqHeaders({
      'X-Plex-Client-Identifier': CLIENT_ID,
      'X-Plex-Product': 'Plex Web',
      'X-Plex-Version': '4.146.1',
      'X-Plex-Platform': 'Chrome',
      'Accept': 'application/json'
    })
  }).then(function (r) { return r.json(); })
    .then(function (j) {
      if (!j || !j.authToken) throw new Error('plex anon token failed');
      _token = j.authToken;
      return _token;
    });
  return _tokenPromise;
}

// Subtitle lines in the master playlist look like:
// #EXT-X-MEDIA:TYPE=SUBTITLES,...,LANGUAGE="en",URI="/library/parts/<id>/subtitles.m3u8?..."
function parseSubsFromPlaylist(m3u8) {
  var subs = [], re = /#EXT-X-MEDIA:TYPE=SUBTITLES[^\n]*/g, line, lm, um, nm;
  var m;
  while ((m = re.exec(m3u8)) !== null) {
    line = m[0];
    lm = /LANGUAGE="([a-z]{2})"/.exec(line);
    um = /URI="([^"]+)"/.exec(line);
    if (!lm || !um) continue;
    nm = /NAME="([^"]+)"/.exec(line);
    var uri = um[1];
    if (uri.charAt(0) === '/') uri = VOD + uri;
    subs.push({ url: uri, lang: lm[1], label: nm ? nm[1] : lm[1] });
  }
  return subs;
}

function getVideoSources(episodeUrl) {
  var p = parseUrl(episodeUrl);
  if (!p.key) return Promise.reject(new Error('plex: bad episode url'));
  return mintToken().then(function (token) {
    return fetch(VOD + '/library/metadata/' + p.key,
      { headers: reqHeaders({ 'X-Plex-Token': token, 'Accept': 'application/json' }) })
      .then(function (r) {
        if (!r.ok) throw new Error('plex vod HTTP ' + r.status);
        return r.json();
      }).then(function (j) {
        var md = j && j.MediaContainer && j.MediaContainer.Metadata &&
          j.MediaContainer.Metadata[0];
        if (!md || !md.Media) return [];
        var out = [];
        var jobs = [];
        md.Media.forEach(function (media) {
          if (media.drm) return; // DRM (FairPlay/Widevine) — unplayable in-app
          (media.Part || []).forEach(function (part) {
            var key = part.key || '';
            if (key.indexOf('-hls.m3u8') < 0) return;
            var master = VOD + key + '?X-Plex-Token=' + token;
            // Validate the master playlist actually serves HLS before
            // returning it; fall back to the URL itself if the check
            // errors at transport level (token is fresh, metadata is live).
            jobs.push(fetch(master, { headers: reqHeaders() })
              .then(function (r) { return r.text().then(function (t) { return { ok: r.ok, t: t }; }); })
              .then(function (res) {
                if (res.ok && res.t && res.t.indexOf('#EXTM3U') >= 0) {
                  out.push({ url: master, label: 'Plex HLS', container: 'hls',
                    subtitles: parseSubsFromPlaylist(res.t) });
                }
              }, function () {
                out.push({ url: master, label: 'Plex HLS', container: 'hls' });
              }));
          });
        });
        return Promise.all(jobs).then(function () { return out; });
      });
  });
}
