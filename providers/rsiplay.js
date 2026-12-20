// RSI Play (rsi.ch/play) - Swiss public TV (RSI, Italian), free, no login.
// Catalog: /play/tv/programmi SSR show list (~500 shows) + home video
// cards. Stream: SRG SSR integrationlayer mediaComposition byUrn ->
// clear HLS (world lane) for playableAbroad titles; Swiss-only titles
// carry blockReason GEOBLOCK and no resourceList, reported as such.
// The HLS master carries audio as a separate EXT-X-MEDIA rendition, so
// the master itself is returned (expanding to video variants would
// drop the audio track); labelled multi-audio when >1 audio rendition.
// Show pages SSR only the latest episode (JSON-LD); that is the
// episode exposed per show. Video items play themselves.
var BASE = 'https://www.rsi.ch';
var IL = 'https://il.srgssr.ch/integrationlayer/2.0';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';
var showsCache = null;

function withTimeout(p, ms) {
  if (typeof setTimeout !== 'function' || typeof clearTimeout !== 'function') return p;
  return new Promise(function (resolve, reject) {
    var t = setTimeout(function () { reject(new Error('timeout')); }, ms);
    p.then(function (v) { clearTimeout(t); resolve(v); },
           function (e) { clearTimeout(t); reject(e); });
  });
}
function fetchText(url, attempt) {
  attempt = attempt || 0;
  return withTimeout(fetch(url, { headers: { 'User-Agent': UA, 'Referer': BASE + '/play/tv' } }), 25000)
    .then(function (r) {
      if (!r || !r.ok) throw new Error('HTTP ' + (r ? r.status : '?') + ' ' + url);
      return r.body;
    })
    .catch(function (e) {
      if (attempt < 1 && !/^HTTP 4/.test(String(e && e.message))) {
        return fetchText(url, attempt + 1);
      }
      throw e;
    });
}
function fetchJson(url) {
  return fetchText(url).then(function (t) { return JSON.parse(t); });
}
function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/[àáâä]/g, 'a').replace(/[èéêë]/g, 'e').replace(/[ìíîï]/g, 'i')
    .replace(/[òóôö]/g, 'o').replace(/[ùúûü]/g, 'u')
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ');
}
function cleanText(html) {
  return String(html || '').replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ')
    .replace(/^\s+|\s+$/g, '');
}
function shows() {
  if (showsCache) return Promise.resolve(showsCache);
  return fetchText(BASE + '/play/tv/programmi').then(function (h) {
    var out = [];
    var seen = {};
    var re = /<a aria-label="([^"]+)" href="\/play\/tv\/programma\/([a-z0-9-]+)\?id=(\d+)"/g;
    var m;
    while ((m = re.exec(h)) !== null) {
      if (seen[m[3]]) continue;
      seen[m[3]] = 1;
      out.push({ title: cleanText(m[1]), slug: m[2], id: m[3] });
    }
    if (!out.length) throw new Error('RSI: no shows parsed');
    showsCache = out;
    return out;
  });
}
function showItem(s) {
  return {
    id: 'show-' + s.id, title: s.title, type: 'movie',
    url: 'rsiplay://show/' + s.slug + '/' + s.id
  };
}
function videoItems(html, cap) {
  var out = [];
  var seen = {};
  var re = /href="(\/play\/tv\/[a-z0-9-]+\/video\/[a-z0-9-]+\?urn=urn:rsi:video:(\d+))"[^>]*>([\s\S]*?)<\/a>/g;
  var m;
  while ((m = re.exec(html)) !== null && out.length < cap) {
    if (seen[m[2]]) continue;
    var txt = cleanText(m[3]);
    if (!txt) continue;
    seen[m[2]] = 1;
    if (txt.length > 90) txt = txt.substring(0, 90);
    out.push({
      id: 'video-' + m[2], title: txt, type: 'movie',
      url: 'rsiplay://video/' + m[2]
    });
  }
  return out;
}
function composition(videoId) {
  return fetchJson(IL + '/mediaComposition/byUrn/urn:rsi:video:' + videoId +
    '.json?onlyChapters=false&vector=portalplay');
}

