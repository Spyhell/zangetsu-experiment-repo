// AnimeAlbTV — anime / filma te dubluar ne shqip (Albanian-dubbed anime)
// Site: https://animealbtv.blogspot.com (Blogger blog)
// Catalog/search via the Blogger JSON feed; episodes carry vidmoly.biz
// embeds whose pages expose the master m3u8 in static HTML.
// VIDMOLY-ONLY: posts whose episodes live on voe/chuckle-tube/vidoza/
// vidmoly.net are excluded; only vidmoly.biz episodes are listed.
function getInfo() {
  return {
    name: 'Anime Alb TV',
    lang: 'sq',
    baseUrl: 'https://animealbtv.blogspot.com',
    logo: 'https://animealbtv.blogspot.com/favicon.ico',
    type: 'anime',
    version: '1.1.1'
  };
}

var FEED = 'https://www.blogger.com/feeds/3613785425331033674/posts/default?alt=json&max-results=500';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

function withTimeout(promise, ms) {
  // v1.0.2 on the user's phone failed in getHome with an error starting
  // 'cl...' — consistent with setTimeout/clearTimeout being undefined in
  // that app build's JS runtime (the race's reject handler calls
  // clearTimeout, so a missing timer surfaces as a 'clearTimeout...' error
  // and discards the fetch result). Race only when BOTH timers exist;
  // otherwise return the bare promise and rely on the app's own per-call
  // timeout (30s getHome / 20s getHomePage).
  if (typeof setTimeout !== 'function' || typeof clearTimeout !== 'function') {
    return promise;
  }
  var t;
  var timer = new Promise(function (resolve, reject) {
    t = setTimeout(function () { reject(new Error('timeout')); }, ms);
  });
  return Promise.race([promise, timer]).then(function (v) {
    clearTimeout(t);
    return v;
  }, function (e) {
    clearTimeout(t);
    throw e;
  });
}

function httpGet(url) {
  return withTimeout(fetch(url, {
    method: 'GET',
    headers: { 'User-Agent': UA, 'Accept': '*/*' }
  }).then(function (r) {
    if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url);
    return r.text();
  }), 25000);
}

function slugOf(postUrl) {
  var m = String(postUrl || '').match(/\/([a-z0-9\-_]+)\.html/i);
  return m ? m[1] : String(postUrl || '').replace(/[^a-z0-9]+/gi, '-');
}

function firstCover(html) {
  if (!html) return null;
  var re = /<img[^>]+src\s*=\s*["']([^"']+)["']/gi;
  var m;
  while ((m = re.exec(html)) !== null) {
    var s = m[1];
    if (!s || s.indexOf('${') !== -1) continue;
    if (s.indexOf('placeholder') !== -1) continue;
    if (/^https?:\/\//i.test(s)) return s;
  }
  return null;
}

// Parse one feed entry (or a post page) into a MediaItem, or null when the
// post has no vidmoly.biz episode. contentHtml is the post body HTML.
function entryToItem(entry, contentHtml) {
  var title = '';
  var postUrl = '';
  var year = null;
  if (entry) {
    if (entry.title && entry.title.$t) title = String(entry.title.$t).trim();
    if (entry.link) {
      for (var i = 0; i < entry.link.length; i++) {
        if (entry.link[i].rel === 'alternate') { postUrl = entry.link[i].href; break; }
      }
    }
    if (entry.published && entry.published.$t) year = String(entry.published.$t).slice(0, 4);
  }
  if (!title || !postUrl) return null;
  var eps = parseEpisodes(contentHtml, postUrl);
  if (!eps.length) return null;
  var item = {
    id: 'animealbtv:' + slugOf(postUrl),
    title: title,
    url: postUrl,
    type: eps.length > 1 ? 'anime' : 'movie',
    _eps: eps.length
  };
  var cover = firstCover(contentHtml);
  if (cover) item.cover = cover;
  if (year) item.year = year;
  return item;
}

// Parse episode entries out of a post's HTML. Returns Episode[] with
// string ids; only vidmoly embeds are kept (biz/net/org — .net 301s to .biz,
// .org serves the same player directly; .me is broken, vidoza/videzz/do7go/
// dsvplay are all 404, voe/chuckle-tube are JS-gated, so none of those ship).
function parseEpisodes(html, postUrl) {
  var slug = slugOf(postUrl);
  var out = [];
  if (!html) return out;
  // Structured list: { id: 's1e1', thumbnail: '...', titulli: '1x01',
  //   pershkrimi: '...', season: 'season1', videoUrl: 'https://vidmoly.biz/embed-....html' }
  var re = /\bid\s*:\s*'([^']+)'[^}]*?titulli\s*:\s*'([^']*)'[^}]*?videoUrl\s*:\s*'([^']+)'/g;
  var m;
  while ((m = re.exec(html)) !== null) {
    var epId = m[1];
    var titulli = m[2] || epId;
    var videoUrl = m[3];
    if (videoUrl.indexOf('//') === 0) videoUrl = 'https:' + videoUrl;
    if (!/vidmoly\.(biz|net|org)\/embed-/.test(videoUrl)) continue;
    var num = null;
    var nm = titulli.match(/(\d+)\s*$/);
    if (nm) num = parseInt(nm[1], 10);
    if (num === null || isNaN(num)) {
      var em = epId.match(/e(\d+)\s*$/i);
      if (em) num = parseInt(em[1], 10);
    }
    var ep = {
      id: 'animealbtv:' + slug + ':' + epId,
      title: titulli,
      url: videoUrl
    };
    if (num !== null && !isNaN(num)) ep.number = num;
    var th = html.slice(Math.max(0, m.index - 400), m.index + 400).match(/thumbnail\s*:\s*'([^']+)'/);
    if (th) ep.thumbnail = th[1];
    out.push(ep);
  }
  if (out.length) return out;
  // Movie posts: a single vidmoly iframe embed, no episode list. The iframe
  // src is often protocol-relative (//vidmoly.net/...).
  var ifr = html.match(/<iframe[^>]+src\s*=\s*["'](?:https?:)?\/\/(vidmoly\.(?:biz|net|org)\/embed-[A-Za-z0-9]+\.html)["']/i);
  if (ifr) {
    out.push({
      id: 'animealbtv:' + slug + ':movie',
      title: 'Filmi',
      url: 'https://' + ifr[1],
      number: 1
    });
  }
  return out;
}

function parseFeedItems(text) {
  var items = [];
  var data;
  try { data = JSON.parse(text); } catch (e) { return items; }
  var entries = (data.feed && data.feed.entry) || [];
  for (var i = 0; i < entries.length; i++) {
    var entry = entries[i];
    var content = (entry.content && entry.content.$t) || '';
    var item = entryToItem(entry, content);
    if (item) items.push(item);
  }
  return items;
}

function stripEps(items) {
  for (var i = 0; i < items.length; i++) delete items[i]._eps;
  return items;
}

// Rows carry NO id on purpose (v1.1.1): with an id the app uses server-side
// getHomePage for See All, which does not paginate on the user's phone build
// (See All stops after page 1). Without an id the app falls back to the
// client-side lazy list — the proven pattern in this repo (SuperCartoons:
// rows are {title, items} only, See All pages the full list in batches).
// getHomePage stays implemented below but is unused while rows have no ids.
function loadRows() {
  return httpGet(FEED).then(function (text) {
    var items = parseFeedItems(text);
    var series = [];
    var movies = [];
    for (var i = 0; i < items.length; i++) {
      if (items[i]._eps > 1) series.push(items[i]);
      else movies.push(items[i]);
    }
    stripEps(items);
    var rows = [{ title: 'Latest', items: items }];
    if (series.length) rows.push({ title: 'Seriale', items: series });
    if (movies.length) rows.push({ title: 'Filma', items: movies });
    return rows;
  });
}

function getHome(opts) {
  return loadRows().catch(function () { return []; });
}

function getHomePage(rowId, page, opts) {
  return loadRows().then(function (rows) {
    var items = [];
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].id === rowId) { items = rows[i].items; break; }
    }
    var p = page && page > 0 ? page : 1;
    var per = 20;
    var start = (p - 1) * per;
    return items.slice(start, start + per);
  }).catch(function () { return []; });
}

