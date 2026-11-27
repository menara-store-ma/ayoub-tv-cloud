/**
 * أيوب تي في — Ayoub TV (Master Web Player)
 * Sections:
 * 1. ⚽ مباريات اليوم: Today's Matches Grid (Default Landing)
 * 2. 📺 قنوات: Live TV Channels
 * 3. 🎬 أفلام: Movies with Direct Native Playback (No ads)
 * 4. 🎭 مسلسلات: Series with Seasons/Episodes browser & Direct Native Playback (No ads)
 * 5. 📻 راديو: 200+ Live Radio Stations
 */

/* ── Global State ── */
let state = {
  section: 'matches',  // 'matches' | 'tv' | 'movies' | 'series' | 'radio'
  topics: [],
  topicId: null,
  items: [],
  activeItem: null,
  currentSeries: null,
  seriesEpisodes: [],
  streamData: null,
  streamIndex: 0,
  matches: [],
  favorites: JSON.parse(localStorage.getItem('drama_favs_master') || '[]'),
  showFavs: false,
  hls: null,
  history: []          // Navigation history stack for seamless Back button
};

let streamWatchdog = null;

/* ── DOM References ── */
const $ = id => document.getElementById(id);
const videoEl         = $('videoPlayer');
const playerSection   = $('playerSection');
const playerOverlay   = $('playerOverlay');
const playerLoader    = $('playerLoader');
const loaderStatus    = $('loaderStatus');
const channelInfoBar  = $('channelInfoBar');
const currentLogo     = $('currentLogo');
const currentName     = $('currentName');
const currentStatus   = $('currentStatus');
const serverChips     = $('serverChips');
const sidebarEl       = document.querySelector('.sidebar');
const categoriesEl    = $('categoriesContainer');
const categoryTitle   = $('categoryTitle');
const channelsCount   = $('channelsCount');
const channelsGrid    = $('channelsGrid');
const backBtn         = $('backBtn');
const searchInput     = $('searchInput');
const favBtn          = $('favBtn');
const favCount        = $('favCount');
const sidebarLabel    = $('sidebarSectionLabel');

const brandBtn          = $('brandBtn');
const playerWrap        = $('playerWrap');
const playerLockOverlay = $('playerLockOverlay');
const unlockPlayerBtn   = $('unlockPlayerBtn');
const lockPlayerBtn     = $('lockPlayerBtn');
const rewind15Btn       = $('rewind15Btn');
const forward15Btn      = $('forward15Btn');
const cinemaToggleBtn   = $('cinemaToggleBtn');
const reloadPlayerBtn   = $('reloadPlayerBtn');
const cinemaOverlay     = $('cinemaOverlay');

/* ── Section Configuration ── */
const SECTION_LABELS = {
  matches: 'مباريات اليوم',
  tv: 'قنوات التلفزيون',
  movies: 'تصنيفات الأفلام',
  series: 'تصنيفات المسلسلات',
  radio: 'محطات الراديو'
};

const SECTION_DEFAULTS = {
  tv: 'hot_now',
  movies: 'most_watched',
  series: 'most_watched',
  radio: 'hot_now'
};

/* ─────────────────────────────────────────────
   INITIALIZATION
───────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', () => {
  updateFavCount();
  setupSectionNav();
  setupSearch();
  setupFavBtn();
  setupBackBtn();
  setupClosePlayerBtn();
  setupBrandClick();
  setupPlayerTools();
  setupVideoEvents();
  loadSection('matches');
});

/* ─────────────────────────────────────────────
   VIDEO EVENTS & WATCHDOG (Auto-failover)
───────────────────────────────────────────── */
function setupVideoEvents() {
  videoEl.addEventListener('playing', () => {
    clearStreamWatchdog();
    playerLoader.style.display = 'none';
  });

  videoEl.addEventListener('canplay', () => {
    clearStreamWatchdog();
    playerLoader.style.display = 'none';
  });
}

function startStreamWatchdog() {
  clearStreamWatchdog();
  // 12 seconds timeout: if server doesn't respond or play, switch to next server
  streamWatchdog = setTimeout(() => {
    console.warn('[Player] Connection timeout (12s) - switching server automatically');
    tryFallbackStream();
  }, 12000);
}

function clearStreamWatchdog() {
  if (streamWatchdog) {
    clearTimeout(streamWatchdog);
    streamWatchdog = null;
  }
}

/* ─────────────────────────────────────────────
   NAVIGATION HISTORY ENGINE (Back & Brand Home)
───────────────────────────────────────────── */
function pushHistory() {
  state.history.push({
    section: state.section,
    topicId: state.topicId,
    title: categoryTitle.textContent,
    items: [...state.items],
    currentSeries: state.currentSeries,
    showFavs: state.showFavs,
    searchQuery: searchInput.value
  });
  updateBackButton();
}

