let currentVideos = [];
let isMuted = true;
let playerVolume = Number(localStorage.getItem('xtiktok_volume') ?? 0.85);
if (!Number.isFinite(playerVolume) || playerVolume < 0 || playerVolume > 1) playerVolume = 0.85;
let currentQuery = "brasileira";
let currentPage = 0;
let isLoadingMore = false;
let currentMode = "feed"; // "feed" ou "grid"

// SVGs Premium
const iconHeart = `<svg viewBox="0 0 24 24"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>`;
const iconComment = `<svg viewBox="0 0 24 24"><path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm0 14H6l-2 2V4h16v12z"/></svg>`;
const iconShare = `<svg viewBox="0 0 24 24"><path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92s2.92-1.31 2.92-2.92c0-1.61-1.31-2.92-2.92-2.92z"/></svg>`;
const iconPlay = `<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>`;
const iconVerified = `<svg viewBox="0 0 24 24"><path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm-2 16l-4-4 1.41-1.41L10 14.17l6.59-6.59L18 9l-8 8z"/></svg>`;
const iconSend = `<svg viewBox="0 0 24 24"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>`;
const iconClose = `<svg viewBox="0 0 24 24"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>`;
const iconMusic = `<svg viewBox="0 0 24 24"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/></svg>`;
const iconNote = `<svg viewBox="0 0 24 24"><path d="M12 3v9.28a4.39 4.39 0 0 0-1.5-.28C8.01 12 6 14.01 6 16.5S8.01 21 10.5 21c2.31 0 4.2-1.75 4.45-4H15V6h4V3h-7z"/></svg>`;

let globalObserver = null;
let lastElementObserver = null;
let gridObserver = null;
let requestSerial = 0;
const hlsInstances = new Map();
let activeRequest = null;
let endReached = false;
let currentRequestPage = -1;
let activeCommentVideo = '';
let currentProfile = JSON.parse(localStorage.getItem('xtiktok_profile') || 'null');
const savedVideos = new Set(JSON.parse(localStorage.getItem('xtiktok_saved') || '[]'));
const viewedVideos = JSON.parse(localStorage.getItem('xtiktok_history') || '[]');

function videoKey(video) { return String(video.page_url || video.id || video.mp4_high || video.mp4_low || video.title || ''); }
function persistSaved() { localStorage.setItem('xtiktok_saved', JSON.stringify([...savedVideos])); }
function toggleSaved(button, key) {
    if (!key) return;
    if (savedVideos.has(key)) { savedVideos.delete(key); button.classList.remove('saved'); showToast('Removido dos salvos'); }
    else { savedVideos.add(key); button.classList.add('saved'); showToast('Vídeo salvo'); }
    persistSaved();
}
function markViewed(key) {
    if (!key) return;
    const next = [key, ...viewedVideos.filter(item => item !== key)].slice(0, 50);
    viewedVideos.splice(0, viewedVideos.length, ...next);
    localStorage.setItem('xtiktok_history', JSON.stringify(next));
}

function persistPlayerPreferences() {
    localStorage.setItem('xtiktok_mute', String(isMuted));
    localStorage.setItem('xtiktok_volume', String(playerVolume));
}

// Texto vindo da busca externa nunca deve ser interpolado direto no HTML.
function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>'\"]/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
    }[char]));
}
function escapeJsString(value) {
    return String(value ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, ' ');
}

document.addEventListener("DOMContentLoaded", () => {
    const storedMute = localStorage.getItem('xtiktok_mute');
    if (storedMute !== null) isMuted = storedMute === 'true';
    document.querySelector("#close-comments-btn").innerHTML = iconClose;
    document.querySelector("#submit-comment-btn").innerHTML = iconSend;

    loadCategories();
    // A página inicial inicia no modo FEED direto pra For You
    setAppMode('feed');
    setupEventListeners();
    initIntersectionObservers();
    fetchData('brasileira', 0, true);
    document.getElementById("new-comment-input").addEventListener("keydown", event => {
        if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            submitComment();
        }
    });
    document.addEventListener('keydown', event => {
        if (event.target.matches('input, textarea, button')) return;
        if (event.key.toLowerCase() === 'm') document.getElementById('mute-all-btn').click();
    });
});

