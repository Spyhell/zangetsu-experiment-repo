// LocalNow source for the Zangetsu app.
// Backend: LocalNow (The Weather Group) — free, no login. Two pieces,
// both reverse-engineered from the live Next.js site 2026-12-03:
//   1. Catalog + auth token come from the server-rendered home page:
//      GET https://localnow.com/ -> __NEXT_DATA__ JSON:
//        .props.pageProps.page.rails[] (31 rails, 648 cards: 351
//        channels, 238 movies, 59 shows) with {id, title, image,
//        slug, type}; .runtimeConfig.DSP_TOKEN is a JSON string
//        {"success":true,"token":"<JWT>"} (30-day JWT, issued at page
//        render; iat 2026-12-01, exp 2026-12-31 on the 2026-12-03 fetch).
//   2. Playback (found in the channels page chunk, module 2124):
//      GET https://data-store-trans-cdn.api.cms.amdvids.com
//        /video/play/{id}/1920/1080
//        ?device_devicetype=desktop_web&app_version=0.0.0
//        &app_bundle=web.localnow
//        header: x-access-token: <DSP_TOKEN JWT>
//      -> JSON {video_m3u8, drm_config, ...}. Verified 2026-12-03:
//      NEWSMAX2 channel + a movie card both return a real multi-bitrate
//      HLS master (HTTP 200, no EXT-X-KEY), drm_config null.
//   Notes / limits (verified, not assumed):
//   - Bare api.myspotlight.tv paths 404; the real playback host is the
//     DSP_API_URL runtime value (data-store-trans-cdn...). POST /token/
//     is policy-blocked from this VM, but the token is NOT needed from
//     there — it ships inside the home HTML.
//   - 'shows' cards (series/parent channels) are NOT directly playable:
//     /video/play/ answers {"success":false,"reason":"Missing or
//     invalid catalog type"} — only channels + movies are listed.
//   - Some titles may carry drm_config (Widevine); those fail loudly
//     in getVideoSources instead of handing the player a DRM URL.
//   - Per-title geoblock field reads "All"; the master playlist fetched
//     fine from this VM, but US-only availability on the user's phone
//     in India is unverified — phone test is the verdict.
// Same FAST pattern as Samsung TV Plus / Xumo Play (already live): home
// rows grouped by category with NO row ids (app client-side lazy
// fallback), one single-episode entry per title, type 'movie'
// throughout ('series' is not a valid type). ES5 only.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'localnow';

var HOME_URL = 'https://localnow.com/';
var API = 'https://data-store-trans-cdn.api.cms.amdvids.com';
var UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';

var _data = null;
var _loading = null;

function getInfo() {
  return {
    name: 'LocalNow', lang: 'en',
    baseUrl: 'https://localnow.com/',
    logo: 'https://local-now-web.s3.amazonaws.com/assets/icons/Local%20Now_Color.png',
    type: 'movie', version: '1.0.0'
  };
}

function _get(url, headers) {
  var h = { 'User-Agent': UA, 'Connection': 'close' };
  if (headers) {
    for (var k in headers) {
      if (Object.prototype.hasOwnProperty.call(headers, k)) h[k] = headers[k];
    }
  }
  return fetch(url, { headers: h }).then(function (r) {
    if (!r.ok) throw new Error('LocalNow: HTTP ' + r.status);
    return r.text();
  });
}

function _trim(s) { return String(s == null ? '' : s).trim(); }

// Parse the server-rendered home page into
// {token, rails: [{name, cards: [{id, title, image, type}]}]}.
// Only channels + movies are kept: 'shows' cards are series containers
// that /video/play/ rejects ("Missing or invalid catalog type").
function _parseHome(html) {
  var m = String(html || '').match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) throw new Error('LocalNow: home data not found');
  var data = JSON.parse(m[1]);
  var rc = data.runtimeConfig || {};
  var tokRaw = rc.DSP_TOKEN || '';
  var token = '';
  if (tokRaw) {
    try { token = JSON.parse(tokRaw).token || ''; } catch (e) { token = ''; }
  }
  if (!token) throw new Error('LocalNow: auth token not found');
  var page = (data.props && data.props.pageProps && data.props.pageProps.page) || {};
  var rails = page.rails || [];
  var out = [], seen = {};
  for (var i = 0; i < rails.length; i++) {
    var name = (rails[i].category && rails[i].category.name) || 'LocalNow';
    var cards = rails[i].cards || [];
    var items = [];
    for (var j = 0; j < cards.length; j++) {
      var c = cards[j];
      if (!c || !c.id) continue;
      if (c.type !== 'channels' && c.type !== 'movies') continue;
      if (seen[c.id]) continue;
      seen[c.id] = true;
      items.push({
        id: c.id,
        title: c.title || 'Untitled',
        image: c.image || '',
        type: c.type,
        rail: name
      });
    }
    if (items.length) out.push({ name: name, cards: items });
  }
  if (!out.length) throw new Error('LocalNow: empty catalog');
  return { token: token, rails: out };
}