function goBack() {
  stopPlayer();

  if (!state.history.length) {
    if (state.currentSeries) {
      state.currentSeries = null;
      renderShowsGrid(state.items);
      const topicObj = state.topics.find(t => t.id_topic === state.topicId);
      categoryTitle.textContent = topicObj?.name_topic || 'المسلسلات';
    } else if (state.section !== 'matches') {
      loadSection('matches');
    }
    updateBackButton();
    return;
  }

  const prev = state.history.pop();
  state.currentSeries = prev.currentSeries;
  state.showFavs = prev.showFavs;
  state.section = prev.section;
  state.topicId = prev.topicId;
  state.items = prev.items;
  categoryTitle.textContent = prev.title;
  searchInput.value = prev.searchQuery || '';

  // Sync nav tab active state
  document.querySelectorAll('.section-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.section === prev.section);
  });

  // Sync categories active state
  document.querySelectorAll('.category-btn').forEach(b => {
    b.classList.toggle('active', b.textContent === prev.title);
  });

  if (prev.section === 'matches') {
    sidebarEl.style.display = 'none';
    renderMatchesGrid(state.matches);
  } else if (prev.currentSeries) {
    sidebarEl.style.display = 'flex';
    openSeriesEpisodes(prev.currentSeries, false);
  } else if (prev.showFavs) {
    sidebarEl.style.display = 'flex';
    renderFavsList();
  } else if (prev.section === 'movies' || prev.section === 'series') {
    sidebarEl.style.display = 'flex';
    renderShowsGrid(prev.items);
  } else {
    sidebarEl.style.display = 'flex';
    renderChannelsGrid(prev.items);
  }

  updateBackButton();
}

function updateBackButton() {
  backBtn.style.display = (state.history.length > 0 || state.currentSeries) ? 'inline-block' : 'none';
}

function setupBackBtn() {
  backBtn.addEventListener('click', goBack);
}

function setupBrandClick() {
  document.querySelector('.topbar-brand')?.addEventListener('click', () => {
    stopPlayer();
    state.history = [];
    state.currentSeries = null;
    state.showFavs = false;
    favBtn.classList.remove('active');
    searchInput.value = '';

    document.querySelectorAll('.section-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.section === 'matches');
    });

    loadSection('matches');
  });
}

/* ─────────────────────────────────────────────
   PLAYER TOOLS: LOCK, SEEK, CINEMA, RELOAD
───────────────────────────────────────────── */
let isScreenLocked = false;

function setScreenLock(locked) {
  isScreenLocked = locked;
  if (!playerLockOverlay) return;
  if (locked) {
    playerLockOverlay.style.display = 'flex';
    if (videoEl) videoEl.controls = false;
    if (lockPlayerBtn) {
      lockPlayerBtn.classList.add('active');
      lockPlayerBtn.textContent = '🔒 الشاشة مقفلة';
    }
  } else {
    playerLockOverlay.style.display = 'none';
    if (videoEl) videoEl.controls = true;
    if (lockPlayerBtn) {
      lockPlayerBtn.classList.remove('active');
      lockPlayerBtn.textContent = '🔒 قفل الشاشة';
    }
  }
}

function setupPlayerTools() {
  if (rewind15Btn) {
    rewind15Btn.addEventListener('click', () => {
      if (videoEl && !isNaN(videoEl.currentTime)) {
        videoEl.currentTime = Math.max(0, videoEl.currentTime - 15);
      }
    });
  }

  if (forward15Btn) {
    forward15Btn.addEventListener('click', () => {
      if (videoEl && !isNaN(videoEl.currentTime)) {
        const maxDur = isFinite(videoEl.duration) ? videoEl.duration : videoEl.currentTime + 15;
        videoEl.currentTime = Math.min(maxDur, videoEl.currentTime + 15);
      }
    });
  }

  if (lockPlayerBtn) {
    lockPlayerBtn.addEventListener('click', () => setScreenLock(true));
  }

  if (unlockPlayerBtn) {
    unlockPlayerBtn.addEventListener('click', () => setScreenLock(false));
  }

  if (playerLockOverlay) {
    playerLockOverlay.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (unlockPlayerBtn) {
        unlockPlayerBtn.style.transform = 'scale(1.15)';
        setTimeout(() => { if (unlockPlayerBtn) unlockPlayerBtn.style.transform = ''; }, 300);
      }
    });
  }

  if (cinemaToggleBtn) {
    cinemaToggleBtn.addEventListener('click', () => {
      document.body.classList.toggle('cinema-mode');
      const isCinema = document.body.classList.contains('cinema-mode');
      cinemaToggleBtn.classList.toggle('active', isCinema);
      cinemaToggleBtn.innerHTML = isCinema ? '💡 تشغيل الإضاءة' : '💡 إغلاق الإضاءة';
    });
  }

  if (cinemaOverlay) {
    cinemaOverlay.addEventListener('click', () => {
      document.body.classList.remove('cinema-mode');
      if (cinemaToggleBtn) {
        cinemaToggleBtn.classList.remove('active');
        cinemaToggleBtn.innerHTML = '💡 إغلاق الإضاءة';
      }
    });
  }

  if (reloadPlayerBtn) {
    reloadPlayerBtn.addEventListener('click', () => {
      if (state.streamData?.streams?.length) {
        playStreamByIndex(state.streamIndex || 0);
      }
    });
  }
}

/* ─────────────────────────────────────────────
   STOP & RESET PLAYER ENGINE
───────────────────────────────────────────── */
function stopPlayer() {
  clearStreamWatchdog();
  setScreenLock(false);
  document.body.classList.remove('cinema-mode');
  if (cinemaToggleBtn) {
    cinemaToggleBtn.classList.remove('active');
    cinemaToggleBtn.innerHTML = '💡 إغلاق الإضاءة';
  }

  clearStreamWatchdog();
  if (state.hls) {
    try {
      state.hls.destroy();
    } catch {}
    state.hls = null;
  }

  try {
    videoEl.pause();
    videoEl.onerror = null;
    videoEl.removeAttribute('src');
  } catch {}

  playerSection.style.display = 'none';
  playerLoader.style.display = 'none';
  if (loaderStatus) loaderStatus.textContent = '';
  state.activeItem = null;
  state.streamData = null;

  document.querySelectorAll('.channel-card, .movie-card, .episode-card').forEach(c => c.classList.remove('active'));
}

