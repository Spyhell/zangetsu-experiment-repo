// Bilibili TV source for the Zangetsu app.
// Backend: Bilibili.tv (international) public web API — no login, no key.
//   API base: https://api.bilibili.tv/intl/gateway/web/v2/ (+ playurl under
//   https://api.bilibili.tv/intl/gateway/web/). Common params on every call:
//   s_locale=en&platform=web. All calls below verified keyless from this VM
//   on 2026-11-28 (browser fetches, code 0):
//   Home:  GET ogv/play/ogv_top_hits -> { cards: [{ season_id, title,
//            cover, index_show, corner_mark }] } (Top Hits row).
//   Search: GET search_v2?keyword=<q>&highlight=1&pn=1&ps=20&qid=&sort=0
//            &duration_type=0 -> { modules: [{ type: 'ogv'|'ugc', items }] };
//            take only the type:'ogv' module (licensed anime/donghua with
//            season_id). NOTE: search_v2/anime needs a qid from search_v2
//            first and returns items:null for titles outside the catalog.
//   Detail: GET ogv/play/season_info?season_id=<id>
//            -> { season: { title, description, vertical_cover,
//                 horizontal_cover, player_date, pay_policy_enum,
//                 first_episode: { episode_id } } }
//   Episodes: GET ogv/play/episodes?season_id=<id>
//            -> { sections: [{ episodes: [{ episode_id,
//                 short_title_display ('E12'), cover, limit }] }] }.
//            limit 0 = free; limit 2 = Premium (login/VIP). Only free
//            episodes are listed, so every listed episode plays anon.
//            (God Troubles Me: E1 free, E2-E12 Premium. Tales of Herding
//            Gods: all 110 free, pay_policy_enum 3.)
//   Streams: GET /intl/gateway/web/playurl?ep_id=<id>&qn=64&type=0
//            &device=wap&tf=0&force_container=2 -> { playurl: { video:
//            [{ video_resource: { url, container }, stream_info:
//            { desc_words } }] } }. force_container=2 is the key: without
//            it the API returns DASH (split video .m4s + audio .m4s, no
//            .mpd, 720p/1080p url empty anon) which the app cannot play
//            (video-only .m4s = silent playback, same class as the
//            StreamingUnity bug). With it the API returns ONE muxed
//            progressive .mp4 (container 2, audio_resource null) with a
//            signed Akamai URL + backup. Anonymous cap is 360p
//            (qn=64 requested, quality 16 returned).
//   Subtitles: GET ogv/.../v2/subtitle?episode_id=<id> -> { video_subtitle:
//            [{ lang, lang_key, ass: { url }, srt: { url } }] } — EN/TH/VI/
//            ID/MS/ZH/AR. Attached as .ass entries (lang required).
// Catalog note: donghua-heavy + licensed anime; JP blockbusters are thin
// (search 'naruto' returns no ogv module). Subtitles are multi-language;
// audio is a single track — NOT a multi-audio source.
// ES5 only.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'bilibilitv';

var API_V2 = 'https://api.bilibili.tv/intl/gateway/web/v2';
var API_WEB = 'https://api.bilibili.tv/intl/gateway/web';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
var COMMON = 's_locale=en&platform=web';

function getInfo() {
  return {
    name: 'Bilibili TV', lang: 'en',
    baseUrl: 'https://www.bilibili.tv/en',
    logo: 'https://www.bilibili.tv/favicon.ico',
    type: 'anime', version: '1.0.0'
  };
}

function _trim(s) { return String(s == null ? '' : s).trim(); }

function _fetchText(url, accept) {
  var headers = { 'User-Agent': UA, 'Accept': accept || 'application/json',
    'Connection': 'close', 'Referer': 'https://www.bilibili.tv/en' };
  var timeout = new Promise(function (_, reject) {
    setTimeout(function () { reject(new Error('Bilibili TV: timeout for ' + url)); }, 20000);
  });
  var req = fetch(url, { headers: headers }).then(function (r) {
    if (!r.ok) throw new Error('Bilibili TV: HTTP ' + r.status + ' for ' + url);
    return r.text();
  });
  return Promise.race([req, timeout]);
}

function _getJson(url) {
  return _fetchText(url).then(function (t) { return JSON.parse(t); });
}

function _check(d, what) {
  if (!d || d.code !== 0) {
    throw new Error('Bilibili TV: ' + what + ' failed (code ' +
      (d && d.code) + ': ' + _trim(d && d.message) + ')');
  }
  return d.data || {};
}

function _itemFromSeason(s) {
  if (!s || !s.season_id || !_trim(s.title)) return null;
  return {
    id: 'bb:' + s.season_id,
    title: _trim(s.title),
    url: 'bilibilitv://title/' + s.season_id,
    type: 'anime',
    cover: s.vertical_cover || s.horizontal_cover || s.cover || null
  };
}

function _topHits() {
  return _getJson(API_V2 + '/ugc/play/ogv_top_hits?' + COMMON)
    .then(function (d) {
      var data = _check(d, 'top hits');
      var cards = data.cards || [];
      var items = [];
      for (var i = 0; i < cards.length; i++) {
        var it = _itemFromSeason(cards[i]);
        if (it) items.push(it);
      }
      return items;
    });
}

function getHome(opts) {
  return _topHits().then(function (items) {
    if (!items.length) throw new Error('Bilibili TV: home is empty');
    return [{ id: 'top-hits', title: 'Top Hits', items: items }];
  });
}

function getHomePage(rowId, page, opts) {
  if (rowId !== 'top-hits' || (page && page > 1)) return Promise.resolve([]);
  return _topHits();
}

