#!/usr/bin/env node
/**
 * Drama Live Web App Server & HLS Stream Proxy
 * Powers browser playback with full support for:
 * 1. Channels (Live TV), Movies, Series, and Radio
 * 2. High-speed HLS Stream Proxy with swap rewriting
 * 3. Double-Redirect & Tokenized Stream Resolution
 * 4. Byte-range support & CORS handling
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import {
  getTopics,
  getChannelsByTopic,
  resolvePlayableStream,
  getMatches,
  searchChannels,
  searchShows,
  getShowsTopics,
  getShowsPage,
  getShowEpisodes,
  resolveShowStream
} from '../api-tools/drama-api.mjs';

// Relax SSL certificate validation for IPTV servers with expired/self-signed certs
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

// Prevent server crashes on network/socket disconnects
process.on('uncaughtException', (err) => {
  console.warn('[Server] Uncaught exception safely handled:', err?.message || err);
});
process.on('unhandledRejection', (reason) => {
  console.warn('[Server] Unhandled rejection safely handled:', reason?.message || reason);
});

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, 'public');

const DATA_ROOT = path.join(__dirname, '..', 'data');
const AYOUBM_DIR = fs.existsSync('C:\\Users\\maghlabi\\Desktop\\ayoubm\\data\\movies.json')
  ? 'C:\\Users\\maghlabi\\Desktop\\ayoubm'
  : path.join(DATA_ROOT, 'ayoubm');
const MOVIES_PATH = fs.existsSync(path.join(AYOUBM_DIR, 'data', 'movies.json'))
  ? path.join(AYOUBM_DIR, 'data', 'movies.json')
  : path.join(AYOUBM_DIR, 'movies.json');
const CATEGORIES_PATH = fs.existsSync(path.join(AYOUBM_DIR, 'data', 'categories.json'))
  ? path.join(AYOUBM_DIR, 'data', 'categories.json')
  : path.join(AYOUBM_DIR, 'categories.json');
const POSTERS_DIR = path.join(AYOUBM_DIR, 'public', 'posters');

const AYOUBA_DIR = fs.existsSync('C:\\Users\\maghlabi\\Desktop\\ayouba\\dubbed_movies.json')
  ? 'C:\\Users\\maghlabi\\Desktop\\ayouba'
  : path.join(DATA_ROOT, 'ayouba');

const EXCLUDED_TWO_FINGERS_IDS = new Set([
  'da2c60f60', '5ab506d7a', 'YkN4gcYIY', '56b75041e', '671e76301',
  'e41ddb004', 'be9902e8a', '32fcefbe1', '4cdd6ab56'
]);
const ALL_JAWAHERGY_IDS = new Set([
  ...EXCLUDED_TWO_FINGERS_IDS,
  'b04982cc1', '8b634c0e1', '0870faf74', '8c938be58', 'dbf27e710', '510e4f941'
]);

function isJawahergyItem(id, name) {
  const cleanId = (id || '').replace(/^Laroza\//, '').replace(/^ayoubm_/, '').trim();
  if (ALL_JAWAHERGY_IDS.has(cleanId) || cleanId.toLowerCase().includes('jawahergy')) return true;
  return normalizeArabic(name || '').includes('جواهرجي');
}

function isTwoFingersExcluded(id) {
  const cleanId = (id || '').replace(/^Laroza\//, '').replace(/^ayoubm_/, '').trim();
  return EXCLUDED_TWO_FINGERS_IDS.has(cleanId);
}

let ayoubmMovies = [];
let ayoubaMovies = [];
let allMovies = [];
let ayoubmCategories = [];
const ayoubmCategoryCounts = {};

let ayoubaSeries = [];
const ayoubaSeriesById = new Map();
const ayoubaMoviesById = new Map();
const ayoubaEpisodesMap = new Map();

function decodeHtmlEntities(s) {
  return (s || '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractSlugKeywords(url) {
  if (!url) return '';
  try {
    return decodeURIComponent(url)
      .replace(/https?:\/\/[^/]+\//i, '')
      .replace(/wp-content\/uploads\/\d+\/\d+\//i, '')
      .replace(/\.(jpg|jpeg|png|webp|html)$/i, '')
      .replace(/[-/_]+/g, ' ')
      .trim();
  } catch {
    return '';
  }
}

function loadAyoubaData() {
  try {
    const movPath = path.join(AYOUBA_DIR, 'dubbed_movies.json');
    if (fs.existsSync(movPath)) {
      const raw = JSON.parse(fs.readFileSync(movPath, 'utf8'));
      ayoubaMovies = raw.map(m => {
        const cleanTitle = decodeHtmlEntities(m.title);
        // Put ALL ayouba movies strictly in dubbed-movies (NOT in indian-movies or turkish-movies)
        const cats = ['dubbed-movies', 'Laroza_dubbed_movies', 'all'];
        let servers = (Array.isArray(m.servers) ? m.servers : [])
          .map(s => (typeof s === 'string' ? s : (s && (s.embed_url || s.url)) || '').trim())
          .filter(Boolean);
        if (m.id === 211353) {
          const don2Url = 'https://ok.ru/videoembed/861802072811';
          servers = [don2Url, ...servers.filter(u => u && u !== don2Url)];
        }
        const kw = normalizeArabic(cleanTitle + ' ' + extractSlugKeywords(m.image) + ' ' + extractSlugKeywords(m.link));
        const obj = {
          id: `ayouba_movie_${m.id}`,
          vid: `ayouba_movie_${m.id}`,
          ayoubaId: m.id,
          name: cleanTitle,
          title: cleanTitle,
          clean_title: cleanTitle,
          searchKeywords: kw,
          image: m.image,
          link: m.link,
          year: m.date ? m.date.slice(0, 4) : '2026',
          categories: cats,
          servers,
          isMovie: true,
          type: 'movie',
          source: 'ayouba'
        };
        ayoubaMoviesById.set(obj.id, obj);
        return obj;
      });
    }

    const serPath = path.join(AYOUBA_DIR, 'dubbed_series.json');
    if (fs.existsSync(serPath)) {
      const rawSer = JSON.parse(fs.readFileSync(serPath, 'utf8'));
      // Include BOTH active series (362) and archived series (155) -> all 517 strictly in مسلسلات مدبلجة
      const active = (rawSer.series || []).map(s => ({ ...s, archived: false }));
      const archived = (rawSer.archived || []).map(s => ({ ...s, archived: true }));
      const seenSer = new Set();
      const allSer = [];
      for (const s of [...active, ...archived]) {
        if (!s || !s.id || seenSer.has(s.id)) continue;
        seenSer.add(s.id);
        allSer.push(s);
      }
      ayoubaSeries = allSer.map(s => {
        const cleanTitle = decodeHtmlEntities(s.title);
        const cats = ['all-series', 'ShoofLive_dubbed_series', 'dubbed-series'];

        const kw = normalizeArabic(cleanTitle + ' ' + (s.nationality || '') + ' ' + extractSlugKeywords(s.link));
        const obj = {
          id: `ayouba_series_${s.id}`,
          catId: s.id,
          name: cleanTitle,
          title: cleanTitle,
          searchKeywords: kw,
          image: s.image || '',
          link: s.link,
          episodes_count: s.episodes_count || 0,
          archived: !!s.archived,
          nationality: s.nationality || '',
          latest_episode: s.latest_episode || '',
          categories: cats,
          isSeries: true,
          type: 'series',
          source: 'ayouba'
        };
        ayoubaSeriesById.set(obj.id, obj);
        return obj;
      });
    }
    console.log(`[AyoubA] Loaded ${ayoubaMovies.length} movies & ${ayoubaSeries.length} series (active + archived).`);
  } catch (err) {
    console.error('[AyoubA Load Error]', err.message);
  }
}

function loadAllMediaData() {
  try {
    if (fs.existsSync(CATEGORIES_PATH)) {
      ayoubmCategories = JSON.parse(fs.readFileSync(CATEGORIES_PATH, 'utf8'));
    }
    if (fs.existsSync(MOVIES_PATH)) {
      const rawAyoubm = JSON.parse(fs.readFileSync(MOVIES_PATH, 'utf8'));
      const seenVids = new Set();
      let jawAdded = false;
      ayoubmMovies = [];
      for (const m of rawAyoubm) {
        if (!m || !m.vid || EXCLUDED_TWO_FINGERS_IDS.has(m.vid)) continue;
        if (ALL_JAWAHERGY_IDS.has(m.vid) || normalizeArabic(m.clean_title || m.title || '').includes('جواهرجي')) {
          if (jawAdded) continue;
          jawAdded = true;
          ayoubmMovies.push({
            ...m,
            vid: '510e4f941',
            title: 'فيلم الجواهرجي (2026)',
            clean_title: 'فيلم الجواهرجي (2026)',
            image: '/img/jawahergy.jpg',
            poster: '/img/jawahergy.jpg',
            local_poster: '/img/jawahergy.jpg'
          });
          seenVids.add('510e4f941');
          continue;
        }
        if (seenVids.has(m.vid)) continue;
        seenVids.add(m.vid);
        ayoubmMovies.push(m);
      }
    }
    loadAyoubaData();
    allMovies = [...ayoubmMovies, ...ayoubaMovies];

    allMovies.forEach(m => {
      (m.categories || []).forEach(cat => {
        ayoubmCategoryCounts[cat] = (ayoubmCategoryCounts[cat] || 0) + 1;
      });
    });
    buildPosterMap();
    console.log(`[MediaEngine] Total combined movies: ${allMovies.length} (${ayoubmMovies.length} ayoubm + ${ayoubaMovies.length} ayouba) across ${ayoubmCategories.length} categories.`);
  } catch (err) {
    console.error('[MediaEngine Load Error]', err.message);
  }
}

const ayoubmPosterMap = new Map();
const ayoubaSeriesPosterMap = new Map();
const ayoubmPosterByVid = new Map();
function cleanTitleKey(t) {
  if (!t) return '';
  let s = t.toLowerCase()
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u065F]/g, '');
  while (true) {
    const stripped = s.replace(/^(?:مشاهده|مشاهدة|فيلم|تحميل|عرض|حصريا|سلسله|سلسلة|مسلسل|الفيلم\s+الهندي|الفيلم\s+التركي|الفيلم\s+الاجنبي|الفيلم\s+الكوري)\s+/i, '');
    if (stripped === s) break;
    s = stripped;
  }
  s = s.replace(/(?:^|\s)(?:19|20)\d\d(?=\s|$)/g, ' ');
  s = s.replace(/(?:^|\s)(?:كامل|اون\s+لاين|بجوده|مترجم|مدبلج|للعربيه|بالعربيه|عربي|hd|full\s+hd|ultra\s+hd|4k|web-dl|dvdrip|bluray)(?=\s|$)/gi, ' ');
  s = s.replace(/(?:^|\s)(?:كامل|اون\s+لاين|بجوده|مترجم|مدبلج|للعربيه|بالعربيه|عربي|hd|full\s+hd|ultra\s+hd|4k|web-dl|dvdrip|bluray)(?=\s|$)/gi, ' ');
  return s.replace(/[^a-z0-9\u0600-\u06FF\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function buildPosterMap() {
  ayoubmPosterMap.clear();
  ayoubmPosterByVid.clear();
  ayoubaSeriesPosterMap.clear();
  for (const m of allMovies) {
    const k = cleanTitleKey(m.clean_title || m.title || '');
    const p = m.local_poster || m.image || m.poster;
    if (m.vid && p) ayoubmPosterByVid.set(String(m.vid), p);
    if (k && p && !ayoubmPosterMap.has(k)) {
      ayoubmPosterMap.set(k, p);
    }
  }
  for (const s of ayoubaSeries) {
    const k = cleanTitleKey(s.title || s.name || '');
    if (k && s.image && !ayoubaSeriesPosterMap.has(k)) {
      ayoubaSeriesPosterMap.set(k, s.image);
    }
  }
}

function findAyoubmPoster(title, id = '', type = '') {
  if (isJawahergyItem(id, title)) return '/img/jawahergy.jpg';
  const norm = normalizeArabic(title || '');
  if (norm.includes('احمد بن حنبل') || norm.includes('امام احمد') || id === 'series_ahmad_ibn_hanbal') {
    return '/img/poster_ahmad.jpg';
  }
  if (norm.includes('بنسيون دلال')) {
    return 'https://media0110.elcinema.com/uploads/_315x420_38fb19de2cd818e49ae4de530d822f84b29bca8ac6fcdf591aeabbb4025432a2.jpg';
  }
  const cleanVid = (id || '').replace(/^Laroza\//, '').replace(/^ayoubm_/, '').trim();
  if (cleanVid && ayoubmPosterByVid.has(cleanVid)) return ayoubmPosterByVid.get(cleanVid);
  const k = cleanTitleKey(title);
  if (!k) return '';
  if (type === 'series') {
    return ayoubaSeriesPosterMap.get(k) || '';
  }
  return ayoubmPosterMap.get(k) || (type ? '' : (ayoubaSeriesPosterMap.get(k) || ''));
}

loadAllMediaData();

// Dean Edwards unpacker for extracting direct video streams
function unpackDeanEdwards(p, a, c, k) {
  function baseN(num, b) {
    const chars = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
    let res = '';
    while (num > 0) {
      res = chars[num % b] + res;
      num = Math.floor(num / b);
    }
    return res || '0';
  }
  const mapping = {};
  for (let i = 0; i < c; i++) {
    const token = k[i] || '';
    if (token) mapping[baseN(i, a)] = token;
  }
  const sortedKeys = Object.keys(mapping).sort((x, y) => y.length - x.length);
  const regex = new RegExp('\\b(' + sortedKeys.join('|') + ')\\b', 'g');
  return p.replace(regex, match => mapping[match] || match);
}

const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

// Extract direct media stream (HLS .m3u8 or MP4) from video host
async function extractDirectMedia(serverUrl) {
  try {
    let origin = 'https://a.qfilm.tv/';
    try {
      origin = new URL(serverUrl).origin + '/';
    } catch {}
    const lower = serverUrl.toLowerCase();
    const useRef = (lower.includes('uqload') || lower.includes('yourupload')) ? origin : 'https://a.qfilm.tv/';
    const reqHeaders = { 'User-Agent': DESKTOP_UA };
    if (!lower.includes('ok.ru')) reqHeaders['Referer'] = useRef;

    let res = await fetch(serverUrl, {
      signal: AbortSignal.timeout(9000),
      headers: reqHeaders
    });
    let text = await res.text();

    if (lower.includes('ok.ru/videoembed')) {
      let dm = text.match(/data-options=["']([^"']+)["']/i);
      if (!dm) {
        const retryUrl = serverUrl.replace('://www.ok.ru/', '://ok.ru/');
        const r2 = await fetch(retryUrl, { signal: AbortSignal.timeout(9000), headers: { 'User-Agent': DESKTOP_UA } });
        text = await r2.text();
        dm = text.match(/data-options=["']([^"']+)["']/i);
      }
      if (dm) {
        try {
          const obj = JSON.parse(dm[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
          const metaRaw = obj?.flashvars?.metadata;
          if (metaRaw) {
            const meta = typeof metaRaw === 'string' ? JSON.parse(metaRaw) : metaRaw;
            const hls = meta.hlsManifestUrl || meta.hlsMasterPlaylistUrl;
            if (hls) {
              return { type: 'hls', url: hls, referer: 'https://ok.ru/', userAgent: DESKTOP_UA };
            }
            if (Array.isArray(meta.videos) && meta.videos.length > 0) {
              const mp4Url = meta.videos[meta.videos.length - 1].url;
              if (mp4Url) {
                return { type: 'mp4', url: mp4Url, referer: 'https://ok.ru/', userAgent: DESKTOP_UA };
              }
            }
          }
        } catch {}
      }
    }

    // Dean Edwards packed script
    const match = text.match(/return p\}\('([\s\S]*?)',\s*(\d+),\s*(\d+),\s*'([\s\S]*?)'\.split/);
    if (match) {
      const [_, p, a, c, k] = match;
      const unpacked = unpackDeanEdwards(p, parseInt(a), parseInt(c), k.split('|'));
      const urlMatch = unpacked.match(/https?:\/\/[^\s"',]+\.(?:m3u8|mp4)[^\s"',]*/) ||
        unpacked.match(/file:\s*["']([^"']+)["']/);
      const streamUrl = urlMatch ? (urlMatch[1] || urlMatch[0]) : '';
      if (streamUrl && !streamUrl.includes('hero.mp4') && !streamUrl.includes('/static/hero')) {
        return {
          type: streamUrl.includes('.m3u8') ? 'hls' : 'mp4',
          url: streamUrl,
          referer: useRef,
          userAgent: DESKTOP_UA
        };
      }
    }
    // Direct regex matches
    const m3u8Match = text.match(/["'](https?:\/\/[^\s"']+\.m3u8[^\s"']*)["']/);
    if (m3u8Match) return { type: 'hls', url: m3u8Match[1], referer: useRef, userAgent: DESKTOP_UA };
    const mp4Match = text.match(/["'](https?:\/\/[^\s"']+\.mp4[^\s"']*)["']/);
    if (mp4Match && !mp4Match[1].includes('hero.mp4') && !mp4Match[1].includes('/static/hero')) {
      return { type: 'mp4', url: mp4Match[1], referer: useRef, userAgent: DESKTOP_UA };
    }
    const srcMatch = text.match(/<source\s+[^>]*src=["'](https?:\/\/[^\s"']+)["']/);
    if (srcMatch && !srcMatch[1].includes('hero.mp4') && !srcMatch[1].includes('/static/hero')) {
      return {
        type: srcMatch[1].includes('.m3u8') ? 'hls' : 'mp4',
        url: srcMatch[1],
        referer: useRef,
        userAgent: DESKTOP_UA
      };
    }
  } catch (err) {}
  return null;
}

