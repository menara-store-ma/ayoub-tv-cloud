#!/usr/bin/env node
/**
 * Drama Live API Client & Extraction Engine (v13.0.3)
 * Full support for Live TV, Movies, Series, Radio, Redirects, and Double-Redirects.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Relax SSL certificate validation for IPTV servers with expired/self-signed certs
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Encryption parameters discovered from za.r (Zippi.java)
const AES_KEY = Buffer.from('0123456789abcdef', 'latin1');
const AES_IV = Buffer.from('fedcba9876543210', 'latin1');

// Official production API host endpoints
export const ENDPOINTS = {
  LIVE: 'http://live.eastgoessouth.online/api/live/livedrama/v13.0.0/',
  REDIRECT: 'http://redirect.eastgoessouth.online/redirect/',
  SPORT: 'http://sport.eastgoessouth.online/sport/',
  MAIN: 'http://main.eastgoessouth.online/api/live/livedrama/v13.0.0/',
  SHOWS: 'http://shows.eastgoessouth.online/search/v3/',
  LOGOS: 'http://logo.twoapistack.work/img/'
};

export const DEFAULT_FG_CODE = '202122';

/**
 * Encrypt payload using AES-128-CBC with PKCS5 padding
 */
export function encryptPayload(text) {
  const cipher = crypto.createCipheriv('aes-128-cbc', AES_KEY, AES_IV);
  let enc = cipher.update(text, 'utf8', 'base64');
  enc += cipher.final('base64');
  const ivB64 = AES_IV.toString('base64');
  return `${enc}:${ivB64}`;
}

/**
 * Decrypt server response string
 */
export function decryptResponse(cipherCombined) {
  if (!cipherCombined || typeof cipherCombined !== 'string') return null;
  const parts = cipherCombined.trim().split(':');
  if (parts.length < 2) return null;
  try {
    const encData = Buffer.from(parts[0], 'base64');
    const ivData = Buffer.from(parts[1], 'base64');
    const decipher = crypto.createDecipheriv('aes-128-cbc', AES_KEY, ivData);
    let dec = decipher.update(encData, null, 'utf8');
    dec += decipher.final('utf8');
    return dec;
  } catch (err) {
    return null;
  }
}

/**
 * Build standard Android client request payload (matches cb.a.a / RequestDataHelper)
 */
export function buildClientPayload(extra = {}, fgCode = DEFAULT_FG_CODE) {
  return {
    user_id: 'empty',
    device_id: 'empty',
    device_api: '34',
    version_name: '13.0.3',
    language: 'ar',
    timezone: 'Africa/Casablanca',
    device_type: 'phone',
    KEY_ACTIVATED_TYPE: fgCode,
    store: 'google',
    isStoreVersion: false,
    isPremium: false,
    isCoupon_active: false,
    hideAds: false,
    appCount: '{"firstOpen":1,"interCount":0,"rewardCount":0,"bannerCount":0}',
    mainServer: ENDPOINTS.MAIN,
    ...extra
  };
}

/**
 * Execute encrypted HTTP POST call to Drama Live API
 */
export async function callApi(url, payload) {
  const body = encryptPayload(JSON.stringify(payload));
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'User-Agent': 'Dalvik/2.1.0 (Linux; U; Android 14; Build/UP1A.231005.007)'
    },
    body: body
  });

  if (!res.ok) {
    throw new Error(`API HTTP Error: ${res.status} ${res.statusText} at ${url}`);
  }

  const rawText = await res.text();
  const decrypted = decryptResponse(rawText);
  if (!decrypted) {
    throw new Error(`Failed to decrypt response from ${url} (length: ${rawText.length})`);
  }

  return JSON.parse(decrypted);
}

/**
 * Fetch remote application settings
 */
export async function getSettings() {
  const payload = buildClientPayload();
  return await callApi(ENDPOINTS.MAIN + 'getSettings', payload);
}

/**
 * Fetch categories / topics (type can be 'tv' or 'radio')
 */
export async function getTopics(type = 'tv') {
  const payload = buildClientPayload({ type });
  const data = await callApi(ENDPOINTS.LIVE + 'getliveTopics', payload);
  return data.live_topics || [];
}

/**
 * Fetch channel list for a specific category
 */
