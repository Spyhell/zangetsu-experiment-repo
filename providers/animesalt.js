// AnimeSalt — Hindi/English/Japanese dubbed + subbed anime from animesalt.cx
// Chain (verified live 2026-12-01, all plain HTTP, no login):
//   home: GET / -> "Most-Watched Series" chart items, "Fresh Drops" swiper
//         cards, "Most-Watched Films" chart items
//   search: GET /?s=<q> -> article cards (/series/ + /movies/)
//   series: GET /series/<slug>/ -> h1 + meta description + TMDB poster;
//           episodes via #episode_by_temp (season 1) + WP admin-ajax
//           ?action=action_select_season&season=N&post=<id> per season
//   movie:  GET /movies/<slug>/ -> single "episode" = the movie page itself
//   video:  episode/movie page -> <iframe src="https://ravok.buzz/video/<id>">
//           -> POST https://ravok.buzz/player/index.php?data=<id>&do=getVideo
//           {hash: <id>, r: <page url>} -> JSON {videoSource: <signed HLS master>}
//           The signed master is IP-bound: it is minted and played from the
//           same device IP, so it plays in-app; from this VM it only fetches
//           when POST+GET share one keep-alive connection (curl's fresh
//           connections 403 - rotating egress IPs, NOT a dead stream).
//           Verified: master 200, multi-audio (Hindi/Tamil/Telugu/English/
//           Japanese) + multi-quality variants.
//   NOT used: the torofilm player.php Abyss links (browser-only player).
var SOURCE_ID = 'animesalt';
var BASE = 'https://animesalt.cx';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

function getInfo() {
  return { name: 'AnimeSalt', lang: 'en', baseUrl: BASE,
           logo: 'https://animesalt.cx/wp-content/uploads/cropped-AnimeSalticon.png',
           type: 'anime', version: '1.0.0' };
}

function _get(url, ref, extra) {
  var h = { 'User-Agent': UA, 'Referer': ref || BASE + '/' };
  if (extra) for (var k in extra) h[k] = extra[k];
  function once() {
    return fetch(url, { headers: h }).then(function (r) {
      if (!r.ok) throw new Error('AnimeSalt: HTTP ' + r.status + ' ' + url);
      return r.body || '';
    });
  }
  return once().catch(function () { return once(); }).catch(function (e) {
    throw new Error('AnimeSalt: ' + (e && e.message ? e.message : 'fetch failed'));
  });
}

function _dec(s) {
  return String(s || '').replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#0?38;/g, '&').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

function _fixImg(u) {
  if (!u) return null;
  if (u.indexOf('//') === 0) return 'https:' + u;
  if (u.indexOf('http') === 0) return u;
  return absUrl(u, BASE);
}

function _typeOf(url) {
  return /\/movies\//.test(String(url || '')) ? 'movie' : 'anime';
}

// One article card: <article ...><img data-src=...><h2 class="entry-title">T</h2>
// ...<a href="https://animesalt.cx/(series|movies)/.../" class="lnk-blk">
function _parseCards(html) {
  var out = [], seen = {}, m;
  var blocks = String(html || '').split('<article');
  for (var i = 1; i < blocks.length; i++) {
    var b = blocks[i];
    var lm = b.match(/href="(https:\/\/animesalt\.cx\/(?:series|movies)\/[^"\/]+\/)"/);
    if (!lm) continue;
    var url = lm[1];
    if (seen[url]) continue; seen[url] = 1;
    var tm = b.match(/class="entry-title"[^>]*>([^<]+)</)
      || b.match(/alt="Image ([^"]+)"/);
    var title = tm ? _dec(tm[1]) : null;
    if (!title) continue;
    var im = b.match(/data-src="([^"]+)"/);
    out.push({ id: url, title: title, url: url, type: _typeOf(url),
               cover: _fixImg(im ? im[1] : null), dubBadge: 'SUB DUB' });
  }
  return out;
}