const LODINET_HEADERS = {
  'User-Agent': DESKTOP_UA,
  'Accept-Language': 'ar,en-US;q=0.9,en;q=0.8',
  'Referer': 'https://lodynet.watch/'
};

async function resolveVidloEmbedUrl(vidloUrl, tokenVidlo = '') {
  if (!vidloUrl) return null;
  let fullVidlo = vidloUrl;
  if (tokenVidlo && !fullVidlo.includes('?')) fullVidlo += tokenVidlo;
  try {
    const vRes = await fetch(fullVidlo, {
      signal: AbortSignal.timeout(7000),
      headers: LODINET_HEADERS
    });
    const vHtml = await vRes.text();
    const mHls = vHtml.match(/file\s*:\s*["'](https?:\/\/[^\s"']+\.m3u8[^\s"']*)["']/) ||
                 vHtml.match(/["'](https?:\/\/[^\s"']+\.urlset\/master\.m3u8[^\s"']*)["']/) ||
                 vHtml.match(/["'](https?:\/\/[^\s"']+\.m3u8[^\s"']*)["']/);
    if (mHls) {
      return {
        label: 'سيرفر VIP المباشر (Vidlo HLS)',
        url: mHls[1],
        isDirect: true,
        mediaType: 'hls',
        headers: {
          'Referer': 'https://www.vidlo.us/',
          'User-Agent': DESKTOP_UA
        }
      };
    }
  } catch {}
  return null;
}

const DEAD_LODY_HOSTS = /openload\.|estream\.|thevideo\.|thevideos\.|videomega\.|flashx\.|vidzi\.|vodlocker\.|streamango\.|vidto\.|cloudy\.|thevid\.|vidup\.|upvid\.|watchvideo|jawcloud\.|fembed\.|vev\.io|vshare\.|vid\.ag|vidwatch|zstream\.|rapidvideo\.|streaman/;

async function extractLodynetDirectStream(pageUrl, preSavedServers = []) {
  try {
    const streams = [];
    const seenEmbeds = new Set();
    const vidloUrls = [];
    const candidates = [];
    let tokenVidlo = '';

    // 1. Seed pre-saved servers first (e.g. verified ok.ru link for Don 2)
    for (let i = 0; i < (preSavedServers || []).length; i++) {
      const raw = preSavedServers[i];
      const emb = (typeof raw === 'string' ? raw : (raw && (raw.embed_url || raw.url)) || '').trim();
      if (!emb || !emb.startsWith('http') || seenEmbeds.has(emb)) continue;
      seenEmbeds.add(emb);
      const lower = emb.toLowerCase();
      if (DEAD_LODY_HOSTS.test(lower)) continue;
      if (lower.includes('vidlo')) vidloUrls.push(emb);
      else candidates.push({ emb, name: lower.includes('ok.ru') ? 'سيرفر مباشر (OK.ru HD)' : `سيرفر بديل ${i + 1}` });
    }

    // 2. Also scrape Lodynet page HTML when available
    if (pageUrl) {
      try {
        const res = await fetch(pageUrl, {
          signal: AbortSignal.timeout(9000),
          headers: LODINET_HEADERS
        });
        if (res.ok) {
          const html = await res.text();
          const matchPage = html.match(/window\.PageData\s*=\s*(\{.*?\});/s);
          if (matchPage) {
            try { tokenVidlo = JSON.parse(matchPage[1]).TokenVidlo || ''; } catch {}
          }
          if (!tokenVidlo) {
            const mV = html.match(/TokenVidlo["']?\s*:\s*["']([^"']+)["']/);
            if (mV) tokenVidlo = mV[1];
          }
          const matchServers = html.match(/ServersWatch\s*:\s*(\[.*?\])\s*,/s);
          if (matchServers) {
            let rawServers = [];
            try { rawServers = JSON.parse(matchServers[1]); } catch {}
            for (const s of rawServers) {
              let emb = s.Embed || '';
              try { emb = Buffer.from(emb, 'base64').toString('utf8'); } catch {}
              if (!emb || !emb.startsWith('http') || seenEmbeds.has(emb)) continue;
              seenEmbeds.add(emb);
              const lower = emb.toLowerCase();
              if (DEAD_LODY_HOSTS.test(lower)) continue;
              if (s.Id === 116413 || lower.includes('vidlo')) {
                vidloUrls.unshift(emb);
              } else if (lower.includes('uqload') || lower.includes('ok.ru')) {
                candidates.push({ emb, name: s.Name || 'سيرفر مباشر' });
              } else {
                candidates.push({ emb, name: s.Name || 'سيرفر بديل' });
              }
            }
          }
        }
      } catch {}
    }

    // 3. Resolve Vidlo + ok.ru / uqload / other embeds concurrently
    const priority = candidates.filter(c => /ok\.ru|uqload/i.test(c.emb));
    const fallback = candidates.filter(c => !priority.includes(c));
    const [vidloRes, priorityRes] = await Promise.all([
      vidloUrls.length ? Promise.all(vidloUrls.slice(0, 2).map(u => resolveVidloEmbedUrl(u, tokenVidlo))) : [],
      priority.length ? Promise.all(priority.map(async c => ({ name: c.name, direct: await extractDirectMedia(c.emb) }))) : []
    ]);

    for (const v of vidloRes) {
      if (v && v.url && !streams.some(s => s.url === v.url)) streams.push(v);
    }
    for (const r of priorityRes) {
      if (r.direct && r.direct.url && !streams.some(s => s.url === r.direct.url)) {
        streams.push({
          label: `${r.name} (مباشر)`,
          url: r.direct.url,
          isDirect: true,
          mediaType: r.direct.type,
          headers: {
            'Referer': r.direct.referer || 'https://ok.ru/',
            'User-Agent': r.direct.userAgent || DESKTOP_UA
          }
        });
      }
    }
    if (streams.length === 0 && fallback.length > 0) {
      const fResults = await Promise.all(fallback.map(async c => ({ name: c.name, direct: await extractDirectMedia(c.emb) })));
      for (const r of fResults) {
        if (r.direct && r.direct.url && !streams.some(s => s.url === r.direct.url)) {
          streams.push({
            label: `${r.name} (مباشر)`,
            url: r.direct.url,
            isDirect: true,
            mediaType: r.direct.type,
            headers: {
              'Referer': r.direct.referer || 'https://uqload.io/',
              'User-Agent': r.direct.userAgent || DESKTOP_UA
            }
          });
        }
      }
    }

    return streams;
  } catch (err) {
    console.error('extractLodynetDirectStream err:', err.message);
    return [];
  }
}

function normalizeArabic(text) {
  if (!text) return '';
  return text
    .toString()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\w\u0600-\u06FF]+/g, ' ')
    .trim();
}

const PORT = parseInt(process.env.PORT, 10) || 3300;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.m3u8': 'application/vnd.apple.mpegurl',
  '.ts': 'video/mp2t'
};

function sendCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, HEAD');
  res.setHeader('Access-Control-Allow-Headers', '*');
}

