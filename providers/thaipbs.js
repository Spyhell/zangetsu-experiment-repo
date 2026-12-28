// Thai PBS (thaipbs.or.th) — Thailand public broadcaster.
// Catalog/search/detail/episodes via the open program API
// (program.thaipbs.or.th/api: /programs?q=, /programs/<key>,
// /videos?program=<key>). Stream: video media_url clear HLS on
// ByteArk (qoder vod.thaipbs.or.th + stream-playlist lanes; segment
// Range 206 verified 2026-12-27). The timemachine catchup lane
// 451s from this network and brightcove embeds are filtered out.
var BASE = 'https://www.thaipbs.or.th';
var API = 'https://program.thaipbs.or.th/api';
var UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

function getInfo() {
  return { name: 'Thai PBS', lang: 'th', baseUrl: BASE,
    logo: 'https://thaipbs-web-lionhead-asset.thaipbs.or.th/v/69a9a104/static/images/pwa/icon-192x192.png',
    type: 'movie', version: '1.0.0' };
}

function httpJson(url, attempt) {
  attempt = attempt || 0;
  return fetch(url, { headers: { 'User-Agent': UA } }).then(function (r) {
    if (!r.ok) throw new Error('HTTP ' + r.status + ' for ' + url);
    return JSON.parse(r.body);
  }).catch(function (e) {
    if (attempt < 2 && String(e && e.message).indexOf('HTTP ') !== 0) {
      return httpJson(url, attempt + 1);
    }
    throw e;
  });
}

function coverOf(p) {
  var imgs = [p.vertical_cover_image, p.general_cover_image,
    p.display_image, p.cover_image];
  for (var i = 0; i < imgs.length; i++) {
    var im = imgs[i];
    if (im && im.sizes) {
      var s = im.sizes.large || im.sizes.default || im.sizes.medium;
      if (s && s.url) return s.url;
    }
  }
  return undefined;
}

function programItem(p) {
  return { id: 'prog-' + p.key, title: String(p.title || p.key).trim(),
    url: 'thaipbs://program/' + p.key, type: 'movie', cover: coverOf(p) };
}

function programsPage(page) {
  return httpJson(API + '/programs?page=' + page).then(function (d) {
    return (d.data || []).filter(function (p) { return p.key; })
      .map(programItem);
  }).catch(function () { return []; });
}

function getHome(opts) {
  return programsPage(1).then(function (a) {
    return programsPage(2).then(function (b) {
      var rows = [];
      if (a.length) rows.push({ title: 'Programs', items: a });
      if (b.length) rows.push({ title: 'More Programs', items: b });
      if (!rows.length) throw new Error('No catalog rows from Thai PBS');
      return rows;
    });
  });
}

function search(query, page, opts) {
  var q = String(query || '').trim();
  if (!q) return Promise.resolve([]);
  return httpJson(API + '/programs?q=' + encodeURIComponent(q))
    .then(function (d) {
      return (d.data || []).filter(function (p) { return p.key; })
        .map(programItem);
    });
}

function keyOf(url) {
  if (String(url).indexOf('thaipbs://program/') === 0) {
    return String(url).slice(18);
  }
  var m = String(url).match(/\/program\/([A-Za-z0-9_-]+)/);
  return m ? m[1] : '';
}

function getDetail(url, opts) {
  var key = keyOf(url);
  return httpJson(API + '/programs/' + encodeURIComponent(key))
    .then(function (p) {
      return { id: url, title: String(p.title || key).trim(), url: url,
        type: 'movie', cover: coverOf(p),
        description: p.tagline ? String(p.tagline) : undefined,
        year: null };
    });
}

function playable(v) {
  return v && v.media_url &&
    (v.source_type === 'qoder' || v.source_type === 'stream') &&
    String(v.media_url).indexOf('.m3u8') !== -1;
}

function getEpisodes(url, opts) {
  var key = keyOf(url);
  var all = [], seen = {};
  function page(n) {
    return httpJson(API + '/videos?program=' + encodeURIComponent(key) +
      '&page=' + n).then(function (d) {
      var added = 0;
      (d.data || []).forEach(function (v) {
        if (!playable(v) || seen[v.id]) return;
        seen[v.id] = 1;
        added++;
        all.push({ id: key + '/' + v.id,
          title: String(v.title || ('Episode ' + v.id)).trim(),
          url: v.media_url, number: 0,
          thumbnail: coverOf(v) });
      });
      var hasNext = d.current_page < d.last_page;
      // Recent pages can be catchup-only; dig a few pages for VOD.
      if (n < 4 && hasNext && (all.length < 10)) return page(n + 1);
      return null;
    }).catch(function () { return null; });
  }
  return page(1).then(function () {
    if (!all.length) {
      throw new Error('No playable episodes for ' + key +
        ' (catchup/licensed lane only)');
    }
    all.reverse(); // API lists newest first
    all.forEach(function (e, i) { e.number = i + 1; });
    return all;
  });
}

function getVideoSources(episodeUrl) {
  if (String(episodeUrl).indexOf('.m3u8') === -1) {
    throw new Error('Not a direct HLS episode URL');
  }
  return Promise.resolve([{ url: episodeUrl, container: 'hls',
    label: 'HLS' }]);
}