function setAppMode(mode) {
    currentMode = mode;
    const feedView = document.getElementById("feed-container");
    const gridView = document.getElementById("view-grid");
    const header = document.getElementById("main-header");
    const backBtn = document.getElementById("header-back-btn");
    const topNav = document.getElementById("top-nav-scroll");

    // Limpa a reprodução antiga se houver
    document.querySelectorAll("video").forEach(v => v.pause());
    if (mode !== 'watch') {
        document.getElementById('comments-drawer').classList.remove('open');
        document.getElementById('drawer-overlay').classList.remove('show');
    }

    if (mode === "feed") {
        feedView.style.display = "block";
        gridView.style.display = "none";
        header.classList.remove("grid-mode-header");
        backBtn.style.display = "none";
        topNav.style.display = "flex";
    } 
    else if (mode === "grid") {
        feedView.style.display = "none";
        gridView.style.display = "block";
        header.classList.add("grid-mode-header");
        backBtn.style.display = "none";
        topNav.style.display = "flex";
        disposeFeed();
    }
    else if (mode === "watch") {
        // Clicou de um grid pra assistir
        feedView.style.display = "block";
        gridView.style.display = "none";
        header.classList.remove("grid-mode-header");
        backBtn.style.display = "flex";
        topNav.style.display = "none";
    }
}

function disposeFeed() {
    hlsInstances.forEach(instance => instance.destroy());
    hlsInstances.clear();
    if (globalObserver) document.querySelectorAll('.video-slide').forEach(slide => globalObserver.unobserve(slide));
    if (lastElementObserver) lastElementObserver.disconnect();
    document.getElementById('feed-container').innerHTML = '';
}

// Botão Início da Bottom Nav
window.goHome = function() {
    document.querySelectorAll('.bottom-nav .nav-icon').forEach(n => n.classList.remove('active'));
    document.querySelector('.bottom-nav .nav-icon:first-child').classList.add('active');
    
    document.getElementById('search-overlay').classList.remove('open');
    setAppMode('feed');
    
    if(currentQuery !== 'brasileira' || currentVideos.length === 0) {
        document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
        if(document.querySelector('.nav-item:first-child')) {
            document.querySelector('.nav-item:first-child').classList.add('active');
        }
        currentQuery = 'brasileira';
        endReached = false;
        fetchData(currentQuery, 0, true);
    }
};