function setupClosePlayerBtn() {
  const closeBtn = $('closePlayerBtn');
  if (closeBtn) {
    closeBtn.addEventListener('click', stopPlayer);
  }
}

/* ─────────────────────────────────────────────
   SECTION NAVIGATION
───────────────────────────────────────────── */
function setupSectionNav() {
  document.querySelectorAll('.section-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const sec = btn.dataset.section;
      if (state.section === sec && !state.showFavs && !state.currentSeries) return;

      pushHistory();
      stopPlayer();

      document.querySelectorAll('.section-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');

      state.showFavs = false;
      state.currentSeries = null;
      favBtn.classList.remove('active');
      searchInput.value = '';

      loadSection(sec);
    });
  });
}

async function loadSection(section) {
  state.section = section;
  state.currentSeries = null;
  updateBackButton();
  sidebarLabel.textContent = SECTION_LABELS[section] || 'التصنيفات';

  const SEARCH_PLACEHOLDERS = {
    matches: '🔍 ابحث في مباريات اليوم (فريق، دوري، معلق)...',
    tv: '🔍 ابحث في قنوات التلفزيون فقط...',
    movies: '🔍 ابحث في الأفلام فقط...',
    series: '🔍 ابحث في المسلسلات فقط...',
    radio: '🔍 ابحث في محطات الراديو فقط...'
  };
  if (searchInput) {
    searchInput.placeholder = SEARCH_PLACEHOLDERS[section] || '🔍 ابحث...';
    searchInput.value = '';
  }

  if (section === 'matches') {
    sidebarEl.style.display = 'none';
    loadMatchesView();
    return;
  } else {
    sidebarEl.style.display = 'flex';
  }

  categoriesEl.innerHTML = '<div class="spinner-sm"></div>';
  channelsGrid.innerHTML = '<div class="spinner" style="margin:40px auto; grid-column:1/-1;"></div>';

  try {
    const res = await fetch(`/api/topics?section=${section}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.topics = await res.json();

    if (!state.topics.length) {
      categoriesEl.innerHTML = '<p style="color:var(--text-muted);padding:12px;font-size:12px;">لا توجد تصنيفات</p>';
      channelsGrid.innerHTML = '<div class="empty-state"><span>😕</span><p>لا يوجد محتوى متاح</p></div>';
      return;
    }

    const defaultId = SECTION_DEFAULTS[section];
    const hasDefault = state.topics.some(t => t.id_topic === defaultId);
    state.topicId = hasDefault ? defaultId : state.topics[0].id_topic;

    renderCategories();
    await loadContent(state.topicId);
  } catch (err) {
    console.error('loadSection error:', err);
    categoriesEl.innerHTML = `<p style="color:var(--text-muted);padding:12px;font-size:12px;">خطأ: ${err.message}</p>`;
  }
}

/* ─────────────────────────────────────────────
   CATEGORIES SIDEBAR
───────────────────────────────────────────── */
function renderCategories() {
  categoriesEl.innerHTML = '';
  state.topics.forEach(topic => {
    const btn = document.createElement('button');
    btn.className = 'category-btn' + (topic.id_topic === state.topicId ? ' active' : '');
    btn.textContent = topic.name_topic;
    btn.title = topic.name_topic;
    btn.addEventListener('click', () => {
      pushHistory();
      stopPlayer();

      state.showFavs = false;
      state.currentSeries = null;
      favBtn.classList.remove('active');

      document.querySelectorAll('.category-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');

      state.topicId = topic.id_topic;
      loadContent(topic.id_topic);
    });
    categoriesEl.appendChild(btn);
  });
}

/* ─────────────────────────────────────────────
   LOAD CONTENT
───────────────────────────────────────────── */
async function loadContent(topicId, page = 1) {
  channelsGrid.innerHTML = '<div class="spinner" style="margin:40px auto; grid-column:1/-1;"></div>';
  const topicObj = state.topics.find(t => t.id_topic === topicId);
  categoryTitle.textContent = topicObj?.name_topic || topicId;

  try {
    if (state.section === 'movies' || state.section === 'series') {
      const res = await fetch(`/api/shows/page/${encodeURIComponent(topicId)}?page=${page}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      state.items = await res.json();
      renderShowsGrid(state.items);
    } else {
      const res = await fetch(`/api/channels/${encodeURIComponent(topicId)}?section=${state.section}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      state.items = await res.json();
      renderChannelsGrid(state.items);
    }
  } catch (err) {
    channelsGrid.innerHTML = `<div class="empty-state"><span>⚠️</span><p>تعذر تحميل المحتوى: ${err.message}</p></div>`;
  }
}

/* ─────────────────────────────────────────────
   RENDER CHANNELS / RADIO (Tile View)
───────────────────────────────────────────── */
function renderChannelsGrid(list) {
  channelsGrid.className = 'channels-grid channels-view';
  channelsGrid.innerHTML = '';
  const typeLabel = state.section === 'radio' ? 'إذاعة' : 'قناة';
  channelsCount.textContent = `${list.length} ${typeLabel}`;

  if (!list.length) {
    channelsGrid.innerHTML = '<div class="empty-state"><span>📭</span><p>لا توجد قنوات في هذا التصنيف</p></div>';
    return;
  }

  list.forEach(ch => {
    const card = document.createElement('div');
    card.className = 'channel-card' + (state.activeItem?.id_live === ch.id_live ? ' active' : '');
    const isFav = state.favorites.some(f => f.id === ch.id_live);

    const favBtnEl = document.createElement('button');
    favBtnEl.className = 'fav-btn' + (isFav ? ' is-fav' : '');
    favBtnEl.textContent = '⭐';
    favBtnEl.title = 'أضف للمفضلة';
    favBtnEl.addEventListener('click', e => {
      e.stopPropagation();
      toggleFav({ id: ch.id_live, name: ch.name, image: ch.img_url, section: state.section, raw: ch });
      favBtnEl.classList.toggle('is-fav', state.favorites.some(f => f.id === ch.id_live));
    });
    card.appendChild(favBtnEl);

    const logoWrap = document.createElement('div');
    logoWrap.className = 'ch-logo-wrap';

    const logoImg = document.createElement('img');
    logoImg.className = 'ch-logo';
    logoImg.alt = ch.name;
    logoImg.loading = 'lazy';
    logoImg.src = ch.img_url || '';
    logoImg.onerror = () => {
      logoImg.onerror = null;
      logoImg.src = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="54" height="54"><rect width="54" height="54" rx="8" fill="%23222738"/><text x="27" y="34" font-size="22" text-anchor="middle" fill="%23828da0">📺</text></svg>';
    };
    logoWrap.appendChild(logoImg);
    card.appendChild(logoWrap);

    const nameEl = document.createElement('span');
    nameEl.className = 'ch-name';
    nameEl.textContent = ch.name;
    nameEl.title = ch.name;
    card.appendChild(nameEl);

    card.addEventListener('click', () => {
      document.querySelectorAll('.channel-card, .movie-card').forEach(c => c.classList.remove('active'));
      card.classList.add('active');
      playChannel(ch);
    });

    channelsGrid.appendChild(card);
  });
}

/* ─────────────────────────────────────────────
   RENDER MOVIES & SERIES (Poster View)
───────────────────────────────────────────── */
function renderShowsGrid(list) {
  channelsGrid.className = 'channels-grid shows-view';
  channelsGrid.innerHTML = '';
  const typeLabel = state.section === 'movies' ? 'فيلم' : 'مسلسل';
  channelsCount.textContent = `${list.length} ${typeLabel}`;

  if (!list.length) {
    channelsGrid.innerHTML = '<div class="empty-state"><span>🎬</span><p>لا توجد عناصر في هذا التصنيف</p></div>';
    return;
  }

  list.forEach(item => {
    const card = document.createElement('div');
    card.className = 'movie-card' + (state.activeItem?.id === item.id ? ' active' : '');
    const isFav = state.favorites.some(f => f.id === item.id);
    const badgeText = state.section === 'movies' ? 'فيلم' : 'مسلسل';

    const posterWrap = document.createElement('div');
    posterWrap.className = 'movie-poster-wrap';

    const badge = document.createElement('span');
    badge.className = 'movie-type-badge';
    badge.textContent = badgeText;
    posterWrap.appendChild(badge);

    const favBtnEl = document.createElement('button');
    favBtnEl.className = 'fav-btn' + (isFav ? ' is-fav' : '');
    favBtnEl.textContent = '⭐';
    favBtnEl.title = 'أضف للمفضلة';
    favBtnEl.addEventListener('click', e => {
      e.stopPropagation();
      toggleFav({ id: item.id, name: item.name, image: item.image, section: state.section, raw: item });
      favBtnEl.classList.toggle('is-fav', state.favorites.some(f => f.id === item.id));
    });
    posterWrap.appendChild(favBtnEl);

    const posterImg = document.createElement('img');
    posterImg.className = 'movie-poster';
    posterImg.alt = item.name;
    posterImg.loading = 'lazy';
    posterImg.src = item.image || '';
    posterImg.onerror = () => {
      posterImg.onerror = null;
      posterImg.src = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="150" height="200"><rect width="150" height="200" fill="%23181c28"/><text x="75" y="105" font-size="32" text-anchor="middle" fill="%23828da0">🎬</text></svg>';
    };
    posterWrap.appendChild(posterImg);

    const playOverlay = document.createElement('div');
    playOverlay.className = 'movie-overlay-play';
    playOverlay.textContent = '▶';
    posterWrap.appendChild(playOverlay);

    card.appendChild(posterWrap);

    const infoWrap = document.createElement('div');
    infoWrap.className = 'movie-info';

    const titleEl = document.createElement('span');
    titleEl.className = 'movie-title';
    titleEl.textContent = item.name;
    titleEl.title = item.name;
    infoWrap.appendChild(titleEl);

    if (item.year || item.duration) {
      const metaEl = document.createElement('div');
      metaEl.style.fontSize = '11px';
      metaEl.style.color = 'var(--text-muted)';
      metaEl.style.marginTop = '3px';
      metaEl.textContent = [item.year, item.duration].filter(Boolean).join(' • ');
      infoWrap.appendChild(metaEl);
    }

    card.appendChild(infoWrap);

    card.addEventListener('click', async () => {
      document.querySelectorAll('.channel-card, .movie-card').forEach(c => c.classList.remove('active'));
      card.classList.add('active');

      if (state.section === 'series') {
        openSeriesEpisodes(item, true);
        return;
      }

      if (item.id && (item.id.startsWith('ayoubm_') || item.isMovie)) {
        playMovie(item);
        return;
      }

      // Check if item in Search is actually a series with episodes
      try {
        const res = await fetch(`/api/shows/episodes/${encodeURIComponent(item.id)}`);
        if (res.ok) {
          const episodes = await res.json();
          if (episodes && (episodes.length > 1 || (episodes.length === 1 && episodes[0].name !== 'stream'))) {
            openSeriesEpisodes(item, true);
            return;
          }
        }
      } catch {}

      playMovie(item);
    });

    channelsGrid.appendChild(card);
  });

  // Load More Button for Movies
  if (state.section === 'movies' && list.length >= 24) {
    const loadMoreBtn = document.createElement('button');
    loadMoreBtn.className = 'tool-btn';
    loadMoreBtn.style.gridColumn = '1 / -1';
    loadMoreBtn.style.margin = '20px auto';
    loadMoreBtn.style.padding = '10px 28px';
    loadMoreBtn.style.fontSize = '14px';
    loadMoreBtn.style.background = 'var(--accent)';
    loadMoreBtn.style.color = '#fff';
    loadMoreBtn.textContent = '📥 عرض المزيد من الأفلام...';
    let currentPage = state.showsPage || 1;
    loadMoreBtn.addEventListener('click', async () => {
      currentPage++;
      state.showsPage = currentPage;
      loadMoreBtn.textContent = 'جارِ التحميل...';
      try {
        const res = await fetch(`/api/shows/page/${encodeURIComponent(state.topicId)}?page=${currentPage}`);
        if (res.ok) {
          const nextItems = await res.json();
          if (nextItems && nextItems.length) {
            state.items = [...state.items, ...nextItems];
            renderShowsGrid(state.items);
          } else {
            loadMoreBtn.remove();
          }
        }
      } catch {
        loadMoreBtn.textContent = 'تعذر تحميل المزيد';
      }
    });
    channelsGrid.appendChild(loadMoreBtn);
  }
}

/* ─────────────────────────────────────────────
   SERIES EPISODES BROWSER
───────────────────────────────────────────── */
async function openSeriesEpisodes(series, shouldPush = true) {
  if (shouldPush) pushHistory();

  state.currentSeries = series;
  updateBackButton();
  if (searchInput) {
    searchInput.placeholder = `🔍 ابحث في حلقات ${series.name}...`;
    searchInput.value = '';
  }
  categoryTitle.textContent = series.name;
  channelsGrid.className = 'channels-grid shows-view';
  channelsGrid.innerHTML = '<div class="spinner" style="margin:40px auto; grid-column:1/-1;"></div>';

  try {
    const res = await fetch(`/api/shows/episodes/${encodeURIComponent(series.id)}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const episodes = await res.json();
    state.seriesEpisodes = episodes;

    channelsCount.textContent = `${episodes.length} حلقة`;
    renderEpisodesCards(episodes, series);
  } catch (err) {
    channelsGrid.innerHTML = `<div class="empty-state"><span>⚠️</span><p>تعذر جلب حلقات المسلسل: ${err.message}</p></div>`;
  }
}

function renderEpisodesCards(episodes, series) {
  channelsGrid.innerHTML = '';

  const hero = document.createElement('div');
  hero.className = 'series-hero-wrap';
  hero.innerHTML = `
    <img class="series-hero-img" src="${series.image || ''}" alt="" onerror="this.style.display='none'">
    <div class="series-hero-info">
      <h3>${series.name}</h3>
      <p>مشاهدة مباشرة بدون إعلانات مع سيرفرات فائقة السرعة</p>
    </div>
  `;
  channelsGrid.appendChild(hero);

  if (!episodes.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.innerHTML = '<span>🎬</span><p>لم يتم العثور على حلقات مطابقة</p>';
    channelsGrid.appendChild(empty);
    return;
  }

  episodes.forEach((ep) => {
    const epCard = document.createElement('div');
    epCard.className = 'episode-card' + (state.activeItem?.id === ep.id ? ' active' : '');
    const displayLabel = ep.name === 'stream' ? 'مشاهدة المسلسل' : ep.name.replace(/_/g, ' ');

    epCard.innerHTML = `<span>▶</span> <span>${displayLabel}</span>`;

    epCard.addEventListener('click', () => {
      document.querySelectorAll('.episode-card').forEach(e => e.classList.remove('active'));
      epCard.classList.add('active');
      playEpisode(ep, series);
    });

    channelsGrid.appendChild(epCard);
  });
}

/* ─────────────────────────────────────────────
   MATCHES VIEW (Dedicated Section)
───────────────────────────────────────────── */
async function loadMatchesView() {
  categoryTitle.textContent = 'جدول مباريات اليوم';
  channelsGrid.className = 'channels-grid matches-view';
  channelsGrid.innerHTML = '<div class="spinner" style="margin:40px auto; grid-column:1/-1;"></div>';

  try {
    const res = await fetch('/api/matches');
    state.matches = await res.json();
    renderMatchesGrid(state.matches);
  } catch (err) {
    channelsGrid.innerHTML = `<div class="empty-state"><span>⚽</span><p>لا توجد مباريات مسجلة لليوم حالياً</p></div>`;
  }
}

function renderMatchesGrid(matches) {
  channelsGrid.innerHTML = '';
  channelsCount.textContent = `${matches.length} مباراة`;

  if (!matches || !matches.length) {
    channelsGrid.innerHTML = '<div class="empty-state"><span>⚽</span><p>لا توجد مباريات مسجلة اليوم</p></div>';
    return;
  }

  matches.forEach(m => {
    const card = document.createElement('div');
    card.className = 'match-card';
    const isLive = m.date && m.date.includes('مباشر');
    const score = (m.firstTeamScore && m.secondTeamScore) ? `${m.firstTeamScore} - ${m.secondTeamScore}` : 'VS';

    card.innerHTML = `
      <div class="match-header-row">
        <span class="match-league" title="${m.topic || ''}">${m.topic || m.title || 'دوري'}</span>
        <span class="match-status-pill ${isLive ? 'live' : ''}">${isLive ? '● مباشر الآن' : (m.date || 'اليوم')}</span>
      </div>
      <div class="match-teams-row">
        <div class="match-team">
          <img class="match-team-logo" src="${m.firstTeamImage || ''}" onerror="this.style.display='none'">
          <span class="match-team-name" title="${m.firstTeam}">${m.firstTeam}</span>
        </div>
        <div class="match-score-badge">${score}</div>
        <div class="match-team">
          <img class="match-team-logo" src="${m.secondtTeamImage || ''}" onerror="this.style.display='none'">
          <span class="match-team-name" title="${m.secondtTeam}">${m.secondtTeam}</span>
        </div>
      </div>
      <div class="match-footer-row">
        <span>${m.channel ? '📺 متوفر البث المباشر' : ''}</span>
        <button class="btn-watch-match">شاهد المباراة ▶</button>
      </div>
    `;

    card.addEventListener('click', () => {
      if (m.channel) {
        playChannel({
          id_live: m.channel,
          name: `${m.firstTeam} vs ${m.secondtTeam}`,
          img_url: m.firstTeamImage || ''
        });
      } else {
        if (loaderStatus) loaderStatus.textContent = 'البث غير متاح لهذه المباراة حالياً.';
      }
    });

    channelsGrid.appendChild(card);
  });
}

/* ─────────────────────────────────────────────
   PLAYBACK ENGINE (Native Player First - No Ads!)
───────────────────────────────────────────── */
async function playMovie(movie) {
  state.activeItem = movie;
  playerSection.style.display = 'block';
  playerOverlay.style.display = 'none';
  playerLoader.style.display = 'flex';
  if (loaderStatus) loaderStatus.textContent = 'جارِ تجهيز البث...';

  channelInfoBar.style.display = 'flex';
  currentLogo.src = movie.image || '';
  currentName.textContent = movie.title || movie.name;
  currentStatus.textContent = movie.year ? `🎬 ${movie.year} • 1080p BluRay` : '🎬 فيلم سينمائي';
  serverChips.innerHTML = '';

  playerSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  try {
    const res = await fetch(`/api/shows/stream/${encodeURIComponent(movie.id)}`);
    const data = res.ok ? await res.json() : { streams: [] };
    state.streamData = data;

    if (!data.streams?.length) {
      playerLoader.style.display = 'none';
      if (loaderStatus) loaderStatus.textContent = data.error || 'لا تتوفر سيرفرات بث لهذا الفيلم حالياً';
      return;
    }

    renderServerChips(data.streams);
    playStreamByIndex(0);
  } catch (err) {
    playerLoader.style.display = 'none';
    console.warn('playMovie error:', err);
    if (loaderStatus) loaderStatus.textContent = 'تعذر تشغيل هذا المحتوى، يرجى اختيار محتوى آخر';
  }
}

async function playEpisode(episode, series) {
  state.activeItem = episode;
  playerSection.style.display = 'block';
  playerOverlay.style.display = 'none';
  playerLoader.style.display = 'flex';
  if (loaderStatus) loaderStatus.textContent = 'جارِ تجهيز البث...';

  channelInfoBar.style.display = 'flex';
  currentLogo.src = series.image || '';
  currentName.textContent = `${series.name} - ${episode.name.replace(/_/g, ' ')}`;
  currentStatus.textContent = '🎭 حلقة مسلسل (مشغل مباشر)';
  serverChips.innerHTML = '';

  playerSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  try {
    const res = await fetch(`/api/shows/stream/${encodeURIComponent(episode.id)}`);
    const data = res.ok ? await res.json() : { streams: [] };
    state.streamData = data;

    if (!data.streams?.length) {
      playerLoader.style.display = 'none';
      if (loaderStatus) loaderStatus.textContent = data.error || 'لا تتوفر سيرفرات بث لهذه الحلقة حالياً';
      return;
    }

    renderServerChips(data.streams);
    playStreamByIndex(0);
  } catch (err) {
    playerLoader.style.display = 'none';
    console.warn('playEpisode error:', err);
    if (loaderStatus) loaderStatus.textContent = 'تعذر تشغيل هذا المحتوى، يرجى اختيار محتوى آخر';
  }
}

async function playChannel(ch) {
  state.activeItem = ch;
  playerSection.style.display = 'block';
  playerOverlay.style.display = 'none';
  playerLoader.style.display = 'flex';
  if (loaderStatus) loaderStatus.textContent = 'جارِ تجهيز البث...';

  channelInfoBar.style.display = 'flex';
  currentLogo.src = ch.img_url || '';
  currentName.textContent = ch.name;
  currentStatus.textContent = state.section === 'radio' ? '📻 بث إذاعي مباشر' : '📺 بث تلفزيوني مباشر';
  serverChips.innerHTML = '';

  playerSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  try {
    const res = await fetch(`/api/streams/${encodeURIComponent(ch.id_live)}`);
    const data = res.ok ? await res.json() : { streams: [] };
    state.streamData = data;

    if (!data.streams?.length) {
      playerLoader.style.display = 'none';
      if (loaderStatus) loaderStatus.textContent = data.error || 'لا تتوفر سيرفرات بث لهذه القناة حالياً';
      return;
    }

    renderServerChips(data.streams);
    playStreamByIndex(0);
  } catch (err) {
    playerLoader.style.display = 'none';
    console.warn('playChannel error:', err);
    if (loaderStatus) loaderStatus.textContent = 'تعذر تشغيل هذا المحتوى، يرجى اختيار محتوى آخر';
  }
}

/* ─────────────────────────────────────────────
   NATIVE STREAM PLAYER ENGINE (Auto-Failover)
───────────────────────────────────────────── */
function renderServerChips(streams) {
  serverChips.innerHTML = '';
  streams.forEach((s, i) => {
    const chip = document.createElement('button');
    chip.className = 'server-chip' + (i === 0 ? ' active' : '');
    chip.textContent = s.label || `سيرفر ${i + 1}`;
    chip.addEventListener('click', () => {
      document.querySelectorAll('.server-chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      playStreamByIndex(i);
    });
    serverChips.appendChild(chip);
  });
}

function playStreamByIndex(idx) {
  const stream = state.streamData?.streams?.[idx];
  if (!stream) return;
  state.streamIndex = idx;

  playerLoader.style.display = 'flex';
  if (loaderStatus) loaderStatus.textContent = '';

  // Destroy previous HLS & reset video
  if (state.hls) {
    try {
      state.hls.destroy();
    } catch {}
    state.hls = null;
  }

  videoEl.pause();
  videoEl.onerror = null;
  videoEl.removeAttribute('src');
  videoEl.style.display = 'block';

  // Arm auto-failover watchdog (12s)
  startStreamWatchdog();

  // 1. If the stream is an MP4 direct video file:
  if (stream.mediaType === 'mp4' || (stream.url && stream.url.includes('.mp4'))) {
    const proxiedMp4 = `/proxy/ts?url=${encodeURIComponent(stream.url)}&headers=${encodeURIComponent(JSON.stringify(stream.headers || {}))}`;
    videoEl.src = proxiedMp4;
    videoEl.onloadeddata = () => {
      clearStreamWatchdog();
      playerLoader.style.display = 'none';
      videoEl.play().catch(() => {});
    };
    videoEl.onerror = () => {
      console.warn('[MP4] Playback error on current server');
      tryFallbackStream();
    };
    return;
  }

  // 2. Direct HLS (.m3u8) or Native Stream:
  const proxied = `/proxy/hls?url=${encodeURIComponent(stream.url)}&headers=${encodeURIComponent(JSON.stringify(stream.headers || {}))}&swap=${encodeURIComponent(JSON.stringify(stream.swap || {}))}`;

  if (Hls.isSupported()) {
    const hls = new Hls({
      enableWorker: true,
      lowLatencyMode: false,
      backBufferLength: 60,
      manifestLoadingMaxRetry: 3,
      manifestLoadingTimeOut: 12000,
      fragLoadingMaxRetry: 4,
      fragLoadingTimeOut: 15000
    });
    state.hls = hls;
    hls.loadSource(proxied);
    hls.attachMedia(videoEl);

    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      clearStreamWatchdog();
      playerLoader.style.display = 'none';
      videoEl.play().catch(() => {});
    });

    hls.on(Hls.Events.ERROR, (ev, data) => {
      console.warn('[HLS]', data.type, data.details, data.fatal);
      if (data.fatal) {
        switch (data.type) {
          case Hls.ErrorTypes.NETWORK_ERROR:
            if (data.details === 'manifestLoadError' || data.details === 'manifestLoadTimeOut') {
              console.warn('[HLS] Manifest failed to load, automatically switching to next server...');
              tryFallbackStream();
            } else {
              console.log('[HLS] Network error on chunk, attempting recovery...');
              hls.startLoad();
            }
            break;
          case Hls.ErrorTypes.MEDIA_ERROR:
            console.log('[HLS] Fatal media error, attempting recovery...');
            hls.recoverMediaError();
            break;
          default:
            console.warn('[HLS] Unrecoverable fatal error, falling back to next server...');
            tryFallbackStream();
            break;
        }
      }
    });
  } else if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
    videoEl.src = proxied;
    videoEl.addEventListener('loadedmetadata', () => {
      clearStreamWatchdog();
      playerLoader.style.display = 'none';
      videoEl.play().catch(() => {});
    }, { once: true });
    videoEl.addEventListener('error', () => tryFallbackStream(), { once: true });
  } else {
    tryFallbackStream();
  }
}

