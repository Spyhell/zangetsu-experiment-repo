// Rarefilmm — rare / obscure films (rarefilmm.com)
// Site: https://rarefilmm.com — WordPress blog ("The Cave of Forgotten Films").
// Catalog/search via the WP REST API; film posts embed ok.ru players whose
// embed pages expose a signed HLS manifest + direct MP4s (no JS, no login).
// Type: movie. Single-episode films ("Watch").
var BASE = 'https://rarefilmm.com';
var API = BASE + '/wp-json/wp/v2/posts';

function decEnt(s) {
  return String(s || '')
    .replace(/&#8217;|&#x2019;/g, "'")
    .replace(/&#8220;|&#8221;/g, '"')
    .replace(/&#8211;/g, '-')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'");
}

function fetchJson(url) {
  return fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', 'Connection': 'close' } }).then(function (r) {
    if (!r.ok) throw new Error('Rarefilmm: HTTP ' + r.status + ' for ' + url);
    return r.json();
  });
}

function coverOf(post) {
  try {
    var em = post._embedded && post._embedded['wp:featuredmedia'];
    if (em && em[0]) {
      var m = em[0];
      if (m.media_details && m.media_details.sizes && m.media_details.sizes.medium) {
        return m.media_details.sizes.medium.source_url;
      }
      return m.source_url || null;
    }
  } catch (e) {}
  return null;
}

function postToItem(post) {
  var title = decEnt(htmlText(post.title ? post.title.rendered : ''));
  var slug = post.slug;
  return {
    id: 'rarefilmm-' + slug,
    title: title,
    url: 'rarefilmm://post/' + slug,
    type: 'movie',
    cover: coverOf(post)
  };
}

function postsUrl(params) {
  return API + '?' + params + '&_embed=1';
}

function getInfo() {
  return {
    name: 'Rarefilmm',
    lang: 'en',
    baseUrl: BASE,
    logo: 'https://rarefilmm.com/wp-content/uploads/2026/02/LBlogomono.png',
    type: 'movie',
    version: '1.0.0'
  };
}

function getHome(opts) {
  return fetchJson(postsUrl('per_page=20&orderby=date&order=desc')).then(function (posts) {
    var items = [];
    for (var i = 0; i < posts.length; i++) items.push(postToItem(posts[i]));
    return [{ title: 'Latest Rare Films', items: items }];
  });
}

function search(query, page, opts) {
  page = page || 1;
  var q = encodeURIComponent(query || '');
  return fetchJson(postsUrl('search=' + q + '&per_page=20&page=' + page)).then(function (posts) {
    var items = [];
    for (var i = 0; i < posts.length; i++) items.push(postToItem(posts[i]));
    return items;
  });
}

function fetchPost(slug) {
  return fetchJson(postsUrl('slug=' + encodeURIComponent(slug))).then(function (posts) {
    if (!posts || !posts.length) throw new Error('Rarefilmm: film not found: ' + slug);
    return posts[0];
  });
}

function slugFrom(url) {
  return String(url || '').replace('rarefilmm://post/', '').replace('rarefilmm://watch/', '');
}

function getDetail(url, opts) {
  var slug = slugFrom(url);
  return fetchPost(slug).then(function (post) {
    var raw = (post.content && post.content.rendered) || '';
    var desc = decEnt(htmlText(raw.split('<!--more-->')[0]));
    var title = decEnt(htmlText(post.title ? post.title.rendered : ''));
    return {
      id: 'rarefilmm-' + slug,
      title: title,
      url: 'rarefilmm://post/' + slug,
      type: 'movie',
      cover: coverOf(post),
      description: desc || null,
      episodes: [{
        id: 'rarefilmm-ep-' + slug,
        title: 'Watch',
        url: 'rarefilmm://watch/' + slug,
        number: 1
      }]
    };
  });
}

function getEpisodes(url, opts) {
  var slug = slugFrom(url);
  return [{
    id: 'rarefilmm-ep-' + slug,
    title: 'Watch',
    url: 'rarefilmm://watch/' + slug,
    number: 1
  }];
}

function unescapeOkru(html) {
  return String(html || '')
    .replace(/&quot;/g, '"')
    .replace(/\\u0026/g, '&')
    .replace(/\\\//g, '/')
    .replace(/&amp;/g, '&');
}

function resolveOkru(embedId) {
  var url = 'https://ok.ru/videoembed/' + embedId;
  return fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', 'Connection': 'close' } }).then(function (r) {
    if (!r.ok) throw new Error('Rarefilmm: ok.ru HTTP ' + r.status);
    return r.text();
  }).then(function (body) {
    var t = unescapeOkru(body);
    var out = [];
    var qmap = { mobile: '360p', lowest: '240p', low: '360p', sd: '480p', hd: '720p' };
    var order = { '240p': 1, '360p': 2, '480p': 3, '720p': 4 };
    // Direct MP4s: "videos":[{"name":"sd","url":"https://..."}, ...]
    var vm = /"videos":\[(.*?)\]/g.exec(t);
    if (vm) {
      var re = /"name":"([a-z]+)","url":"(https:[^"]+)"/g;
      var m;
      var mp4s = [];
      while ((m = re.exec(vm[1])) !== null) {
        var q = qmap[m[1]] || m[1];
        mp4s.push({ url: m[2], quality: q, label: 'OK.RU ' + q, container: 'mp4' });
      }
      mp4s.sort(function (a, b) { return (order[a.quality] || 0) - (order[b.quality] || 0); });
      out = out.concat(mp4s);
    }
    // Adaptive HLS master (best, last — the app plays the last link).
    var hm = /"hlsManifestUrl":"(https:[^"]+\.m3u8[^"]*)"/.exec(t);
    if (hm) {
      out.push({ url: hm[1], quality: 'Auto', label: 'OK.RU HLS', container: 'hls' });
    }
    if (!out.length) throw new Error('Rarefilmm: no playable stream in ok.ru embed ' + embedId);
    return out;
  });
}

function getVideoSources(episodeUrl) {
  var slug = slugFrom(episodeUrl);
  return fetchPost(slug).then(function (post) {
    var raw = (post.content && post.content.rendered) || '';
    var ids = [];
    var re = /ok\.ru\/videoembed\/(\d+)/g;
    var m;
    while ((m = re.exec(raw)) !== null) {
      if (ids.indexOf(m[1]) === -1) ids.push(m[1]);
    }
    if (!ids.length) throw new Error('Rarefilmm: no video embed on this film page');
    var chain = Promise.resolve([]);
    ids.forEach(function (id) {
      chain = chain.then(function (acc) {
        return resolveOkru(id).then(function (srcs) {
          return acc.concat(srcs);
        }, function () { return acc; });
      });
    });
    return chain.then(function (all) {
      if (!all.length) throw new Error('Rarefilmm: all ok.ru embeds failed');
      return all;
    });
  });
}