function getInfo() {
  return {
    name: 'RSI Play', lang: 'it', baseUrl: BASE + '/play/tv',
    logo: BASE + '/play/v3/images/appIcons/rsi/play-rsi_192x192.png',
    type: 'movie', version: '1.0.0'
  };
}
function getHome(opts) {
  return Promise.all([
    fetchText(BASE + '/play/tv').catch(function () { return ''; }),
    shows().catch(function () { return []; })
  ]).then(function (parts) {
    var rows = [];
    var recenti = videoItems(parts[0], 30);
    if (recenti.length) rows.push({ title: 'Recenti', items: recenti });
    if (parts[1].length) {
      rows.push({ title: 'Programmi A-Z', items: parts[1].slice(0, 40).map(showItem) });
      if (parts[1].length > 40) {
        rows.push({ title: 'Altri programmi', items: parts[1].slice(40, 80).map(showItem) });
      }
      if (parts[1].length > 80) {
        rows.push({ title: 'Ancora programmi', items: parts[1].slice(80, 120).map(showItem) });
      }
    }
    if (!rows.length) throw new Error('RSI: home empty');
    return rows;
  });
}
function search(query, page, opts) {
  var q = norm(query).replace(/^\s+|\s+$/g, '');
  if (!q) return Promise.resolve([]);
  return shows().then(function (list) {
    var exact = [];
    var prefix = [];
    var part = [];
    for (var i = 0; i < list.length; i++) {
      var t = norm(list[i].title);
      if (t === q) exact.push(list[i]);
      else if (t.indexOf(q) === 0) prefix.push(list[i]);
      else if (t.indexOf(q) >= 0 || norm(list[i].slug.replace(/-/g, ' ')).indexOf(q) >= 0) part.push(list[i]);
    }
    return exact.concat(prefix).concat(part).slice(0, 40).map(showItem);
  });
}
function parseUrl(url) {
  var m = /^rsiplay:\/\/(show|video)\/(.+)$/.exec(String(url || ''));
  if (!m) throw new Error('RSI: bad url ' + url);
  return { kind: m[1], rest: m[2] };
}
function getDetail(url, opts) {
  var p = parseUrl(url);
  if (p.kind === 'video') {
    return composition(p.rest).then(function (d) {
      var ep = d.episode || {};
      var ch = (d.chapterList || [])[0] || {};
      return {
        id: 'video-' + p.rest,
        title: String(ep.title || ch.title || 'RSI Play'),
        url: url, type: 'movie',
        cover: ep.imageUrl || ch.imageUrl || null,
        description: ep.lead || ch.lead || '',
        year: null
      };
    });
  }
  var slug = p.rest.split('/')[0];
  var id = p.rest.split('/')[1];
  return fetchText(BASE + '/play/tv/programma/' + slug + '?id=' + id).then(function (h) {
    var t = /<title>([^<]+)<\/title>/.exec(h);
    var title = t ? cleanText(t[1]).replace(/\s*-\s*Play RSI\s*$/, '') : slug;
    var desc = /property="og:description" content="([^"]*)"/.exec(h);
    var img = /property="og:image" content="([^"]*)"/.exec(h);
    return {
      id: 'show-' + id, title: title || 'RSI Play',
      url: url, type: 'movie',
      cover: img ? img[1].replace(/&amp;/g, '&') : null,
      description: desc ? cleanText(desc[1]) : '', year: null
    };
  });
}
function getEpisodes(url, opts) {
  var p = parseUrl(url);
  if (p.kind === 'video') {
    return composition(p.rest).then(function (d) {
      var ep = d.episode || {};
      var ch = (d.chapterList || [])[0] || {};
      return [{
        id: p.rest, number: 1,
        title: String(ep.title || ch.title || 'Video'),
        url: 'rsiplay://video/' + p.rest,
        thumbnail: ep.imageUrl || ch.imageUrl || null
      }];
    });
  }
  var slug = p.rest.split('/')[0];
  var id = p.rest.split('/')[1];
  return fetchText(BASE + '/play/tv/programma/' + slug + '?id=' + id).then(function (h) {
    // Latest episode is in the JSON-LD as a video link under this slug.
    var re = new RegExp('/play/tv/' + slug + '/video/([a-z0-9-]+)\\?urn=urn:rsi:video:(\\d+)');
    var m = re.exec(h);
    if (!m) throw new Error('RSI: no episode found for ' + slug);
    var name = null;
    var nm = /"episode":\{"@type":"TVEpisode","name":"([^"]+)"/.exec(h);
    if (nm) name = nm[1];
    return [{
      id: m[2], number: 1,
      title: name || m[1].replace(/-/g, ' '),
      url: 'rsiplay://video/' + m[2]
    }];
  });
}
function getVideoSources(episodeUrl) {
  var p = parseUrl(episodeUrl);
  if (p.kind !== 'video') throw new Error('RSI: not an episode url');
  return composition(p.rest).then(function (d) {
    var ch = (d.chapterList || [])[0] || {};
    var resources = ch.resourceList || [];
    var hls = [];
    var mp4 = [];
    var seenUrl = {};
    for (var i = 0; i < resources.length; i++) {
      var r = resources[i];
      if (!r || !r.url || seenUrl[r.url]) continue;
      if (String(r.url).indexOf('.m3u8') >= 0) { seenUrl[r.url] = 1; hls.push(r); }
      else if (String(r.url).indexOf('.mp4') >= 0) { seenUrl[r.url] = 1; mp4.push(r); }
    }
    if (!hls.length && !mp4.length) {
      throw new Error('RSI: ' + (ch.blockReason === 'GEOBLOCK'
        ? 'title is Switzerland-only (geoblocked)' : 'no stream available'));
    }
    var subs = [];
    var sl = ch.subtitleList || [];
    for (var s = 0; s < sl.length; s++) {
      if (sl[s] && sl[s].url && sl[s].format === 'VTT') {
        subs.push({
          url: sl[s].url,
          lang: String(sl[s].locale || 'it'),
          label: String(sl[s].language || 'Italiano')
        });
      }
    }
    var jobs = hls.map(function (r) {
      var label = 'RSI';
      if (r.presentation && r.presentation !== 'DEFAULT') label += ' ' + r.presentation;
      // Master carries audio as separate rendition(s): return the
      // master itself, never a video-only variant.
      return fetchText(r.url).then(function (pl) {
        var audio = String(pl).match(/#EXT-X-MEDIA:TYPE=AUDIO/g);
        var n = audio ? audio.length : 0;
        var lbl = label + (n > 1 ? ' (multi-audio)' : '');
        return [{ url: r.url, label: lbl, container: 'hls', subtitles: subs }];
      }).catch(function () {
        return [{ url: r.url, label: label, container: 'hls', subtitles: subs }];
      });
    });
    return Promise.all(jobs).then(function (lists) {
      var out = [];
      for (var i = 0; i < lists.length; i++) out = out.concat(lists[i]);
      for (var j = 0; j < mp4.length; j++) {
        out.push({ url: mp4[j].url, label: 'RSI MP4', container: 'mp4', subtitles: subs });
      }
      if (!out.length) throw new Error('RSI: no playable sources');
      return out;
    });
  });
}
