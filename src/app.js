import { initialCourses, stages, questions, quests } from './catalog.js';
import { assess, awardQuest, experience, pricePlan, createPreviewOrder, validateCourse, validateBooking, dateInTaipei } from './domain.js';
import { account, authAvailable, refreshSession, signOut, request, homeFor, roleLabel, updateAccountNav, mountAuth } from './auth.js';
import { mountCloudAdmin } from './cloud-admin.js';
import { confirmPurchase } from './purchase-dialog.js';
import { purchaseTermsVersion } from './purchase-terms.js';
import { mountPurchaseActions } from './purchase-actions.js';
import { mountCoursePlayer } from './course-player.js';
import { mountMySalary } from './my-salary.js';
import {openCloudCart,setCloudCartItem} from './cloud-cart-sync.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const main = $('#main'), modal = $('#modal'), content = $('#modal-content');
const STORE = 'pentaskill-preview-v1';
let storageKey = STORE;
const symbols = ['✦', '◈', '⚒', '⌘'];
const emptyState = () => ({ completed: [], assessment: null, orders: [], bookings: [], progress: 0, courses: structuredClone(initialCourses) });
let state = emptyState();
let storageAvailable = true;
let publishedCatalog = null, catalogCategories = [];
let favoriteIds = new Set();
let cloudCartUser=null,cloudCartBackup=[],cloudCartBackupKey='',cartSyncBusy=false,cloudCartOffline=false;
const categoryRenames = {
  'category-1': ['AI 入門', '輕鬆起步'],
  'category-2': ['理論基礎', '觀念打底'],
  'category-3': ['進階實作', '實戰應用'],
  'category-4': ['AI 開發', '開發創造']
};
const initialCategoryIds = { 'ai-starter': 'category-1', 'ai-foundations': 'category-2', 'ai-workflows': 'category-3', 'ai-developer': 'category-4' };
function categoryLabel(id, name) { const rename = categoryRenames[id]; return rename && name === rename[0] ? rename[1] : name; }
function displayCourse(c) { return { ...c, category: categoryLabel(c.categoryId ?? initialCategoryIds[c.id], c.category) }; }
async function loadCatalog() { const data = await request('/api/catalog'); publishedCatalog = data.courses.map(displayCourse); catalogCategories = data.categories.map(c => ({ ...c, name: categoryLabel(c.id, c.name) })); }
async function loadLearning() { if (!account) { favoriteIds.clear(); return; } const userId = account.id, [data,favorites] = await Promise.all([request('/api/learning'),request('/api/favorites')]); if (account?.id !== userId) return; favoriteIds = new Set(favorites.favorites); state.completed = data.completed; state.answers = data.answers; state.assessment = data.answers ? assess(data.answers) : null; mapStage = state.assessment?.stage ?? 0; }
function readDrafts(key) {
storageKey = key;
state = emptyState();
try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (saved?.version === 1) {
    if (Array.isArray(saved.completed)) state.completed = [...new Set(saved.completed.filter(id => stages.some(s => s.id === id)))];
    if (Array.isArray(saved.answers)) { try { state.assessment = assess(saved.answers); state.answers = saved.answers; } catch {} }
    if (Array.isArray(saved.orders)) state.orders = saved.orders.filter(o => o && o.status === 'preview_draft' && !o.paid && typeof o.id === 'string' && typeof o.courseId === 'string' && ['recorded','coaching'].includes(o.kind) && Number.isSafeInteger(o.amount) && o.amount >= 0).slice(-20);
    if (Array.isArray(saved.bookings)) state.bookings = saved.bookings.filter(b => b.status === 'preview_request' && typeof b.date === 'string' && typeof b.topic === 'string').slice(-20);
    if (Number.isFinite(saved.progress)) state.progress = Math.min(100, Math.max(0, saved.progress));
    if (Array.isArray(saved.courses)) {
      state.courses = initialCourses.map(base => { try { const custom = saved.courses.find(c => c.id === base.id); return custom ? { ...base, ...validateCourse(custom) } : base; } catch { return base; } });
    }
  }
} catch { storageAvailable = false; }
}
readDrafts(STORE);

let filter = 'all', search = '', carouselIndex = 0, carouselTimer, mapStage = state.assessment?.stage ?? 0, quizAnswers = [], quizIndex = 0, toastTimer;
const money = n => `NT$ ${Number(n).toLocaleString('zh-TW')}`;
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const visibleCourses = () => (publishedCatalog ?? state.courses).filter(c => c.published).map(displayCourse);
const courseById = id => { const c = (publishedCatalog ?? state.courses).find(c => c.id === id); return c ? displayCourse(c) : c; };
function save() {
  try { localStorage.setItem(storageKey, JSON.stringify({ ...state, version: 1 })); }
  catch { storageAvailable = false; toast('瀏覽器無法保存紀錄；本次操作僅保留到頁面關閉。'); }
  updateCartCount();
}
function updateCartCount() { const count=$('#cart-count'),link=$('.cart-link');if(count)count.textContent=String(state.orders.length);if(link)link.setAttribute('aria-label',`購物車，${state.orders.length} 個方案`); }
async function loadCloudCart(){
  if(!account||cartSyncBusy)return;
  const userId=account.id,key=storageKey;cartSyncBusy=true;
  try{
    const data=await openCloudCart({request,storage:localStorage,storageKey:key,localDrafts:state.orders});
    if(account?.id!==userId||storageKey!==key)return;
    cloudCartUser=userId;cloudCartOffline=false;cloudCartBackup=data.backup;cloudCartBackupKey=data.backupKey;state.orders=data.items;save();
  }catch(error){if(account?.id===userId&&cloudCartUser===userId){cloudCartOffline=true;toast('無法同步購物車，請稍後再試。')}}finally{cartSyncBusy=false}
}
async function changeCloudCart(courseId,kind,selected){
  const userId=account?.id;if(!userId||cloudCartUser!==userId||cartSyncBusy||cloudCartOffline)throw new Error('購物車同步暫時不可用，請稍後再試');
  cartSyncBusy=true;
  try{const items=await setCloudCartItem(request,courseId,kind,selected);if(account?.id===userId&&cloudCartUser===userId){state.orders=items;save()}}finally{cartSyncBusy=false}
}
function toast(text) { const el = $('#toast'); el.textContent = text; el.classList.add('visible'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('visible'), 4500); }
function openDialog(html) { content.innerHTML = html; if (!modal.open) modal.showModal(); }
function closeDialog() { modal.close(); }
$('.modal-close').addEventListener('click', closeDialog);
modal.addEventListener('click', e => { if (e.target === modal) { const r = modal.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeDialog(); } });
function stageIcon(i) { return `<div class="stage-symbol ${stages[i].color}" aria-hidden="true">${symbols[i]}</div>`; }
function art(kind) {
  const start = '<svg class="course-art" viewBox="0 0 300 180" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">';
  const end = '</svg>';
  const arts = {
    prompt: '<rect x="45" y="29" width="200" height="126" rx="13" fill="#f9f4fe" stroke="#b093cc" stroke-width="2"/><path d="M45 52h200" stroke="#d4c4e5"/><circle cx="58" cy="40" r="3" fill="#b9a1d0"/><circle cx="69" cy="40" r="3" fill="#cfbbe2"/><circle cx="80" cy="40" r="3" fill="#e8b2db"/><rect x="65" y="69" width="95" height="13" rx="6" fill="#dac7ec"/><rect x="65" y="91" width="152" height="7" rx="3" fill="#e5dcee"/><rect x="65" y="106" width="120" height="7" rx="3" fill="#e5dcee"/><rect x="65" y="125" width="154" height="16" rx="6" fill="#f1ecf6"/><path d="m205 130 5 3-5 3" stroke="#724d97"/><rect x="202" y="12" width="48" height="47" rx="14" fill="#432363" transform="rotate(12 202 12)"/><path d="m225 24 2 10 10 3-10 3-3 10-2-10-9-3 10-3 2-10Z" fill="#cda2f7"/><path d="m39 111-5 8 8 3M256 100l8 3-5 8" stroke="#9671bb" stroke-width="2"/>',
    nodes: '<path d="M72 91h46m50 0h50M148 43v28m0 42v30M87 50l38 27m46 28 38 26M87 132l37-27m47-28 37-27" stroke="#96c6d0" stroke-width="2" stroke-dasharray="5 5"/><rect x="119" y="64" width="58" height="55" rx="17" fill="#69a4b0"/><path d="m135 83 7-7m-7 7 7 7m20-7-7-7m7 7-7 7m-9 11h9" stroke="#f3fbfc" stroke-width="3" stroke-linecap="round"/><g fill="#fcfbfd" stroke="#a8cbd2" stroke-width="2"><rect x="49" y="66" width="43" height="43" rx="12"/><rect x="212" y="66" width="43" height="43" rx="12"/><rect x="129" y="18" width="37" height="30" rx="10"/><rect x="129" y="136" width="37" height="30" rx="10"/></g><g fill="#a2d0d9"><circle cx="70" cy="87" r="8"/><circle cx="233" cy="87" r="8"/><circle cx="77" cy="41" r="9"/><circle cx="218" cy="41" r="9"/><circle cx="77" cy="141" r="9"/><circle cx="218" cy="141" r="9"/></g>',
    workflow: '<path d="M73 87h150M150 87v45" stroke="#d27fbd" stroke-width="2" stroke-dasharray="5 4"/><rect x="24" y="57" width="65" height="62" rx="14" fill="#fef8fc" stroke="#dfa5d0" stroke-width="2"/><rect x="118" y="57" width="65" height="62" rx="14" fill="#b15099"/><rect x="211" y="57" width="65" height="62" rx="14" fill="#fef8fc" stroke="#dfa5d0" stroke-width="2"/><rect x="128" y="132" width="45" height="28" rx="8" fill="#f8e9f4" stroke="#dfa5d0"/><path d="M43 78h26m-26 8h20m-20 8h26" stroke="#c67ab3" stroke-width="3" stroke-linecap="round"/><path d="m145 73-9 16h12l-2 14 15-20h-12l5-10" fill="#f9dff3"/><path d="m231 87 9 8 15-17" stroke="#b55b9f" stroke-width="3" stroke-linecap="round"/><circle cx="99" cy="34" r="4" fill="#de9fce"/><path d="m192 29 4 7 8 2-8 2-4 7-2-7-7-2 7-2 2-7" fill="#d581c0"/>',
    code: '<rect x="40" y="26" width="221" height="134" rx="14" fill="#fefcff" stroke="#c7b8d6" stroke-width="2"/><path d="M40 51h221" stroke="#dfd5e9"/><circle cx="56" cy="39" r="3" fill="#d3c6df"/><circle cx="68" cy="39" r="3" fill="#e3dce9"/><path d="m72 76 10 7-10 7m20 0h29" stroke="#a08ab6" stroke-width="3" stroke-linecap="round"/><path d="M72 106h55m-55 13h92m-92 13h65" stroke="#e2d9eb" stroke-width="6" stroke-linecap="round"/><rect x="181" y="68" width="56" height="65" rx="12" fill="#e5dbef"/><path d="m199 88-8 8 8 8m19-16 8 8-8 8m-9-20-5 26" stroke="#8e75a7" stroke-width="3" stroke-linecap="round"/>'
  };
  return start + (arts[kind] ?? arts.prompt) + end;
}
function courseVisual(c, extra = '') { const image = ({prompt:1,nodes:2,workflow:3,code:4})[c.art] ?? 1; return `<div class="course-visual ${c.color} ${extra}"><span class="visual-label">${escape(c.badge)}</span><img class="course-photo" src="assets/course-${image}.png" alt=""><span class="visual-number">PENTASKILL / 0${c.stage + 1}</span></div>`; }
function courseCard(c) { const followed=favoriteIds.has(c.id);return `<article class="course-card">${courseVisual(c)}<div class="course-body"><div class="course-category"><span>${escape(c.category)}</span><button type="button" class="favorite-button" data-action="favorite" data-id="${escape(c.id)}" aria-pressed="${followed}" aria-label="${followed?'取消追蹤':'追蹤'}：${escape(c.title)}" title="${followed?'取消追蹤':'追蹤課程'}">${followed?'♥':'♡'}</button></div><h3><a href="#course/${c.id}">${escape(c.title)}</a></h3><div class="course-meta"><span>◷ ${escape(c.duration)}</span><span>▤ ${c.lessons} 個單元</span></div><div class="course-bottom"><span class="price"><small>NT$</small>${c.price.toLocaleString('zh-TW')}</span><a href="#course/${c.id}" class="text-link" aria-label="了解課程：${escape(c.title)}"><span class="course-link-label">了解課程 ↗</span><span class="magnifier-glass" aria-hidden="true"></span></a></div></div></article>`; }
function teaserMap() { return `<div class="path-line">${stages.map((s, i) => `<a class="path-step" href="#map">${stageIcon(i)}<strong>${s.short}</strong><small>LEVEL ${s.number}</small></a>`).join('')}</div>`; }
function heroArt() { return `<div class="hero-art" aria-label="課程學習筆記示意"><div class="workshop-sheet"><div class="workshop-top"><span>精五門　學習筆記</span><span>課程內容示意</span></div><h2>把問題說清楚</h2><p>從第一個好問題開始，練習讓 AI 理解你的需求。</p><ol><li><b>描述任務</b><small>說明你希望完成什麼</small></li><li><b>補足情境與限制</b><small>提供背景、格式與需要注意的細節</small></li><li><b>檢查與調整</b><small>查核回答，再依需求修改</small></li></ol></div></div>`; }