export async function getChannelsByTopic(topicId, type = 'tv') {
  const payload = buildClientPayload({ type, topic: topicId });
  const data = await callApi(ENDPOINTS.LIVE + 'getLiveByTopic', payload);
  return data.live || [];
}

/**
 * Fetch detailed stream information for a channel
 */
export async function getLiveAllStreamsById(channelId) {
  const payload = buildClientPayload({ id: channelId });
  const data = await callApi(ENDPOINTS.LIVE + 'getLiveAllStreamsById', payload);
  return data.live || null;
}

/**
 * Resolve dynamic stream redirect
 */
export async function getLiveByRedirect(channelId, redirectUrl, agent = 'redirect') {
  const payload = buildClientPayload({
    id: channelId,
    url: redirectUrl,
    agent: agent
  });
  const data = await callApi(ENDPOINTS.REDIRECT + 'getLiveByRedirect', payload);
  return data.data || null;
}

/**
 * Resolve Double-Redirect (used by Moroccan national TV, EasyBroadcast tokens, etc.)
 * Matches db.f and db.g in the Android APK.
 */
export async function resolveDoubleRedirect(channelId, rawDescriptor) {
  let descriptorObj;
  try {
    descriptorObj = typeof rawDescriptor === 'string' ? JSON.parse(rawDescriptor) : rawDescriptor;
  } catch {
    return null;
  }

  if (!descriptorObj || !descriptorObj.url) return null;

  // Step 1: fetch target URL (e.g. token server)
  let rawData = "";
  try {
    const fetchHeaders = {
      'User-Agent': descriptorObj.headers?.['User-Agent'] || descriptorObj.agent || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
      ...(descriptorObj.headers || {})
    };
    const res = await fetch(descriptorObj.url, {
      method: descriptorObj.data && descriptorObj.data.trim() ? 'POST' : 'GET',
      headers: fetchHeaders,
      body: descriptorObj.data && descriptorObj.data.trim() ? descriptorObj.data : undefined
    });
    rawData = await res.text();

    if (descriptorObj.returnFrom && descriptorObj.returnTo) {
      const idx1 = rawData.indexOf(descriptorObj.returnFrom);
      const idx2 = rawData.indexOf(descriptorObj.returnTo, idx1);
      if (idx1 !== -1 && idx2 !== -1) {
        rawData = rawData.substring(idx1 + descriptorObj.returnFrom.length, idx2);
      }
    }
  } catch (err) {
    console.warn(`[DoubleRedirect] Step 1 fetch error for ${channelId}:`, err.message);
  }

  // Step 2: call getLiveByDoubleRedirect with the token/data
  try {
    const payload = buildClientPayload({
      id: channelId,
      url: typeof rawDescriptor === 'string' ? rawDescriptor : JSON.stringify(rawDescriptor),
      agent: "double_redirect",
      raw_data: rawData
    });
    const res = await callApi(ENDPOINTS.REDIRECT + "getLiveByDoubleRedirect", payload);
    if (res && res.data && res.data.url) {
      let resolvedObj;
      try {
        resolvedObj = JSON.parse(res.data.url);
      } catch {
        resolvedObj = { url: res.data.url };
      }
      return {
        url: resolvedObj.url,
        mediaType: resolvedObj.mediatype || 'hls',
        headers: resolvedObj.headers || (resolvedObj.agent ? { 'User-Agent': resolvedObj.agent } : {}),
        swap: resolvedObj.swap || null,
        acceptSSL: resolvedObj.acceptSSL === '1',
        raw: resolvedObj
      };
    }
  } catch (err) {
    console.warn(`[DoubleRedirect] Step 2 error for ${channelId}:`, err.message);
  }

  return null;
}

/**
 * Parse the compound backup streams field
 */
export function parseBackupStreams(backupStr) {
  if (!backupStr || typeof backupStr !== 'string') return [];
  const list = [];
  const items = backupStr.split(' -;- ');
  for (const item of items) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(' -- ');
    if (parts.length >= 2) {
      list.push({
        urlData: parts[0],
        agent: parts[1]
      });
    }
  }
  return list;
}

/**
 * Resolve complete playable streams list for a channel
 * Seamlessly handles redirect, double_redirect, advanced, embed players and direct HLS.
 */
