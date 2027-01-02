# spyhell-repo


Source repo for the [Zangetsu](https://github.com/Spyou/Zangetsu) app.


## How users install


1. Open the app
2. **Settings → Sources → Add repo**
3. Paste the manifest URL:
   ```
   https://raw.githubusercontent.com/Spyhell/zangetsu-experiment-repo/main/index.json
   ```
4. Tap **Install** next to the source you want


## Sources


| Source | Type | Version | Notes |
| --- | --- | --- | --- |
| Oppai Stream | Anime | 1.0.5 | Direct mp4/webm streams up to 4K. |
| Hanime | Anime | 1.0.1 | HLS streams 720p/480p/360p. |
| HentaiMama | Anime | 1.0.0 | HLS streams up to 1080p. |
| Anikage | Anime | 1.0.5 | Anime streaming. |
| HentaiTV | Anime | 1.0.1 | Anime streaming. |
| ToraStream | Movie | 1.0.3 | Movies & TV shows. |
| Internet Archive | Movie | 1.0.4 | Public-domain films from archive.org. |
| Filmzie | Movie | 1.0.3 | Free films. |
| PeerTube Films | Movie | 1.0.3 | Films from PeerTube instances. |
| Wikimedia Films | Movie | 1.0.3 | Films from Wikimedia Commons. |
| CineStream | Movie | 1.0.4 | Multi-source movies & shows; Hindi and English listed as separate streams. |
| TheNkiri | Movie | 1.0.0 | Movies & shows. |
| HentaiOcean | Anime | 1.0.0 | ENG SUB hentai, direct mp4 streams. |
| Live TV India | Movie | 1.0.0 | 700+ live Indian TV channels (News, Sports, Movies, Music, Kids). |
| World Live TV | Movie | 1.0.0 | Live TV: India + USA + UK (~2,500 channels). |
| Music Live TV | Movie | 1.0.0 | Live music TV channels worldwide. |
| SuperCartoons | Movie | 1.0.2 | Classic cartoons, direct mp4. |
| Nyaa Anime | Anime | 1.0.3 | Anime torrents from nyaa.si, ranked by seeders. |
| Kids Live TV | Movie | 1.0.0 | Live kids TV channels worldwide. |
| AnimeSuge | Anime | 1.0.4 | Anime streaming with sub & dub, soft subtitles. |
| EZTV | Movie | 1.0.0 | TV series torrents, ranked by seeders. |
| AnimeTosho | Anime | 1.0.0 | Anime torrent index, magnet streams. |
| Hindi Dub | Anime | 1.0.0 | Hindi-dubbed anime movies & series. |
| AnimeX | Anime | 1.0.1 | Anime streaming from pp.animex.one. |
| BitSearch | Movie | 1.0.0 | Movie/series torrent search, ranked by seeders. |
| ThePirateBay | Movie | 1.0.0 | Movie/series torrents via TPB, ranked by seeders. |
| ARTE TV | Movie | 1.0.0 | European documentaries, concerts & films from arte.tv (keyless, HLS). |
| Pluto TV | Movie | 1.0.0 | 400+ free linear channels: movies, comedy, kids, news, sports. |
| NetMirror | Movie | 1.0.1 | Movies & TV series, OTT-platform rows (Netflix, Prime Video, Crunchyroll), 360p-1080p MP4 + subtitles. |
| VidFast | Movie | 1.0.1 | Movies & TV series via multi-server HLS resolver (TMDB-keyed), subtitles. |
| KissKH | Anime | 1.0.0 | Asian dramas & movies with EN subtitles, direct MP4 streams. |
| DesiDub Anime | Anime | 1.0.0 | Hindi/Tamil/Telugu dubbed anime, HLS streams via VidMoly. |
| Orphaned Films | Movie | 1.0.3 | Curated public-domain & forgotten films (Film Noir, Silent, Sci-Fi/Horror, VHS Vault), direct archive.org MP4. |
| ToonStream | Anime | 1.0.1 | Anime, movies & cartoons (incl. Hindi/Tamil/Telugu dubs), HLS via VidMoly. Site moved to tooniboy.xyz. |
| AniKoto | Anime | 1.0.3 | Anime streaming with sub & dub, HLS + subtitles. |
| AnimeGG | Anime | 1.0.0 | Anime with sub & dub as separate streams, direct MP4 up to 1080p. |
| Classic Cartoons | Anime | 1.0.1 | Public-domain classic cartoon shorts (Popeye, Betty Boop), direct MP4 from archive.org. |
| Classic TV Vault | Movie | 1.0.0 | Public-domain vintage TV serials (Dragnet, Lone Ranger, Sherlock Holmes), direct MP4 from archive.org. |
| Sports Live TV | Movie | 1.0.0 | ~450 live sports channels worldwide (football, ESPN/beIN, outdoor sports), direct HLS. |
| Movies Live TV | Movie | 1.0.0 | ~790 live 24/7 movie channels (action, comedy, classic, family, series), direct HLS. |
| Cooking Live TV | Movie | 1.0.0 | ~59 live 24/7 cooking & food channels (BBC Food, bon appetit, America's Test Kitchen), direct HLS. |
| Education Live TV | Movie | 1.0.0 | ~214 live 24/7 education channels (documentaries, kids learning, science, culture), direct HLS. |
| Dramacool | Movie | 1.0.0 | Asian dramas (Korean/Chinese/Japanese/Thai series + Asian movies) with English subtitles, direct HLS via Vidmoly. |
| MoviesJoy | Movie | 1.0.0 | Movies aggregator (recent titles), direct 720p HLS via VidZStore. |
| TG Cloud | Movie | 2.1.2 | Stream Telegram files via your own pencarimovie-server (set Server URL + Password in settings). Works like Nuvio. |



New sources are added regularly. After a source updates, tap **Update** on it in the app's Sources screen.


## The manifest


`index.json` at the root lists the sources. When a source changes, bump its `version` in both the `.js` file and its `index.json` entry — installed users will see an update in the app.


## License


MIT.

| News Live TV | Movie | 1.0.0 | ~1,000 live news channels worldwide (BBC, CNN, Sky, Al Jazeera, NDTV), direct HLS. |
| Documentary Live TV | Movie | 1.0.0 | ~250 live documentary channels (nature, science, docuseries, culture), direct HLS. |
| YTS | Movie | 1.0.0 | Curated movie torrents (magnet links, quality/size/seeds), played by the app's torrent engine. |
| Archive Anime | Anime | 1.0.1 | ~37k anime from the Internet Archive collection, direct mp4, per-episode files. |
| VidZee | Movie | 1.0.0 | Movies & TV shows via VidZee's direct stream API (multi-server, no login), direct HLS. |
| Entertainment Live TV | Movie | 1.0.0 | ~900 live entertainment channels worldwide (Zee, Colors, Sony, reality, variety), direct HLS. |
| SubsPlease | Anime | 1.0.0 | Current-season English-subbed anime, torrent magnets in 480p/720p/1080p, played by the app's torrent engine. |
| Series Live TV | Movie | 1.0.0 | ~500 live 24/7 TV-series channels worldwide (drama, comedy, classic), direct HLS. |
| MoviesDa | Movie | 1.0.0 | Tamil/Telugu/Malayalam/Kannada + Hindi-dubbed movies, direct signed mp4 per quality (480p/720p/1080p). |
| Animation Live TV | Movie | 1.0.0 | ~160 live cartoon & anime channels (Animax, Anime Vision, Cartoon Network), direct HLS. |
| Odysee | Movie | 1.0.0 | Movies, series & anime from Odysee's public API — trending/new releases, direct mp4, no login. |
| Comedy Live TV | Movie | 1.0.0 | ~215 live 24/7 comedy channels worldwide (stand-up, sitcoms), direct HLS. |
| NASA Video Library | Movie | 1.0.1 | NASA's public video library — Mars, Apollo, ISS, Artemis footage, direct mp4 (360p–Original) + English captions, no login. |
| Travel Live TV | Movie | 1.0.0 | ~60 live 24/7 travel channels worldwide (destinations, beaches, adventure), direct HLS. |
| 9Anime | Anime | 1.0.0 | English sub + dub anime, HLS (Auto/1080p/720p/480p) with multi-language subtitles. |
| VidSpark | Movie | 1.0.0 | Movies & TV shows via TMDB catalog, direct HLS (Auto/1080p/720p), no login. |
| WcoFlix | Anime | 1.0.0 | Cartoons + anime (sub & dub), direct mp4 (1080p/720p/480p), no login. |
| DonghuaNation | Anime | 1.0.3 | Donghua (Chinese anime), HLS up to 4K with 20 subtitle languages incl. Hindi & English, no login. Latest ~23 episodes per ongoing series (site limit); full runs for movies/short series. |
| Anv | Anime | 1.0.3 | Anime sub + dub, direct HLS (Auto/720p) with English subtitles via the site API, no login. |
| Jkanime | Anime | 1.0.0 | Anime sub-español, direct HLS (Auto) via the site's own UM player, no login. |
| MonosChinos | Anime | 1.0.0 | Anime sub-español, multi-server embeds (Okru/Mp4Upload extracted by the app), no login. |
| HindiAnime | Anime | 1.0.0 | Hindi/Tamil/Telugu dubbed anime, signed HLS (Auto) via VidMoly embeds, no login. |
| MMani | Anime | 1.0.0 | Anime BD/WEB releases, English subbed HLS (720p/1080p) with English subtitles, no login. |
| NekoSama | Anime | 1.0.1 | French VF/VOSTFR anime, signed HLS (Auto + quality variants) via ansembed embeds, no login. |
| AV1Please | Anime | 1.0.3 | Tiny AV1 encodes (sub + dual audio), direct file + DASH streams via the site API, no login. |
| Prelinger Archives | Movie | 1.0.1 | Ephemeral films & educational shorts from archive.org's Prelinger collection, direct MP4, no login. |
| Silent Films | Movie | 1.0.1 | Silent-era features & shorts from archive.org's silent_films collection, direct MP4, no login. |
| AnimeWorld | Anime | 1.0.0 | Italian anime (Italian subs + some Italian dubs), direct MP4 via the site API, no login. |
| MyAsianTV | Movie | 1.0.1 | Asian dramas & movies (K/C/J), English subs via MegaPlay + VidBasic servers, no login. |
| Rarefilmm | Movie | 1.0.0 | Rare & obscure films, signed HLS + direct MP4 via OK.RU embeds, no login. |
| Plex | Movie | 1.0.0 | Free movies (movies-only v1.0.0), non-DRM HLS via the Plex VOD API, no login. |
| OnDemandKorea | Movie | 1.0.0 | Free K-dramas, variety & movies with English subs, HLS via the ODK API, no login. |
| AnimeSalt | Anime | 1.0.0 | Hindi/English/Japanese dubbed + subbed anime, multi-audio HLS via ravok, no login. |
| Library of Congress | Movie | 1.0.0 | Public-domain film classics from the LOC National Screening Room, direct MP4/HLS 1080p, no login. |
| UHDMovies | Movie | 1.0.1 | Movies & TV shows, 4K/HDR with Hindi-English dual audio, direct file via signed links, no login. |
| MultiMovies | Movie | 1.0.1 | Movies & TV shows via VidBolt HLS, multi-audio tracks (Hindi/Tamil/Telugu/English) + English subs, no login. |
| GoGoAnime | Anime | 1.0.0 | Anime with English subs + separate dub entries, via MegaPlay HLS (1080p/720p/480p) + multi-language subtitles, no login. |
| NHK World | Movie | 1.0.0 | Free documentaries, travel & culture VOD from NHK WORLD-JAPAN (incl. Anime & Manga), direct HLS, no login. |
| Torrentio | Movie | 1.0.0 | Movies & series torrent aggregator via the Stremio protocol, magnet links, no login. |
| AniWorld | Anime | 1.0.0 | German anime (SUB + DUB), HLS via Vidmoly embeds, no login. |
| LookMovie2 | Movie | 1.0.0 | Movies & TV shows (50k titles), HLS via the site's own signed CDN + multi-language subtitles, no login. |
| Anoboy | Anime | 1.0.0 | Indonesian-subbed anime, direct MP4 (720p/360p) via Blogger/googlevideo, no login. |
| BT4G | Movie | 1.0.0 | General torrent search over the DHT, magnet links (adult results keyword-filtered), no login. |
| Kuramanime | Anime | 1.0.0 | Indonesian-subbed anime, direct MP4 (720p/480p/360p) via Kuramadrive, no login. |
| Anichin | Anime | 1.0.0 | Indonesian-subbed donghua, OK.ru embeds (app-resolved), no login. |
| Lucifer Donghua | Anime | 1.0.0 | English-subbed + Hindi-dub donghua, OK.ru server + direct archive.org MP4 on some episodes, no login. Older back-catalog episodes are Dailymotion-only and unplayable in-app. |
| Otakudesu | Anime | 1.0.0 | Indonesian-subbed anime, direct MP4 (360p) via Blogger/googlevideo, no login. Stream URLs are IP-bound — phone is the verdict on playback. |
| HidoriStream | Anime | 1.0.0 | Indonesian-subbed anime, direct MP4 on episode pages, no login. |
| TioAnime | Anime | 1.0.0 | Spanish-subbed anime, direct MP4 via YourUpload embeds (Referer forwarded), no login. |
| AnimeParadise | Anime | 1.0.1 | English-subbed anime, HLS (1080p/720p/480p) via the site's own stream proxy + English subtitles, no login. |
| AniZone | Anime | 1.0.0 | English-subbed anime, multi-audio HLS (Japanese + English tracks, 1080p/720p/360p) + English subtitles, no login. |
| AsianCrush | Movie | 1.0.1 | Free Asian dramas + movies, HLS up to 1080p (subs burned in), no login. |
| Midnight Pulp | Movie | 1.0.0 | Free cult/horror/exploitation films, HLS up to 1080p (subs burned in), no login. |
| Screambox | Movie | 1.0.0 | Free horror films + documentaries, HLS up to 1080p (subs burned in), no login. |
| Dove Channel | Movie | 1.0.0 | Free family/faith films + series, HLS up to 1080p (subs burned in), no login. |
| Fandor | Movie | 1.0.0 | Free arthouse/indie/festival films, HLS up to 1080p (subs burned in), no login. |
| Einthusan | Movie | 1.0.0 | Free South Asian cinema (Tamil/Hindi/Telugu/Malayalam/Kannada), direct MP4 HD, no login. |
| Cineverse | Movie | 1.0.0 | Free movies + series, HLS up to 1080p (subs burned in), no login. |
| AniLibria | Anime | 1.0.0 | Russian-voiced anime, direct streams, no login. |
| TED Talks | Movie | 1.0.2 | TED Talks on creativity, science, tech and more, direct video, no login. |
| Samehadaku | Anime | 1.0.0 | Indonesian-subbed anime, direct streams, no login. |
| Red Bull TV | Movie | 1.0.0 | Sports, adventure and action films and documentaries, direct HLS, no login. |
| Animetsu | Anime | 1.0.0 | English-subbed anime, HLS via MegaPlay embeds, no login. |
| Fawesome | Movie | 1.0.0 | Free ad-supported movies + TV series (FilmRise catalog), clear HLS + English subtitles, no login. |
| Public Domain Movies | Movie | 1.0.0 | Classic public-domain films, direct MP4 via archive.org, no login. |
| AnimeWorld AC | Anime | 1.0.0 | Italian-subbed/dubbed anime, direct MP4 via episode API, no login. |
| Fawesome Kids | Movie | 1.0.0 | Free kids shows + videos (CoComelon, Nastya), clear HLS, no login. |
| Docurama | Movie | 1.0.0 | Free documentaries (98 titles), HLS up to 1080p, no login. |
| Bob Ross | Movie | 1.0.0 | The Joy of Painting episodes (100 titles), free HLS, no login. |
| El Rey | Movie | 1.0.0 | Action/martial-arts/cult films (100 titles), free HLS up to 1080p, no login. |
| QTTV | Movie | 1.0.0 | LGBTQ+ films (83 titles), free HLS up to 1080p, no login. |
| Xumo Play | Movie | 1.0.0 | Free ad-supported live TV — 455 channels (Movies, News, Sports, Comedy, Kids), clear HLS, no login. |
| The Roku Channel | Movie | 1.0.0 | Free ad-supported movies + series incl. anime (Naruto, Hunter x Hunter), multi-audio HLS up to 1080p, no login. |
| Popcornflix | Movie | 1.0.0 | Free ad-supported movies + TV series, direct MP4 + subtitles, no login. |
| Bilibili TV | Anime | 1.0.0 | Licensed donghua + anime (Tales of Herding Gods, 110 free eps), muxed MP4 360p + multi-language subtitles, no login. |
| Anime Alb TV | Anime | 1.1.1 | Albanian-dubbed anime (Dragon Ball Z, movies) via vidmoly HLS, no login. |
| Samsung TV Plus | Movie | 1.0.0 | Free ad-supported live TV (India) — 205 channels (News, Movies, Music, Kids), clear HLS, no login. |
| Haystack News | Movie | 1.0.0 | Free ad-supported news clips (US local + world), direct CloudFront HLS, no login. |
| IPTV India | Movie | 1.0.0 | Free live Indian TV — 824 channels (News, Entertainment, Movies, Sports, Kids) from the public iptv-org playlist, direct HLS, no login. |
| LocalNow | Movie | 1.0.0 | Free ad-supported live channels + movies (US local news, weather, films), direct HLS, no login. |
| Runtime | Movie | 1.0.0 | Free ad-supported movies + series + live channels (EN + Spanish catalog), direct HLS via OTTera API, no login. |
| VIZIO WatchFree+ | Movie | 1.0.0 | Free ad-supported live TV + on-demand movies (US), direct MediaTailor HLS, no login. |
| LG Channels | Movie | 1.0.0 | Free ad-supported live TV (800+ US channels), direct HLS via LG Channels API, no login. |
| Zeam | Movie | 1.0.0 | Free live local news — ~200 US stations, direct HLS via Zeam StreamInfo API, no login. |
| STIRR | Movie | 1.0.0 | Free live TV — 158 US channels, direct HLS via STIRR playable API, no login. |
| BYUtv | Movie | 1.0.0 | Free family TV + movies (Studio C, The Chosen), HLS up to 1080p via BYUtv API, no login. |
| Revry | Movie | 1.0.0 | Free LGBTQ+ movies + series (King Of Drag), clear HLS up to 1080p + subtitles, no login. |
| PBS KIDS | Movie | 1.0.0 | Free kids full episodes (Daniel Tiger, Wild Kratts, Arthur), clear HLS to 720p, EN/ES multi-audio + captions, no login. |
| IPTV Pakistan | Movie | 1.0.0 | Free live Pakistani TV — 95 channels (News, Entertainment, Kids, Sports) from the public iptv-org playlist, direct HLS, no login. |
| ARY Plus | Movie | 1.0.0 | Free Pakistani dramas + shows (Rutba, Jeeto Pakistan) + 5 live ARY channels, clear HLS up to 2160p + English subtitles, no login. |
| IPTV Bangladesh | Movie | 1.0.0 | Free live Bangladeshi TV — 37 channels (News, Entertainment, Kids) from the public iptv-org playlist, direct HLS, no login. |
| Shout! TV | Movie | 1.0.0 | Free movies + live channels (Stagecoach, MST3K, classic film/TV) via Shout Factory TV guest access, clear HLS + English subtitles, no login. |
| AnimeKhor | Anime | 1.0.0 | Free donghua with English + Indonesian subtitles (Sword Of Coming, Renegade Immortal), OK.ru/Dailymotion streams, no login. |
| AniDUB | Anime | 1.0.0 | Russian-dubbed anime (Black Clover, Naruto), clear HLS 720p/480p, no login. |
| DonghuaStream | Anime | 1.0.0 | Donghua with multi-language subtitles (Perfect World, Swallowed Star), OK.ru/Dailymotion streams, no login. |
| AfroLandTV | Movie | 1.0.1 | Free Black/Nollywood movies + shows + 16 live channels, clear HLS + English subtitles via OTTera API, no login. |
| Toon Goggles | Movie | 1.0.1 | Free kids cartoons + shows + 16 live channels (Sonic Superstars, Talking Tom), clear HLS via OTTera API, no login. |
| ARD Mediathek | Movie | 1.0.0 | Free German public-TV movies + series + docs (Tatort), clear HLS multi-audio + German subtitles, no login. |
| wedotv | Movie | 1.0.0 | Free ad-supported movies + series (My Name Is Nobody), clear HLS up to 1080p + multi-language subtitles, no login. |
| EstrellaTV | Movie | 1.0.1 | Free Spanish movies + shows (Amor Y Frijoles, Infieles, El Hormiguero), clear HLS + Spanish subtitles via OTTera API, no login. |
| Kartoon Channel | Movie | 1.0.1 | Free kids shows + movies + anime row (Super Mario Bros, Bakugan, Yu-Gi-Oh), clear HLS + English subtitles via OTTera API, no login. |
| 3Cat | Movie | 1.0.0 | Free Catalan public-TV programmes + films (TV3, El 33), clear MP4 + Catalan subtitles, no login. |
| RTM Klik | Movie | 1.0.0 | Free Malaysian public-TV movies + programmes + documentaries, clear HLS up to 1080p, no login. |
| RaiPlay | Movie | 1.0.0 | Free Italian public-TV programmes + series (Report, Un Posto Al Sole), clear HLS + subtitles, no login. |
| RTHK | Movie | 1.0.0 | Free Hong Kong public-TV programmes (TV31/TV32 English), clear HLS multi-audio + Chinese subtitles, no login. |
| RTP Play | Movie | 1.0.0 | Free Portuguese public-TV programmes + documentaries (Telejornal), clear HLS up to 720p + subtitles, no login. |
| RTVCPlay | Movie | 1.0.0 | Free Colombian public-TV movies + series + documentaries (Romeo y Buseta), clear HLS up to 5 Mbps, no login. |
| SRF Play | Movie | 1.0.0 | Free Swiss public-TV programmes + news + documentaries (Rundschau, Tagesschau), clear HLS up to 1080p + German subtitles, no login. |
| RTV SLO | Movie | 1.0.0 | Free Slovenian public-TV programmes + news (Dnevnik, Odmevi), clear HLS up to 1080p + Slovenian subtitles, no login. |
| ERR Jupiter | Movie | 1.0.0 | Free Estonian public-TV programmes + news (Aktuaalne kaamera), clear HLS up to 1080p multi-audio + Estonian subtitles, no login. |
| LRT Mediateka | Movie | 1.0.0 | Free Lithuanian public-TV programmes + news + concerts (Panorama), clear HLS up to 1080p, no login. |
| Kanal D | Movie | 1.0.0 | Free Turkish TV dramas (Arka Sokaklar, Uzak Sehir, Esref Ruya), clear HLS up to 1080p, no login. |
| RSI Play | Movie | 1.0.0 | Free Italian Swiss public-TV programmes + news (Patti chiari, Telegiornale), clear HLS multi-audio + subtitles, no login. |
| Show TV | Movie | 1.0.0 | Free Turkish TV dramas (Kizilcik Serbeti, Cukur, Bahar), clear HLS up to 1080p, no login. |
| Star TV | Movie | 1.0.0 | Free Turkish TV dramas (Carpinti, Yali Capkini, Sahipsizler), clear HLS up to 720p, no login. |
| ATV | Movie | 1.0.0 | Free Turkish TV dramas (Kurulus Osman, Hercai, Ezel), clear MP4 up to 1080p, no login. |
| Maori+ | Movie | 1.0.0 | Free NZ Maori public-TV shows + movies (Tatau, Ahikaroa), clear MP4 + HLS multi-audio + subtitles, no login. |
| TV8 | Movie | 1.0.0 | Free Turkish TV programmes (MasterChef Turkiye, Survivor, Yemekteyiz), clear HLS + MP4, no login. |
| ServusTV | Movie | 1.0.0 | Free Austrian Red Bull TV documentaries + shows, clear HLS multi-audio, no login. |
| BNT | Movie | 1.0.0 | Free Bulgarian National TV shows + films (Panorama, Brazdi), clear MP4, no login. |
| Al Jazeera | Movie | 1.0.0 | Free English documentaries + news shows (Fault Lines, 101 East, Inside Story), clear HLS + MP4 + subtitles, no login. |
| STVR | Movie | 1.0.0 | Free Slovak public-TV archive shows + films (Duel, Vrazdy v dolinach), clear HLS up to 1080p + Slovak subtitles, no login. |
| CGTN | Movie | 1.0.0 | Free English news + documentary videos (Cool China, Facts Tell), clear HLS up to 1080p, no login. |
| À Punt | Movie | 1.0.0 | Free Valencian public-TV programmes + films (En casa d'Inés, Atrapa'm si pots), clear HLS + MP4 + Valencian subtitles, no login. |
| Telemadrid | Movie | 1.0.0 | Free Madrid public-TV programmes (La noche golfa, Madrid directo), clear HLS + MP4, no login. |
| IB3 | Movie | 1.0.0 | Free Balearic public-TV programmes (A dins, IB3 Noticies, Animalia), clear MP4, no login. |
| RTPA | Movie | 1.0.0 | Free Asturias public-TV programmes (El picu, Conexion Asturias), clear HLS up to 1080p, no login. |
| RIK | Movie | 1.0.0 | Free Cyprus public-TV programmes + English News, clear MP4, no login. |
| Thai PBS | Movie | 1.0.0 | Free Thai public-TV programmes (Inside Kids, documentaries), clear HLS, no login. |
| KVF | Movie | 1.0.0 | Free Faroe Islands public-TV programmes (Andaktin, Moti), clear HLS up to 1080p, no login. |
| San Marino RTV | Movie | 1.0.0 | Free San Marino public-TV programmes (Rivediamoli), clear HLS up to 720p, no login. |
| Aaj Tak | Movie | 1.0.0 | Free Hindi news programmes (Vardaat, Dangal, Black & White), clear HLS + MP4, no login. |
| RTVA | Movie | 1.0.0 | Free Andorra public-TV programmes (Informatiu), clear HLS, no login. |
| Sky News Arabia | Movie | 1.0.0 | Free Arabic news programmes (Altasiea, Newsroom, Counterattack), clear HLS + MP4, no login. |
| SKAI TV | Movie | 1.0.0 | Free Greek TV shows (Happy Traveller), clear HLS + MP4, no login. |
| ABP Live | Movie | 1.0.0 | Free Indian news videos (entertainment, sports, business), clear HLS up to 1080p, no login. |
| India TV | Movie | 1.0.0 | Free Hindi shows + news videos (Aap Ki Adalat, Aaj Ki Baat), clear HLS up to 1080p, no login. |
| Republic World | Movie | 1.0.0 | Free Indian news videos, clear HLS + MP4 up to 720p + subtitles, no login. |
| Hindustan Times | Movie | 1.0.0 | Free Indian news videos, clear HLS, no login. |