let bannerTimer, exploreObserver;
function mountCourseBanner() {
  clearInterval(bannerTimer);
  const courses = visibleCourses().filter(c => c.featured !== false);
  const hero = $('.hero');
  if (!hero || !courses.length) return;
  const banner = document.createElement('section');
  banner.className = 'featured-banner';
  banner.setAttribute('aria-label', '精選課程輪播');
  banner.setAttribute('aria-roledescription', '輪播');
  hero.before(banner);
  let current = 0, paused = matchMedia('(prefers-reduced-motion: reduce)').matches;
  banner.innerHTML = `<div class="featured-banner-stage">${courses.map((c, i) => {
    const image = ({ prompt: 1, nodes: 2, workflow: 3, code: 4 })[c.art] ?? 1;
    return `<article class="featured-banner-card" data-index="${i}" aria-label="第 ${i + 1} 張，共 ${courses.length} 張"><img src="assets/course-${image}.png" alt=""><div class="featured-banner-copy"><span>精五門精選課程</span><h2>${escape(c.title)}</h2><p>${escape(c.subtitle)}</p><a class="button button-light featured-banner-link" href="#course/${escape(c.id)}"><span>查看課程 →</span></a></div><button class="featured-banner-select" type="button" data-banner="select" data-index="${i}" aria-label="切換至 ${escape(c.title)}"></button></article>`;
  }).join('')}</div><div class="featured-banner-controls"><button type="button" data-banner="previous" aria-label="上一張">←</button><div class="featured-banner-dots" aria-label="選擇課程">${courses.map((c, i) => `<button type="button" class="featured-banner-dot" data-banner="dot" data-index="${i}" aria-label="第 ${i + 1} 張：${escape(c.title)}"></button>`).join('')}</div><span class="featured-banner-count" aria-live="polite"></span><button type="button" data-banner="next" aria-label="下一張">→</button><button type="button" data-banner="pause"></button></div>`;
  const cards = $$('.featured-banner-card', banner), dots = $$('.featured-banner-dot', banner);
  const paint = () => {
    cards.forEach((card, i) => {
      let distance = i - current;
      if (distance > courses.length / 2) distance -= courses.length;
      if (distance < -courses.length / 2) distance += courses.length;
      if (courses.length === 2 && distance === -1) distance = 1;
      card.style.setProperty('--distance', distance);
      card.style.setProperty('--depth', Math.abs(distance));
      card.style.zIndex = String(courses.length - Math.abs(distance));
      card.classList.toggle('is-current', distance === 0);
      card.classList.toggle('is-visible', Math.abs(distance) <= 2);
      card.classList.toggle('is-next', distance === 1);
      $('.featured-banner-copy', card).setAttribute('aria-hidden', String(distance !== 0));
      const link = $('a', card), select = $('.featured-banner-select', card);
      link.tabIndex = distance === 0 ? 0 : -1;
      const selectable = matchMedia('(max-width: 760px)').matches ? distance === 1 : distance !== 0 && Math.abs(distance) <= 2;
      select.tabIndex = selectable ? 0 : -1;
      select.disabled = !selectable;
    });
    dots.forEach((dot, i) => dot.setAttribute('aria-current', String(i === current)));
    $('.featured-banner-count', banner).textContent = `${current + 1} / ${courses.length}`;
    const pauseButton = $('[data-banner="pause"]', banner);
    pauseButton.setAttribute('aria-label', paused ? '播放輪播' : '暫停輪播');
    pauseButton.setAttribute('aria-pressed', String(paused));
    pauseButton.textContent = paused ? '▷' : 'Ⅱ';
  };
  const start = () => {
    clearInterval(bannerTimer);
    if (!paused && courses.length > 1 && !document.hidden && !banner.matches(':hover') && !banner.contains(document.activeElement)) {
      bannerTimer = setInterval(() => { if (!modal.open && !document.hidden) { current = (current + 1) % courses.length; paint(); } }, 6000);
    }
  };
  banner.addEventListener('click', e => {
    const button = e.target.closest('[data-banner]');
    if (!button) return;
    const action = button.dataset.banner;
    if (action === 'pause') paused = !paused;
    else if (action === 'select' || action === 'dot') current = Number(button.dataset.index);
    else current = (current + (action === 'next' ? 1 : courses.length - 1)) % courses.length;
    paint();
    if (action === 'select') dots[current].focus({ preventScroll: true });
    start();
  });
  banner.addEventListener('mouseenter', () => clearInterval(bannerTimer));
  banner.addEventListener('mouseleave', start);
  banner.addEventListener('focusin', () => clearInterval(bannerTimer));
  banner.addEventListener('focusout', e => { if (!banner.contains(e.relatedTarget)) start(); });
  let touchStart = null, suppressClick = false;
  const stage = $('.featured-banner-stage', banner);
  stage.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) return;
    suppressClick = false;
    touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    clearInterval(bannerTimer);
  }, { passive: true });
  stage.addEventListener('touchend', e => {
    if (touchStart && e.changedTouches.length && matchMedia('(max-width: 760px)').matches) {
      const dx = e.changedTouches[0].clientX - touchStart.x;
      const dy = e.changedTouches[0].clientY - touchStart.y;
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
        current = (current + (dx < 0 ? 1 : courses.length - 1)) % courses.length;
        suppressClick = true;
        paint();
      }
    }
    touchStart = null;
    start();
  }, { passive: true });
  stage.addEventListener('touchcancel', () => { touchStart = null; start(); }, { passive: true });
  stage.addEventListener('click', e => {
    if (suppressClick) { e.preventDefault(); e.stopPropagation(); suppressClick = false; }
  }, true);
  const onResize = () => { if (banner.isConnected) { paint(); start(); } else window.removeEventListener('resize', onResize); };
  window.addEventListener('resize', onResize);
  paint(); start();
}