function sendJson(res, data, status = 200, cacheMaxAge = 0) {
  sendCors(res);
  const jsonBuf = Buffer.from(JSON.stringify(data), 'utf8');
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': cacheMaxAge > 0 ? `public, max-age=${cacheMaxAge}` : 'no-store'
  };
  if (res._acceptGzip && jsonBuf.length >= 1024) {
    const gz = zlib.gzipSync(jsonBuf, { level: 6 });
    headers['Content-Encoding'] = 'gzip';
    headers['Vary'] = 'Accept-Encoding';
    headers['Content-Length'] = gz.length;
    res.writeHead(status, headers);
    return res.end(gz);
  }
  headers['Content-Length'] = jsonBuf.length;
  res.writeHead(status, headers);
  return res.end(jsonBuf);
}

// In-memory caching for speedy UI
const CACHE = {
  tvTopics: null,
  radioTopics: null,
  showsTopics: null,
  channels: new Map(),
  showsPages: new Map(),
  showsStreams: new Map(),
  channelsStreams: new Map(),
  matches: null,
  matchesExpiry: 0
};

const server = http.createServer(async (req, res) => {
  sendCors(res);
  res._acceptGzip = (req.headers['accept-encoding'] || '').toLowerCase().includes('gzip');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = parsedUrl.pathname;

  try {
    if (pathname === '/api/app-config') {
      const cfgPaths = [
        path.join(__dirname, '..', 'docs', 'app-config.json'),
        path.join(__dirname, '..', 'ayoub-tv-cloud-deploy', 'docs', 'app-config.json')
      ];
      for (const cfgPath of cfgPaths) {
        if (fs.existsSync(cfgPath)) {
          return sendJson(res, JSON.parse(fs.readFileSync(cfgPath, 'utf8')), 200, 0);
        }
      }
      return sendJson(res, {
        locked: false,
        latest_version_code: 6,
        min_supported_version_code: 6,
        catalog_version: '2026.11.27.1'
      }, 200, 0);
    }
    // ================= API: TOPICS (Categories) =================
    if (pathname === '/api/topics') {
      const section = parsedUrl.searchParams.get('section') || 'tv';

      if (section === 'radio') {
        if (!CACHE.radioTopics) {
          CACHE.radioTopics = await getTopics('radio');
        }
        return sendJson(res, CACHE.radioTopics);
      }

      if (section === 'movies') {
        const categories = ayoubmCategories.map(cat => ({
          id_topic: cat.slug,
          name_topic: cat.name,
          img_url: cat.icon || '',
          badge: cat.badge || '',
          count: cat.id === 'all' ? allMovies.length : (ayoubmCategoryCounts[cat.slug] || 0)
        }));
        return sendJson(res, categories);
      }

      if (section === 'series') {
        const seriesCategories = [
          {
            id_topic: 'ShoofLive_dubbed_series',
            name_topic: 'مسلسلات مدبلجة',
            img_url: 'https://lodynet.watch/wp-content/uploads/2026/10/مسلسل-لا-أحد-سواك-مدبلج.webp',
            badge: 'مدبلج كامل',
            count: ayoubaSeries.length
          },
          {
            id_topic: 'all-series',
            name_topic: 'كل المسلسلات المدبلجة',
            img_url: '',
            badge: 'شامل',
            count: ayoubaSeries.length
          }
        ];

        if (!CACHE.showsTopics) {
          try {
            CACHE.showsTopics = await getShowsTopics();
          } catch {}
        }
        if (CACHE.showsTopics) {
          const dlTopics = CACHE.showsTopics.filter(t => {
            if (t.id === 'ShoofLive_dubbed_series') return false;
            const str = (t.id + ' ' + t.name).toLowerCase();
            const isSeries = str.includes('series') || str.includes('مسلسل') || str.includes('ramadan') || str.includes('رمضان') || str.includes('tvshow');
            const isMovie = str.includes('movie') || str.includes('film') || str.includes('افلام') || str.includes('أفلام') || str.includes('آفلام');
            return isSeries || (!isMovie && !isSeries);
          }).map(t => ({
            id_topic: t.id,
            name_topic: t.name,
            img_url: t.image
          }));
          seriesCategories.push(...dlTopics);
        }
        return sendJson(res, seriesCategories);
      }

      // Default: Live TV
      if (!CACHE.tvTopics) {
        CACHE.tvTopics = await getTopics('tv');
      }
      return sendJson(res, CACHE.tvTopics);
    }

    // ================= API: CHANNELS (Live TV & Radio) =================
    if (pathname.startsWith('/api/channels/')) {
      const topicId = decodeURIComponent(pathname.replace('/api/channels/', ''));
      const section = parsedUrl.searchParams.get('section') || 'tv';
      const apiType = section === 'radio' ? 'radio' : 'tv';

      const cacheKey = `${apiType}_${topicId}`;
      const cached = CACHE.channels.get(cacheKey);
      if (cached && Date.now() < cached.expiry) {
        return sendJson(res, cached.data);
      }

      let channels = await getChannelsByTopic(topicId, apiType);
      CACHE.channels.set(cacheKey, { data: channels, expiry: Date.now() + 5 * 60 * 1000 });
      return sendJson(res, channels);
    }

    // ================= API: SHOWS PAGE (Movies & Series List) =================
    if (pathname.startsWith('/api/shows/page/')) {
      const topicId = decodeURIComponent(pathname.replace('/api/shows/page/', ''));

      // A. Check if it's an AyoubA Series category (ONLY dubbed-series, keeping Indian/Turkish clean)
      if (topicId === 'ShoofLive_dubbed_series' || topicId === 'dubbed-series' || topicId === 'all-series') {
        const list = ayoubaSeries;
        const page = parseInt(parsedUrl.searchParams.get('page'), 10) || 1;
        const limit = 24;
        const offset = (page - 1) * limit;
        const paged = list.slice(offset, offset + limit);
        const mapped = paged.map(s => ({
          id: s.id,
          name: s.title,
          title: s.title,
          image: s.image,
          episodes_count: s.episodes_count,
          nationality: s.nationality,
          isSeries: true,
          type: 'series'
        }));
        return sendJson(res, mapped);
      }

      // B. Check if it's a Movie category (ayoubm + ayouba; ayouba stays strictly in dubbed-movies)
      const isMovieCategory = ayoubmCategories.some(c => c.slug === topicId) ||
        topicId === 'all' || topicId === 'Laroza_dubbed_movies';
      if (isMovieCategory) {
        let ordered = (topicId === 'dubbed-movies' || topicId === 'Laroza_dubbed_movies')
          ? [...ayoubaMovies, ...ayoubmMovies]
          : allMovies;
        let list = ordered;
        if (topicId && topicId !== 'all') {
          list = list.filter(m => (m.categories || []).includes(topicId));
        }
        const page = parseInt(parsedUrl.searchParams.get('page'), 10) || 1;
        const limit = 24;
        const offset = (page - 1) * limit;
        const paged = list.slice(offset, offset + limit);
        const mapped = paged.map(m => ({
          id: m.source === 'ayouba' ? m.id : `ayoubm_${m.vid}`,
          vid: m.vid,
          name: m.clean_title || m.title,
          title: m.clean_title || m.title,
          image: m.local_poster || m.image || m.poster,
          year: m.year,
          duration: m.duration,
          views: m.views,
          description: m.description,
          isMovie: true,
          type: 'movie',
          categories: m.categories
        }));
        return sendJson(res, mapped);
      }

      // C. Fallback: DramaLive series pages
      const page = parseInt(parsedUrl.searchParams.get('page'), 10) || 1;
      const cacheKey = `${topicId}_p${page}`;
      const cached = CACHE.showsPages.get(cacheKey);
      if (cached && Date.now() < cached.expiry) {
        return sendJson(res, cached.data);
      }

      try {
        const rawItems = await getShowsPage(topicId, page);
        const deduped = [];
        const seen = new Map();
        for (const item of (rawItems || [])) {
          if (!item || !item.name) continue;
          if (isTwoFingersExcluded(item.id)) continue;
          if (isJawahergyItem(item.id, item.name)) {
            if (!seen.has('جواهرجي')) {
              const canon = {
                id: 'Laroza/510e4f941',
                name: 'فيلم الجواهرجي (2026)',
                title: 'فيلم الجواهرجي (2026)',
                image: '/img/jawahergy.jpg',
                isMovie: true,
                type: 'movie'
              };
              seen.set('جواهرجي', canon);
              deduped.push(canon);
            }
            continue;
          }
          if (!item.image || item.image.trim() === '' || item.image.includes('twoapistack.work/img/shows/')) {
            const p = findAyoubmPoster(item.name, item.id, item.type);
            if (p) item.image = p;
          }
          const k = cleanTitleKey(item.name) || item.id;
          if (seen.has(k)) {
            const ex = seen.get(k);
            if (!ex.image && item.image) ex.image = item.image;
            continue;
          }
          seen.set(k, item);
          deduped.push(item);
        }
        CACHE.showsPages.set(cacheKey, { data: deduped, expiry: Date.now() + 5 * 60 * 1000 });
        return sendJson(res, deduped);
      } catch (err) {
        console.warn(`[Shows Page Error] ${topicId}:`, err.message);
        return sendJson(res, []);
      }
    }

    // ================= API: SHOW EPISODES (For Series) =================
    if (pathname.startsWith('/api/shows/episodes/')) {
      const showId = decodeURIComponent(pathname.replace('/api/shows/episodes/', ''));

      // Check if it's an AyoubA Series
      if (showId.startsWith('ayouba_series_')) {
        const catId = showId.replace('ayouba_series_', '');
        if (CACHE.ayoubaEpisodes && CACHE.ayoubaEpisodes.has(catId)) {
          return sendJson(res, CACHE.ayoubaEpisodes.get(catId));
        }

        try {
          let episodes = [];
          let page = 1;
          while (true) {
            const url = `https://lodynet.watch/wp-json/wp/v2/posts?categories=${catId}&per_page=100&page=${page}`;
            const resp = await fetch(url, { headers: LODINET_HEADERS, signal: AbortSignal.timeout(12000) });
            if (!resp.ok) break;
            const posts = await resp.json();
            if (!posts || !posts.length) break;
            for (const p of posts) {
              const epName = p.title?.rendered ? p.title.rendered.replace(/<[^>]+>/g, '').trim() : `الحلقة ${p.id}`;
              const epObj = {
                id: `ayouba_ep_${p.id}`,
                name: epName,
                title: epName,
                link: p.link,
                date: p.date ? p.date.slice(0, 10) : ''
              };
              episodes.push(epObj);
              ayoubaEpisodesMap.set(String(p.id), epObj);
            }
            const totalPages = parseInt(resp.headers.get('x-wp-totalpages') || '1', 10);
            if (page >= totalPages || page >= 4) break;
            page++;
          }

          if (episodes.length === 0) {
            const ser = ayoubaSeriesById.get(showId);
            if (ser) {
              const qTitle = cleanTitleKey(ser.title || '');
              if (qTitle) {
                try {
                  const sUrl = `https://lodynet.watch/wp-json/wp/v2/posts?search=${encodeURIComponent(qTitle)}&per_page=100&order=asc&orderby=date`;
                  const sRes = await fetch(sUrl, { headers: LODINET_HEADERS, signal: AbortSignal.timeout(10000) });
                  if (sRes.ok) {
                    const sPosts = await sRes.json();
                    for (const p of (sPosts || [])) {
                      const epName = p.title?.rendered ? decodeHtmlEntities(p.title.rendered.replace(/<[^>]+>/g, '')) : `الحلقة ${p.id}`;
                      if (!cleanTitleKey(epName).includes(qTitle) && !epName.includes('حلقة')) continue;
                      const epObj = {
                        id: `ayouba_ep_${p.id}`,
                        name: epName,
                        title: epName,
                        link: p.link,
                        date: p.date ? p.date.slice(0, 10) : ''
                      };
                      episodes.push(epObj);
                      ayoubaEpisodesMap.set(String(p.id), epObj);
                    }
                  }
                } catch {}
              }
              if (episodes.length === 0 && ser.link) {
                const epObj = {
                  id: `ayouba_ep_cat_${catId}`,
                  name: ser.latest_episode || 'مشاهدة المسلسل',
                  title: ser.title,
                  link: ser.latest_episode_link || ser.link,
                  date: ''
                };
                episodes.push(epObj);
                ayoubaEpisodesMap.set(`cat_${catId}`, epObj);
              }
            }
          }

          if (!CACHE.ayoubaEpisodes) CACHE.ayoubaEpisodes = new Map();
          CACHE.ayoubaEpisodes.set(catId, episodes);
          return sendJson(res, episodes);
        } catch (err) {
          console.warn(`[AyoubA Episodes Error] ${catId}:`, err.message);
          return sendJson(res, []);
        }
      }

      try {
        const episodes = await getShowEpisodes(showId);
        return sendJson(res, episodes || []);
      } catch (err) {
        console.warn(`[Episodes Error] ${showId}:`, err.message);
        return sendJson(res, []);
      }
    }

    // ================= API: SHOW STREAM RESOLUTION (For Movie or Episode) =================
    if (pathname.startsWith('/api/shows/stream/')) {
      const id = decodeURIComponent(pathname.replace('/api/shows/stream/', ''));

      // 1. Check if it's an AyoubA Movie
      if (id.startsWith('ayouba_movie_')) {
        const movie = ayoubaMoviesById.get(id);
        if (movie) {
          if (!movie.directStreams || movie.directStreams.length === 0 || Date.now() > (movie.directStreamsExpiry || 0)) {
            let streams = await extractLodynetDirectStream(movie.link, movie.servers || []);
            if (!streams || streams.length === 0) {
              try {
                const cleanQ = cleanTitleKey(movie.title);
                if (cleanQ) {
                  const dlHits = await searchShows(cleanQ).catch(() => []);
                  const match = dlHits.find(h => h && h.id && !(h.name || '').includes('مسلسل') && (h.name || '').includes('مدبلج')) ||
                                dlHits.find(h => h && h.id && !(h.name || '').includes('مسلسل'));
                  if (match) {
                    const resolved = await resolveShowStream(match.id).catch(() => null);
                    if (resolved && resolved.streams && resolved.streams.length > 0) {
                      streams = resolved.streams;
                    }
                  }
                }
              } catch {}
            }
            if (streams && streams.length > 0) {
              movie.directStreams = streams;
              movie.directStreamsExpiry = Date.now() + 3 * 3600 * 1000;
            } else {
              movie.directStreams = [];
            }
          }
          return sendJson(res, {
            title: movie.title,
            image: movie.image,
            year: movie.year,
            description: movie.title,
            streams: movie.directStreams || []
          });
        }
      }

      // 2. Check if it's an AyoubA Series Episode
      if (id.startsWith('ayouba_ep_')) {
        const epKey = id.replace('ayouba_ep_', '');
        let ep = ayoubaEpisodesMap.get(epKey);
        if (!ep) {
          try {
            const pRes = await fetch(`https://lodynet.watch/wp-json/wp/v2/posts/${epKey}`, {
              headers: LODINET_HEADERS,
              signal: AbortSignal.timeout(6000)
            });
            if (pRes.ok) {
              const p = await pRes.json();
              ep = {
                id,
                name: p.title?.rendered ? p.title.rendered.replace(/<[^>]+>/g, '').trim() : `الحلقة ${epKey}`,
                title: p.title?.rendered ? p.title.rendered.replace(/<[^>]+>/g, '').trim() : `الحلقة ${epKey}`,
                link: p.link
              };
              ayoubaEpisodesMap.set(epKey, ep);
            }
          } catch {}
        }

        if (ep && ep.link) {
          if (!ep.directStreams || ep.directStreams.length === 0) {
            ep.directStreams = await extractLodynetDirectStream(ep.link);
          }
          return sendJson(res, {
            title: ep.title || ep.name,
            streams: ep.directStreams || []
          });
        }
      }

      // 3. Check if it's an ayoubm movie
      if (id.startsWith('ayoubm_') || ayoubmMovies.some(m => m.vid === id)) {
        const vid = id.replace(/^ayoubm_/, '');
        const movie = ayoubmMovies.find(m => m.vid === vid);
        if (movie) {
          if (!movie.directStreams || movie.directStreams.length === 0) {
            const streams = [];
            const serversToTry = (movie.servers || []).slice(0, 6);

            const results = await Promise.allSettled(
              serversToTry.map(async (s, idx) => {
                const res = await extractDirectMedia(s.url);
                if (res && res.url) {
                  return {
                    label: `${s.name ? s.name.replace('(الأساسي)', '').trim() : `سيرفر ${idx + 1}`} (مباشر)`,
                    url: res.url,
                    isDirect: true,
                    mediaType: res.type,
                    headers: {
                      'Referer': 'https://a.qfilm.tv/',
                      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
                    }
                  };
                }
                return null;
              })
            );

            for (const r of results) {
              if (r.status === 'fulfilled' && r.value) {
                if (!streams.some(existing => existing.url === r.value.url)) {
                  streams.push(r.value);
                }
              }
            }

            movie.directStreams = streams;
          }

          return sendJson(res, {
            title: movie.clean_title || movie.title,
            image: movie.local_poster || movie.poster,
            year: movie.year,
            duration: movie.duration,
            description: movie.description,
            streams: movie.directStreams || []
          });
        }
      }

      // 4. Series Episode or DramaLive Show
      const resolvedId = isJawahergyItem(id, '') ? 'Laroza/510e4f941' : id;
      const cached = CACHE.showsStreams.get(resolvedId);
      if (cached && Date.now() < cached.expiry && cached.data?.streams?.length > 0) {
        return sendJson(res, cached.data);
      }
      try {
        let streamData = await resolveShowStream(resolvedId);
        if (resolvedId === 'Laroza/510e4f941' && (!streamData?.streams || streamData.streams.length === 0)) {
          for (const fallbackId of ['Laroza/8c938be58', 'Laroza/b04982cc1']) {
            const alt = await resolveShowStream(fallbackId).catch(() => null);
            if (alt?.streams?.length > 0) {
              streamData = alt;
              break;
            }
          }
        }
        if (streamData?.streams?.length > 0) {
          CACHE.showsStreams.set(resolvedId, { data: streamData, expiry: Date.now() + 15 * 60 * 1000 });
        }
        return sendJson(res, streamData || { streams: [] });
      } catch (err) {
        console.warn(`[Stream Error] ${resolvedId}:`, err.message);
        return sendJson(res, { error: err.message, streams: [] });
      }
    }

    // ================= API: STREAM RESOLUTION (For TV & Radio Channels) =================
    if (pathname.startsWith('/api/streams/')) {
      const channelId = decodeURIComponent(pathname.replace('/api/streams/', ''));
      const cached = CACHE.channelsStreams.get(channelId);
      if (cached && Date.now() < cached.expiry && cached.data?.streams?.length > 0) {
        return sendJson(res, cached.data);
      }
      try {
        const streamData = await resolvePlayableStream(channelId);
        if (streamData?.streams?.length > 0) {
          CACHE.channelsStreams.set(channelId, { data: streamData, expiry: Date.now() + 5 * 60 * 1000 });
        }
        return sendJson(res, streamData);
      } catch (err) {
        console.warn(`[Channel Stream Error] ${channelId}:`, err.message);
        return sendJson(res, { error: err.message, streams: [] });
      }
    }

    // ================= API: MATCHES =================
    if (pathname === '/api/matches') {
      const now = Date.now();
      if (!CACHE.matches || now > CACHE.matchesExpiry) {
        CACHE.matches = await getMatches();
        CACHE.matchesExpiry = now + 60 * 1000;
      }
      return sendJson(res, CACHE.matches);
    }

    // ================= API: SEARCH (Section-specific) =================
    if (pathname === '/api/search') {
      const q = (parsedUrl.searchParams.get('q') || '').trim();
      const section = parsedUrl.searchParams.get('section') || 'tv';
      if (!q) return sendJson(res, []);

      // 1. Movies section -> BOTH ayoubm movies, ayouba movies, AND DramaLive movies (supports query with or without 'فيلم')
      if (section === 'movies') {
        const normQ = normalizeArabic(q);
        const bareQ = normQ.replace(/^فيلم\s+/, '').replace(/\s+فيلم$/, '').trim();

        if (normQ.includes('جواهرجي') || bareQ.includes('جواهرجي')) {
          return sendJson(res, [{
            id: 'Laroza/510e4f941',
            vid: '510e4f941',
            name: 'فيلم الجواهرجي (2026)',
            title: 'فيلم الجواهرجي (2026)',
            image: '/img/jawahergy.jpg',
            year: '2026',
            duration: '105 دقيقة',
            description: 'فيلم الجواهرجي بطولة محمد هنيدي ومنى زكي',
            isMovie: true,
            type: 'movie',
            categories: ['2026-movies', 'arabic-movies', 'comedy-movies']
          }]);
        }

        // A. Search in ayoubaMovies FIRST, then ayoubmMovies
        const orderedSearchPool = [...ayoubaMovies, ...ayoubmMovies];
        const movieMatches = orderedSearchPool.filter(m => {
          const normTitle = normalizeArabic(m.clean_title || m.title || '');
          const bareTitle = normTitle.replace(/^فيلم\s+/, '').replace(/\s+فيلم$/, '').trim();
          const normKw = m.searchKeywords || '';
          const normDesc = normalizeArabic(m.description || '');

          if (bareTitle.includes(bareQ) || (bareQ.length >= 3 && bareTitle.includes(bareQ))) return true;
          if (normTitle.includes(normQ) || normTitle.includes(bareQ)) return true;
          if (normKw && (normKw.includes(normQ) || (bareQ && normKw.includes(bareQ)))) return true;
          if (normDesc.includes(bareQ)) return true;
          if (m.year && m.year.includes(q)) return true;
          return false;
        }).slice(0, 48);

        const mappedMovies = movieMatches.map(m => ({
          id: m.source === 'ayouba' ? m.id : `ayoubm_${m.vid}`,
          vid: m.vid,
          name: m.clean_title || m.title,
          title: m.clean_title || m.title,
          image: m.local_poster || m.image || m.poster,
          year: m.year,
          duration: m.duration,
          views: m.views,
          description: m.description,
          isMovie: true,
          type: 'movie',
          categories: m.categories
        }));

        // B. Search in DramaLive movies (catches classic and network movies)
        let dramaLiveMovies = [];
        try {
          const queries = [q];
          if (bareQ && bareQ !== q) queries.push(bareQ);
          if (bareQ) queries.push('فيلم ' + bareQ);
          const dlResults = await Promise.all(queries.map(term => searchShows(term).catch(() => [])));
          const combined = dlResults.flat();
          const seenIds = new Set(mappedMovies.map(m => m.id));
          const seenNames = new Set(mappedMovies.map(m => normalizeArabic(m.name)));

          for (const item of combined) {
            if (!item || !item.id || seenIds.has(item.id)) continue;
            const nameStr = (item.name || '').toLowerCase();
            const idStr = (item.id || '').toLowerCase();
            const isExplicitSeries = nameStr.includes('مسلسل') || nameStr.includes('الموسم') || nameStr.includes('season') ||
              nameStr.includes('حلقات') || idStr.includes('series') || idStr.includes('selary') || idStr.includes('serie') || /\/s\d+/.test(idStr);
            if (isExplicitSeries) continue;

            const nName = normalizeArabic(item.name);
            if (seenNames.has(nName)) continue;
            seenNames.add(nName);
            seenIds.add(item.id);

            dramaLiveMovies.push({
              id: item.id,
              name: item.name,
              title: item.name,
              image: item.image,
              isMovie: true,
              type: 'movie'
            });
          }
        } catch (err) {
          console.warn('[Search DramaLive Movies Error]:', err.message);
        }

        const dedupedResults = [];
        const seenKeys = new Map();
        for (const item of [...mappedMovies, ...dramaLiveMovies]) {
          if (!item || !item.name) continue;
          if (isTwoFingersExcluded(item.id)) continue;
          if (isJawahergyItem(item.id, item.name)) {
            if (!seenKeys.has('جواهرجي')) {
              const canon = {
                id: 'Laroza/510e4f941',
                vid: '510e4f941',
                name: 'فيلم الجواهرجي (2026)',
                title: 'فيلم الجواهرجي (2026)',
                image: '/img/jawahergy.jpg',
                isMovie: true,
                type: 'movie'
              };
              seenKeys.set('جواهرجي', canon);
              dedupedResults.push(canon);
            }
            continue;
          }
          if (!item.image || item.image.trim() === '' || item.image.includes('twoapistack.work/img/shows/')) {
            const p = findAyoubmPoster(item.name, item.id, item.type);
            if (p) item.image = p;
          }
          const k = cleanTitleKey(item.name) || item.id;
          if (seenKeys.has(k)) {
            const ex = seenKeys.get(k);
            if (!ex.image && item.image) ex.image = item.image;
            continue;
          }
          seenKeys.set(k, item);
          dedupedResults.push(item);
        }
        return sendJson(res, dedupedResults.slice(0, 50));
      }

      // 2. Series section -> BOTH ayouba series AND DramaLive series (strictly exclude standalone movies)
      if (section === 'series') {
        const normQ = normalizeArabic(q);
        const bareQ = normQ.replace(/^مسلسل\s+/, '').replace(/\s+مسلسل$/, '').trim();

        // A. Search in ayoubaSeries (517 Indian, Turkish & Dubbed series)
        const ayoubaMatches = ayoubaSeries.filter(s => {
          const normTitle = normalizeArabic(s.title || '');
          const bareTitle = normTitle.replace(/^مسلسل\s+/, '').replace(/\s+مسلسل$/, '').trim();
          const normKw = s.searchKeywords || '';
          if (bareTitle.includes(bareQ) || (bareQ.length >= 3 && bareTitle.includes(bareQ))) return true;
          if (normTitle.includes(normQ) || normTitle.includes(bareQ)) return true;
          if (normKw && (normKw.includes(normQ) || (bareQ && normKw.includes(bareQ)))) return true;
          return false;
        }).slice(0, 30).map(s => ({
          id: s.id,
          name: s.title,
          title: s.title,
          image: s.image,
          episodes_count: s.episodes_count,
          nationality: s.nationality,
          isSeries: true,
          type: 'series'
        }));

        // B. Search in DramaLive series
        let dlSeries = [];
        try {
          const rawResults = await searchShows(q);
          const seenIds = new Set(ayoubaMatches.map(s => s.id));
          const seenNames = new Set(ayoubaMatches.map(s => normalizeArabic(s.name)));

          dlSeries = rawResults.filter(item => {
            if (!item || !item.id || seenIds.has(item.id)) return false;
            const idStr = (item.id || '').toLowerCase();
            const nameStr = (item.name || '').toLowerCase();
            const isExplicitMovie = (nameStr.includes('فيلم') || nameStr.includes('movie') || nameStr.includes('film') ||
              idStr.includes('movie') || idStr.includes('film')) && !nameStr.includes('مسلسل');
            const isSeries = nameStr.includes('مسلسل') || nameStr.includes('الموسم') || nameStr.includes('season') ||
              nameStr.includes('حلقات') || idStr.includes('series') || idStr.includes('selary') || idStr.includes('serie') || /\/s\d+/.test(idStr);
            if (!isSeries && isExplicitMovie) return false;

            const nName = normalizeArabic(item.name);
            if (seenNames.has(nName)) return false;
            seenNames.add(nName);
            seenIds.add(item.id);
            return true;
          });
        } catch {}

        const combinedSeries = [...ayoubaMatches, ...dlSeries].slice(0, 48);
        return sendJson(res, combinedSeries);
      }

      // 3. Radio section -> ONLY radio channels
      if (section === 'radio') {
        const results = await searchChannels(q, 'radio');
        return sendJson(res, results);
      }

      // 4. Matches section -> ONLY today's matches
      if (section === 'matches') {
        if (!CACHE.matches || Date.now() > CACHE.matchesExpiry) {
          CACHE.matches = await getMatches();
          CACHE.matchesExpiry = Date.now() + 60 * 1000;
        }
        const qLower = q.toLowerCase();
        const filtered = (CACHE.matches || []).filter(m =>
          (m.firstTeam && m.firstTeam.toLowerCase().includes(qLower)) ||
          (m.secondTeam && m.secondTeam.toLowerCase().includes(qLower)) ||
          (m.topic && m.topic.toLowerCase().includes(qLower)) ||
          (m.title && m.title.toLowerCase().includes(qLower)) ||
          (m.channel && m.channel.toLowerCase().includes(qLower)) ||
          (m.voice && m.voice.toLowerCase().includes(qLower))
        );
        return sendJson(res, filtered);
      }

      // 5. TV section -> ONLY TV channels (no movies, series, or radio)
      const results = await searchChannels(q, 'tv');
      return sendJson(res, results);
    }

    // ================= HLS PROXY: MANIFEST (.m3u8) =================
    if (pathname === '/proxy/hls') {
      let targetUrl = parsedUrl.searchParams.get('url');
      if (!targetUrl) {
        res.writeHead(400);
        return res.end('Missing url parameter');
      }

      // Fix: if targetUrl is a JSON object string, extract the actual URL
      if (targetUrl.startsWith('{')) {
        try {
          const parsed = JSON.parse(targetUrl);
          targetUrl = parsed.url || targetUrl;
        } catch {}
      }

      // Validate URL
      try {
        new URL(targetUrl);
      } catch {
        res.writeHead(400);
        return res.end(`Invalid URL: ${targetUrl}`);
      }

      let upstreamHeaders = {};
      try {
        const h = parsedUrl.searchParams.get('headers');
        if (h) upstreamHeaders = JSON.parse(h);
      } catch {}

      let swapRule = null;
      try {
        const s = parsedUrl.searchParams.get('swap');
        if (s) swapRule = JSON.parse(s);
      } catch {}

      const fetchHeaders = {
        'User-Agent': upstreamHeaders['User-Agent'] || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
        ...upstreamHeaders
      };

      const upstreamRes = await fetch(targetUrl, { headers: fetchHeaders });
      if (!upstreamRes.ok) {
        res.writeHead(upstreamRes.status);
        return res.end(`Upstream failed: ${upstreamRes.statusText}`);
      }

      let playlistText = await upstreamRes.text();

      // Base URL for relative segment resolution
      const targetUrlObj = new URL(targetUrl);
      const basePath = targetUrl.substring(0, targetUrl.lastIndexOf('/') + 1);

      // Apply swap rules (e.g. k9x_ -> "")
      if (swapRule && typeof swapRule === 'object') {
        for (const [key, replacement] of Object.entries(swapRule)) {
          playlistText = playlistText.split(key).join(replacement);
        }
      }

      // Rewrite segment and nested playlist URLs
      const lines = playlistText.split('\n');
      const rewrittenLines = [];
      let expectVariantPlaylist = false;

      for (let line of lines) {
        const trimmed = line.trim();
        if (!trimmed) {
          rewrittenLines.push(line);
          continue;
        }

        if (trimmed.startsWith('#')) {
          expectVariantPlaylist = trimmed.startsWith('#EXT-X-STREAM-INF');
          // Check for URI in tags like #EXT-X-KEY:METHOD=...,URI="..."
          if (trimmed.includes('URI="')) {
            const match = trimmed.match(/URI="([^"]+)"/);
            if (match) {
              const fullUri = match[1].startsWith('http') ? match[1] : new URL(match[1], basePath).href;
              const proxied = `/proxy/ts?url=${encodeURIComponent(fullUri)}&headers=${encodeURIComponent(JSON.stringify(upstreamHeaders))}`;
              line = line.replace(`URI="${match[1]}"`, `URI="${proxied}"`);
            }
          }
          rewrittenLines.push(line);
        } else {
          // This is a segment or sub-playlist URL
          let fullUrl;
          if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
            fullUrl = trimmed;
          } else if (trimmed.startsWith('/')) {
            fullUrl = `${targetUrlObj.protocol}//${targetUrlObj.host}${trimmed}`;
          } else {
            fullUrl = `${basePath}${trimmed}`;
          }

          const isPlaylist = expectVariantPlaylist ||
            ((fullUrl.includes('.m3u8') || fullUrl.includes('playlist')) && !fullUrl.includes('.ts') && !fullUrl.includes('.mp4') && !fullUrl.includes('.m4s'));
          expectVariantPlaylist = false;
          if (isPlaylist) {
            rewrittenLines.push(`/proxy/hls?url=${encodeURIComponent(fullUrl)}&headers=${encodeURIComponent(JSON.stringify(upstreamHeaders))}&swap=${encodeURIComponent(JSON.stringify(swapRule || {}))}`);
          } else {
            rewrittenLines.push(`/proxy/ts?url=${encodeURIComponent(fullUrl)}&headers=${encodeURIComponent(JSON.stringify(upstreamHeaders))}`);
          }
        }
      }

      const outputManifest = rewrittenLines.join('\n');
      res.writeHead(200, {
        'Content-Type': 'application/vnd.apple.mpegurl',
        'Cache-Control': 'no-cache, no-store, must-revalidate'
      });
      return res.end(outputManifest);
    }

    // ================= HLS PROXY: TS CHUNKS & AUDIO =================
    if (pathname === '/proxy/ts') {
      let targetUrl = parsedUrl.searchParams.get('url');
      if (!targetUrl) {
        res.writeHead(400);
        return res.end('Missing url parameter');
      }

      // Fix: if targetUrl is a JSON object string, extract the actual URL
      if (targetUrl.startsWith('{')) {
        try {
          const parsed = JSON.parse(targetUrl);
          targetUrl = parsed.url || targetUrl;
        } catch {}
      }

      // Validate URL
      try {
        new URL(targetUrl);
      } catch {
        res.writeHead(400);
        return res.end(`Invalid URL: ${targetUrl}`);
      }

      let upstreamHeaders = {};
      try {
        const h = parsedUrl.searchParams.get('headers');
        if (h) upstreamHeaders = JSON.parse(h);
      } catch {}

      const fetchHeaders = {
        'User-Agent': upstreamHeaders['User-Agent'] || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
        ...upstreamHeaders
      };

      if (req.headers.range) {
        fetchHeaders['Range'] = req.headers.range;
      }

      const upstreamRes = await fetch(targetUrl, { headers: fetchHeaders });
      if (!upstreamRes.ok) {
        res.writeHead(upstreamRes.status);
        return res.end(`Segment error: ${upstreamRes.status}`);
      }

      const responseHeaders = {
        'Content-Type': upstreamRes.headers.get('content-type') || 'video/mp2t',
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=3600'
      };

      if (upstreamRes.headers.get('content-range')) {
        responseHeaders['Content-Range'] = upstreamRes.headers.get('content-range');
      }
      if (upstreamRes.headers.get('content-length')) {
        responseHeaders['Content-Length'] = upstreamRes.headers.get('content-length');
      }

      res.writeHead(upstreamRes.status, responseHeaders);

      try {
        const reader = upstreamRes.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          res.write(value);
        }
      } catch {
        // Stream aborted or connection closed, safe to ignore
      }
      return res.end();
    }

    // ================= STATIC FILES =================
    if (pathname.startsWith('/posters/')) {
      const posterName = path.basename(pathname);
      const posterPath = path.join(POSTERS_DIR, posterName);
      if (fs.existsSync(posterPath)) {
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400' });
        return fs.createReadStream(posterPath).pipe(res);
      }
    }

    let reqPath = pathname === '/' ? '/index.html' : pathname;
    const safePath = path.normalize(path.join(PUBLIC_DIR, reqPath));

    if (!safePath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }

    if (fs.existsSync(safePath) && fs.statSync(safePath).isFile()) {
      const ext = path.extname(safePath).toLowerCase();
      const mime = MIME_TYPES[ext] || 'application/octet-stream';
      const isImg = ['.png', '.jpg', '.jpeg', '.webp', '.svg', '.ico'].includes(ext);
      const headers = {
        'Content-Type': mime,
        'Cache-Control': isImg ? 'public, max-age=604800' : 'no-cache, no-store, must-revalidate'
      };
      if (!isImg) {
        headers['Pragma'] = 'no-cache';
        headers['Expires'] = '0';
      }
      res.writeHead(200, headers);
      return fs.createReadStream(safePath).pipe(res);
    }

    const indexPath = path.join(PUBLIC_DIR, 'index.html');
    if (fs.existsSync(indexPath)) {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0'
      });
      return fs.createReadStream(indexPath).pipe(res);
    }

    res.writeHead(404);
    res.end('Not Found');
  } catch (err) {
    console.error(`[Server Error] ${pathname}:`, err);
    if (!res.headersSent) {
      sendJson(res, { error: err.message }, 500);
    }
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`====================================================`);
  console.log(`  Drama Live Web Player & Streaming Proxy Server`);
  console.log(`  Server running at: http://localhost:${PORT}`);
  console.log(`  Local Network:     http://127.0.0.1:${PORT}`);
  console.log(`====================================================`);
});
