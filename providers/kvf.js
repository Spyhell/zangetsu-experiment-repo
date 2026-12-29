// KVF (kvf.fo) — Kringvarp Føroya, Faroe Islands public broadcaster.
// Catalog: SSR /sjon page (~461 programs, /sjon/sending/<slug> cards).
// Search: /leita?search_api_views_fulltext= with catalog-filter fallback.
// Episodes: program page ?sid=<id> links (paginated ?sid=<latest>&page=N).
// Stream: episode page vars media/mode/geo -> clear HLS master
// https://media.kringvarp.fo/video/_definst_/smil:smil/video/<media>.smil/
// playlist.m3u8 (muxed, 252p-1080p; segment Range 206 verified
// 2026-12-28, no Referer needed). geo='1' pages are geoblocked and
// throw a plain error. Single audio sampled (no multi-audio surface).
var BASE = 'https://kvf.fo';
var UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

function getInfo() {
  return { name: 'KVF', lang: 'fo', baseUrl: BASE,
    logo: BASE + '/sites/all/themes/bootstrap_subtheme/favicon.ico',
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
      // kvf.fo intermittently closes sockets (UND_ERR_SOCKET in harness);
      // retry generously on transport errors.
      if (attempt < 5 && String(e && e.message).indexOf('HTTP ') !== 0) {
        return httpGet(url, attempt + 1);
      }
      throw e;
    });
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(parseInt(n, 10)); })
    .replace(/\s+/g, ' ').trim();
}

// Program cards: an image link and a title link, both
// href="/sjon/sending/<slug>" (title link carries the text).
function parsePrograms(html) {
  var covers = {}, items = [], seen = {};
  var imgRe = /href="\/sjon\/sending\/([^"?]+)"[^>]*>\s*<img[^>]*src="([^"]+)"/g;
  var m;
  while ((m = imgRe.exec(html)) !== null) {
    if (!covers[m[1]]) covers[m[1]] = m[2].replace(/&amp;/g, '&');
  }
  var re = /href="\/sjon\/sending\/([^"?]+)"[^>]*>([^<]+)<\/a>/g;
  while ((m = re.exec(html)) !== null) {
    var slug = m[1];
    var title = decodeEntities(m[2]);
    if (seen[slug] || !title) continue;
    seen[slug] = 1;
    items.push({ id: 'show-' + slug, title: title,
      url: 'kvf://show/' + slug, type: 'movie',
      cover: covers[slug] || undefined });
  }
  return items;
}

function catalog() {
  return httpGet(BASE + '/sjon').then(parsePrograms);
}

function getHome(opts) {
  return catalog().then(function (items) {
    if (!items.length) throw new Error('No catalog from KVF');
    var rows = [];
    var titles = ['Sjón (TV Programs)', 'More Programs', 'Even More Programs'];
    for (var i = 0; i < 3 && i * 60 < items.length; i++) {
      rows.push({ title: titles[i], items: items.slice(i * 60, i * 60 + 60) });
    }
    return rows;
  });
}

function search(query, page, opts) {
  var q = String(query || '').trim();
  if (!q) return Promise.resolve([]);
  return httpGet(BASE + '/leita?search_api_views_fulltext=' +
      encodeURIComponent(q))
    .then(function (html) {
      var items = parsePrograms(html);
      if (items.length) return items;
      var needle = q.toLowerCase();
      return catalog().then(function (all) {
        return all.filter(function (it) {
          return it.title.toLowerCase().indexOf(needle) !== -1 ||
            it.url.indexOf(needle.replace(/\s+/g, '-')) !== -1;
        });
      });
    }).catch(function () {
      var needle = q.toLowerCase();
      return catalog().then(function (all) {
        return all.filter(function (it) {
          return it.title.toLowerCase().indexOf(needle) !== -1 ||
            it.url.indexOf(needle.replace(/\s+/g, '-')) !== -1;
        });
      });
    });
}

function slugOf(url) {
  if (String(url).indexOf('kvf://show/') === 0) return String(url).slice(11);
  var m = String(url).match(/\/sjon\/sending\/([^?/]+)/);
  return m ? m[1] : '';
}