function home() {
  main.innerHTML = `<div class="wrap"><section class="hero"><div class="hero-copy"><div class="hero-tag">上班族進修 × 銀髮族樂學</div><h1 class="brand-headline">學得精 • 學得快 • <em>學得好</em></h1><p><span class="hero-intro-line">零基礎也能輕鬆上手！專為上班族與樂活銀髮族打造，</span><span class="hero-intro-line">金牌業師1對1耐心教導，學會實用技能，做出自己獨一無二精彩的作品</span></p><div class="hero-buttons"><a class="button" href="#courses"><span class="explore-label">探索精選課程</span><span class="explore-arrow" aria-hidden="true"><img src="assets/explore-arrow.png" alt=""></span></a><button class="text-link hero-quiz-link" data-action="learning-goals">找適合我的 AI 課程<span class="quiz-arrow" aria-hidden="true"><img src="assets/quiz-arrow.png" alt=""></span></button></div><div class="hero-caption"><span>✓ 多元實用課程</span><span>✓ 業師耐心帶練</span><span>✓ 依自己的步調學</span></div></div>${heroArt()}</section><div class="trust-strip"><span><b>◈</b> 清楚分級，不再盲目選課</span><span><b>⌘</b> 從觀念走向真實作品</span><span><b>⚑</b> 任務闖關，看見每次進步</span><span><b>◎</b> 1 對 1，卡關有人陪</span></div><section class="section" aria-labelledby="featured-title"><div class="section-head"><div><span class="section-kicker">精選課程</span><h2 id="featured-title">下一個技能，從這堂開始</h2><p>依照興趣與程度，找到適合自己的課程。</p></div><a class="text-link" href="#courses">探索所有課程 ↗</a></div><div class="section-head"><div class="filter-row">${filters()}</div><div class="carousel-controls" aria-label="精選課程輪播"><button class="icon-button" data-action="prev-slide" aria-label="上一組精選課程">←</button><small id="slide-label"></small><button class="icon-button" data-action="next-slide" aria-label="下一組精選課程">→</button><button class="icon-button" id="carousel-pause" data-action="pause-carousel" aria-label="暫停自動輪播">Ⅱ</button></div></div><div class="course-grid" id="featured-grid"></div></section><section class="path-teaser"><div><h2>想學 AI，<br>從哪裡開始？</h2><p>6 道小題找到起點，跟著地圖輕鬆練習。</p><a class="text-link" href="#map">打開我的學習地圖 →</a></div>${teaserMap()}</section><section class="coaching-teaser"><div class="coaching-graphic" aria-hidden="true">◎</div><div><h3>遇到卡關，不用一個人硬撐。</h3><p>帶著問題來，和業師一起拆解。透過 Zoom，專注在真正的學習。</p></div><a class="button button-outline" href="#coaching">認識 1 對 1 個教 ↗</a></section></div>`;
  renderFeatured();
  mountCourseBanner();
  const exploreLabel = $('.explore-label', main);
  if (exploreLabel && 'IntersectionObserver' in window) {
    const observer = exploreObserver = new IntersectionObserver((entries) => {
      if (!exploreLabel.isConnected) { observer.disconnect(); return; }
      if (entries.some(entry => entry.isIntersecting)) {
        exploreLabel.classList.add('is-visible');
        observer.disconnect();
      }
    }, { threshold: 0.7 });
    observer.observe(exploreLabel);
  } else if (exploreLabel) exploreLabel.classList.add('is-visible');
  const grid = $('#featured-grid');
  grid.addEventListener('mouseenter', stopCarousel);
  grid.addEventListener('focusin', stopCarousel);
  startCarousel();
}
function filters() { return [{ id: 'all', name: '全部課程' }, ...(publishedCatalog ? catalogCategories : stages.map((s, i) => ({ id: String(i), name: s.short })))].map(f => `<button class="filter ${filter === f.id ? 'active' : ''}" data-action="filter" data-filter="${escape(f.id)}" aria-pressed="${filter === f.id}">${escape(f.name)}</button>`).join(''); }
function filtered() { return visibleCourses().filter(c => (filter === 'all' || (publishedCatalog ? c.categoryId : String(c.stage)) === filter) && (!search || `${c.title} ${c.category} ${c.subtitle}`.toLowerCase().includes(search.toLowerCase()))); }
function renderFeatured() {
  const list = filtered(), grid = $('#featured-grid');
  if (!grid) return;
  carouselIndex = list.length ? ((carouselIndex % list.length) + list.length) % list.length : 0;
  const count = matchMedia('(max-width:760px)').matches ? 1 : matchMedia('(max-width:1024px)').matches ? 2 : 3;
  const cards = list.length <= count ? list : Array.from({ length: count }, (_, i) => list[(carouselIndex + i) % list.length]);
  grid.innerHTML = cards.length ? cards.map(courseCard).join('') : '<div class="empty empty-filter">這個階段的課程正在準備中，先探索其他課程吧。</div>';
  $('#slide-label').textContent = `${list.length ? carouselIndex + 1 : 0} / ${list.length}`;
  $$('[data-action="prev-slide"], [data-action="next-slide"]').forEach(b => b.disabled = list.length <= count);
}
function stopCarousel() { clearInterval(carouselTimer); carouselTimer = null; const b = $('#carousel-pause'); if (b) { b.textContent = '▷'; b.setAttribute('aria-label', '啟動自動輪播'); } }
function startCarousel() { stopCarousel(); if (matchMedia('(prefers-reduced-motion:reduce)').matches) return; carouselTimer = setInterval(() => { if (!document.hidden && !modal.open) { carouselIndex++; renderFeatured(); } }, 6500); const b = $('#carousel-pause'); if (b) { b.textContent = 'Ⅱ'; b.setAttribute('aria-label', '暫停自動輪播'); } }
document.addEventListener('visibilitychange', () => { if (document.hidden) stopCarousel(); });

function catalog() {
  main.innerHTML = `<div class="wrap"><div class="page-heading"><span class="eyebrow">FIND YOUR NEXT SKILL</span><h1>好奇心，值得一堂好課。</h1><p>依照程度探索課程，或先做小測驗。每個人都有自己的起點，不用急著跟上別人的進度。</p></div><div class="catalog-tools"><div class="filter-row">${filters()}</div><label class="search"><span class="field-hint">搜尋課程</span><input type="search" id="course-search" placeholder="試試「入門」或「API」" value="${escape(search)}"></label></div><div class="course-grid catalog-full" id="catalog-grid"></div></div>`;
  renderCatalog();
  $('#course-search').addEventListener('input', e => { search = e.target.value; renderCatalog(); });
}
function renderCatalog() { $('#catalog-grid').innerHTML = filtered().map(courseCard).join('') || '<div class="empty empty-filter">沒有找到符合的課程。試試其他關鍵字或程度。</div>'; }

function detail(id) {
  const c = courseById(id);
  if (!c?.published) { main.innerHTML = '<div class="wrap section"><div class="empty">這門課目前未上架。<a class="text-link" href="#courses">回到課程商城 →</a></div></div>'; return; }
  main.innerHTML = `<div class="wrap"><div class="page-heading"><a href="#courses" class="text-link">← 所有課程</a><p class="section-kicker">LEVEL 0${c.stage + 1} / ${escape(c.category)}</p><h1>${escape(c.title)}</h1><p>${escape(c.description)}</p></div><div class="two-col"><div>${courseVisual(c, 'course-detail-art')}<div class="panel"><h3>練完這堂課，你可以……</h3><ul>${c.outcomes.map(s => `<li>${escape(s)}</li>`).join('')}</ul><p>${escape(c.duration)} · ${c.lessons} 個單元 · ${escape(c.instructor)}</p><button class="text-link" data-action="video">先看一段播放示範 →</button></div></div><div class="panel"><span class="section-kicker">CHOOSE YOUR LEARNING PACE</span><h3>想學會，也想真的做出來？</h3>${planChoices(c)}<p class="note">依你的程度與目標，安排最適合的 1 對 1 陪跑，學習更有效率。</p><a class="text-link magnifier-link" href="#consultation/${escape(c.id)}" data-action="consultation" data-id="${escape(c.id)}" aria-label="了解適合你的陪跑專案"><span class="course-link-label">了解適合你的陪跑專案</span><span class="magnifier-glass" aria-hidden="true"></span></a></div></div></div>`;
  const page=main.querySelector('.two-col > .panel');
  mountPurchaseActions(page,c.id,()=>request('/api/payments/status'));
}
function planChoices(c) { return `<div class="plan-options"><label class="plan-option"><input type="radio" name="plan" value="recorded" checked> 錄播自學<strong>${money(c.price)}</strong><small>完整錄播課程，依自己的步調學習</small></label><label class="plan-option"><input type="radio" name="plan" value="coaching"> 錄播課程＋1 對 1 個教<strong>????</strong><small>依個人程度與需求，安排適合的陪跑服務</small></label></div>`; }
function consultation(id){
  const course=courseById(id);if(!course?.published)return;
  openDialog(`<span class="section-kicker">CUSTOM LEARNING</span><h2 id="modal-title" class="modal-heading">學習需求與客製化諮詢</h2><p class="modal-subtitle">告訴我們您的學習需求，我們將依您提供的聯絡方式回覆。</p><form id="consultation-form" class="form-grid"><label class="field">姓名／稱呼<input name="name" required maxlength="50" autocomplete="name"></label><label class="field">聯絡電話<input name="phone" type="tel" required maxlength="40" autocomplete="tel"></label><label class="field">電子郵件<input name="email" type="email" required maxlength="254" autocomplete="email"></label><label class="field">諮詢課程<input name="course" required maxlength="160" value="${escape(course.title)}" readonly></label><label class="field">目前身分<select name="identity"><option>上班族</option><option>在學學生／應屆畢業生</option><option>待業中</option><option>自由接案／創業</option><option>其他</option></select></label><label class="field">核心學習目標<select name="goal"><option>職場技能提升</option><option>轉職</option><option>接案／作品集</option><option>興趣探索</option><option>其他</option></select></label><label class="field">目前的實務基礎<select name="experience"><option>零基礎</option><option>曾自學，想加強實作</option><option>已有基礎，希望進一步精進</option></select></label><label class="field">每週預計投入時間<select name="timePerWeek"><option>1～3 小時</option><option>4～8 小時</option><option>9 小時以上</option></select></label><label class="field">希望優先協助<select name="priorityHelp"><option>了解課程與安排</option><option>解決使用工具遇到的問題</option><option>其他</option></select></label><label class="field">想補充的需求（選填）<textarea name="notes" rows="3" maxlength="1000" placeholder="例如：希望安排的堂數、方便聯絡時間"></textarea></label><p class="note">送出後，我們會使用您提供的資料聯絡您。</p><div class="modal-actions"><button class="button" type="submit">送出諮詢</button><a class="social-btn social-line" href="https://lin.ee/yq4lFuv" target="_blank" rel="noopener noreferrer" aria-label="透過 LINE 聯絡我們" title="透過 LINE 聯絡我們"><img src="assets/line.svg" alt="" width="23" height="23"></a></div><p class="error-text" id="consultation-message" role="status"></p></form>`);
  const form=$('#consultation-form');form.addEventListener('submit',async event=>{event.preventDefault();const button=form.querySelector('button[type="submit"]'),message=$('#consultation-message');if(button.disabled)return;button.disabled=true;message.textContent='正在送出…';try{await request('/api/consultation',{method:'POST',data:Object.fromEntries(new FormData(form))});closeDialog();toast('已收到您的諮詢，我們將與您聯絡。')}catch(error){message.textContent=error.message}finally{button.disabled=false}});
}
function previewOrder(id) {
  const c = courseById(id); if (!c?.published) return;
  const kind = $('input[name="plan"]:checked', main)?.value ?? 'recorded';
  const plan = pricePlan(c, kind);
  openDialog(`<span class="section-kicker">YOUR PLAN SUMMARY</span><h2 id="modal-title" class="modal-heading">把下一步，安排好。</h2><p class="modal-subtitle">${escape(c.title)}</p><div class="quote-summary">${kind === 'coaching' ? '錄播＋業師陪跑' : '錄播自學'}<strong>${money(plan.amount)}</strong>${plan.coachingCredits} 堂個教 · TWD · 示範價格</div><p class="note warn">目前可保存方案草稿，尚未開放付款。保存不會扣款、不會開通課程，也不會核發個教堂數。</p><div class="modal-actions"><button class="button" data-action="save-order" data-id="${c.id}" data-plan="${kind}">保存我的方案草稿</button><button class="text-link" data-action="close-modal">再想一下</button></div>`);
}
function quote(id) {
  const c = courseById(id) ?? visibleCourses()[0];
  if (!c) { toast('目前沒有上架課程可規劃報價。'); return; }
  openDialog(`<span class="section-kicker">A PLAN THAT FITS YOU</span><h2 id="modal-title" class="modal-heading">規劃你的個教方案</h2><p class="modal-subtitle">先試算不同堂數的學習組合。正式報價將由顧問確認內容、效期與受益學員。</p><form id="quote-form" class="form-grid"><label class="field">課程<select name="course">${visibleCourses().map(x => `<option value="${x.id}" ${x.id === c.id ? 'selected' : ''}>${escape(x.title)}</option>`).join('')}</select></label><label class="field">個教堂數<select name="credits"><option value="2">2 堂 × 60 分鐘</option><option value="4">4 堂 × 60 分鐘</option><option value="6">6 堂 × 60 分鐘</option></select></label><button class="button" type="submit">試算學習組合</button></form><div id="quote-result" aria-live="polite"></div>`);
  $('#quote-form').addEventListener('submit', e => { e.preventDefault(); const f = new FormData(e.target), selected = courseById(f.get('course')), credits = Number(f.get('credits')); if (!selected || ![2, 4, 6].includes(credits)) return; const unit = (selected.coachingPrice - selected.price) / selected.credits; $('#quote-result').innerHTML = `<div class="quote-summary">${escape(selected.title)}<br>錄播＋${credits} 堂個教<strong>${money(selected.price + unit * credits)}</strong>本次僅為示範試算，不是有效報價單。<br>正式流程：顧問開單 → 學員確認 → 付款驗證 → 核發授權與堂數。</div>`; });
}

