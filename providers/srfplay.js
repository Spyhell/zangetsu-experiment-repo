// SRF Play (srf.ch/play) - Swiss public TV (SRF), free, no login.
// Catalog: /play/tv/sendungen SSR show list (329 shows) + home/topic
// video cards. Stream: SRG SSR integrationlayer mediaComposition
// byUrn -> clear HLS (world lane, up to 1080p) for playableAbroad
// titles; Swiss-only titles (many films/series) carry blockReason
// GEOBLOCK and no resourceList, and are reported as such.
// Show pages SSR only the latest episode (JSON-LD); that is the
// episode exposed per show. Video items play themselves.
var BASE = 'https://www.srf.ch';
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
    .replace(/[òóôö]/g, 'o').replace(/[ùúûü]/g, 'u').replace(/ß/g, 'ss')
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
  return fetchText(BASE + '/play/tv/sendungen').then(function (h) {
    var out = [];
    var seen = {};
    var re = /<a aria-label="([^"]+)" href="\/play\/tv\/sendung\/([a-z0-9-]+)\?id=([0-9a-f-]{36})"/g;
    var m;
    while ((m = re.exec(h)) !== null) {
      if (seen[m[3]]) continue;
      seen[m[3]] = 1;
      out.push({ title: cleanText(m[1]), slug: m[2], id: m[3] });
    }
    if (!out.length) throw new Error('SRF: no shows parsed');
    showsCache = out;
    return out;
  });
}
function showItem(s) {
  return {
    id: 'show-' + s.id, title: s.title, type: 'movie',
    url: 'srfplay://show/' + s.slug + '/' + s.id
  };
}
function videoItems(html, cap) {
  var out = [];
  var seen = {};
  var re = /href="(\/play\/tv\/[a-z0-9-]+\/video\/[a-z0-9-]+\?urn=urn:srf:video:([0-9a-f-]{36}))"[^>]*>([\s\S]*?)<\/a>/g;
  var m;
  while ((m = re.exec(html)) !== null && out.length < cap) {
    if (seen[m[2]]) continue;
    var txt = cleanText(m[3]);
    if (!txt) continue;
    seen[m[2]] = 1;
    // Card text is "<Show> <Episode title> <lead...>"; keep it short.
    if (txt.length > 90) txt = txt.substring(0, 90);
    out.push({
      id: 'video-' + m[2], title: txt, type: 'movie',
      url: 'srfplay://video/' + m[2]
    });
  }
  return out;
}
function composition(videoId) {
  return fetchJson(IL + '/mediaComposition/byUrn/urn:srf:video:' + videoId +
    '.json?onlyChapters=false&vector=portalplay');
}
function expandHls(masterUrl, label, subs) {
  return fetchText(masterUrl).then(function (pl) {
    var base = masterUrl.substring(0, masterUrl.lastIndexOf('/') + 1);
    var lines = String(pl).split('\n');
    var variants = [];
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].replace(/\s+$/g, '');
      if (line.indexOf('#EXT-X-STREAM-INF') === 0) {
        var res = /RESOLUTION=\d+x(\d+)/.exec(line);
        var bw = /BANDWIDTH=(\d+)/.exec(line);
        var next = (lines[i + 1] || '').replace(/\s+$/g, '');
        if (next && next.charAt(0) !== '#') {
          variants.push({
            url: next.indexOf('http') === 0 ? next : base + next,
            height: res ? parseInt(res[1], 10) : 0,
            bw: bw ? parseInt(bw[1], 10) : 0
          });
        }
      }
    }
    if (!variants.length) {
      return [{ url: masterUrl, label: label, container: 'hls', subtitles: subs }];
    }
    variants.sort(function (a, b) { return b.bw - a.bw; });
    var out = [];
    for (var j = 0; j < variants.length; j++) {
      out.push({
        url: variants[j].url,
        quality: variants[j].height ? variants[j].height + 'p' : undefined,
        label: label + (variants[j].height ? ' ' + variants[j].height + 'p' : ''),
        container: 'hls', subtitles: subs
      });
    }
    return out;
  }).catch(function () {
    return [{ url: masterUrl, label: label, container: 'hls', subtitles: subs }];
  });
}