export async function resolvePlayableStream(channelId) {
  const streamInfo = await getLiveAllStreamsById(channelId);
  if (!streamInfo) {
    throw new Error(`Channel ${channelId} not found or has no stream data`);
  }

  const streams = [];

  // Helper to process individual stream descriptor
  async function processDescriptor(rawUrl, rawAgent, label = 'سيرفر', outArray = streams) {
    if (!rawUrl) return;

    if (rawAgent === 'redirect') {
      try {
        const resolved = await getLiveByRedirect(channelId, rawUrl, rawAgent);
        if (resolved && resolved.url) {
          let resolvedObj;
          try {
            resolvedObj = JSON.parse(resolved.url);
          } catch {
            resolvedObj = { url: resolved.url };
          }
          if (resolvedObj && resolvedObj.url) {
            outArray.push({
              label,
              url: resolvedObj.url,
              mediaType: resolvedObj.mediatype || 'hls',
              headers: resolvedObj.headers || (resolvedObj.agent ? { 'User-Agent': resolvedObj.agent } : {}),
              swap: resolvedObj.swap || null,
              acceptSSL: resolvedObj.acceptSSL === '1'
            });
          }
        }
      } catch (err) {
        console.warn(`[DramaAPI] Redirect resolution failed for ${channelId}:`, err.message);
      }
    } else if (rawAgent === 'double_redirect') {
      try {
        const resolved = await resolveDoubleRedirect(channelId, rawUrl);
        if (resolved && resolved.url) {
          outArray.push({
            label: resolved.label || label,
            url: resolved.url,
            mediaType: resolved.mediaType || 'hls',
            headers: resolved.headers || {},
            swap: resolved.swap || null,
            acceptSSL: resolved.acceptSSL
          });
        }
      } catch (err) {
        console.warn(`[DramaAPI] Double-redirect resolution failed for ${channelId}:`, err.message);
      }
    } else {
      // Direct or embed stream
      let parsedUrl = rawUrl;
      let headers = {};
      let isEmbed = false;

      if (rawUrl.startsWith('{') && rawUrl.endsWith('}')) {
        try {
          const parsed = JSON.parse(rawUrl);
          parsedUrl = parsed.url || rawUrl;
          headers = parsed.headers || (parsed.agent ? { 'User-Agent': parsed.agent } : {});
        } catch {}
      }

      if (parsedUrl.includes('/e/') || parsedUrl.includes('ordernap.net') || parsedUrl.includes('quotarevival.net') || parsedUrl.includes('tossequip.net')) {
        isEmbed = true;
      }

      outArray.push({
        label,
        url: parsedUrl,
        mediaType: isEmbed ? 'embed' : 'hls',
        headers: Object.keys(headers).length > 0 ? headers : (rawAgent && rawAgent !== 'all_streams_redirect' && rawAgent !== 'advanced' ? { 'User-Agent': rawAgent } : {}),
        swap: null
      });
    }
  }

  // 1. Collect all descriptors to resolve in parallel
  const descriptors = [];
  if (streamInfo.url) {
    descriptors.push({ rawUrl: streamInfo.url, agent: streamInfo.agent, label: 'الرئيسي (FHD/HD)' });
  }

  if (streamInfo.backup) {
    const backups = parseBackupStreams(streamInfo.backup);
    let idx = 1;
    for (const b of backups) {
      descriptors.push({ rawUrl: b.urlData, agent: b.agent, label: `سيرفر بديل ${idx++}` });
    }
  }

  // Resolve all channel stream descriptors concurrently (high performance)
  const resolvedStreams = await Promise.allSettled(descriptors.map(async d => {
    const tempStreams = [];
    await processDescriptor(d.rawUrl, d.agent, d.label, tempStreams);
    return tempStreams;
  }));

  for (const r of resolvedStreams) {
    if (r.status === 'fulfilled' && Array.isArray(r.value)) {
      streams.push(...r.value);
    }
  }

  return {
    channel: {
      id: streamInfo.id_live || channelId,
      name: streamInfo.name,
      logo: streamInfo.img_url,
      type: streamInfo.type
    },
    streams
  };
}

/**
 * Fetch matches of the day with live status, scores, and channel IDs
 */