function map() {
  main.innerHTML = `<div class="wrap"><div class="page-heading"><span class="eyebrow">EVERY EXPERT WAS ONCE A BEGINNER</span><h1>你的 AI 升級地圖</h1><p>從輕鬆起步到開發創造。找到適合的起點，一步一步練出真正的能力。</p></div><section class="map-hero"><div><span class="section-kicker">${state.assessment ? 'YOUR STARTING POINT' : 'NOT SURE WHERE TO START?'}</span><h2>${state.assessment ? `建議從「${stages[state.assessment.stage].name}」出發` : '不確定從哪開始？先來一場暖身。'}</h2><p>6 題情境測驗 · 約 2 分鐘 · 可以重測，也可以自由探索其他階段</p></div><button class="button" data-action="quiz">${state.assessment ? '重新測驗' : '開始起點小測驗'} ↗</button></section><div class="map-layout"><div class="journey" aria-label="學習階段">${stages.map((s, i) => `<button class="journey-node ${mapStage === i ? 'selected' : ''}" data-action="map-stage" data-stage="${i}" aria-pressed="${mapStage === i}">${stageIcon(i)}<div><span class="node-index">LEVEL ${s.number} / ${s.label}</span>${state.assessment?.stage === i ? '<span class="node-badge">推薦起點</span>' : ''}<h3>${s.name}${state.completed.includes(s.id) ? ' ✓' : ''}</h3><p>${s.description}</p></div></button>`).join('')}</div><aside><div class="panel map-detail" id="map-detail"></div><div class="xp-card"><span class="eyebrow" style="color:#c6b2da">YOUR ADVENTURE LOG</span><div class="xp-num">${experience(state.completed)} <small>XP</small></div><div class="badge-row">${stages.map((s, i) => `<span class="achievement ${state.completed.includes(s.id) ? 'earned' : ''}" title="${s.name}${state.completed.includes(s.id) ? '：已完成任務' : '：尚未完成任務'}">${symbols[i]}</span>`).join('')}</div><p>答對任務累積經驗值，同一關只獲獎一次。<br>這是學習成就，與購課權限、折抵金分開。</p></div></aside></div></div>`;
  mapDetail();
}
function mapDetail() {
  const s = stages[mapStage], c = courseById(s.courseId), done = state.completed.includes(s.id);
  $('#map-detail').innerHTML = `${stageIcon(mapStage)}<span class="section-kicker">${s.skill}</span><h3>${s.name}</h3><p>${s.description}</p><ul>${c.outcomes.map(t => `<li>${escape(t)}</li>`).join('')}</ul><button class="button button-outline" data-action="quest" data-stage="${mapStage}">${done ? '再次練習' : `挑戰暖身關卡 ＋${s.xp} XP`} ↗</button><br>${c.published ? `<a class="text-link" href="#course/${c.id}">推薦課程：${escape(c.category)} →</a>` : '<p class="muted">對應課程準備中，可先挑戰暖身任務。</p>'}`;
}
const learningGoals = [
  { id: 'ai-starter', label: '日常與工作中使用 AI', detail: '從提問、整理資訊與查核回答開始' },
  { id: 'ai-foundations', label: '理解 AI 的原理', detail: '了解模型、資料與 AI 的限制' },
  { id: 'ai-workflows', label: '讓工作流程更有效率', detail: '學習運用工具與自動化流程' },
  { id: 'ai-developer', label: '開發 AI 工具或應用', detail: '用程式與 AI 技術打造作品' }
];
let selectedLearningGoal = null;
function chooseLearningGoal() {
  stopCarousel();
  selectedLearningGoal = null;
  openDialog(`<span class="section-kicker">找到適合你的課程</span><h2 id="modal-title" class="modal-heading">你想學什麼？</h2><p class="modal-subtitle">先選最有興趣的方向，接著告訴我們你的經驗。</p><div class="quiz-options">${learningGoals.map(goal => `<button class="quiz-option goal-option" data-action="choose-learning-goal" data-id="${goal.id}"><span><strong>${goal.label}</strong><small>${goal.detail}</small></span></button>`).join('')}</div><div class="modal-actions"><button class="text-link" data-action="quiz">還不知道從哪開始？做小測驗 →</button><a class="text-link" href="#courses" data-action="close-modal">瀏覽所有課程 →</a></div>`);
}
function chooseLearningExperience(id) {
  selectedLearningGoal = learningGoals.find(goal => goal.id === id);
  if (!selectedLearningGoal) return;
  openDialog(`<span class="section-kicker">你想學：${escape(selectedLearningGoal.label)}</span><h2 id="modal-title" class="modal-heading">你目前的經驗是？</h2><p class="modal-subtitle">選最接近目前狀況的選項即可，不是考試。</p><div class="quiz-options"><button class="quiz-option" data-action="recommend-learning" data-level="beginner">剛開始接觸，希望有人帶著從基礎學起</button><button class="quiz-option" data-action="recommend-learning" data-level="experienced">已有一些相關經驗，想往這個方向深入</button></div><div class="modal-actions"><button class="button button-outline" data-action="learning-goals">← 重新選擇方向</button><button class="text-link" data-action="quiz">不確定程度？做小測驗 →</button></div>`);
}
function recommendLearning(level) {
  if (!selectedLearningGoal || !['beginner', 'experienced'].includes(level)) return;
  const goal = selectedLearningGoal;
  const target = courseById(goal.id);
  const beginner = courseById('ai-starter');
  const recommended = level === 'beginner' && beginner?.published ? beginner : target;
  const available = recommended?.published;
  const alternative = target?.published && target.id !== recommended?.id ? target : null;
  openDialog(`<span class="section-kicker">依你的興趣與經驗推薦</span><h2 id="modal-title" class="modal-heading">${available ? '可以先從這堂課開始' : '這個方向的課程準備中'}</h2><p class="modal-subtitle">你想學「${escape(goal.label)}」，${level === 'beginner' ? '希望從基礎開始' : '已有一些相關經驗'}。這是初步建議，你可以自由選擇其他課程。</p>${available ? `<div class="success-box"><strong>${escape(recommended.title)}</strong><p>${escape(recommended.subtitle)}</p><a class="text-link" href="#course/${escape(recommended.id)}" data-action="close-modal">查看推薦課程 →</a></div>` : '<p>目前沒有可推薦的上架課程，歡迎先瀏覽其他課程。</p>'}${alternative ? `<p class="note">有興趣時也可以看看：<a href="#course/${escape(alternative.id)}" data-action="close-modal">${escape(alternative.title)} →</a></p>` : ''}<div class="modal-actions"><button class="button button-outline" data-action="learning-goals">重新選擇</button><a class="text-link" href="#courses" data-action="close-modal">瀏覽所有課程 →</a></div>`);
}
function startQuiz() { stopCarousel(); quizAnswers = []; quizIndex = 0; quizQuestion(); }
function quizQuestion() {
  const q = questions[quizIndex];
  openDialog(`<span class="section-kicker">找到起點小測驗 · ${quizIndex + 1} / ${questions.length}</span><div class="quiz-progress" aria-label="第 ${quizIndex + 1} 題，共 ${questions.length} 題">${questions.map((_, i) => `<span class="${i <= quizIndex ? 'filled' : ''}"></span>`).join('')}</div><h2 id="modal-title" class="modal-heading">${q.title}</h2><p class="modal-subtitle">選最接近你判斷的答案。不確定也沒關係，這是幫你找起點。</p><div class="quiz-options">${q.choices.map((choice, i) => `<button class="quiz-option ${quizAnswers[quizIndex] === i ? 'selected' : ''}" data-action="quiz-answer" data-answer="${i}" aria-pressed="${quizAnswers[quizIndex] === i}"><span class="quiz-letter">${'ABC'[i]}</span>${choice}</button>`).join('')}</div><div class="modal-actions">${quizIndex ? '<button class="button button-outline" data-action="quiz-back">← 上一題</button>' : ''}<button class="button" data-action="quiz-next" ${quizAnswers[quizIndex] === undefined ? 'disabled' : ''}>${quizIndex === questions.length - 1 ? '查看我的學習起點' : '下一題 →'}</button></div>`);
}
async function quizResult() {
  const result = assess(quizAnswers);
  if (account) { try { await request('/api/learning/assessment', { method: 'POST', data: { answers: quizAnswers } }); } catch (error) { toast(`測驗未同步：${error.message}`); return; } }
  state.assessment = result; state.answers = [...quizAnswers]; mapStage = result.stage; save();
  openDialog(`<span class="section-kicker">YOUR JOURNEY STARTS HERE</span><h2 id="modal-title" class="modal-heading">你已完成小測驗！</h2><p class="modal-subtitle">這次答對 ${result.correct} / ${result.total} 題。這些題目只能作為初步參考，不能完整代表你的能力；接下來選擇你想學的方向，我們再提供課程建議。</p><div class="result-bars">${stages.map((s, i) => `<div><span>${s.skill}</span><div class="progress-track"><span style="width:${result.mastery[i] * 100}%"></span></div><span>${result.scores[i]}/${result.totals[i]}</span></div>`).join('')}</div><div class="modal-actions"><button class="button" data-action="learning-goals">選擇我想學的方向 ↗</button><button class="text-link" data-action="quiz-go-map">查看學習地圖</button><button class="text-link" data-action="quiz">重新測驗</button></div>`);
}
function quest(index) {
  const q = quests[index]; if (!q) return;
  openDialog(`<span class="section-kicker">${stages[index].name} · 暖身任務</span><h2 id="modal-title" class="modal-heading">${q.title}</h2><p>${q.question}</p><div class="quiz-options">${q.choices.map((a, i) => `<button class="quiz-option" data-action="quest-answer" data-stage="${index}" data-answer="${i}"><span class="quiz-letter">${'ABC'[i]}</span>${a}</button>`).join('')}</div><div id="quest-feedback" aria-live="polite"></div>`);
}