window.switchCategory = function(query, element) {
    if (element) {
        document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
        element.classList.add('active');
        element.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
    
    document.getElementById('search-overlay').classList.remove('open');
    currentQuery = String(query || '').trim();
    if (!currentQuery) return;
    currentPage = 0;
    endReached = false;
    
    // Qualquer aba diferente da principal (brasileira/For You) vai para Grid Mode (Descobrir)
    if (query === 'brasileira') {
        setAppMode('feed');
    } else {
        setAppMode('grid');
    }
    
    fetchData(currentQuery, 0, true);
};

async function loadCategories() {
    try {
        const response = await fetch('/api/categories');
        if (!response.ok) throw new Error('categories request failed');
        const categories = await response.json();
        const navContainer = document.getElementById("top-nav-scroll");
        const trendContainer = document.getElementById("trending-searches");
        
        navContainer.innerHTML = "";
        
        categories.forEach((cat, index) => {
            const displayTitle = (cat === 'brasileira') ? "Para Você" : (cat.charAt(0).toUpperCase() + cat.slice(1));
            
            // Injeta no Top Nav
            const btn = document.createElement("div");
            btn.className = `nav-item ${index === 0 ? 'active' : ''}`;
            btn.textContent = displayTitle;
            btn.onclick = () => window.switchCategory(cat, btn);
            navContainer.appendChild(btn);

            // Injeta no Discover Modal
            if (index > 0) {
                const trendTag = document.createElement("div");
                trendTag.className = "trend-tag";
                trendTag.textContent = "# " + cat;
                trendTag.onclick = () => window.switchCategory(cat, null);
                trendContainer.appendChild(trendTag);
            }
        });
    } catch (err) { showToast('Categorias indisponíveis'); }
}

function showToast(message) {
    let toast = document.getElementById("toast-notification");
    toast.textContent = message;
    toast.classList.add("show");
    setTimeout(() => toast.classList.remove("show"), 2000);
}

function setupEventListeners() {
    const muteBtn = document.getElementById("mute-all-btn");
    const startBtn = document.getElementById("start-btn");
    const searchOverlay = document.getElementById("search-overlay");
    const discoverInput = document.getElementById("discover-input");

    startBtn.addEventListener("click", () => {
        document.getElementById("welcome-overlay").classList.add("fade-out");
        isMuted = false;
        persistPlayerPreferences();
        muteBtn.innerHTML = `🔊 Ativo`;
        
        if (currentMode === 'feed') {
            const firstVideo = document.querySelector(".video-slide video");
            if (firstVideo) {
                firstVideo.muted = false;
                firstVideo.play().catch(() => {});
            }
        }
        showToast("Som ativado!");
    });

    muteBtn.addEventListener("click", () => {
        isMuted = !isMuted;
        persistPlayerPreferences();
        muteBtn.innerHTML = isMuted ? `🔇 Mudo` : `🔊 Ativo`;
        document.querySelectorAll(".video-slide video").forEach(v => v.muted = isMuted);
    });

    document.getElementById("header-back-btn").addEventListener("click", () => {
        setAppMode('grid');
    });

    document.getElementById("search-trigger-btn").addEventListener("click", (e) => {
        document.querySelectorAll('.bottom-nav .nav-icon').forEach(n => n.classList.remove('active'));
        e.currentTarget.classList.add('active');
        searchOverlay.classList.add("open");
        discoverInput.focus();
    });
    
    document.getElementById("close-search-btn").addEventListener("click", () => {
        searchOverlay.classList.remove("open");
    });

    const triggerSearch = () => {
        if (discoverInput.value.trim()) {
            window.switchCategory(discoverInput.value.trim(), null);
            discoverInput.blur();
        }
    };
    document.getElementById("discover-btn").addEventListener("click", triggerSearch);
    discoverInput.addEventListener("keypress", (e) => { if (e.key === "Enter") triggerSearch(); });

    // Drawer de comentários
    document.getElementById("close-comments-btn").addEventListener("click", toggleCommentsDrawer);
    document.getElementById("drawer-overlay").addEventListener("click", toggleCommentsDrawer);
    document.getElementById("submit-comment-btn").addEventListener("click", submitComment);
}

function initIntersectionObservers() {
    globalObserver = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            const video = entry.target.querySelector("video");
            const disk = entry.target.querySelector(".music-disk-container");
            if (!video) return;
            if (entry.isIntersecting) {
                video.muted = isMuted;
                const p = video.play();
                if (p !== undefined) {
                    p.then(() => { if (disk) disk.classList.add("playing"); }).catch(() => {});
                }
            } else {
                video.pause();
                if (disk) disk.classList.remove("playing");
            }
        });
    }, { root: document.getElementById("feed-container"), threshold: 0.7 });

    lastElementObserver = new IntersectionObserver((entries) => {
        if (entries[0].isIntersecting && !isLoadingMore && !endReached) {
            fetchData(currentQuery, currentPage + 1, false);
        }
    }, { root: document.getElementById("feed-container"), rootMargin: "0px 0px 400px 0px" });

    gridObserver = new IntersectionObserver((entries) => {
        if (entries[0].isIntersecting && !isLoadingMore && !endReached && (currentMode === 'grid' || currentMode === 'watch')) {
            fetchData(currentQuery, currentPage + 1, false);
        }
    }, { root: document.getElementById("view-grid"), rootMargin: "0px 0px 400px 0px" });
}