function tryFallbackStream() {
  clearStreamWatchdog();
  const next = state.streamIndex + 1;
  const total = state.streamData?.streams?.length || 0;

  // Mark current chip as disabled
  const chips = document.querySelectorAll('.server-chip');
  if (chips[state.streamIndex]) {
    chips[state.streamIndex].classList.add('disabled');
    chips[state.streamIndex].classList.remove('active');
  }

  if (next < total && state.streamData?.streams?.[next]) {
    console.log(`[Player] Server #${state.streamIndex + 1} unavailable. Switching to server #${next + 1}...`);
    if (loaderStatus) loaderStatus.textContent = `السيرفر الحالي غير متاح، جاري الانتقال للسيرفر ${next + 1}...`;
    if (chips[next]) chips[next].classList.add('active');
    playStreamByIndex(next);
  } else {
    playerLoader.style.display = 'none';
    if (loaderStatus) loaderStatus.textContent = 'تعذر تشغيل هذا المحتوى، يرجى اختيار سيرفر أو محتوى آخر';
  }
}

/* ─────────────────────────────────────────────
   FAVORITES
───────────────────────────────────────────── */
function setupFavBtn() {
  favBtn.addEventListener('click', () => {
    pushHistory();
    stopPlayer();
    state.showFavs = !state.showFavs;
    favBtn.classList.toggle('active', state.showFavs);
    state.currentSeries = null;
    updateBackButton();

    if (state.showFavs) {
      renderFavsList();
    } else {
      if (state.topicId) loadContent(state.topicId);
    }
  });
}