function cart() {
  const items=state.orders.slice().reverse().map(order=>{
    const course=courseById(order.courseId);
    const title=course?.title ?? '課程資料暫時無法取得';
    const plan=order.kind==='coaching'?'錄播課程＋1 對 1 個教':'錄播自學';
    const price=order.kind==='coaching'?'需報價':money(order.amount);
    const link=course?.published?`<a class="text-link" href="#course/${encodeURIComponent(order.courseId)}">查看課程與結帳 →</a>`:'<span class="muted">課程目前無法購買</span>';
    return `<article class="cart-item"><div><h2>${escape(title)}</h2><p>${plan}</p><strong>${price}</strong></div><div class="cart-item-actions">${link}<button type="button" class="text-link cart-remove" data-action="remove-cart" data-id="${escape(order.id)}" aria-label="移除 ${escape(title)}">移除</button></div></article>`;
  }).join('');
  const cloud=!!account&&cloudCartUser===account.id;
  const backup=cloud&&cloudCartBackup.length?`<p class="note">這台裝置另有 ${cloudCartBackup.length} 筆原本的方案草稿，保留在本機。</p><button type="button" class="button button-outline" data-action="import-cart">匯入本機草稿</button>`:'';
  main.innerHTML=`<div class="wrap cart-page"><div class="page-heading"><span class="eyebrow">YOUR SELECTION</span><h1>購物車</h1><p>把想學的課程先放在這裡，準備好了再繼續。</p></div><section class="panel cart-panel">${items || '<div class="empty">購物車目前是空的。<br><a class="text-link" href="#courses">探索適合的課程 →</a></div>'}</section>${backup}<p class="note">${cloud?'購物車儲存在帳號，可跨裝置查看。':'購物車內容目前保存在這台瀏覽器。'}尚未付款或開通課程。錄播課程請進入課程頁進行測試結帳；陪跑方案價格與付款方式尚待確認。</p><a class="button button-outline" href="#courses">繼續探索課程</a></div>`;
}
async function coachingQuote(id) {
  main.innerHTML='<div class="wrap personal-quote-page"><div class="personal-quote-heading"><span class="section-kicker">A PLAN MADE FOR YOU</span><h1>你的專屬陪跑方案</h1><p>依照你的學習目標，為你安排適合的練習與陪伴。</p></div><section class="personal-quote-card" id="coaching-quote"><p role="status">正在載入報價…</p></section></div>';
  const panel=$('#coaching-quote');
  try {
    const quote=await request('/api/coaching-quote?id='+encodeURIComponent(id));
    if(!panel.isConnected)return;
    const expiry=new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',dateStyle:'medium',timeStyle:'short'}).format(new Date(quote.expiresAt));
    const plan=[quote.courseId?'錄播課程':'',quote.credits>0?'1 對 1 個教':''].filter(Boolean).join(' ＋ ');
    panel.innerHTML=`<div class="personal-quote-top"><div><span class="personal-quote-tag">專屬方案</span><h2>${escape(quote.courseTitle||'專屬個教方案')}</h2><p>${escape(plan)}</p></div><span class="personal-quote-symbol" aria-hidden="true">✦</span></div><div class="personal-quote-content"><h3>為你安排的學習內容</h3><p class="personal-quote-description">${escape(quote.description)}</p><div class="personal-quote-details">${quote.courseId?`<div><span>錄播課程</span><strong>${escape(quote.courseTitle)}</strong></div>`:''}${quote.credits>0?`<div><span>個教堂數</span><strong>${escape(quote.credits)} 堂</strong></div>`:''}<div><span>報價有效至</span><strong>${escape(expiry)}</strong><small>台北時間</small></div></div><div class="personal-quote-total"><div><span>專屬報價</span><strong>${money(quote.amount)}</strong></div><button class="button" type="button" disabled>確認方案並結帳</button></div><p class="personal-quote-note">目前為測試預覽，陪跑結帳功能尚在建置中；尚未付款或開通課程。</p></div>`;
    const button=panel.querySelector('button'),note=panel.querySelector('.personal-quote-note');
    const status=await request('/api/payments/status');if(!panel.isConnected)return;
    if(status.quoteStageAvailable){button.disabled=false;note.textContent='目前僅開放測試付款，不會進行正式收款。';button.addEventListener('click',async()=>{
      button.disabled=true;
      try{
        if(!await confirmPurchase({title:quote.courseTitle||'專屬個教方案',amount:money(quote.amount)})||!panel.isConnected)return;
        const result=await request('/api/payments/ecpay/quote-checkout',{method:'POST',data:{quoteId:id,termsVersion:purchaseTermsVersion}});
        if(result.action!=='https://payment-stage.ecpay.com.tw/Cashier/AioCheckOut/V5')throw new Error('付款測試網址不正確');
        const form=document.createElement('form');form.method='POST';form.action=result.action;
        for(const [name,value] of Object.entries(result.fields)){const field=document.createElement('input');field.type='hidden';field.name=name;field.value=String(value);form.append(field)}
        document.body.append(form);form.submit();
      }catch(error){note.textContent=error.message}finally{if(panel.isConnected)button.disabled=false}
    })}
  } catch(error) { if(panel.isConnected)panel.innerHTML=`<p role="alert">${escape(error.message)}</p>`; }
}
function member() {
  const progress = Math.round(state.progress), xp = experience(state.completed), c = initialCourses[0];
  main.innerHTML = `<div class="wrap"><div class="page-heading"><span class="eyebrow">A LITTLE PROGRESS, EVERY DAY</span><h1>歡迎回來，${escape(account.name)}。</h1><p>不用一步到位。今天再前進一小步，就很好。</p></div><div class="account-summary"><span>${escape(account.email)}</span><span class="pill">${roleLabel(account.role)}</span></div><div class="member-layout"><aside class="panel member-side"><div class="avatar" aria-hidden="true">✦</div><h3>${escape(account.name)}</h3><span class="pill">${roleLabel(account.role)}</span><div class="side-links"><a href="#member">◷ 我的學習紀錄</a><a href="#map">⚑ 地圖與成就</a><a href="#coaching">◎ 個教預約</a><button class="text-link" data-action="reset">清除這台裝置的體驗紀錄</button></div></aside><div><div class="stats-grid"><div class="stat"><strong>${xp}<small> XP</small></strong><span>累積學習經驗</span></div><div class="stat"><strong>${state.completed.length}<small> / 4</small></strong><span>已完成暖身任務</span></div><div class="stat"><strong>${state.bookings.length}</strong><span>體驗預約草稿</span></div></div><h3>繼續你的學習</h3><div class="continue-card">${courseVisual(c)}<div class="continue-copy"><span class="section-kicker">免費播放體驗 · 不代表已購課</span><h3>先感受一下，自己的學習節奏。</h3><p class="muted" style="font-size:14px;margin-bottom:0">使用公開示範影片體驗播放與進度記憶。</p><div class="progress-track"><span style="width:${progress}%"></span></div><button class="button button-small" data-action="video">${progress > 0 && progress < 100 ? '接續播放' : '開啟播放體驗'} ↗</button><small class="muted"> 已看 ${progress}%</small></div></div><div class="two-col"><div class="panel"><h3>我的方案草稿</h3>${state.orders.length ? state.orders.slice().reverse().map(o => `<div class="order-item"><strong>${escape(courseById(o.courseId)?.title)}</strong>${o.kind === 'coaching' ? '錄播＋個教' : '錄播自學'} · ${money(o.amount)}<br><small>草稿 · 未付款 · 未開通授權</small></div>`).join('') : '<div class="empty">還沒有方案草稿。<br><a class="text-link" href="#courses">探索適合的課程 →</a></div>'}</div><div class="panel"><h3>下一站，去哪裡？</h3><p>${state.assessment ? `你的推薦起點是「${stages[state.assessment.stage].name}」，先挑戰一個暖身任務吧。` : '先用 6 道情境題找到學習起點，再挑選適合自己的課程。'}</p><a href="#map" class="button button-outline">前往學習地圖 ↗</a></div></div><p class="note">${storageAvailable ? '帳號已登入。這些學習體驗與草稿紀錄目前僅存於本機，尚未跨裝置同步。' : '目前瀏覽器儲存不可用，體驗紀錄只會保留到頁面關閉。'}</p></div></div></div>`;
}