export async function getMatches() {
  const payload = buildClientPayload();
  const data = await callApi(ENDPOINTS.SPORT + 'getMatches', payload);
  return data.data || [];
}

/**
 * Search channels across topics (TV or Radio)
 */
export async function searchChannels(query, type = 'tv') {
  const topics = await getTopics(type);
  const results = [];
  const qLower = query.toLowerCase();

  const keyTopics = type === 'radio'
    ? topics.slice(0, 30).map(t => t.id_topic)
    : ['hot_now', 'bein_sport', 'live_matches', 'arabic_sport', 'art', 'osn', 'mbc', 'rotana', 'shahid', 'netflix', 'ar_7', '212', '20'];

  for (const t of keyTopics) {
    try {
      const channels = await getChannelsByTopic(t);
      for (const ch of channels) {
        if (ch.name && ch.name.toLowerCase().includes(qLower)) {
          if (!results.some(r => r.id_live === ch.id_live)) {
            results.push({ ...ch, topic_name: t });
          }
        }
      }
    } catch {}
  }
  return results;
}

// =====================================================
// SHOWS API (Movies & Series VOD)
// Endpoint: http://shows.eastgoessouth.online/search/v3/
// =====================================================

/**
 * Build payload for the Shows API (different from Live TV API)
 * Requires runCount in appCount JSON
 */
export function buildShowsPayload(extra = {}) {
  return {
    ...buildClientPayload(extra),
    appCount: JSON.stringify({ firstOpen: 1, interCount: 0, rewardCount: 0, bannerCount: 0, runCount: 1 })
  };
}

/**
 * Fetch all VOD categories (Movies & Series topics)
 * from http://shows.eastgoessouth.online/search/v3/getShowsTopics
 */
export async function getShowsTopics() {
  const payload = buildShowsPayload();
  const body = encryptPayload(JSON.stringify(payload));
  const res = await fetch(ENDPOINTS.SHOWS + 'getShowsTopics', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'User-Agent': 'Dalvik/2.1.0 (Linux; U; Android 14; Build/UP1A.231005.007)'
    },
    body
  });
  if (!res.ok) throw new Error(`getShowsTopics failed: ${res.status}`);
  const decrypted = decryptResponse(await res.text());
  if (!decrypted) throw new Error('Failed to decrypt getShowsTopics response');
  const parsed = JSON.parse(decrypted);
  return Array.isArray(parsed.data) ? parsed.data : [];
}

/**
 * Fetch movies or series for a specific topic with pagination
 * from http://shows.eastgoessouth.online/search/v3/getShowsPage
 */
export async function getShowsPage(topicId, page = 1) {
  const payload = buildShowsPayload({ id: topicId, page: parseInt(page, 10) || 1 });
  const body = encryptPayload(JSON.stringify(payload));
  const res = await fetch(ENDPOINTS.SHOWS + 'getShowsPage', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'User-Agent': 'Dalvik/2.1.0 (Linux; U; Android 14; Build/UP1A.231005.007)'
    },
    body
  });
  if (!res.ok) throw new Error(`getShowsPage failed: ${res.status}`);
  const decrypted = decryptResponse(await res.text());
  if (!decrypted) throw new Error('Failed to decrypt getShowsPage response');
  const parsed = JSON.parse(decrypted);
  return Array.isArray(parsed.data) ? parsed.data : [];
}

/**
 * Fetch episodes for a series (or stream descriptor for a movie)
 * from http://shows.eastgoessouth.online/search/v3/getShowEpisodes
 */
export async function getShowEpisodes(showId) {
  const payload = buildShowsPayload({ id: showId });
  const body = encryptPayload(JSON.stringify(payload));
  const res = await fetch(ENDPOINTS.SHOWS + 'getShowEpisodes', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'User-Agent': 'Dalvik/2.1.0 (Linux; U; Android 14; Build/UP1A.231005.007)'
    },
    body
  });
  if (!res.ok) throw new Error(`getShowEpisodes failed: ${res.status}`);
  const decrypted = decryptResponse(await res.text());
  if (!decrypted) throw new Error('Failed to decrypt getShowEpisodes response');
  const parsed = JSON.parse(decrypted);
  return Array.isArray(parsed.data) ? parsed.data : [];
}

