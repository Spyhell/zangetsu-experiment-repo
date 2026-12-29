// San Marino RTV (sanmarinortv.sm) — San Marino public broadcaster.
// Catalog: SSR /programmi (~183 programs, /programmi/<slug>-p<id> cards).
// Search: client-side filter over the catalog (site search endpoint
// /risultato-ricerca?type=shows returns no program cards).
// Episodes: program page Video Gallery (/video/<slug>-v<id> links with
// thumbnail + figcaption); single-video programs fall back to the
// program page itself.
// Stream: episode page embeds catchup.acdsolutions.it/jstag/
// videoplayerFluid/<file>.mp4?... script; that script carries a fresh
// signed CloudFront HLS master (smil, muxed 216p-720p, short-lived
// signature fetched fresh per play; variant + segment unsigned,
// segment Range 206 verified 2026-12-28, no Referer needed).
// Single audio sampled (no multi-audio surface).
var BASE = 'https://www.sanmarinortv.sm';
var UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

function getInfo() {
  return { name: 'San Marino RTV', lang: 'it', baseUrl: BASE,
    logo: BASE + '/assets/frontend/img/logo-144.png',
    type: 'movie', version: '1.0.0' };
}

function withTimeout(promise, ms) {
  if (typeof setTimeout !== 'function' || typeof clearTimeout !== 'function') {
    return promise;
  }
  return new Promise(function (resolve, reject) {
    var timer = setTimeout(function () {
      reject(new Error('Request timed out'));
    }, ms);
    promise.then(function (v) { clearTimeout(timer); resolve(v); },
      function (e) { clearTimeout(timer); reject(e); });
  });
}

function httpGet(url, attempt) {
  attempt = attempt || 0;
  return withTimeout(fetch(url, { headers: { 'User-Agent': UA } }), 25000)
    .then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status + ' for ' + url);
      return r.body;
    }).catch(function (e) {
      if (attempt < 3 && String(e && e.message).indexOf('HTTP ') !== 0) {
        return httpGet(url, attempt + 1);
      }
      throw e;
    });
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-fA-F]+);/g, function (m, n) {
      return String.fromCharCode(parseInt(n, 16));
    })
    .replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(parseInt(n, 10)); })
    .replace(/\s+/g, ' ').trim();
}

// Cards: <a href="/programmi/<slug>-p<id>"> <img src=cover title=...>
// <div class="title">Title</div> </a>
function parsePrograms(html) {
  var items = [], seen = {};
  var re = /href="\/programmi\/([^"]+-p\d+)"[^>]*>([\s\S]*?)<\/a>/g;
  var m;
  while ((m = re.exec(html)) !== null) {
    var slug = m[1];
    if (seen[slug]) continue;
    var t = m[2].match(/<div class="title">([\s\S]*?)<\/div>/);
    var img = m[2].match(/<img[^>]*src="([^"]+)"/);
    var title = t ? decodeEntities(t[1].replace(/<[^>]+>/g, ' ')) : '';
    if (!title && img) {
      var ti = m[2].match(/<img[^>]*title="([^"]+)"/);
      title = ti ? decodeEntities(ti[1]) : '';
    }
    if (!title) continue;
    seen[slug] = 1;
    items.push({ id: 'show-' + slug, title: title,
      url: 'smrtv://show/' + slug, type: 'movie',
      cover: img ? img[1].replace(/&amp;/g, '&') : undefined });
  }
  return items;
}

function catalog() {
  return httpGet(BASE + '/programmi').then(parsePrograms);
}

function getHome(opts) {
  return catalog().then(function (items) {
    if (!items.length) throw new Error('No catalog from San Marino RTV');
    var rows = [];
    var titles = ['Programmi (Programs)', 'More Programs', 'Even More Programs'];
    for (var i = 0; i < 3 && i * 60 < items.length; i++) {
      rows.push({ title: titles[i], items: items.slice(i * 60, i * 60 + 60) });
    }
    return rows;
  });
}

function search(query, page, opts) {
  var q = String(query || '').trim().toLowerCase();
  if (!q) return Promise.resolve([]);
  return catalog().then(function (all) {
    return all.filter(function (it) {
      return it.title.toLowerCase().indexOf(q) !== -1 ||
        it.url.indexOf(q.replace(/\s+/g, '-')) !== -1;
    });
  });
}

function slugOf(url) {
  if (String(url).indexOf('smrtv://show/') === 0) return String(url).slice(13);
  var m = String(url).match(/\/programmi\/([^?/]+)/);
  return m ? m[1] : '';
}

function getDetail(url, opts) {
  var slug = slugOf(url);
  return httpGet(BASE + '/programmi/' + slug).then(function (html) {
    var t = html.match(/<title>([^<]*)<\/title>/);
    var img = html.match(/property="og:image" content="([^"]*)"/);
    var desc = html.match(/name="description" content="([^"]*)"/);
    return { id: url, title: t ? decodeEntities(t[1]) : slug, url: url,
      type: 'movie',
      cover: img && img[1] ? img[1].replace(/&amp;/g, '&') : undefined,
      description: desc && desc[1] ? decodeEntities(desc[1]) : undefined,
      year: null };
  });
}

function getEpisodes(url, opts) {
  var slug = slugOf(url);
  return httpGet(BASE + '/programmi/' + slug).then(function (html) {
    var eps = [], seen = {};
    var re = /href="(https:\/\/www\.sanmarinortv\.sm\/video\/([^"]+)-v(\d+))"[^>]*>([\s\S]*?)<\/a>/g;
    var m;
    while ((m = re.exec(html)) !== null) {
      if (seen[m[3]]) continue;
      var cap = m[4].match(/<figcaption>([\s\S]*?)<\/figcaption>/);
      var img = m[4].match(/<img[^>]*src="([^"]+)"/);
      var title = cap ? decodeEntities(cap[1].replace(/<[^>]+>/g, ' ')) : '';
      if (!title) title = decodeEntities(m[2].replace(/-/g, ' '));
      seen[m[3]] = 1;
      eps.push({ id: slug + '/' + m[3], title: title, url: m[1],
        number: eps.length + 1,
        thumbnail: img ? img[1].replace(/&amp;/g, '&') : undefined });
    }
    if (!eps.length) {
      if (html.indexOf('videoplayerFluid/') !== -1) {
        eps.push({ id: slug + '/main', title: 'Episode 1',
          url: BASE + '/programmi/' + slug, number: 1 });
      } else {
        throw new Error('No episodes found for ' + slug);
      }
    }
    return eps;
  });
}

function getVideoSources(episodeUrl) {
  return httpGet(episodeUrl).then(function (html) {
    var m = html.match(/src="(https:\/\/catchup\.acdsolutions\.it\/jstag\/videoplayerFluid\/[^"]+)"/);
    if (!m) throw new Error('No catchup player on episode page');
    var scriptUrl = m[1].replace(/&amp;/g, '&');
    return withTimeout(fetch(scriptUrl, {
      headers: { 'User-Agent': UA, 'Referer': episodeUrl }
    }), 25000).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status + ' for player script');
      return r.body;
    });
  }).then(function (js) {
    var out = [], seen = {};
    var re = /\.src = "(https:\/\/[^"]+\.m3u8[^"]*)"/g;
    var m;
    while ((m = re.exec(js)) !== null) {
      if (seen[m[1]]) continue;
      seen[m[1]] = 1;
      // First source is the smil ABR master; later ones are single
      // renditions. Expose the master only.
      out.push({ url: m[1], container: 'hls', label: 'HLS' });
      break;
    }
    if (!out.length) throw new Error('No HLS stream in player script');
    return out;
  });
}