async function mountMyCourses() {
  const parent = $('.member-layout > div'); if (!parent) return;
  parent.querySelector('[data-my-courses]')?.remove();
  const panel = document.createElement('section'); panel.className='panel';panel.dataset.myCourses=''; panel.innerHTML='<h2>我的課程</h2><p role="status">正在載入課程授權…</p>'; parent.prepend(panel);
  try { const data=await request('/api/my-courses'); if(!panel.isConnected)return; const status=panel.querySelector('p'); if(!data.courses.length){status.textContent='目前沒有已開通的課程。';return;} status.remove(); for(const c of data.courses){const row=document.createElement('div');row.className='order-item';const title=document.createElement('strong');title.textContent=c.title;const meta=document.createElement('span');meta.textContent=`已開通 · 進度 ${c.progress}%`;const link=document.createElement('a');link.className='text-link';link.href=`#learn/${encodeURIComponent(c.id)}`;link.textContent='開始上課 →';row.append(title,meta,link);panel.append(row);} } catch(error){if(panel.isConnected)panel.querySelector('p').textContent=`無法載入課程：${error.message}`;}
}
async function mountCoachingCredits() {
  const parent=$('.member-layout > div');if(!parent)return;
  try{
    const data=await request('/api/coaching-credits');if(!parent.isConnected)return;
    const panel=document.createElement('section');panel.className='panel';
    const heading=document.createElement('h2');heading.textContent='我的個教堂數';
    const summary=document.createElement('p');summary.textContent=`可用 ${data.available} 堂 · 已保留 ${data.reserved} 堂 · 已使用 ${data.used} 堂 · 已到期 ${data.expired} 堂`;
    const title=document.createElement('h3');title.textContent='堂數異動紀錄';panel.append(heading,summary,title);
    const labels={grant:'增加',reserve:'預約保留',consume:'扣除',release:'釋放保留',refund:'退還'};
    if(!data.records.length){const empty=document.createElement('p');empty.textContent='目前沒有堂數異動紀錄。';panel.append(empty)}
    for(const record of data.records){const row=document.createElement('p');row.textContent=`${new Date(record.createdAt).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})} · ${labels[record.kind]??'異動'} ${record.quantity} 堂 · ${record.reason}`;panel.append(row)}
    parent.prepend(panel);
  }catch{/* 功能未開放時不顯示。 */}
}
async function mountPaymentOrders() {
  const parent=$('.member-layout > div');if(!parent)return;
  try {
    const config=await request('/api/payments/status');if(!config.stageAvailable||!parent.isConnected)return;
    const panel=document.createElement('section');panel.className='panel';panel.innerHTML='<h2>測試付款紀錄</h2><button type="button" class="button button-outline button-small">重新確認狀態</button><p role="status">正在載入付款紀錄…</p><div></div>';parent.prepend(panel);
    const button=panel.querySelector('button'),status=panel.querySelector('p'),list=panel.querySelector('div');
    const load=async()=>{if(button.disabled)return;button.disabled=true;status.textContent='正在確認付款狀態…';
      try {
        const data=await request('/api/payments/orders');if(!panel.isConnected)return;
        list.replaceChildren();status.textContent=data.orders.length?'':'目前沒有測試付款紀錄。';
        for(const order of data.orders){const row=document.createElement('div'),title=document.createElement('strong'),state=document.createElement('span');row.className='order-item';title.textContent=order.title;state.textContent=order.status==='paid'?(order.type==='quote'?'測試付款成功，請查看我的課程及個教堂數。':order.active?'付款成功，課程已開通':'付款成功，請聯絡客服確認課程權限'):'付款狀態確認中；若尚未付款，請先完成付款。';row.append(title,state);list.append(row)}
      }catch(error){if(panel.isConnected)status.textContent='無法載入付款紀錄，請稍後再試。'}finally{button.disabled=false}
    };
    button.addEventListener('click',()=>{load();mountMyCourses()});await load();
  }catch{}
}
function coaching() {
  const min = dateInTaipei(new Date(Date.now() + 73 * 3600 * 1000));
  main.innerHTML = `<div class="wrap"><div class="page-heading"><span class="eyebrow">YOUR NEXT BREAKTHROUGH, TOGETHER</span><h1>帶著問題來，<br>帶著下一步回去。</h1><p>1 對 1 個教，透過 Zoom 和業師專注討論你的作品與卡關。影音由外部平台承載，精五門負責課程、堂數與預約管理。</p></div><div class="two-col"><div class="panel"><span class="section-kicker">HOW IT WORKS</span><h3>把時間留給真正的練習。</h3><ul><li>選購含個教的方案，付款確認後取得堂數。</li><li>選擇業師時段，附上主題與希望獲得的協助。</li><li>預約確認後，在私人預約頁取得 Zoom 連結。</li><li>準時加入，每堂 60 分鐘，聚焦解決一個問題。</li></ul><p class="note">暫定規則：提前 72 小時預約；課前 48 小時可改期或取消並歸還堂數。正式規則將於營運驗收確認。會議使用等候室與密碼，連結不公開展示。</p><button class="text-link" data-action="quote">先規劃我的個教方案 →</button></div><div class="panel"><span class="section-kicker">TRY THE BOOKING FLOW</span><h3>試排一堂，看看流程。</h3><form id="booking-form" class="form-grid"><label class="field">業師<select name="instructor"><option value="mentor-ai">AI 實作業師 · 示範排班</option></select></label><div class="form-row"><label class="field">日期<input name="date" type="date" min="${min}" value="${min}" required></label><label class="field">時段（台北時間）<select name="slot"><option value="14:00">14:00–15:00</option><option value="16:00">16:00–17:00</option><option value="19:00">19:00–20:00</option></select></label></div><label class="field">這次想一起解決什麼？<textarea name="topic" minlength="4" maxlength="500" required placeholder="例如：想請老師檢視我的自動化流程，看看錯誤處理可以怎麼改善。"></textarea></label><p class="note warn">這是預約流程體驗，不會保留真實時段、不會扣堂數，也不會寄信或建立 Zoom 會議。</p><button class="button" type="submit">保存體驗預約草稿 ↗</button><p id="booking-error" class="error-text" role="alert"></p></form></div></div><section class="panel" style="margin-bottom:40px"><h3>我的體驗預約</h3><div id="booking-list">${bookingList()}</div></section></div>`;
  $('#booking-form').addEventListener('submit', e => { e.preventDefault(); const f = new FormData(e.target); try { const booking = validateBooking({ date: f.get('date'), slot: f.get('slot'), topic: f.get('topic'), existing: state.bookings }); state.bookings.push({ ...booking, id: crypto.randomUUID() }); save(); $('#booking-list').innerHTML = bookingList(); $('#booking-error').textContent = ''; toast('體驗預約草稿已保存，尚未預約真實時段。'); } catch (err) { $('#booking-error').textContent = err.message; } });
}
function bookingList() { return state.bookings.length ? state.bookings.map(b => `<div class="booking-item"><strong>${escape(b.date)} · ${escape(b.slot)}（Asia/Taipei）</strong>${escape(b.topic)}<br><small>草稿 · 未確認 · Zoom 連結於正式預約確認後提供</small><br><button class="text-link" data-action="remove-booking" data-id="${escape(b.id)}">移除此草稿</button></div>`).join('') : '<div class="empty">還沒有預約草稿。先試試上方的預約流程吧。</div>'; }

function video() {
  main.innerHTML = `<div class="wrap"><div class="page-heading"><a class="text-link" href="#member">← 我的學習</a><h1>每一次練習，都是前進。</h1><p>免費播放器驗收示範。此影片不是正式課程內容，不代表已取得付費課程授權。</p></div><div class="video-layout"><div><video id="learning-video" controls playsinline preload="metadata" aria-label="公開花卉示範影片"><source src="https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4" type="video/mp4">你的瀏覽器不支援影片播放。</video><div class="video-panel"><span class="section-kicker">播放體驗 / 單元 01</span><h2>先從一次小小的練習開始</h2><p class="muted" style="font-size:15px">使用影片本身的播放控制、暫停與跳轉；進度依實際播放位置保存。</p><div class="progress-track"><span id="video-progress" style="width:${state.progress}%"></span></div><p id="video-status" class="field-hint" aria-live="polite">影片載入中。上次播放位置 ${Math.round(state.progress)}%。</p><p class="note">正式版將由後端驗證購課資格，並提供受保護的影片播放 Token。示範來源：MDN 公開 CC0 影片。</p></div></div><aside class="panel"><h3>這一次，先體驗</h3><div class="lesson-list"><div class="lesson-row">▷ 01 · 播放與進度記憶<br><small>免費示範</small></div><div class="lesson-row locked">▣ 正式課程章節<br><small>付款開課與影片保護於後續階段串接</small></div></div><a href="#map" class="button button-outline button-small">試試暖身闖關 ↗</a></aside></div></div>`;
  const v = $('#learning-video'); let lastSave = 0;
  v.addEventListener('loadedmetadata', () => { if (Number.isFinite(v.duration) && state.progress < 99) v.currentTime = v.duration * state.progress / 100; $('#video-status').textContent = '影片已就緒；按播放開始練習。'; });
  const update = (force = false) => { if (!Number.isFinite(v.duration) || v.duration <= 0) return; state.progress = Math.min(100, v.currentTime / v.duration * 100); $('#video-progress').style.width = `${state.progress}%`; $('#video-status').textContent = `已播放 ${Math.round(state.progress)}% · ${Math.floor(v.currentTime)} / ${Math.floor(v.duration)} 秒`; if (force || Date.now() - lastSave > 5000) { save(); lastSave = Date.now(); } };
  v.addEventListener('timeupdate', () => update()); v.addEventListener('pause', () => update(true)); v.addEventListener('ended', () => update(true));
  v.addEventListener('error', () => { $('#video-status').textContent = '示範影片暫時無法載入，請確認網路連線後重試。'; });
}