function unpackDeanEdwards(packedStr) {
  const match = packedStr.match(/eval\(function\(p,a,c,k,e,[rd]\)\{.*return p\}\('(.*)',\s*(\d+),\s*(\d+),\s*'(.*)'\.split\('\|'\)/s);
  if (!match) return '';
  let [, p, a, c, k] = match;
  a = parseInt(a, 10);
  c = parseInt(c, 10);
  const keywords = k.split('|');
  const baseN = (val, radix) => {
    const chars = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
    let res = '';
    while (val > 0) {
      res = chars[val % radix] + res;
      val = Math.floor(val / radix);
    }
    return res || '0';
  };
  while (c--) {
    const key = baseN(c, a);
    const repl = keywords[c] || key;
    p = p.replace(new RegExp('\\b' + key + '\\b', 'g'), repl);
  }
  return p;
}

/**
 * Resolve direct media URL (.m3u8 or .mp4) from show streaming providers
 * Bypasses web players and extracts direct streams for ad-free native playback
 */
export async function resolveDirectMediaUrl(raw) {
  if (!raw) return null;
  let obj;
  try {
    obj = typeof raw === 'string' && raw.startsWith('{') ? JSON.parse(raw) : (typeof raw === 'object' ? raw : { url: raw });
  } catch {
    obj = { url: raw };
  }

  let targetUrl = obj.url || obj.iframe;
  if (targetUrl && targetUrl.includes('?url=')) {
    try {
      targetUrl = decodeURIComponent(targetUrl.split('?url=')[1]);
    } catch {}
  }
  if (!targetUrl) return null;

  // Direct media URL already
  if (targetUrl.includes('.m3u8') || targetUrl.includes('.mp4')) {
    return {
      url: targetUrl,
      mediaType: targetUrl.includes('.m3u8') ? 'hls' : 'mp4',
      headers: obj.headers || { Referer: targetUrl }
    };
  }

  // 1. Vidara Stream API -> returns JSON { streaming_url: "https://...master.m3u8..." }
  if (targetUrl.includes('vidara.to/api/stream')) {
    try {
      const filecode = obj.data?.filecode || (typeof obj.data === 'string' ? obj.data : null);
      const fc = typeof filecode === 'object' ? filecode.filecode : filecode;
      const res = await fetch('https://vidara.to/api/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Referer': 'https://vidara.to/',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        },
        body: JSON.stringify({ device: 'web', filecode: fc })
      });
      if (res.ok) {
        const j = await res.json();
        if (j.streaming_url) {
          return {
            url: j.streaming_url,
            mediaType: 'hls',
            headers: { Referer: 'https://vidara.to/' }
          };
        }
      }
    } catch {}
  }

  // 2. StreamHLS -> returns HTML containing direct master.m3u8
  if (targetUrl.includes('streamhls.to/dl')) {
    try {
      const formBody = typeof obj.data === 'string' ? obj.data : new URLSearchParams(obj.data || {}).toString();
      const res = await fetch(targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Referer': 'https://streamhls.to/',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        },
        body: formBody
      });
      if (res.ok) {
        const text = await res.text();
        const m = text.match(/https?:\/\/[^\s"',]+\.m3u8[^\s"',]*/);
        if (m) {
          return {
            url: m[0],
            mediaType: 'hls',
            headers: { Referer: 'https://streamhls.to/' }
          };
        }
      }
    } catch {}
  }

  // 3. Generic Embed Fetch & Unpack (Vidspeed, Vidoba, Anafast, Mp4plus, JWPlayer, etc.)
  try {
    const res = await fetch(targetUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Referer': obj.headers?.Referer || 'https://laaroza.lol/'
      }
    });
    if (!res.ok) return null;
    const text = await res.text();

    // Check packed JS first (Dean Edwards packer)
    const packedMatches = text.match(/eval\(function\(p,a,c,k,e,[rd]\)[\s\S]*?\.split\('\|'\)\)\)/g);
    if (packedMatches) {
      for (const p of packedMatches) {
        const unpacked = unpackDeanEdwards(p);
        const fileMatch = unpacked.match(/file\s*:\s*["']([^"']+)["']/i) || unpacked.match(/https?:\/\/[^\s"',]+\.(?:m3u8|mp4)[^\s"',]*/i);
        if (fileMatch) {
          const foundUrl = fileMatch[1] || fileMatch[0];
          if (!foundUrl.includes('hero.mp4') && !foundUrl.includes('/static/hero')) {
            return {
              url: foundUrl,
              mediaType: foundUrl.includes('.m3u8') ? 'hls' : 'mp4',
              headers: { Referer: targetUrl }
            };
          }
        }
      }
    }

    // Direct m3u8 or mp4 in HTML
    const directM3u8 = text.match(/https?:\/\/[^\s"',]+\.m3u8[^\s"',]*/i);
    if (directM3u8) {
      return {
        url: directM3u8[0],
        mediaType: 'hls',
        headers: { Referer: targetUrl }
      };
    }

    const directMp4 = text.match(/https?:\/\/[^\s"',]+\.mp4[^\s"',]*/i);
    if (directMp4 && !directMp4[0].includes('hero.mp4') && !directMp4[0].includes('/static/hero')) {
      return {
        url: directMp4[0],
        mediaType: 'mp4',
        headers: { Referer: targetUrl }
      };
    }
  } catch {}

  return null;
}

/**
 * Resolve streaming servers for a movie or episode
 * from http://shows.eastgoessouth.online/search/v3/analyzeSearchObject
 */
export async function resolveShowStream(showOrEpisodeId) {
  const payload = buildShowsPayload({ id: showOrEpisodeId });
  const body = encryptPayload(JSON.stringify(payload));
  const res = await fetch(ENDPOINTS.SHOWS + 'analyzeSearchObject', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'User-Agent': 'Dalvik/2.1.0 (Linux; U; Android 14; Build/UP1A.231005.007)'
    },
    body
  });
  if (!res.ok) throw new Error(`analyzeSearchObject failed: ${res.status}`);
  const decrypted = decryptResponse(await res.text());
  if (!decrypted) throw new Error('Failed to decrypt analyzeSearchObject response');
  const parsed = JSON.parse(decrypted);
  const data = Array.isArray(parsed.data) ? parsed.data : [];
  if (!data.length) {
    try {
      const episodes = await getShowEpisodes(showOrEpisodeId);
      if (episodes && episodes.length > 0) {
        for (const ep of episodes) {
          if (ep.id && ep.id !== showOrEpisodeId) {
            return await resolveShowStream(ep.id);
          }
        }
      }
    } catch {}
    throw new Error('لا تتوفر سيرفرات بث لهذا المحتوى حالياً');
  }

  const first = data[0];
  const streams = [];

  // Collect main and backup descriptors to resolve in parallel
  const descriptors = [];
  descriptors.push({ raw: first.id, agent: first.agent, label: 'السيرفر الرئيسي' });

  if (first.backup) {
    const parts = first.backup.split(' -;- ');
    let idx = 1;
    for (const p of parts.slice(0, 10)) {
      const sub = p.split(' -- ');
      if (sub[0] && sub[0].trim()) {
        descriptors.push({ raw: sub[0].trim(), agent: sub[1] || 'embed', label: `سيرفر بديل ${idx++}` });
      }
    }
  }

  // Resolve all stream descriptors concurrently for ultra-fast response
  const results = await Promise.allSettled(descriptors.map(async d => {
    try {
      const direct = await Promise.race([
        resolveDirectMediaUrl(d.raw),
        new Promise(r => setTimeout(() => r(null), 4500))
      ]);
      if (direct && direct.url) {
        return {
          label: `${d.label} (مباشر)`,
          url: direct.url,
          mediaType: direct.mediaType,
          headers: direct.headers || {},
          isDirect: true
        };
      }
    } catch {}
    return null;
  }));

  for (const r of results) {
    if (r.status === 'fulfilled' && r.value) {
      streams.push(r.value);
    }
  }

  // Ensure user always has servers: add embed backups if direct streams are low or missing
  function addEmbed(raw, label) {
    if (!raw) return;
    let obj;
    try {
      obj = typeof raw === 'string' && raw.startsWith('{') ? JSON.parse(raw) : { url: raw };
    } catch {
      obj = { url: raw };
    }
    let streamUrl = obj.iframe || obj.url;
    if (streamUrl && !streams.some(s => s.url === streamUrl)) {
      streams.push({
        label,
        url: streamUrl,
        mediaType: 'embed',
        headers: obj.headers || {},
        isDirect: false
      });
    }
  }

  if (!streams.length) {
    addEmbed(first.id, 'سيرفر بديل 1');
  }
  if (first.backup) {
    const parts = first.backup.split(' -;- ');
    let idx = streams.length + 1;
    for (const p of parts.slice(0, 5)) {
      const sub = p.split(' -- ');
      if (sub[0] && sub[0].trim()) {
        addEmbed(sub[0].trim(), `سيرفر بديل ${idx++}`);
      }
    }
  }

  return {
    show: {
      id: showOrEpisodeId,
      name: first.name || 'عرض'
    },
    streams
  };
}

/**
 * Search Movies & Series by keyword
 * @param {string} word - search keyword
 * @returns {Array} list of shows [{id, name, image}]
 */
export async function searchShows(word) {
  const payload = buildShowsPayload({ word });
  const body = encryptPayload(JSON.stringify(payload));
  const res = await fetch(ENDPOINTS.SHOWS + 'searchShows', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'User-Agent': 'Dalvik/2.1.0 (Linux; U; Android 14; Build/UP1A.231005.007)'
    },
    body
  });
  const rawText = await res.text();
  const decrypted = decryptResponse(rawText);
  if (!decrypted) throw new Error('Failed to decrypt shows response');
  const parsed = JSON.parse(decrypted);
  return Array.isArray(parsed.data) ? parsed.data : [];
}