function search(query, page, opts) {
  var q = _trim(query);
  if (!q) return Promise.resolve([]);
  var url = API_V2 + '/search_v2?keyword=' + encodeURIComponent(q) +
    '&highlight=1&pn=' + (page || 1) + '&ps=20&qid=&sort=0&duration_type=0&' + COMMON;
  return _getJson(url).then(function (d) {
    var data = _check(d, 'search');
    var mods = data.modules || [];
    var out = [], seen = {};
    for (var i = 0; i < mods.length; i++) {
      if (mods[i].type !== 'ogv') continue;
      var items = mods[i].items || [];
      for (var j = 0; j < items.length; j++) {
        var it = _itemFromSeason(items[j]);
        if (it && !seen[it.id]) { seen[it.id] = true; out.push(it); }
      }
    }
    return out;
  });
}

function _seasonInfo(seasonId) {
  return _getJson(API_V2 + '/ogv/play/season_info?season_id=' +
    encodeURIComponent(seasonId) + '&' + COMMON)
    .then(function (d) { return _check(d, 'season info').season || {}; });
}

function _episodes(seasonId) {
  return _getJson(API_V2 + '/ogv/play/episodes?season_id=' +
    encodeURIComponent(seasonId) + '&' + COMMON)
    .then(function (d) {
      var data = _check(d, 'episodes');
      var secs = data.sections || [];
      var eps = [];
      for (var i = 0; i < secs.length; i++) {
        var list = secs[i].episodes || [];
        for (var j = 0; j < list.length; j++) {
          var e = list[j];
          if (!e || !e.episode_id) continue;
          // Only free episodes (limit 0) — Premium ones need login/VIP
          // and would fail at the stream step.
          if (e.limit !== 0) continue;
          var m = /E(\d+)/.exec(String(e.short_title_display || e.title_display || ''));
          eps.push({
            id: 'bb:ep:' + e.episode_id,
            title: _trim(e.short_title_display || e.title_display || ('E' + (eps.length + 1))),
            url: 'bilibilitv://episode/' + e.episode_id,
            number: m ? parseInt(m[1], 10) : (eps.length + 1),
            thumbnail: e.cover || null
          });
        }
      }
      return eps;
    });
}

function _toDetail(season, seasonId, eps) {
  var year = null;
  var pd = _trim(season.player_date || '');
  var ym = /(\d{4})\s*$/.exec(pd);
  if (ym) year = ym[1];
  return {
    id: 'bb:' + seasonId,
    title: _trim(season.title),
    url: 'bilibilitv://title/' + seasonId,
    type: 'anime',
    cover: season.vertical_cover || season.horizontal_cover || null,
    description: _trim(season.description),
    year: year,
    episodes: eps
  };
}

function getDetail(url, opts) {
  var m = /^bilibilitv:\/\/title\/(\d+)/.exec(String(url || ''));
  if (!m) return Promise.reject(new Error('Bilibili TV: bad url'));
  var seasonId = m[1];
  return Promise.all([_seasonInfo(seasonId), _episodes(seasonId)])
    .then(function (res) {
      var season = res[0], eps = res[1];
      if (!season.title) throw new Error('Bilibili TV: empty season');
      if (!eps.length) throw new Error('Bilibili TV: no free episodes');
      return _toDetail(season, seasonId, eps);
    });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) { return d.episodes || []; });
}

function _subtitles(epId) {
  return _getJson(API_V2 + '/subtitle?episode_id=' +
    encodeURIComponent(epId) + '&' + COMMON)
    .then(function (d) {
      var data = _check(d, 'subtitles');
      var list = data.video_subtitle || [];
      var subs = [];
      for (var i = 0; i < list.length; i++) {
        var s = list[i];
        var ass = s && s.ass;
        if (!ass || !ass.url) continue;
        var lang = String(s.lang_key || s.lang || '').split('-')[0].toLowerCase();
        if (!lang) continue;
        subs.push({ url: ass.url, lang: lang, label: s.lang || lang });
      }
      return subs;
    })
    .catch(function () { return []; });
}

function getVideoSources(episodeUrl, opts) {
  var m = /^bilibilitv:\/\/episode\/(\d+)/.exec(String(episodeUrl || ''));
  if (!m) return Promise.reject(new Error('Bilibili TV: bad episode url'));
  var epId = m[1];
  var url = API_WEB + '/playurl?ep_id=' + encodeURIComponent(epId) +
    '&qn=64&type=0&device=wap&tf=0&force_container=2&' + COMMON;
  var headers = { 'User-Agent': UA, 'Referer': 'https://www.bilibili.tv/en',
    'Connection': 'close' };
  return _getJson(url).then(function (d) {
    var data = _check(d, 'playurl');
    var pu = data.playurl || {};
    var vids = pu.video || [];
    var mp4 = null;
    for (var i = 0; i < vids.length; i++) {
      var vr = vids[i] && vids[i].video_resource;
      if (vr && vr.url && vr.container === 2 && /\.mp4/i.test(vr.url)) {
        mp4 = vids[i];
        break;
      }
    }
    if (!mp4) throw new Error('Bilibili TV: no muxed MP4 stream (Premium/login-only?)');
    var label = (mp4.stream_info && mp4.stream_info.desc_words) || '360P';
    return _subtitles(epId).then(function (subs) {
      var src = { url: mp4.video_resource.url, quality: label,
        container: 'mp4', headers: headers, label: 'Bilibili TV · ' + label };
      if (subs.length) src.subtitles = subs;
      return [src];
    });
  });
}