function legacyAdmin() {
  main.innerHTML = `<div class="wrap"><div class="page-heading"><span class="eyebrow">COURSE WORKSPACE / PREVIEW</span><h1>把好課，整理得更清楚。</h1><p>管理者身分已驗證。課程管理目前仍為本機體驗，修改只影響此瀏覽器的示範資料。</p></div><p class="note warn">此專區已由後端驗證管理者身分；課程資料庫及操作稽核將於後續階段串接。</p><section class="panel" style="margin:25px 0 40px"><div class="admin-controls"><h2>課程管理</h2><button class="button button-small button-outline" data-action="restore-courses">還原示範課程</button></div><div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>課程</th><th>程度</th><th>錄播方案</th><th>陪跑方案</th><th>狀態</th><th>操作</th></tr></thead><tbody>${state.courses.map(c => `<tr><td><strong>${escape(c.title)}</strong><br><small class="muted">${c.id}</small></td><td>${stages[c.stage].short}</td><td>${money(c.price)}</td><td>${money(c.coachingPrice)}</td><td><span class="pill">${c.published ? '上架' : '草稿'}</span></td><td><button class="text-link" data-action="edit-course" data-id="${c.id}">編輯</button></td></tr>`).join('')}</tbody></table></div></section></div>`;
  const memberLink=document.createElement('a');memberLink.href='#members';memberLink.className='button button-outline';memberLink.textContent='檢閱會員資料 →';main.querySelector('.page-heading').append(memberLink);
  mountMemberDirectory();
}
function admin() { mountCloudAdmin(main, request, loadCatalog); }
function members() {
  main.innerHTML='<div class="wrap"><div class="page-heading"><a class="text-link" href="#admin">← 管理中心</a><h1>會員資料</h1><p>搜尋與檢閱學員、講師及管理者帳號。</p></div></div>';
  mountMemberDirectory();
}
function mountMemberDirectory() {
  const panel=document.createElement('section');panel.className='panel member-directory';
  panel.innerHTML='<div class="admin-controls"><h2>會員資料</h2><span class="pill">管理者專用</span></div><form class="member-filters"><label class="field">搜尋姓名或 Email<input name="search" type="search" maxlength="100" placeholder="輸入姓名或 Email"></label><label class="field">身分<select name="role"><option value="">全部身分</option><option value="student">學員</option><option value="instructor">講師</option><option value="admin">管理者</option></select></label><button type="submit" class="button button-small">搜尋</button></form><div class="member-directory-results" aria-live="polite"></div>';
  main.querySelector('.wrap').append(panel);
  const form=panel.querySelector('form'),results=panel.querySelector('.member-directory-results');let page=1,generation=0;
  async function load() {
    const version=++generation,values=new FormData(form),params=new URLSearchParams({search:values.get('search'),role:values.get('role'),page:String(page)});
    results.textContent='正在載入會員資料…';
    try {
      const data=await request('/api/admin/members?'+params);
      if(!panel.isConnected||version!==generation)return;
      results.innerHTML=data.members.length?`<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>姓名</th><th>Email</th><th>身分</th><th>狀態</th><th>註冊時間（台北）</th></tr></thead><tbody>${data.members.map(user=>`<tr><td>${escape(user.name)}</td><td>${escape(user.email)}</td><td>${roleLabel(user.role)}</td><td>${user.active?'啟用':'停用'}</td><td>${escape(new Date(user.createdAt).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false}))}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">沒有符合條件的會員。</div>';
      if(data.members.length){const rows=results.querySelectorAll('tbody tr');data.members.forEach((user,i)=>{const cell=rows[i].children[2],form=document.createElement('form'),select=document.createElement('select'),button=document.createElement('button');select.setAttribute('aria-label',`${user.name}的身分`);for(const [value,label] of [['student','學員'],['instructor','講師'],['admin','管理者']]){const option=document.createElement('option');option.value=value;option.textContent=label;option.selected=value===user.role;select.append(option)}button.textContent='儲存身分';button.className='button button-small button-outline';form.append(select,button);cell.replaceChildren(form);form.addEventListener('submit',async e=>{e.preventDefault();button.disabled=true;try{await request('/api/admin/role',{method:'POST',data:{userId:user.id,role:select.value}});toast('會員身分已更新，該帳號需重新登入。');await load()}catch(error){toast(error.message);button.disabled=false}})});}
      const pager=document.createElement('div');pager.className='member-pagination';
      const summary=document.createElement('span');summary.textContent=`共 ${data.total} 位會員 · 第 ${data.page} 頁`;pager.append(summary);
      for(const [label,delta,disabled]of [['上一頁',-1,page<=1],['下一頁',1,page*data.pageSize>=data.total]]){const b=document.createElement('button');b.className='button button-small button-outline';b.type='button';b.textContent=label;b.disabled=disabled;b.addEventListener('click',()=>{page+=delta;load();});pager.append(b);}
      results.append(pager);
    }catch(error){if(panel.isConnected&&version===generation)results.textContent=error.message;}
  }
  form.addEventListener('submit',e=>{e.preventDefault();page=1;load();});load();
}
function editCourse(id) {
  const c = courseById(id); if (!c) return;
  openDialog(`<span class="section-kicker">EDIT COURSE / PREVIEW</span><h2 id="modal-title" class="modal-heading">編輯課程</h2><form id="course-form" class="form-grid"><label class="field">課程名稱<input name="title" value="${escape(c.title)}" minlength="4" maxlength="80" required></label><label class="field">程度<select name="stage">${stages.map((s, i) => `<option value="${i}" ${i === c.stage ? 'selected' : ''}>${s.short}</option>`).join('')}</select></label><div class="form-row"><label class="field">錄播價格（TWD）<input name="price" type="number" min="0" step="1" value="${c.price}" required></label><label class="field">陪跑價格（含 ${c.credits} 堂）<input name="coachingPrice" type="number" min="0" step="1" value="${c.coachingPrice}" required></label></div><label class="field">上架狀態<select name="published"><option value="true" ${c.published ? 'selected' : ''}>上架</option><option value="false" ${!c.published ? 'selected' : ''}>草稿（不出現在商城）</option></select></label><p class="note">只修改本機驗收資料。正式版會由伺服器驗證管理權限、資料與價格版本。</p><button class="button" type="submit">保存體驗修改</button><p class="error-text" id="course-error" role="alert"></p></form>`);
  $('#course-form').addEventListener('submit', e => { e.preventDefault(); const values = Object.fromEntries(new FormData(e.target)); try { const update = validateCourse({ ...values, published: values.published === 'true' }); Object.assign(c, update); save(); closeDialog(); admin(); toast('課程體驗修改已保存到這台瀏覽器。'); } catch (err) { $('#course-error').textContent = err.message; } });
}