function getInfo() {
  return {
    name: 'SRF Play', lang: 'de', baseUrl: BASE + '/play/tv',
    logo: BASE + '/play/v3/favicon-srf.ico', type: 'movie', version: '1.0.0'
  };
}
function getHome(opts) {
  return Promise.all([
    fetchText(BASE + '/play/tv').catch(function () { return ''; }),
    shows().catch(function () { return []; })
  ]).then(function (parts) {
    var rows = [];
    var aktuell = videoItems(parts[0], 30);
    if (aktuell.length) rows.push({ title: 'Aktuell', items: aktuell });
    if (parts[1].length) {
      rows.push({ title: 'Sendungen A-Z', items: parts[1].slice(0, 40).map(showItem) });
      if (parts[1].length > 40) {
        rows.push({ title: 'Mehr Sendungen', items: parts[1].slice(40, 80).map(showItem) });
      }
      if (parts[1].length > 80) {
        rows.push({ title: 'Noch mehr Sendungen', items: parts[1].slice(80, 120).map(showItem) });
      }
    }
    if (!rows.length) throw new Error('SRF: home empty');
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
  var m = /^srfplay:\/\/(show|video)\/(.+)$/.exec(String(url || ''));
  if (!m) throw new Error('SRF: bad url ' + url);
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
        title: String(ep.title || ch.title || 'SRF Play'),
        url: url, type: 'movie',
        cover: ep.imageUrl || ch.imageUrl || null,
        description: ep.lead || ch.lead || '',
        year: null
      };
    });
  }
  var id = p.rest.split('/')[1];
  return fetchJson(IL + '/show/byUrn/urn:srf:show:tv:' + id + '.json?vector=portalplay')
    .then(function (s) {
      return {
        id: 'show-' + id, title: String(s.title || 'SRF Play'),
        url: url, type: 'movie',
        cover: s.imageUrl || s.posterImageUrl || null,
        description: s.lead || s.description || '', year: null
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
        url: 'srfplay://video/' + p.rest,
        thumbnail: ep.imageUrl || ch.imageUrl || null
      }];
    });
  }
  var slug = p.rest.split('/')[0];
  var id = p.rest.split('/')[1];
  return fetchText(BASE + '/play/tv/sendung/' + slug + '?id=' + id).then(function (h) {
    // Latest episode is in the JSON-LD / flight data as a video link
    // under this show's slug.
    var re = new RegExp('/play/tv/' + slug + '/video/([a-z0-9-]+)\\?urn=urn:srf:video:([0-9a-f-]{36})');
    var m = re.exec(h);
    if (!m) throw new Error('SRF: no episode found for ' + slug);
    var name = null;
    var nm = /"episode":\{"@type":"TVEpisode","name":"([^"]+)"/.exec(h);
    if (nm) name = nm[1];
    return [{
      id: m[2], number: 1,
      title: name || m[1].replace(/-/g, ' '),
      url: 'srfplay://video/' + m[2]
    }];
  });
}
function getVideoSources(episodeUrl) {
  var p = parseUrl(episodeUrl);
  if (p.kind !== 'video') throw new Error('SRF: not an episode url');
  return composition(p.rest).then(function (d) {
    var ch = (d.chapterList || [])[0] || {};
    var resources = ch.resourceList || [];
    var hls = [];
    var seenUrl = {};
    for (var i = 0; i < resources.length; i++) {
      var r = resources[i];
      // HD/SD entries share one master; dedupe by URL.
      if (r && r.url && String(r.url).indexOf('.m3u8') >= 0 && !seenUrl[r.url]) {
        seenUrl[r.url] = 1;
        hls.push(r);
      }
    }
    if (!hls.length) {
      throw new Error('SRF: ' + (ch.blockReason === 'GEOBLOCK'
        ? 'title is Switzerland-only (geoblocked)' : 'no stream available'));
    }
    var subs = [];
    var sl = ch.subtitleList || [];
    for (var s = 0; s < sl.length; s++) {
      if (sl[s] && sl[s].url && sl[s].format === 'VTT') {
        subs.push({
          url: sl[s].url,
          lang: String(sl[s].locale || 'de'),
          label: String(sl[s].language || 'Deutsch')
        });
      }
    }
    var jobs = hls.map(function (r) {
      var label = 'SRF';
      if (r.presentation && r.presentation !== 'DEFAULT') label += ' ' + r.presentation;
      var tracks = r.audioTrackList || [];
      if (tracks.length > 1) label += ' (multi-audio)';
      return expandHls(r.url, label, subs);
    });
    return Promise.all(jobs).then(function (lists) {
      var out = [];
      for (var i = 0; i < lists.length; i++) out = out.concat(lists[i]);
      if (!out.length) throw new Error('SRF: no playable sources');
      return out;
    });
  });
}