async function fetchData(query, page, isNewSearch = false) {
    if (isLoadingMore && !isNewSearch) return;
    if (!isNewSearch && endReached) return;
    const serial = ++requestSerial;
    if (activeRequest) activeRequest.abort();
    activeRequest = new AbortController();
    isLoadingMore = true;
    currentRequestPage = page;
    const gridContainer = document.getElementById("grid-content");
    const feedContainer = document.getElementById("feed-container");

    if (isNewSearch) {
        if (currentMode === 'feed') {
            disposeFeed();
            feedContainer.innerHTML = `<div class="loading-screen"><div class="modern-spinner"></div></div>`;
        } else {
            gridContainer.innerHTML = "";
            document.getElementById("grid-loader").style.display = "flex";
        }
    } else {
        if (currentMode === 'grid' || currentMode === 'watch') {
            document.getElementById("grid-loader").style.display = "flex";
        } else {
            const loader = document.createElement("div");
            loader.className = "bottom-loader";
            loader.id = "bottom-loader";
            loader.innerHTML = `<div class="modern-spinner" style="width: 40px; height: 40px;"></div>`;
            feedContainer.appendChild(loader);
        }
    }

    try {
        const response = await fetch(`/api/feed?q=${encodeURIComponent(query)}&p=${page}&limit=10`, { signal: activeRequest.signal });
        if (!response.ok) throw new Error(`feed request failed (${response.status})`);
        const data = await response.json();
        if (serial !== requestSerial) {
            return;
        }
        
        if (isNewSearch) {
            feedContainer.innerHTML = "";
            gridContainer.innerHTML = "";
            currentVideos = [];
        }
        
        const bottomLoader = document.getElementById("bottom-loader");
        if (bottomLoader) bottomLoader.remove();
        document.getElementById("grid-loader").style.display = "none";
        
        if (!data || data.length === 0) {
            endReached = true;
            showToast("Fim dos resultados.");
            isLoadingMore = false;
            return;
        }

        const startIndex = currentVideos.length;
        currentVideos = [...currentVideos, ...data];

        // Se estamos em Grid Mode ou Watch Mode (vendo um vídeo a partir da grid), popular o Grid invisível
        if (currentMode === 'grid' || currentMode === 'watch') {
            renderGrid(data, startIndex);
            // Se estivermos em watch mode no momento e puxamos novos vídeos, os renderizamos tbm no feed
            if (currentMode === 'watch') {
                renderFeed(data, startIndex);
            }
        } else {
            renderFeed(data, startIndex);
        }
        
        isLoadingMore = false;
    } catch (error) {
        if (error.name === 'AbortError') return;
        if (isNewSearch) {
            const target = currentMode === 'feed' ? feedContainer : gridContainer;
            target.innerHTML = `<div class="empty-state"><strong>Não consegui carregar agora.</strong><span>Confira a conexão e tente novamente.</span><button type="button" onclick="fetchData(currentQuery, 0, true)">Tentar de novo</button></div>`;
        }
        showToast("Falha ao carregar vídeos");
        isLoadingMore = false;
    }
    finally {
        if (serial === requestSerial) {
            isLoadingMore = false;
            activeRequest = null;
        }
    }
}

function renderGrid(videos, startIndex = 0) {
    const gridContainer = document.getElementById("grid-content");

    videos.forEach((video, idx) => {
        const index = startIndex + idx;
        const thumb = video.thumbnail || '';
        const previewUrl = video.preview_mp4 || video.mp4_low || video.mp4_high;
        const viewsCount = video.views || '...';
        
        const item = document.createElement("div");
        item.className = "grid-item";
        item.dataset.index = index;
        item.tabIndex = 0;
        item.setAttribute('role', 'button');
        item.setAttribute('aria-label', `Assistir: ${video.title || 'vídeo'}`);
        
        item.innerHTML = `
            <img src="${escapeHtml(thumb)}" alt="Miniatura de ${escapeHtml(video.title)}" loading="lazy">
            <video src="${escapeHtml(previewUrl)}" loop muted playsinline preload="none"></video>
            <div class="grid-item-info">
                <div class="grid-title">${escapeHtml(video.title)}</div>
                <div class="grid-meta">
                    <span>${escapeHtml(video.duration)}</span>
                    <span style="font-weight: 700;">👁 ${escapeHtml(viewsCount)}</span>
                </div>
            </div>
        `;
        
        // Evento Hover / Touch do preview
        const videoEl = item.querySelector('video');
        item.addEventListener("mouseenter", () => { videoEl.play().catch(()=>{}); });
        item.addEventListener("mouseleave", () => { videoEl.pause(); videoEl.currentTime = 0; });
        item.addEventListener("touchstart", () => { videoEl.play().catch(()=>{}); });
        item.addEventListener("touchend", () => { videoEl.pause(); videoEl.currentTime = 0; });

        // Evento Clique para ir pro Modo Feed (Watch)
        item.addEventListener("click", () => openWatchMode(index));
        item.addEventListener("keydown", event => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                openWatchMode(index);
            }
        });
        
        gridContainer.appendChild(item);
    });

    const allItems = document.querySelectorAll('.grid-item');
    if (allItems.length > 0) {
        if (gridObserver) gridObserver.disconnect();
        gridObserver.observe(allItems[allItems.length - 1]);
    }
}