function _load() {
  if (_data) return Promise.resolve(_data);
  if (_loading) return _loading;
  _loading = _get(HOME_URL).then(function (html) {
    _data = _parseHome(html);
    _loading = null;
    return _data;
  }).catch(function (e) {
    _loading = null;
    throw e;
  });
  return _loading;
}

function _allCards(data) {
  var out = [];
  for (var i = 0; i < data.rails.length; i++) {
    for (var j = 0; j < data.rails[i].cards.length; j++) {
      out.push(data.rails[i].cards[j]);
    }
  }
  return out;
}

function _itemUrl(card) { return 'localnow://item/' + card.id; }

function _item(card) {
  var it = {
    id: 'localnow:' + card.id,
    title: card.title,
    url: _itemUrl(card),
    type: 'movie'
  };
  if (card.image) it.cover = card.image;
  return it;
}

function getHome(page, opts) {
  return _load().then(function (data) {
    var rows = [];
    for (var i = 0; i < data.rails.length; i++) {
      var rail = data.rails[i];
      var items = [];
      for (var j = 0; j < rail.cards.length && items.length < 24; j++) {
        items.push(_item(rail.cards[j]));
      }
      if (items.length) rows.push({ title: 'LocalNow: ' + rail.name, items: items });
    }
    return rows;
  });
}

function search(query, page, opts) {
  var q = _trim(query).toLowerCase();
  if (!q) return Promise.resolve([]);
  return _load().then(function (data) {
    var cards = _allCards(data);
    var out = [];
    for (var i = 0; i < cards.length && out.length < 30; i++) {
      var name = _trim(cards[i].title).toLowerCase();
      var rail = _trim(cards[i].rail).toLowerCase();
      if (name.indexOf(q) !== -1 || rail.indexOf(q) !== -1) {
        out.push(_item(cards[i]));
      }
    }
    return out;
  });
}

function _find(id) {
  return _load().then(function (data) {
    var cards = _allCards(data);
    for (var i = 0; i < cards.length; i++) {
      if (String(cards[i].id) === String(id)) return cards[i];
    }
    throw new Error('LocalNow: title not found');
  });
}

function getDetail(url, opts) {
  var m = /^localnow:\/\/item\/(.+)$/.exec(String(url || ''));
  if (!m) return Promise.reject(new Error('LocalNow: bad url'));
  return _find(m[1]).then(function (card) {
    var d = {
      id: 'localnow:' + card.id,
      title: card.title,
      url: _itemUrl(card),
      type: 'movie',
      description: card.type === 'channels'
        ? card.rail + ' — live channel on LocalNow'
        : card.rail + ' — movie on LocalNow',
      episodes: [{
        id: 'localnow:ep:' + card.id,
        number: 1,
        title: card.type === 'channels' ? 'Live' : 'Watch',
        url: 'localnow://play/' + card.id
      }]
    };
    if (card.image) d.cover = card.image;
    return d;
  });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) { return d.episodes || []; });
}

// One playback resolve. Retries once with a fresh home-page fetch if
// the token is rejected (tokens are issued per page render, ~30 days).
function _play(card, refreshed) {
  return _load().then(function (data) {
    var url = API + '/video/play/' + encodeURIComponent(card.id) +
      '/1920/1080?device_devicetype=desktop_web&app_version=0.0.0' +
      '&app_bundle=web.localnow';
    return fetch(url, {
      headers: {
        'User-Agent': UA,
        'Connection': 'close',
        'x-access-token': data.token
      }
    }).then(function (r) { return r.text(); }).then(function (text) {
      var j;
      try { j = JSON.parse(text); } catch (e) {
        throw new Error('LocalNow: bad playback response');
      }
      if (j.success === false) {
        var reason = String(j.reason || 'playback failed');
        if (!refreshed && (reason.indexOf('Auth failed') !== -1 ||
            reason.indexOf('Invalid Access Token') !== -1)) {
          _data = null;
          _loading = null;
          return _play(card, true);
        }
        throw new Error('LocalNow: ' + reason);
      }
      if (j.drm_config) throw new Error('LocalNow: DRM-protected title');
      if (!j.video_m3u8) throw new Error('LocalNow: no stream URL');
      return j.video_m3u8;
    });
  });
}

function getVideoSources(episodeUrl, opts) {
  var m = /^localnow:\/\/play\/(.+)$/.exec(String(episodeUrl || ''));
  if (!m) return Promise.reject(new Error('LocalNow: bad episode url'));
  var headers = { 'User-Agent': UA, 'Connection': 'close' };
  return _find(m[1]).then(function (card) {
    return _play(card, false).then(function (streamUrl) {
      // Probe the master so a dead title fails loudly instead of
      // handing the player an unusable URL. The URL is passed to the
      // player verbatim (it carries the ad params the backend issued).
      return fetch(streamUrl, { headers: headers }).then(function (r) {
        if (!r.ok) throw new Error('LocalNow: stream unavailable (HTTP ' + r.status + ')');
        return r.text();
      }).then(function (body) {
        if (body.indexOf('#EXTM3U') === -1) {
          throw new Error('LocalNow: stream unavailable (bad playlist)');
        }
        return [{
          url: streamUrl,
          quality: 'Auto',
          container: 'hls',
          headers: headers
        }];
      });
    });
  });
}