// Chart rows: <div class="chart-item">...<a href=".../series|movies/.../" class="chart-poster">
// <img data-src="...">...</a>...</div><div class="chart-title">Title</div>
function _parseChart(html, section) {
  var out = [], seen = {};
  var start = html.indexOf(section);
  if (start < 0) return out;
  var seg = html.slice(start, start + 40000);
  // stop at the next <h3 (next section header)
  var nxt = seg.indexOf('<h3', 100);
  if (nxt > 0) seg = seg.slice(0, nxt);
  var re = /<div class="chart-item">[\s\S]*?<a href="(https:\/\/animesalt\.cx\/(?:series|movies)\/[^"\/]+\/)"[\s\S]*?<img[^>]*data-src="([^"]+)"[\s\S]*?<div class="chart-title">([^<]+)<\/div>/g;
  var m;
  while ((m = re.exec(seg)) !== null) {
    if (seen[m[1]]) continue; seen[m[1]] = 1;
    out.push({ id: m[1], title: _dec(m[3]), url: m[1], type: _typeOf(m[1]),
               cover: _fixImg(m[2]), dubBadge: 'SUB DUB' });
  }
  return out;
}

function getHome(opts) {
  return _get(BASE + '/', BASE + '/').then(function (html) {
    var rows = [];
    var series = _parseChart(html, 'Most-Watched Series');
    if (series.length) rows.push({ title: 'Most-Watched Series', items: series });
    var fresh = _parseCards(html.split('Fresh Drops')[1] || '');
    if (fresh.length) rows.push({ title: 'Fresh Drops', items: fresh.slice(0, 20) });
    var films = _parseChart(html, 'Most-Watched Films');
    if (films.length) rows.push({ title: 'Most-Watched Films', items: films });
    if (!rows.length) throw new Error('AnimeSalt: home empty');
    return rows;
  });
}

function search(query, page, opts) {
  var url = BASE + '/?s=' + encodeURIComponent(query || '');
  return _get(url, BASE + '/').then(function (html) {
    return _parseCards(html);
  });
}

function _parseEpisodeArticles(html) {
  // Episode list items: <article class="post ... episodes ..."> with
  // <a href=".../episode/<slug>-SxE/" class="lnk-blk">, entry-title, img.
  var out = [], seen = {};
  var blocks = String(html || '').split('<article');
  for (var i = 1; i < blocks.length; i++) {
    var b = blocks[i];
    if (b.indexOf('episodes') < 0 && b.indexOf('/episode/') < 0) continue;
    var lm = b.match(/href="(https:\/\/animesalt\.cx\/episode\/([^"\/]+)-(\d+)x(\d+)\/)"/);
    if (!lm) continue;
    if (seen[lm[1]]) continue; seen[lm[1]] = 1;
    var s = parseInt(lm[3], 10), e = parseInt(lm[4], 10);
    var tm = b.match(/class="entry-title"[^>]*>([^<]+)</);
    var im = b.match(/(?:data-src|src)="(https:\/\/img\.animesalt\.cx\/[^"]+)"/);
    var name = tm ? _dec(tm[1]) : '';
    out.push({ id: lm[1], title: name || ('Episode ' + e), url: lm[1],
               number: e, thumbnail: im ? im[1] : null, _s: s, _e: e });
  }
  return out;
}

function _parseDetail(html, url) {
  var isMovie = _typeOf(url) === 'movie';
  var hm = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
  var title = hm ? _dec(hm[1].replace(/<[^>]+>/g, '')) : null;
  if (!title) {
    var tt = html.match(/<title>([^<]*)<\/title>/);
    title = tt ? _dec(tt[1]).replace(/\s*-\s*(Watch Now.*|Anime Salt)\s*$/i, '') : url;
  }
  var dm = html.match(/<meta name="description" content="([^"]*)"/);
  var im = html.match(/data-src="(?:\/\/image\.tmdb\.org\/[^"]+)"/);
  var d = { id: url, title: title, url: url, type: isMovie ? 'movie' : 'anime',
            cover: im ? _fixImg(im[0].split('"')[1]) : null,
            description: dm ? _dec(dm[1]) : null, episodes: [] };
  if (isMovie) {
    d.episodes = [{ id: url, title: title, url: url, number: 1 }];
  }
  return d;
}