function openWatchMode(clickedIndex) {
    setAppMode("watch");
    const feedContainer = document.getElementById("feed-container");
    feedContainer.innerHTML = "";
    
    // Injeta todos os vídeos atuais no feed
    renderFeed(currentVideos, 0);
    
    // Scroll instantâneo pro vídeo clicado
    requestAnimationFrame(() => {
        const targetSlide = document.querySelector(`.video-slide[data-index="${clickedIndex}"]`);
        if (targetSlide) {
            targetSlide.scrollIntoView();
        }
    });
}

function destroyHls(index) {
    const instance = hlsInstances.get(index);
    if (instance) {
        instance.destroy();
        hlsInstances.delete(index);
    }
}

function setVideoSource(videoEl, slide, video, index) {
    const hlsUrl = video.hls_m3u8;
    const fallbackUrls = [video.mp4_high, video.mp4_low].filter(Boolean);
    const nativeHls = videoEl.canPlayType('application/vnd.apple.mpegurl') !== '';
    let fallbackIndex = 0;
    let failed = false;

    const useFallback = () => {
        destroyHls(index);
        if (fallbackIndex < fallbackUrls.length) {
            videoEl.src = fallbackUrls[fallbackIndex++];
            videoEl.load();
            return true;
        }
        failed = true;
        slide.classList.remove('buffering');
        slide.classList.add('video-error');
        showToast('Vídeo indisponível');
        return false;
    };

    videoEl.addEventListener('error', () => {
        if (!failed && (!videoEl.src || videoEl.src.includes('.m3u8'))) useFallback();
        else if (!failed) {
            failed = true;
            slide.classList.remove('buffering');
            slide.classList.add('video-error');
        }
    });

    if (!hlsUrl || (!window.Hls || !Hls.isSupported()) && !nativeHls) {
        if (!useFallback()) videoEl.removeAttribute('src');
        return;
    }
    if (window.Hls && Hls.isSupported() && hlsUrl) {
        const hls = new Hls({ maxBufferLength: 30, maxMaxBufferLength: 60, enableWorker: true });
        hlsInstances.set(index, hls);
        hls.on(Hls.Events.ERROR, (_event, data) => {
            if (!data?.fatal) return;
            if (data.type === Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
            else {
                hls.destroy();
                hlsInstances.delete(index);
                useFallback();
            }
        });
        hls.loadSource(hlsUrl);
        hls.attachMedia(videoEl);
    } else {
        videoEl.src = hlsUrl;
    }
}

function renderFeed(videos, startIndex = 0) {
    const feedContainer = document.getElementById("feed-container");

    videos.forEach((video, idx) => {
        const index = startIndex + idx;
        const videoSrc = video.hls_m3u8 || video.mp4_high || video.mp4_low;
        if (!videoSrc) return;
        
        const isHls = videoSrc.toLowerCase().includes('.m3u8');
        const videoTitle = video.clean_title || video.title;
        const key = videoKey(video);
        const realViews = video.views || Math.floor(Math.random() * 8500) + 1500; // Real ou fallback
        let hdTag = '';
        if (video.quality) {
            hdTag = `<span class="video-hd-tag">${video.quality}</span>`;
        } else if (isHls || video.mp4_high) {
            hdTag = '<span class="video-hd-tag">HD</span>';
        }
        
        const thumb = video.thumbnail || '';

        const slide = document.createElement("div");
        slide.className = "video-slide buffering";
        slide.dataset.index = index;
        slide.dataset.videoId = video.page_url || video.id || `video-${index}`;

        slide.innerHTML = `
            <div class="video-blur-bg" style="background-image: url('${escapeHtml(thumb)}');"></div>
            <div class="video-wrapper" id="wrapper-${index}">
                <div class="video-buffer-loader"></div>
                <video id="vid-${index}" loop playsinline preload="auto" ${isMuted ? 'muted' : ''}></video>
                <div class="slide-progress-container"><div class="slide-progress" id="progress-${index}"></div></div>
                <div class="center-indicator play-pause-icon" id="indicator-play-${index}">${iconPlay}</div>

                <div class="video-overlay">
                    <div class="video-info-panel">
                        <div class="uploader-tag">${escapeHtml(video.uploader)} ${iconVerified}</div>
                        <div class="video-desc">${escapeHtml(videoTitle)}</div>
                        <div class="music-component">
                            ${iconMusic}
                            <div class="music-text-scroll"><span>som original - ${video.uploader}</span></div>
                        </div>
                    </div>
                    <div class="action-buttons-panel">
                        <button class="action-btn" id="like-btn-${index}" onclick="likeVideo(this, ${index})">
                            <div class="action-icon">${iconHeart}</div>
                            <span class="action-label" id="likes-count-${index}">${realViews}</span>
                        </button>
                        <button class="action-btn" onclick="openComments(${index})">
                            <div class="action-icon">${iconComment}</div>
                            <span class="action-label comment-count-${index}">0</span>
                        </button>
                        <button class="action-btn" onclick="shareVideo('${escapeJsString(videoSrc)}', '${escapeJsString(videoTitle)}')">
                            <div class="action-icon">${iconShare}</div>
                            <span class="action-label">Share</span>
                        </button>
                        <button class="action-btn save-btn ${savedVideos.has(key) ? 'saved' : ''}" onclick="toggleSaved(this, '${escapeJsString(key)}')" aria-label="Salvar vídeo">
                            <div class="action-icon">${iconBookmark}</div>
                            <span class="action-label">Salvar</span>
                        </button>
                        <div class="music-disk-container" id="disk-${index}">
                            <div class="music-disk" style="background-image: url('${escapeHtml(thumb)}');"></div>
                            <div class="music-note">${iconNote}</div>
                        </div>
                    </div>
                </div>
            </div>
        `;
        feedContainer.appendChild(slide);

        const videoEl = document.getElementById(`vid-${index}`);
        const wrapperEl = slide.querySelector(".video-wrapper");
        const diskEl = document.getElementById(`disk-${index}`);

        setVideoSource(videoEl, slide, video, index);
        videoEl.addEventListener('stalled', () => slide.classList.add('buffering'));
        videoEl.addEventListener('abort', () => slide.classList.remove('buffering'));
        videoEl.addEventListener('loadeddata', () => slide.classList.remove('video-error'));
        videoEl.addEventListener('play', () => slide.classList.remove('video-error'));
        videoEl.addEventListener('error', () => slide.classList.add('video-error'));


        videoEl.volume = playerVolume;
        
        videoEl.addEventListener("canplay", () => slide.classList.remove("buffering"));
        videoEl.addEventListener("waiting", () => slide.classList.add("buffering"));
        videoEl.addEventListener("playing", () => { slide.classList.remove("buffering"); diskEl.classList.add("playing"); });
        videoEl.addEventListener("playing", () => markViewed(key), { once: true });
        videoEl.addEventListener("pause", () => { diskEl.classList.remove("playing"); });
        videoEl.addEventListener("volumechange", () => {
            if (!videoEl.muted && Number.isFinite(videoEl.volume)) {
                playerVolume = videoEl.volume;
                persistPlayerPreferences();
            }
        });

        let clickTimer = null;
        wrapperEl.addEventListener("click", (e) => {
            if (e.target.closest('.action-buttons-panel') || e.target.closest('.music-component')) return;
            if (clickTimer === null) {
                clickTimer = setTimeout(() => {
                    clickTimer = null;
                    if (videoEl.paused) videoEl.play(); 
                    else { videoEl.pause(); document.getElementById(`indicator-play-${index}`).classList.add("play-anim"); setTimeout(()=>document.getElementById(`indicator-play-${index}`).classList.remove("play-anim"), 800); }
                }, 250);
            } else {
                clearTimeout(clickTimer);
                clickTimer = null;
                triggerDoubleTapDynamic(e.clientX, e.clientY, index);
            }
        });

        videoEl.addEventListener("timeupdate", () => {
            if (videoEl.duration) document.getElementById(`progress-${index}`).style.width = `${(videoEl.currentTime / videoEl.duration) * 100}%`;
        });
        videoEl.addEventListener('ended', () => {
            const next = slide.nextElementSibling;
            if (next?.classList.contains('video-slide')) next.scrollIntoView({ behavior: 'smooth' });
        });
        globalObserver.observe(slide);
    });

    const allSlides = document.querySelectorAll('.video-slide');
    if (allSlides.length > 0) {
        if (lastElementObserver) lastElementObserver.disconnect();
        lastElementObserver.observe(allSlides[allSlides.length - 1]);
    }
}

function triggerDoubleTapDynamic(x, y, index) {
    const likeBtn = document.getElementById(`like-btn-${index}`);
    if (likeBtn && !likeBtn.classList.contains("liked")) likeVideo(likeBtn, index);
}

function likeVideo(button, index) {
    const label = document.getElementById(`likes-count-${index}`);
    if (!button || !label) return;
    if (!button.classList.contains("liked")) { button.classList.add("liked"); label.textContent = parseInt(label.textContent) + 1; } 
    else { button.classList.remove("liked"); label.textContent = parseInt(label.textContent) - 1; }
}

function shareVideo(url, title) {
    if (navigator.share) navigator.share({ title: title, url: url }).catch(()=>{});
    else if (navigator.clipboard) { navigator.clipboard.writeText(url).then(() => showToast("Link copiado!")); }
    else showToast("Compartilhamento indisponível neste navegador");
}

function toggleCommentsDrawer() { document.getElementById("comments-drawer").classList.toggle("open"); document.getElementById("drawer-overlay").classList.toggle("show"); }
async function openComments(index) {
    const video = currentVideos[index];
    activeCommentVideo = videoKey(video);
    const list = document.getElementById("comments-list");
    list.innerHTML = '<div class="empty-comments">Carregando comentários...</div>';
    document.getElementById("comments-drawer").classList.add("open");
    document.getElementById("drawer-overlay").classList.add("show");
    try {
        const response = await fetch(`/api/videos/${encodeURIComponent(activeCommentVideo)}/comments`);
        if (!response.ok) throw new Error('comments request failed');
        const comments = await response.json();
        document.getElementById("comment-count").textContent = comments.length;
        document.querySelectorAll(`.comment-count-${currentVideos.findIndex(video => videoKey(video) === activeCommentVideo)}`).forEach(el => el.textContent = comments.length);
        list.innerHTML = '';
        comments.forEach(comment => {
            const item = document.createElement('div');
            item.className = 'comment-item';
            item.innerHTML = `<div class="comment-avatar"></div><div class="comment-content"><div class="comment-user"></div><div class="comment-text"></div></div>`;
            item.querySelector('.comment-avatar').textContent = comment.author.slice(0, 1).toUpperCase();
            item.querySelector('.comment-user').textContent = comment.author;
            item.querySelector('.comment-text').textContent = comment.body;
            list.appendChild(item);
        });
        if (!comments.length) list.innerHTML = '<div class="empty-comments">Seja o primeiro a comentar ✨</div>';
    } catch (error) {
        list.innerHTML = '<div class="empty-comments">Não foi possível carregar os comentários.</div>';
    }
    setTimeout(() => document.getElementById("new-comment-input").focus(), 250);
}
async function submitComment() {
    const input = document.getElementById("new-comment-input");
    const value = input.value.trim();
    if (!value || !activeCommentVideo) return;
    const response = await fetch(`/api/videos/${encodeURIComponent(activeCommentVideo)}/comments`, { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({author: currentProfile?.display_name || 'Você', body: value}) });
    if (!response.ok) { showToast('Não foi possível publicar o comentário'); return; }
    input.value = '';
    await openComments(currentVideos.findIndex(video => videoKey(video) === activeCommentVideo));
}

function showProfileView() {
    document.getElementById('view-grid').style.display = 'none';
    document.getElementById('feed-container').style.display = 'none';
    document.getElementById('profile-view').hidden = false;
    renderProfile();
}
function renderProfile() {
    const card = document.getElementById('profile-card');
    const videos = document.getElementById('profile-videos');
    if (!currentProfile) {
        card.innerHTML = '<div class="empty-state"><strong>Seu perfil ainda não existe</strong><span>Crie um perfil para organizar seus vídeos salvos.</span></div>';
        videos.innerHTML = '';
        return;
    }
    card.innerHTML = `<div class="profile-avatar">${(currentProfile.display_name || 'V').slice(0, 1).toUpperCase()}</div><div><h2></h2><p class="profile-username"></p><p class="profile-bio"></p><button id="edit-profile-btn" type="button">Editar perfil</button></div>`;
    card.querySelector('h2').textContent = currentProfile.display_name;
    card.querySelector('.profile-username').textContent = `@${currentProfile.username}`;
    card.querySelector('.profile-bio').textContent = currentProfile.bio || 'Sem bio ainda.';
    card.querySelector('#edit-profile-btn').addEventListener('click', () => openProfileModal(currentProfile));
    videos.innerHTML = '<h3>Vídeos do perfil</h3><div class="profile-video-grid"></div>';
    (currentProfile.videos || []).forEach(video => {
        const item = document.createElement('article'); item.className = 'profile-video-item';
        item.innerHTML = `<img alt=""><span></span>`; item.querySelector('img').src = video.thumbnail || ''; item.querySelector('img').alt = video.title; item.querySelector('span').textContent = video.title || 'Vídeo';
        videos.querySelector('.profile-video-grid').appendChild(item);
    });
}
function openProfileModal(profile = null) {
    const modal = document.getElementById('profile-modal'); const form = document.getElementById('profile-form');
    form.reset(); document.getElementById('profile-form-error').textContent = '';
    form.dataset.profileId = profile?.id || ''; document.getElementById('profile-form-title').textContent = profile ? 'Editar perfil' : 'Criar perfil';
    if (profile) Object.entries(profile).forEach(([key, value]) => { if (form.elements[key]) form.elements[key].value = value || ''; });
    modal.hidden = false;
}
async function loadProfile() {
    if (!currentProfile?.id) return renderProfile();
    const response = await fetch(`/api/profiles/${currentProfile.id}`);
    if (response.ok) { currentProfile = await response.json(); localStorage.setItem('xtiktok_profile', JSON.stringify(currentProfile)); }
    renderProfile();
}
async function saveProfile(event) {
    event.preventDefault(); const form = event.currentTarget; const data = Object.fromEntries(new FormData(form));
    const id = form.dataset.profileId; const response = await fetch(id ? `/api/profiles/${id}` : '/api/profiles', {method: id ? 'PATCH' : 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data)});
    if (!response.ok) { const error = await response.json().catch(() => ({})); document.getElementById('profile-form-error').textContent = error.error || 'Não foi possível salvar'; return; }
    currentProfile = await response.json(); localStorage.setItem('xtiktok_profile', JSON.stringify(currentProfile)); document.getElementById('profile-modal').hidden = true; await loadProfile(); showToast('Perfil salvo');
}

document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('profile-trigger-btn')?.addEventListener('click', showProfileView);
    document.getElementById('create-profile-btn')?.addEventListener('click', () => openProfileModal());
    document.getElementById('close-profile-btn')?.addEventListener('click', () => { document.getElementById('profile-modal').hidden = true; });
    document.getElementById('profile-form')?.addEventListener('submit', saveProfile);
    document.getElementById('drawer-overlay')?.addEventListener('click', () => { document.getElementById('comments-drawer').classList.remove('open'); document.getElementById('drawer-overlay').classList.remove('show'); });
});