let authReady = false;
let returnAfterLogin = null;
let routeVersion = 0;
function activateAccountDrafts() {
  const key = account ? `${STORE}:${account.id}` : STORE;
  if (key !== storageKey) { cloudCartUser=null;cloudCartOffline=false;cloudCartBackup=[];cloudCartBackupKey='';readDrafts(key); mapStage = state.assessment?.stage ?? 0; }
  if (!account) favoriteIds.clear();
  updateAccountNav();
  updateCartCount();
}
function loginPage(destination = returnAfterLogin, mode = 'login') {
  returnAfterLogin = destination;
  mountAuth(main, { mode, onSuccess: async user => {
    activateAccountDrafts();
    try { await loadLearning(); } catch { toast('學習紀錄暫時無法載入，請稍後重試。'); }
    await loadCloudCart();
    const destinationAllowed = (!['admin','members'].includes(returnAfterLogin) || user.role === 'admin') && (returnAfterLogin !== 'instructor' || ['instructor','admin'].includes(user.role));
    const target = destinationAllowed && (['member','admin','instructor','members'].includes(returnAfterLogin) || /^quote\/[0-9a-f-]{36}$/i.test(returnAfterLogin??'')) ? returnAfterLogin : homeFor(user);
    if (location.hash === `#${target}`) await route(); else location.hash = target;
    toast(`登入成功，歡迎回來，${user.name}！`);
  } });
  if (!authAvailable) { const note = document.createElement('p'); note.className = 'note warn'; note.textContent = '登入服務目前無法連線，請稍後重試。'; $('.auth-panel').prepend(note); }
}
function denied() {
  main.innerHTML = '<div class="wrap auth-wrap"><section class="panel"><h1>此頁面需要對應身分</h1><p>目前帳號沒有此專區的權限。</p><a class="button button-outline" href="#member">回到我的學習</a></section></div>';
}
function instructor() {
  main.innerHTML = `<div class="wrap"><div class="page-heading"><span class="eyebrow">INSTRUCTOR WORKSPACE</span><h1>${escape(account.name)}老師，您好。</h1><p>這裡是你的講師專區。</p></div><div class="two-col"><section class="panel"><h3>我的個教預約</h3><div class="empty">尚無可顯示的預約。<br>個教預約同步與通知將於下一階段開放。</div></section><section class="panel"><h3>帳號資訊</h3><p>${escape(account.email)}</p><span class="pill">${roleLabel(account.role)}</span><p class="field-hint">後續只顯示分配給你的學員與時段。</p><button class="button button-outline" data-action="logout">登出</button></section></div></div>`;
}
async function route() {
  exploreObserver?.disconnect();
  const version = ++routeVersion;
  clearInterval(bannerTimer);
  const oldVideo = $('#learning-video'); if (oldVideo) oldVideo.pause();
  stopCarousel(); if (modal.open) closeDialog();
  const [page = 'home', id] = location.hash.slice(1).split('/');
  if (['member','admin','instructor','members','learn','quote'].includes(page)) {
    if (!authReady) { main.innerHTML = '<div class="wrap section"><p role="status">正在確認登入狀態…</p></div>'; return; }
    if (!account) { loginPage(page==='quote' ? `quote/${id??''}` : page); return; }
    try {
      await request(['admin','members'].includes(page) ? '/api/admin/status' : page === 'instructor' ? '/api/instructor/status' : '/api/workspace');
      if (version !== routeVersion) return;
    } catch (error) {
      if (version !== routeVersion) return;
      if (error.status === 401) { await refreshSession(); if (version !== routeVersion) return; activateAccountDrafts(); loginPage(page); }
      else if (error.status === 403) denied();
      else { main.innerHTML = '<div class="wrap section"><p role="alert">暫時無法載入帳號資料，請稍後重新整理。</p></div>'; }
      return;
    }
  }
  $$('[data-nav]').forEach(a => { const active = a.dataset.nav === page || (page === 'course' && a.dataset.nav === 'courses'); a.classList.toggle('active', active); if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  const handlers = { home, courses: catalog, map, member, cart, coaching, admin, members, instructor, video, quote: () => coachingQuote(id), learn: () => mountCoursePlayer(main,id,request), login: () => account ? member() : loginPage(), register: () => account ? member() : loginPage(returnAfterLogin, 'register'), course: () => detail(id) };
  (handlers[page] ?? home)();
  if(page==='member') {mountMyCourses();mountPaymentOrders();mountCoachingCredits();}
  if(page==='member'||page==='instructor'){const parent=page==='member'?$('.member-layout > div'):$('.wrap',main);if(parent)mountMySalary(parent,request);}
  document.title = `${({ home: '學得精 • 學得快 • 學得好', courses: '探索課程', map: 'AI 學習地圖', member: '我的學習', cart: '購物車', coaching: '1 對 1 個教', admin: '管理中心', members: '會員資料', instructor: '講師專區', login: '會員登入', register: '加入會員', video: '影片學習體驗', course: '課程介紹' })[page] ?? '首頁'}｜精五門 PentaSkill`;
  window.scrollTo({ top: 0, behavior: 'instant' });
}
window.addEventListener('hashchange', () => { route(); main.focus({ preventScroll: true }); });
document.addEventListener('click', async e => {
  const button = e.target.closest('[data-action]'); if (!button || button.disabled) return;
  const a = button.dataset.action, id = button.dataset.id;
  if (a === 'logout') {
    button.disabled = true;
    try { const playing = $('#learning-video'); if (playing) playing.pause(); await signOut(); activateAccountDrafts(); location.hash = 'login'; await route(); toast('已安全登出。'); }
    catch (error) { toast(error.message); if (button.isConnected) button.disabled = false; }
    return;
  }
  if (a === 'quiz') startQuiz();
  if (a === 'learning-goals') chooseLearningGoal();
  if (a === 'choose-learning-goal') chooseLearningExperience(id);
  if (a === 'recommend-learning') recommendLearning(button.dataset.level);
  if (a === 'favorite') { if(!account){toast('請先登入後追蹤課程。');return;}button.disabled=true;try{const data=await request('/api/favorites',{method:'POST',data:{courseId:id,selected:!favoriteIds.has(id)}});favoriteIds=new Set(data.favorites);if($('#featured-grid'))renderFeatured();else if($('#catalog-grid'))renderCatalog();}catch(error){toast(error.message);button.disabled=false;}return; }
  if (a === 'close-modal') closeDialog();
  if (a === 'filter') { filter = button.dataset.filter; carouselIndex = 0; $$('[data-action="filter"]').forEach(b => { b.classList.toggle('active', b.dataset.filter === filter); b.setAttribute('aria-pressed', String(b.dataset.filter === filter)); }); if ($('#featured-grid')) renderFeatured(); else renderCatalog(); }
  if (a === 'prev-slide' || a === 'next-slide') { stopCarousel(); carouselIndex += a === 'next-slide' ? 1 : -1; renderFeatured(); }
  if (a === 'pause-carousel') { if (carouselTimer) stopCarousel(); else startCarousel(); }
  if (a === 'map-stage') { mapStage = Number(button.dataset.stage); $$('.journey-node').forEach(b => { b.classList.toggle('selected', Number(b.dataset.stage) === mapStage); b.setAttribute('aria-pressed', String(Number(b.dataset.stage) === mapStage)); }); mapDetail(); }
  if (a === 'quiz-answer') { quizAnswers[quizIndex] = Number(button.dataset.answer); $$('.quiz-option', content).forEach(b => { b.classList.toggle('selected', b === button); b.setAttribute('aria-pressed', String(b === button)); }); $('[data-action="quiz-next"]').disabled = false; }
  if (a === 'quiz-next' && quizAnswers[quizIndex] !== undefined) { if (quizIndex < questions.length - 1) { quizIndex++; quizQuestion(); } else quizResult(); }
  if (a === 'quiz-back') { quizIndex--; quizQuestion(); }
  if (a === 'quiz-go-map') { closeDialog(); if (location.hash === '#map') map(); else location.hash = 'map'; }
  if (a === 'quest') quest(Number(button.dataset.stage));
  if (a === 'quest-answer') {
    const i = Number(button.dataset.stage), correct = Number(button.dataset.answer) === quests[i].correct;
    const result = awardQuest(state.completed, i, correct);
    if (account) { try { const remote = await request('/api/learning/quest', { method:'POST', data:{stage:i,answer:Number(button.dataset.answer)} }); result.completed = remote.completed; } catch (error) { toast(`任務未同步：${error.message}`); return; } }
    state.completed = result.completed; save();
    const feedback = $('#quest-feedback'); feedback.className = correct ? 'success-box' : 'note warn'; feedback.textContent = correct ? `${quests[i].explanation} ${result.earned ? `獲得 ${result.earned} XP！` : '這關已領過經驗值，複習也很棒。'}` : '再想想，選擇可以驗證、可追蹤，也能保護資料的做法。';
    if (correct) { $$('[data-action="quest-answer"]', content).forEach(b => b.disabled = true); const go = document.createElement('button'); go.className = 'button'; go.style.marginTop = '18px'; go.textContent = '回到學習地圖 ↗'; go.dataset.action = 'quiz-go-map'; feedback.after(go); }
  }
  if (a === 'order') previewOrder(id);
  if (a === 'add-cart') { const c=courseById(id);if(!c?.published)return;if(cartSyncBusy){toast('購物車正在同步，請稍候。');return}const kind=$('input[name="plan"]:checked',main)?.value??'recorded',existing=state.orders.some(o=>o.courseId===id&&o.kind===kind);try{if(cloudCartUser===account?.id&&account)await changeCloudCart(id,kind,true);else if(!existing){state.orders.push(createPreviewOrder(c,kind,crypto.randomUUID()));save()}toast(existing?'此方案已在購物車中。':'已加入購物車。')}catch(error){toast(error.message)} }
  if (a === 'remove-cart') { if(cartSyncBusy){toast('購物車正在同步，請稍候。');return}const item=state.orders.find(order=>order.id===id);if(!item)return;try{if(cloudCartUser===account?.id&&account)await changeCloudCart(item.courseId,item.kind,false);else{state.orders=state.orders.filter(order=>order.id!==id);save()}cart();toast('已從購物車移除。')}catch(error){toast(error.message)} }
  if (a === 'import-cart') {
    if(cartSyncBusy||cloudCartOffline||!account||cloudCartUser!==account.id)return;
    const userId=account.id,backupKey=cloudCartBackupKey;button.disabled=true;
    try{
      for(const item of cloudCartBackup){if(account?.id!==userId)throw new Error('帳號已變更，本機草稿仍保留');await changeCloudCart(item.courseId,item.kind,true)}
      if(account?.id!==userId)throw new Error('帳號已變更，本機草稿仍保留');
      localStorage.setItem(backupKey,'[]');cloudCartBackup=[];cart();toast('本機草稿已匯入購物車。');
    }catch(error){toast(`未完成匯入，本機草稿仍保留：${error.message}`);if(button.isConnected)button.disabled=false}
  }
  if (a === 'consultation') consultation(id);
  if (a === 'stage-checkout') {
    if (!account) { toast('請先登入，再進行綠界測試付款。'); location.hash='login'; return; }
    button.disabled=true;
    const selected=courseById(id);if(!selected){button.disabled=false;return}
    const confirmed=await confirmPurchase({title:selected.title,amount:money(selected.price)});
    if(!confirmed||!button.isConnected){button.disabled=false;return}
    try { const result=await request('/api/payments/ecpay/checkout',{method:'POST',data:{courseId:id,termsVersion:purchaseTermsVersion}});if(result.action!=='https://payment-stage.ecpay.com.tw/Cashier/AioCheckOut/V5')throw new Error('付款測試網址不正確');const form=document.createElement('form');form.method='POST';form.action=result.action;for(const [name,value] of Object.entries(result.fields)){const input=document.createElement('input');input.type='hidden';input.name=name;input.value=String(value);form.append(input)}document.body.append(form);form.submit(); }
    catch(error){toast(error.message);button.disabled=false;}
  }
  if (a === 'save-order') { const c=courseById(id);if(!c?.published)return;if(cartSyncBusy){toast('購物車正在同步，請稍候。');return}const kind=button.dataset.plan,existing=state.orders.some(o=>o.courseId===id&&o.kind===kind);try{if(cloudCartUser===account?.id&&account)await changeCloudCart(id,kind,true);else if(!existing){state.orders.push(createPreviewOrder(c,kind,crypto.randomUUID()));save()}closeDialog();toast(existing?'此方案已在購物車中。':'方案草稿已保存。')}catch(error){toast(error.message)} }
  if (a === 'quote') quote(id);
  if (a === 'video') location.hash = 'video';
  if (a === 'remove-booking') { state.bookings = state.bookings.filter(b => b.id !== id); save(); $('#booking-list').innerHTML = bookingList(); toast('體驗預約草稿已移除。'); }
  if (a === 'edit-course') editCourse(id);
  if (a === 'restore-courses') { state.courses = structuredClone(initialCourses); save(); admin(); toast('已還原示範課程。'); }
  if (a === 'reset') openDialog(`<h2 id="modal-title" class="modal-heading">清除這台裝置的體驗紀錄？</h2><p class="modal-subtitle">會清除測驗結果、XP、播放進度與預約草稿，並還原課程示範資料。${cloudCartUser===account?.id&&account?'帳號購物車與保留的本機方案備份不會清除。':'本機方案草稿也會清除。'}</p><div class="modal-actions"><button class="button" data-action="confirm-reset">確認清除</button><button class="button button-outline" data-action="close-modal">保留紀錄</button></div>`);
  if (a === 'confirm-reset') { state = { completed: [], assessment: null, orders: cloudCartUser===account?.id&&account?state.orders:[], bookings: [], progress: 0, courses: structuredClone(initialCourses) }; save(); mapStage = 0; closeDialog(); member(); toast('這台裝置的體驗紀錄已清除。'); }
});
updateCartCount();
route();
Promise.allSettled([loadCatalog(), refreshSession()]).then(async results => { authReady = true; activateAccountDrafts(); if (account) { try { await loadLearning(); } catch { toast('學習紀錄暫時無法載入，請稍後重試。'); } await loadCloudCart(); } if (results[0].status === 'rejected') toast('課程資料暫時無法載入，正在顯示示範資料。'); route(); });
window.addEventListener('focus', async () => { const previous = account?.id; await refreshSession(); authReady = true; activateAccountDrafts(); if(account)await loadCloudCart();if(previous !== account?.id)route();else if(location.hash==='#cart')cart(); });

window.addEventListener('resize', () => { if (document.querySelector('#featured-grid')) renderFeatured(); });

// 在每張卡片使用同一組視窗座標，讓相鄰卡片也能接收到游標附近的光。
let spotlightFrame = 0, spotlightPointer = null;
document.addEventListener('pointermove', event => {
  if (event.pointerType !== 'mouse' || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  spotlightPointer = { x: event.clientX, y: event.clientY };
  if (spotlightFrame) return;
  spotlightFrame = requestAnimationFrame(() => {
    spotlightFrame = 0;
    $$('.course-card').forEach(card => {
      const rect = card.getBoundingClientRect();
      const x = spotlightPointer.x - rect.left, y = spotlightPointer.y - rect.top;
      const dx = Math.max(rect.left - spotlightPointer.x, 0, spotlightPointer.x - rect.right);
      const dy = Math.max(rect.top - spotlightPointer.y, 0, spotlightPointer.y - rect.bottom);
      card.style.setProperty('--spot-x', `${x}px`);
      card.style.setProperty('--spot-y', `${y}px`);
      card.classList.toggle('spotlight-active', Math.hypot(dx, dy) < 180);
    });
  });
}, { passive: true });
document.addEventListener('pointerout', event => {
  if (!event.relatedTarget) $$('.course-card.spotlight-active').forEach(card => card.classList.remove('spotlight-active'));
});

$('.social-message-close')?.addEventListener('click', () => { $('#social-message').hidden = true; });