function getDetail(url, opts) {
  return _get(url, BASE + '/').then(function (html) {
    var d = _parseDetail(html, url);
    if (d.type === 'movie') return d;
    // Series: season 1 list is server-rendered in #episode_by_temp.
    var eps = _parseEpisodeArticles(html);
    var postM = html.match(/data-post="(\d+)"/);
    var seasons = [];
    var sm;
    var sre = /data-season="(\d+)"/g;
    while ((sm = sre.exec(html)) !== null) {
      var n = parseInt(sm[1], 10);
      if (seasons.indexOf(n) < 0) seasons.push(n);
    }
    seasons.sort(function (a, b) { return a - b; });
    var rest = seasons.filter(function (n) { return n !== 1; });
    if (!postM || !rest.length) {
      eps.sort(function (a, b) { return (a._s - b._s) || (a._e - b._e); });
      eps.forEach(function (e) { delete e._s; delete e._e; });
      d.episodes = eps;
      return d;
    }
    var postId = postM[1];
    // Fetch remaining seasons in batches of 4 (each ~20KB, ~1s).
    var batches = [];
    for (var i = 0; i < rest.length; i += 4) batches.push(rest.slice(i, i + 4));
    var chain = Promise.resolve();
    batches.forEach(function (batch) {
      chain = chain.then(function () {
        return Promise.all(batch.map(function (sn) {
          var u = BASE + '/wp-admin/admin-ajax.php?action=action_select_season&season=' + sn + '&post=' + postId;
          return _get(u, url).then(function (sh) { return _parseEpisodeArticles(sh); })
            .catch(function () { return []; });
        })).then(function (parts) {
          parts.forEach(function (p) { eps = eps.concat(p); });
        });
      });
    });
    return chain.then(function () {
      eps.sort(function (a, b) { return (a._s - b._s) || (a._e - b._e); });
      eps.forEach(function (e) { delete e._s; delete e._e; });
      d.episodes = eps;
      return d;
    });
  });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) { return d.episodes || []; });
}

function getVideoSources(episodeUrl) {
  var pageUrl = String(episodeUrl || '');
  if (pageUrl.indexOf('http') !== 0) return Promise.reject(new Error('AnimeSalt: bad episode url'));
  return _get(pageUrl, BASE + '/').then(function (html) {
    var vm = html.match(/https:\/\/ravok\.buzz\/video\/([a-z0-9]+)/);
    if (!vm) throw new Error('AnimeSalt: no ravok player on this episode');
    var vid = vm[1];
    var api = 'https://ravok.buzz/player/index.php?data=' + vid + '&do=getVideo';
    var body = 'hash=' + encodeURIComponent(vid) + '&r=' + encodeURIComponent(pageUrl);
    return fetch(api, { method: 'POST',
      headers: { 'User-Agent': UA, 'Referer': 'https://ravok.buzz/video/' + vid,
                 'X-Requested-With': 'XMLHttpRequest',
                 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body }).then(function (r) {
      if (!r.ok) throw new Error('AnimeSalt: ravok HTTP ' + r.status);
      return r.json();
    }).then(function (j) {
      var src = j && (j.videoSource || j.securedLink);
      if (!src) throw new Error('AnimeSalt: no videoSource in ravok response');
      var out = [{ url: src, quality: '1080p',
                   label: 'AnimeSalt · Multi-Audio (Hindi / English / Japanese)',
                   container: 'hls',
                   headers: { 'User-Agent': UA, 'Referer': 'https://ravok.buzz/video/' + vid } }];
      // Subtitles, when the host ships them: [{file, lang}] or {lang: url}.
      var subs = [];
      var sj = (j && (j.subtitles || j.sub)) || null;
      if (sj && sj.length) {
        sj.forEach(function (s) {
          if (s && s.file) subs.push({ url: s.file, lang: s.lang || s.label || 'en',
                                       label: s.label || s.lang || 'English' });
        });
      } else if (sj && typeof sj === 'object') {
        for (var k in sj) subs.push({ url: sj[k], lang: k, label: k });
      }
      if (subs.length) out[0].subtitles = subs;
      return out;
    });
  });
}
