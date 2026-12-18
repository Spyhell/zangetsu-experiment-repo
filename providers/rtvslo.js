// RTV SLO (rtvslo.si) - Slovenian public TV, free, no login.
// Catalog: /tv/oddaje/<letter> SSR show lists. Episodes: show page
// data-recording cards. Stream: api.rtvslo.si/ava/getRecording/<id>
// (public web client_id from the site pages) -> addaptiveMedia
// hls_sec SMIL master, clear HLS up to 1080p, Slovenian VTT subs.
var BASE = 'https://www.rtvslo.si';
var CLIENT_ID = '82013fb3a531d5414f478747c1aca622';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';
var CATEGORIES = ['Info', 'Znanje', 'Otroci', 'Sport', 'Šport', 'Kultura',
  'Razvedrilo', 'Dokumentarci', 'Filmi in serije', 'Verski', 'Glasba',
  'Zamejci', 'Manjšine', 'Avdio'];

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
  return withTimeout(fetch(url, { headers: { 'User-Agent': UA, 'Referer': BASE + '/tv/oddaje' } }), 25000)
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
    .replace(/č/g, 'c').replace(/š/g, 's').replace(/ž/g, 'z').replace(/ć/g, 'c')
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ');
}
function cleanText(html) {
  return String(html || '').replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
}
function stripCategory(title) {
  for (var i = 0; i < CATEGORIES.length; i++) {
    var c = CATEGORIES[i];
    if (title.indexOf(c + ' ') === 0 && title.length > c.length + 1) {
      return title.substring(c.length + 1);
    }
  }
  return title;
}
function parseShows(html) {
  var out = [];
  var seen = {};
  var re = /href="(?:https:\/\/www\.rtvslo\.si)?\/tv\/oddaja\/(\d+)"[^>]*>([\s\S]*?)<\/a>/g;
  var m;
  while ((m = re.exec(html)) !== null) {
    var txt = cleanText(m[2]);
    if (!txt || seen[m[1]]) continue;
    seen[m[1]] = 1;
    out.push({ id: m[1], title: stripCategory(txt) });
  }
  return out;
}
function showItem(s) {
  return {
    id: 'show-' + s.id, title: s.title, type: 'movie',
    url: 'rtvslo://show/' + s.id,
    cover: 'https://img.rtvcdn.si/_up/ava/ava_misc/show_logos/' + s.id + '/logo.jpg'
  };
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
    name: 'RTV SLO', lang: 'sl', baseUrl: BASE + '/tv',
    logo: BASE + '/favicon.ico', type: 'movie', version: '1.0.0'
  };
}
function getHome(opts) {
  var letters = ['a', 'd', 'k', 'n', 'p', 's'];
  var jobs = letters.map(function (l) {
    return fetchText(BASE + '/tv/oddaje/' + l)
      .then(function (h) { return { letter: l, shows: parseShows(h) }; })
      .catch(function () { return { letter: l, shows: [] }; });
  });
  return Promise.all(jobs).then(function (parts) {
    var rows = [];
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].shows.length) {
        rows.push({
          title: 'Oddaje ' + parts[i].letter.toUpperCase(),
          items: parts[i].shows.slice(0, 40).map(showItem)
        });
      }
    }
    if (!rows.length) throw new Error('RTV SLO: home empty');
    return rows;
  });
}
function search(query, page, opts) {
  var q = norm(query).replace(/^\s+|\s+$/g, '');
  if (!q) return Promise.resolve([]);
  var first = q.charAt(0);
  var letters = [];
  if (first >= 'a' && first <= 'z') letters.push(first);
  // Also scan a few common letters when the query may start mid-title.
  var extra = ['a', 'd', 'k', 'm', 'n', 'p', 's', 't', 'v', 'z'];
  for (var i = 0; i < extra.length; i++) {
    if (letters.indexOf(extra[i]) < 0) letters.push(extra[i]);
  }
  letters = letters.slice(0, 6);
  var jobs = letters.map(function (l) {
    return fetchText(BASE + '/tv/oddaje/' + l)
      .then(parseShows).catch(function () { return []; });
  });
  return Promise.all(jobs).then(function (lists) {
    var seen = {};
    var exact = [];
    var prefix = [];
    var part = [];
    for (var i = 0; i < lists.length; i++) {
      for (var j = 0; j < lists[i].length; j++) {
        var s = lists[i][j];
        if (seen[s.id]) continue;
        seen[s.id] = 1;
        var t = norm(s.title);
        if (t === q) exact.push(s);
        else if (t.indexOf(q) === 0) prefix.push(s);
        else if (t.indexOf(q) >= 0) part.push(s);
      }
    }
    return exact.concat(prefix).concat(part).slice(0, 40).map(showItem);
  });
}
function parseUrl(url) {
  var m = /^rtvslo:\/\/(show|episode)\/(\d+)$/.exec(String(url || ''));
  if (!m) throw new Error('RTV SLO: bad url ' + url);
  return { kind: m[1], id: m[2] };
}
function meta(html, prop) {
  var re = new RegExp('<meta property="' + prop + '" content="([^"]*)"');
  var m = re.exec(html);
  return m ? cleanText(m[1]) : null;
}
function getDetail(url, opts) {
  var p = parseUrl(url);
  if (p.kind === 'episode') {
    return fetchJson('https://api.rtvslo.si/ava/getRecording/' + p.id +
      '?client_id=' + CLIENT_ID).then(function (d) {
      var r = d.response || {};
      return {
        id: 'episode-' + p.id, title: String(r.title || r.showName || 'RTV SLO'),
        url: url, type: 'movie', cover: r.thumbnail_sec || null,
        description: r.description || '', year: null
      };
    });
  }
  return fetchText(BASE + '/tv/oddaja/' + p.id).then(function (h) {
    return {
      id: 'show-' + p.id,
      title: meta(h, 'og:title') || 'RTV SLO',
      url: url, type: 'movie',
      cover: meta(h, 'og:image'),
      description: meta(h, 'og:description') || '', year: null
    };
  });
}
function getEpisodes(url, opts) {
  var p = parseUrl(url);
  if (p.kind === 'episode') {
    return Promise.resolve([{
      id: p.id, number: 1, title: 'Episode', url: url
    }]);
  }
  return fetchText(BASE + '/tv/oddaja/' + p.id).then(function (h) {
    var out = [];
    var seen = {};
    var re = /data-recording="(\d+)"[\s\S]{0,600}?data-large="([^"]+)"[\s\S]{0,900}?<h5[^>]*>\s*<a[^>]*>([\s\S]*?)<\/a>[\s\S]{0,200}?<p class="media-meta d-block">([^<]*)<\/p>/g;
    var m;
    while ((m = re.exec(h)) !== null && out.length < 60) {
      if (seen[m[1]]) continue;
      seen[m[1]] = 1;
      out.push({
        id: m[1], number: out.length + 1,
        title: (cleanText(m[3]) || ('Episode ' + (out.length + 1))) +
          (cleanText(m[4]) ? ' (' + cleanText(m[4]) + ')' : ''),
        url: 'rtvslo://episode/' + m[1],
        thumbnail: m[2]
      });
    }
    if (!out.length) {
      // Fallback: bare recording ids in page order.
      var re2 = /data-recording="(\d+)"/g;
      while ((m = re2.exec(h)) !== null && out.length < 60) {
        if (seen[m[1]]) continue;
        seen[m[1]] = 1;
        out.push({
          id: m[1], number: out.length + 1,
          title: 'Episode ' + (out.length + 1),
          url: 'rtvslo://episode/' + m[1]
        });
      }
    }
    if (!out.length) throw new Error('RTV SLO: no episodes for show ' + p.id);
    // Page lists newest first; number chronologically.
    out.reverse();
    for (var i = 0; i < out.length; i++) out[i].number = i + 1;
    return out;
  });
}
function getVideoSources(episodeUrl) {
  var p = parseUrl(episodeUrl);
  return fetchJson('https://api.rtvslo.si/ava/getRecording/' + p.id +
    '?client_id=' + CLIENT_ID).then(function (d) {
    var r = d.response || {};
    var master = r.addaptiveMedia && (r.addaptiveMedia.hls_sec || r.addaptiveMedia.hls);
    if (!master) throw new Error('RTV SLO: no stream for recording ' + p.id);
    if (master.indexOf('http://') === 0) master = 'https://' + master.substring(7);
    var subs = [];
    var sl = r.subtitles || [];
    for (var i = 0; i < sl.length; i++) {
      if (sl[i] && sl[i].file) {
        subs.push({
          url: String(sl[i].file).split('?')[0],
          lang: 'sl',
          label: cleanText(sl[i].language || 'Slovenski')
        });
      }
    }
    return expandHls(master, 'RTV SLO', subs);
  });
}