function getDetail(url, opts) {
  var slug = slugOf(url);
  return httpGet(BASE + '/sjon/sending/' + slug).then(function (html) {
    var t = html.match(/<title>([^<]*)<\/title>/);
    var title = t ? decodeEntities(t[1]).replace(/\s*\|\s*Kringvarp.*$/, '') : slug;
    var img = html.match(/property="og:image" content="([^"]*)"/);
    var desc = html.match(/var desc = '([^']*)'/);
    return { id: url, title: title, url: url, type: 'movie',
      cover: img && img[1] ? img[1].replace(/&amp;/g, '&') : undefined,
      description: desc && desc[1] ? decodeEntities(desc[1]) : undefined,
      year: null };
  });
}

function parseEpisodes(html, slug) {
  var thumbs = {}, eps = [], seen = {};
  var imgRe = new RegExp('href="/sjon/sending/' + slug +
    '\\?sid=(\\d+)"[^>]*>\\s*<img[^>]*src="([^"]+)"', 'g');
  var m;
  while ((m = imgRe.exec(html)) !== null) {
    if (!thumbs[m[1]]) thumbs[m[1]] = m[2].replace(/&amp;/g, '&');
  }
  var re = new RegExp('href="/sjon/sending/' + slug +
    '\\?sid=(\\d+)"[^>]*>([^<]+)</a>', 'g');
  while ((m = re.exec(html)) !== null) {
    if (seen[m[1]]) continue;
    var title = decodeEntities(m[2]);
    if (!title) continue;
    seen[m[1]] = 1;
    eps.push({ id: slug + '/' + m[1], title: title,
      url: BASE + '/sjon/sending/' + slug + '?sid=' + m[1],
      number: 0, thumbnail: thumbs[m[1]] || undefined });
  }
  return eps;
}

function getEpisodes(url, opts) {
  var slug = slugOf(url);
  var all = [], seen = {};
  function add(eps) {
    var added = 0;
    eps.forEach(function (e) {
      if (!seen[e.id]) { seen[e.id] = 1; all.push(e); added++; }
    });
    return added;
  }
  return httpGet(BASE + '/sjon/sending/' + slug).then(function (html) {
    add(parseEpisodes(html, slug));
    if (!all.length) {
      // Single-episode program: the program page itself plays.
      if (/var media = '[^']+'/.test(html)) {
        all.push({ id: slug + '/main', title: 'Episode 1',
          url: BASE + '/sjon/sending/' + slug, number: 1 });
      }
      return null;
    }
    var latest = all[0].id.split('/')[1];
    function page(n) {
      if (n > 3) return Promise.resolve(null);
      return httpGet(BASE + '/sjon/sending/' + slug + '?sid=' + latest +
          '&page=' + n)
        .then(function (h) {
          if (add(parseEpisodes(h, slug)) > 0) return page(n + 1);
          return null;
        }).catch(function () { return null; });
    }
    if (html.indexOf('page=1') !== -1) return page(1);
    return null;
  }).then(function () {
    if (!all.length) throw new Error('No episodes found for ' + slug);
    all.reverse(); // site lists newest first
    all.forEach(function (e, i) { e.number = i + 1; });
    return all;
  });
}

function getVideoSources(episodeUrl) {
  return httpGet(episodeUrl).then(function (html) {
    var geo = html.match(/var geo = '(\d+)'/);
    if (geo && geo[1] === '1') {
      throw new Error('This KVF episode is geoblocked outside the Faroe Islands');
    }
    var media = html.match(/var media = '([^']+)'/);
    var mode = html.match(/var mode = '([^']+)'/);
    if (!media || (mode && mode[1] !== 'video')) {
      throw new Error('No video stream on episode page');
    }
    var url = 'https://media.kringvarp.fo/video/_definst_/smil:smil/video/' +
      media[1] + '.smil/playlist.m3u8';
    return [{ url: url, container: 'hls', label: 'HLS' }];
  });
}