function search(query, page, opts) {
  var q = String(query || '').trim();
  if (!q) return Promise.resolve([]);
  var url = 'https://www.blogger.com/feeds/3613785425331033674/posts/default?alt=json&max-results=50&q=' + encodeURIComponent(q);
  return httpGet(url).then(function (text) {
    var items = parseFeedItems(text);
    if (items.length) return items;
    // Blogger search came back empty: fall back to a client-side
    // title match over the full feed.
    return httpGet(FEED).then(function (full) {
      var all = parseFeedItems(full);
      var needle = q.toLowerCase();
      var hits = [];
      for (var i = 0; i < all.length; i++) {
        if (String(all[i].title).toLowerCase().indexOf(needle) !== -1) hits.push(all[i]);
      }
      return hits;
    });
  }).catch(function () { return []; });
}

function getDetail(url, opts) {
  return httpGet(url).then(function (html) {
    var eps = parseEpisodes(html, url);
    var title = '';
    var tm = html.match(/<title>([^<]*)<\/title>/i);
    if (tm) title = htmlText(tm[1]).replace(/\s*:\s*Anime Alb TV\s*$/i, '').trim();
    if (!title) title = slugOf(url);
    var detail = {
      id: 'animealbtv:' + slugOf(url),
      title: title,
      url: url,
      type: eps.length > 1 ? 'anime' : 'movie',
      episodes: eps
    };
    var cover = firstCover(html);
    if (cover) detail.cover = cover;
    return detail;
  }).catch(function () {
    return { id: 'animealbtv:' + slugOf(url), title: slugOf(url), url: url, type: 'anime', episodes: [] };
  });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) {
    return d.episodes || [];
  }).catch(function () { return []; });
}

function getVideoSources(episodeUrl) {
  var embedUrl = String(episodeUrl || '');
  if (embedUrl.indexOf('//') === 0) embedUrl = 'https:' + embedUrl;
  if (!/vidmoly\.(biz|net|org)\/embed-/.test(embedUrl)) return Promise.resolve([]);
  return httpGet(embedUrl).then(function (html) {
    var m = html.match(/file\s*:\s*'([^']+\.m3u8[^']*)'/i) ||
            html.match(/file\s*:\s*"([^"]+\.m3u8[^"]*)"/i);
    if (!m) return [];
    var master = m[1];
    // Read the master playlist once to label the true top quality.
    return httpGet(master).then(function (m3u) {
      var best = 0;
      var re = /RESOLUTION=\d+x(\d+)/g;
      var r;
      while ((r = re.exec(m3u)) !== null) {
        var h = parseInt(r[1], 10);
        if (h > best) best = h;
      }
      var src = {
        url: master,
        container: 'hls',
        kind: 'dub',
        headers: { Referer: embedUrl }
      };
      if (best >= 1080) src.quality = '1080p';
      else if (best >= 720) src.quality = '720p';
      else if (best >= 480) src.quality = '480p';
      else if (best > 0) src.quality = '360p';
      return [src];
    }).catch(function () {
      return [{ url: master, container: 'hls', kind: 'dub', headers: { Referer: embedUrl } }];
    });
  }).catch(function () { return []; });
}