function renderFavsList() {
  categoryTitle.textContent = 'العناصر المفضلة';
  if (state.section === 'movies' || state.section === 'series') {
    const filtered = state.favorites.filter(f => f.section === state.section);
    renderShowsGrid(filtered.map(f => f.raw));
  } else {
    const filtered = state.favorites.filter(f => f.section === state.section);
    renderChannelsGrid(filtered.map(f => f.raw));
  }
}

function toggleFav(item) {
  const idx = state.favorites.findIndex(f => f.id === item.id);
  if (idx !== -1) state.favorites.splice(idx, 1);
  else state.favorites.push(item);
  localStorage.setItem('drama_favs_master', JSON.stringify(state.favorites));
  updateFavCount();
}

function updateFavCount() {
  favCount.textContent = state.favorites.length;
}

/* ─────────────────────────────────────────────
   SEARCH (Strict Section-Specific Isolation)
───────────────────────────────────────────── */
function setupSearch() {
  let timer = null;
  searchInput.addEventListener('input', e => {
    const q = e.target.value.trim();
    clearTimeout(timer);
    if (!q) {
      if (state.currentSeries) {
        openSeriesEpisodes(state.currentSeries, false);
      } else if (state.section === 'matches') {
        categoryTitle.textContent = 'جدول مباريات اليوم';
        renderMatchesGrid(state.matches || []);
      } else if (state.topicId) {
        loadContent(state.topicId);
      }
      return;
    }
    timer = setTimeout(() => {
      pushHistory();
      doSearch(q);
    }, 350);
  });
}