/**
 * Get the watch URL for a show item
 * The id format is: "provider/path" (e.g. "cima4u/...", "Laroza/...", "Fasel/...")
 * Returns the web URL to open in an iframe or new tab
 */
export function getShowWebUrl(showId) {
  if (!showId) return null;
  const parts = showId.split('/');
  const provider = parts[0];

  const PROVIDER_BASES = {
    cima4u: 'https://cima4u.art/',
    Laroza: 'https://laroza.net/',
    Fasel: 'https://faselhd.ac/',
    fasel: 'https://faselhd.ac/',
  };

  const base = PROVIDER_BASES[provider];
  if (!base) {
    // Unknown provider - try constructing a URL anyway
    return `https://${provider}.com/${parts.slice(1).join('/')}`;
  }
  const path = parts.slice(1).join('/');
  return base + path;
}

/**
 * Get popular/trending shows for movies or series section
 * Returns shows for common popular search terms
 */
export async function getTrendingShows(type = 'movies') {
  const MOVIE_TERMS = ['فيلم', 'movie', 'film', 'cinema'];
  const SERIES_TERMS = ['مسلسل', 'series', 'drama', 'episode'];
  const RADIO_TERMS = ['راديو', 'radio', 'اذاعة', 'music'];

  let terms;
  if (type === 'movies') terms = MOVIE_TERMS;
  else if (type === 'series') terms = SERIES_TERMS;
  else if (type === 'radio') terms = RADIO_TERMS;
  else terms = MOVIE_TERMS;

  const results = [];
  const seen = new Set();

  for (const term of terms.slice(0, 2)) {
    try {
      const items = await searchShows(term);
      for (const item of items) {
        if (!seen.has(item.id)) {
          seen.add(item.id);
          results.push(item);
        }
      }
    } catch {}
  }

  return results;
}

/**
 * Generate M3U IPTV Playlist
 */
export async function generateM3U(outputPath, proxyBaseUrl = null) {
  const topics = await getTopics('tv');
  const lines = ['#EXTM3U name="Drama Live IPTV"'];

  const selectedTopics = topics.slice(0, 35);
  for (const t of selectedTopics) {
    try {
      const channels = await getChannelsByTopic(t.id_topic);
      for (const ch of channels) {
        const logo = ch.img_url || '';
        const group = t.name_topic || 'عام';
        lines.push(`#EXTINF:-1 tvg-id="${ch.id_live}" tvg-name="${ch.name}" tvg-logo="${logo}" group-title="${group}",${ch.name}`);
        lines.push(proxyBaseUrl ? `${proxyBaseUrl}/stream/${ch.id_live}.m3u8` : `http://127.0.0.1:3300/stream/${ch.id_live}.m3u8`);
      }
    } catch {}
  }

  fs.writeFileSync(outputPath, lines.join('\n'), 'utf8');
}
