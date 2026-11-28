// AnimeWorld AC — Italian anime (SUB ITA + ITA dubs) from animeworld.ac
// Chain (verified live 2026-11-20, all plain HTTP, no login):
//   search: GET /search?keyword=<q> -> poster cards /play/<slug>.<id>
//   series: GET /play/<slug>.<id> (302 -> first episode page)
//           -> episode list via data-episode-num links, og: tags for meta
//   video:  episode page -> window.csrfToken -> GET /api/episode/info?id=<epId>
//           (CSRF-Token header) -> JSON { grabber: direct .mp4 }
//           fallback: GET /api/episode/serverPlayerAnimeWorld?id=<epId>
//           -> <video src="...mp4">
var SOURCE_ID = 'animeworldac';
var BASE = 'https://www.animeworld.ac';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

function getInfo() {
  return { name: 'AnimeWorld AC', lang: 'it', baseUrl: BASE,
           logo: 'https://www.animeworld.ac/favicon.ico', type: 'anime', version: '1.0.0' };
}

function _get(url, ref, xhr, extra) {
  var h = { 'User-Agent': UA, 'Referer': ref || BASE + '/' };
  if (xhr) h['X-Requested-With'] = 'XMLHttpRequest';
  if (extra) for (var k in extra) h[k] = extra[k];
  function once() {
    return fetch(url, { headers: h }).then(function (r) {
      if (!r.ok) throw new Error('AnimeWorldAC: HTTP ' + r.status + ' ' + url);
      return r.body || '';
    });
  }
  // One retry: the host occasionally drops a first request (empty body).
  return once().catch(function () { return once(); }).catch(function (e) {
    throw new Error('AnimeWorldAC: ' + (e && e.message ? e.message : 'fetch failed'));
  });
}

function _dec(s) {
  return String(s || '').replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#0?38;/g, '&').trim();
}

function _seriesUrl(slug) { return 'animeworldac://series/' + slug; }
function _epUrl(slug, epId) { return 'animeworldac://ep/' + slug + '/' + epId; }

// Poster cards: <a href="/play/<slug>.<id>" class="poster"><img src alt="Title">
// Home also links episodes (/play/<slug>.<id>/<epId>); normalize to the series.
function _parseCards(html) {
  var out = [], seen = {}, m;
  var re = /<a[^>]*href="\/play\/([a-z0-9\-]+\.[A-Za-z0-9]+)(?:\/[A-Za-z0-9\-]+)?\/?"[^>]*class="poster"[^>]*>\s*<img[^>]*src="([^"]+)"[^>]*alt="([^"]*)"/g;
  while ((m = re.exec(html)) !== null) {
    var slug = m[1];
    if (seen[slug]) continue; seen[slug] = 1;
    var title = _dec(m[3]);
    if (!title) continue;
    out.push({ id: _seriesUrl(slug), title: title, url: _seriesUrl(slug),
               type: 'anime', cover: m[2].indexOf('http') === 0 ? m[2] : absUrl(m[2], BASE),
               dubBadge: 'SUB' });
  }
  // Fallback: name links carry the canonical title (data-jtitle).
  if (!out.length) {
    var re2 = /<a[^>]*href="\/play\/([a-z0-9\-]+\.[A-Za-z0-9]+)"[^>]*data-jtitle="([^"]*)"[^>]*>/g;
    while ((m = re2.exec(html)) !== null) {
      var slug2 = m[1];
      if (seen[slug2]) continue; seen[slug2] = 1;
      out.push({ id: _seriesUrl(slug2), title: _dec(m[2]), url: _seriesUrl(slug2),
                 type: 'anime', dubBadge: 'SUB' });
    }
  }
  return out;
}

function getHome(opts) {
  return _get(BASE + '/', BASE + '/').then(function (html) {
    var items = _parseCards(html).slice(0, 30);
    if (!items.length) throw new Error('AnimeWorldAC: home empty');
    return [{ title: 'Ultimi Episodi', items: items }];
  });
}

function search(query, page, opts) {
  var url = BASE + '/search?keyword=' + encodeURIComponent(query || '');
  return _get(url, BASE + '/').then(function (html) {
    var items = _parseCards(html);
    if (!items.length) throw new Error('AnimeWorldAC: no results for ' + query);
    return items;
  });
}

function _cleanTitle(t) {
  t = _dec(t || '');
  // "Naruto Shippuden Episodio 1 Streaming & Download SUB ITA - AnimeWorld"
  t = t.replace(/\s*Episodio\s+\d+.*$/i, '').replace(/\s*-\s*AnimeWorld\s*$/i, '').trim();
  return t;
}