async function doSearch(q) {
  // Case A: Inside a specific series -> search its episodes only
  if (state.currentSeries && state.seriesEpisodes?.length) {
    const qLower = q.toLowerCase();
    const filtered = state.seriesEpisodes.filter(ep =>
      (ep.name && ep.name.toLowerCase().includes(qLower)) ||
      (ep.id && ep.id.toLowerCase().includes(qLower))
    );
    categoryTitle.textContent = `حلقات "${state.currentSeries.name}" المطابقة لـ: "${q}"`;
    channelsCount.textContent = `${filtered.length} حلقة`;
    renderEpisodesCards(filtered, state.currentSeries);
    return;
  }

  // Case B: In Matches section -> search matches schedule only
  if (state.section === 'matches') {
    const qLower = q.toLowerCase();
    const filtered = (state.matches || []).filter(m =>
      (m.firstTeam && m.firstTeam.toLowerCase().includes(qLower)) ||
      (m.secondTeam && m.secondTeam.toLowerCase().includes(qLower)) ||
      (m.topic && m.topic.toLowerCase().includes(qLower)) ||
      (m.title && m.title.toLowerCase().includes(qLower)) ||
      (m.channel && m.channel.toLowerCase().includes(qLower)) ||
      (m.voice && m.voice.toLowerCase().includes(qLower))
    );
    categoryTitle.textContent = `⚽ نتائج البحث في المباريات عن: "${q}"`;
    renderMatchesGrid(filtered);
    return;
  }

  // Case C: TV, Movies, Series, or Radio section -> strictly query the backend for this section
  channelsGrid.innerHTML = '<div class="spinner" style="margin:40px auto; grid-column:1/-1;"></div>';

  const SECTION_TITLES = {
    movies: `🎬 نتائج البحث في الأفلام فقط عن: "${q}"`,
    series: `🎭 نتائج البحث في المسلسلات فقط عن: "${q}"`,
    tv: `📺 نتائج البحث في القنوات فقط عن: "${q}"`,
    radio: `📻 نتائج البحث في الراديو فقط عن: "${q}"`
  };
  categoryTitle.textContent = SECTION_TITLES[state.section] || `نتائج البحث عن: "${q}"`;
  updateBackButton();

  try {
    const res = await fetch(`/api/search?q=${encodeURIComponent(q)}&section=${encodeURIComponent(state.section)}`);
    const list = await res.json();
    if (state.section === 'movies' || state.section === 'series') {
      renderShowsGrid(list);
    } else {
      renderChannelsGrid(list);
    }
  } catch (err) {
    channelsGrid.innerHTML = `<div class="empty-state"><span>⚠️</span><p>خطأ أثناء البحث: ${err.message}</p></div>`;
  }
}