function _parseSeriesPage(html, slug) {
  var tm = html.match(/<meta property="og:title" content="([^"]*)"/);
  var rawTitle = tm ? tm[1] : '';
  var title = _cleanTitle(rawTitle);
  if (!title) {
    var tt = html.match(/<title>([^<]*)<\/title>/);
    title = tt ? _cleanTitle(tt[1]) : slug;
  }
  var cm = html.match(/<meta property="og:image" content="([^"]*)"/);
  var dm = html.match(/<meta property="og:description" content="([^"]*)"/);
  var badge = /SUB ITA/i.test(rawTitle) ? 'SUB' : (/ITA/i.test(rawTitle) ? 'DUB' : 'SUB');
  var eps = [], seen = {}, m, i;
  var res = [
    /data-episode-num="(\d+)"[^>]*?href="\/play\/[a-z0-9\-]+\.[A-Za-z0-9]+\/([^"\/]+)"/g,
    /href="\/play\/[a-z0-9\-]+\.[A-Za-z0-9]+\/([^"\/]+)"[^>]*?data-episode-num="(\d+)"/g
  ];
  for (i = 0; i < res.length; i++) {
    var re = res[i];
    while ((m = re.exec(html)) !== null) {
      var n, epId;
      if (i === 0) { n = parseInt(m[1], 10); epId = m[2]; }
      else { epId = m[1]; n = parseInt(m[2], 10); }
      if (!epId || isNaN(n) || seen[n]) continue; seen[n] = 1;
      eps.push({ id: _epUrl(slug, epId), title: 'Episode ' + n,
                 url: _epUrl(slug, epId), number: n });
    }
  }
  eps.sort(function (a, b) { return a.number - b.number; });
  return { id: _seriesUrl(slug), title: title, url: _seriesUrl(slug), type: 'anime',
           cover: cm ? cm[1] : null, description: dm ? _dec(dm[1]) : null,
           dubBadge: badge, episodes: eps };
}

function _seriesSlug(url) {
  var m = String(url || '').match(/^animeworldac:\/\/series\/([a-z0-9\-]+\.[A-Za-z0-9]+)/);
  if (m) return m[1];
  m = String(url || '').match(/^animeworldac:\/\/ep\/([a-z0-9\-]+\.[A-Za-z0-9]+)\//);
  return m ? m[1] : null;
}

function getDetail(url, opts) {
  var slug = _seriesSlug(url);
  if (!slug) return Promise.reject(new Error('AnimeWorldAC: bad url'));
  return _get(BASE + '/play/' + slug, BASE + '/').then(function (html) {
    var d = _parseSeriesPage(html, slug);
    if (!d.episodes.length) throw new Error('AnimeWorldAC: no episodes');
    return d;
  });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) { return d.episodes || []; });
}

function getVideoSources(episodeUrl) {
  var m = String(episodeUrl || '').match(/^animeworldac:\/\/ep\/([a-z0-9\-]+\.[A-Za-z0-9]+)\/([^\/]+)/);
  if (!m) return Promise.reject(new Error('AnimeWorldAC: bad episode url'));
  var slug = m[1], epId = m[2];
  var epPage = BASE + '/play/' + slug + '/' + epId;
  return _get(epPage, BASE + '/').then(function (html) {
    var tk = html.match(/window\.csrfToken\s*=\s*"([^"]+)"/);
    if (!tk) throw new Error('AnimeWorldAC: no csrf token');
    var token = tk[1];
    var infoUrl = BASE + '/api/episode/info?id=' + encodeURIComponent(epId);
    return _get(infoUrl, epPage, false, { 'CSRF-Token': token }).then(function (body) {
      var j; try { j = JSON.parse(body); } catch (e) { j = null; }
      var grab = j && j.grabber;
      if (grab) return grab;
      // Fallback: alt-server player page carries the same file as <video src>.
      var target = j && j.target ? BASE + j.target : null;
      if (!target) throw new Error('AnimeWorldAC: no stream in info');
      return _get(target, epPage).then(function (thtml) {
        var vm = thtml.match(/<video[^>]+src="(https?:\/\/[^"]+\.mp4[^"]*)"/i)
          || thtml.match(/src="(https?:\/\/[^"]+\.mp4[^"]*)"/i);
        if (!vm) throw new Error('AnimeWorldAC: no stream in player');
        return vm[1];
      });
    }).then(function (mp4) {
      return [{ url: mp4, quality: 'Auto', label: 'AnimeWorld AC [SUB ITA]',
                container: 'mp4', kind: 'sub',
                headers: { 'User-Agent': UA, 'Referer': epPage } }];
    });
  });
}
