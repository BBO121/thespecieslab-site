// ── LABBER 10/1 런칭 공개 전환 (사이드바 메뉴 + 관리소 이용 가이드 바로가기 공용) ──────────
// 런칭 시각 = 2026-10-01 00:00:00 KST. 로컬 타임존과 무관하게 절대 시각(UTC epoch)으로만 비교한다.
// 표시 전환 전용 — URL 직접 접근은 막지 않는다(페이지·DB 권한 판정에 쓰지 않는다).
// 대상 요소는 data-labber-launch 속성으로 표시하고 applyLabberLaunchState() 가 일괄 처리한다.
//   "show" : 런칭 후에만 보임 (개인연구실/조합소/탐험/도감, LABBER 쪽 수상한 연구실)
//   "hide" : 런칭 전에만 보임 (상점 쪽 수상한 연구실)
//   "soon" : 런칭 전엔 '준비중' 카드, 후엔 data-href 로 바로가기 링크 (이용 가이드 카드)
const LABBER_LAUNCH_AT = '2026-09-30T15:00:00Z';
const LABBER_LAUNCH_MS = Date.parse(LABBER_LAUNCH_AT);

// ① 환경 판정 — 개발/검수 호스트 허용 목록(모르는 호스트는 전부 PUBLIC 취급, fail-closed)
const LABBER_DEV_HOSTS = ['localhost', '127.0.0.1', 'thespecieslab-dev.pages.dev'];
const IS_LABBER_DEV_ENV = LABBER_DEV_HOSTS.includes(window.location.hostname);

// ② DEV 전용 테스트 시각: ?labberNow=2026-09-30T14:59:59Z (탭 sessionStorage 에 유지, ?labberNow=off 로 해제).
// 모킹 시각에서 실제 시계와 같이 흘러가도록 오프셋으로 저장한다. PUBLIC 에서는 읽지도 저장하지도 않는다.
// 반환: 오프셋(ms) | null(테스트 시각 없음)
const _labberNowOffsetMs = (() => {
  if (!IS_LABBER_DEV_ENV) return null;
  try {
    const q = new URLSearchParams(window.location.search).get('labberNow');
    if (q === 'off') sessionStorage.removeItem('labberNowMock');
    else if (q && !isNaN(Date.parse(q))) sessionStorage.setItem('labberNowMock', JSON.stringify({ at: Date.parse(q), set: Date.now() }));
    const m = JSON.parse(sessionStorage.getItem('labberNowMock') || 'null');
    return m ? m.at - m.set : null;
  } catch (e) { return null; }
})();

// ③ 시각 판정
//   PUBLIC : 실제 절대 시각 >= 런칭 시각
//   DEV    : 테스트 시각이 있으면 그 시각으로 판정, 없으면 항상 런칭 후(개발/검수 서버는 전체 기능 노출)
function labberNowMs() { return Date.now() + (_labberNowOffsetMs ?? 0); }
function isLabberLaunched() {
  if (IS_LABBER_DEV_ENV && _labberNowOffsetMs === null) return true;
  return labberNowMs() >= LABBER_LAUNCH_MS;
}

function applyLabberLaunchState(root = document) {
  const launched = isLabberLaunched();
  root.querySelectorAll('[data-labber-launch]').forEach(el => {
    const mode = el.dataset.labberLaunch;
    if (mode === 'show' || mode === 'hide') {
      el.style.display = (mode === 'show') === launched ? '' : 'none';
    } else if (mode === 'soon') {
      const go = el.querySelector('.labberlab-usage-go');
      el.classList.toggle('labberlab-usage-card--soon', !launched);
      if (launched) {
        el.setAttribute('href', el.dataset.href);
        el.removeAttribute('aria-disabled');
        if (go) go.textContent = '바로가기 →';
      } else {
        el.removeAttribute('href');
        el.setAttribute('aria-disabled', 'true');
        if (go) go.textContent = '준비중';
      }
    }
  });
}

// 페이지를 열어둔 채 런칭 시각을 지나도 새로고침 없이 한 번 재적용한다.
// (setTimeout 최대 지연 약 24.8일 초과면 예약하지 않음 → 새로고침 시 반영)
let _labberLaunchTimer = null;
function scheduleLabberLaunchRefresh() {
  if (_labberLaunchTimer || isLabberLaunched()) return;
  const wait = LABBER_LAUNCH_MS - labberNowMs();
  if (wait > 2147483647) return;
  _labberLaunchTimer = setTimeout(() => {
    applyLabberLaunchState();
    // 수상한 연구실 페이지에 있으면 사이드바에서 열린 아코디언도 상점 → LABBER 로 옮긴다.
    if (window.location.pathname.split('/').pop() === 'labber.html') {
      document.getElementById('bodyLabber')?.classList.add('open');
      const arr = document.getElementById('arrLabber');
      if (arr) arr.style.transform = 'rotate(180deg)';
    }
  }, wait + 50);
}

// 사이드바가 없는 영역(관리소 이용 가이드 카드)도 DOM 준비 시 한 번 적용
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => { applyLabberLaunchState(); scheduleLabberLaunchRefresh(); });
} else {
  applyLabberLaunchState(); scheduleLabberLaunchRefresh();
}

async function initSidebar() {
  const sidebar = document.getElementById('sidebar');
  if (!sidebar) return;


  const path = window.location.pathname.split('/').pop();
  const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);

  // 어드민·관리 페이지는 관리자 전용 사이드바로 교체(일반 페이지는 아래 기존 사이드바 그대로)
  if (isAdminNavPage(path)) { initAdminSidebar(sidebar, path); return; }

  sidebar.innerHTML = `
    <div class="sidebar-user-block" id="sidebarUserBlock"></div>

    <!-- ── 홈 아코디언 ─────────────────────────────── -->
    <div class="sidebar-accordion" id="accHome">
      <button class="sidebar-accordion-btn" onclick="toggleAccordion('accHome')">
        홈<svg class="sidebar-accordion-arrow" id="arrHome" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
      </button>
      <div class="sidebar-accordion-body" id="bodyHome">
        <a href="notice.html"      class="sidebar-subitem ${path === 'notice.html'           || path === 'notice-detail.html'        ? 'active' : ''}">공지사항</a>
        <a href="events.html"      class="sidebar-subitem ${path === 'events.html'           || path === 'event-detail.html'         ? 'active' : ''}">이벤트</a>
        <a href="guide.html"       class="sidebar-subitem ${path === 'guide.html'            || path === 'guide-detail.html'         ? 'active' : ''}">가이드</a>
        <div class="sidebar-divider" style="margin:8px 0;"></div>
        <a href="update-note.html" class="sidebar-subitem ${path === 'update-note.html'      || path === 'update-note-detail.html'   || path === 'update-note-write.html' ? 'active' : ''}">업데이트</a>
        <a href="dev-log.html"     class="sidebar-subitem ${path === 'dev-log.html'          || path === 'dev-log-detail.html'       || path === 'dev-log-write.html'     ? 'active' : ''}">개발일지</a>
        <!-- TODO: 출석 — 개발일지 아래 위치 예정 -->
      </div>
    </div>

    <!-- ── 출석 단일 메뉴 (공개 이벤트 출석이 있으면 refreshEventAttendanceMenu 가 depth 로 교체) ── -->
    <a href="attendance.html" id="sidebarAttendanceLink" class="sidebar-top-link ${path === 'attendance.html' ? 'active' : ''}">출석</a>

    <!-- ── 리스트 아코디언 ──────────────────────────── -->
    <div class="sidebar-accordion" id="accList">
      <button class="sidebar-accordion-btn" onclick="toggleAccordion('accList')">
        리스트<svg class="sidebar-accordion-arrow" id="arrList" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
      </button>
      <div class="sidebar-accordion-body" id="bodyList">
        <button class="sidebar-subitem" id="btnSpecies" onclick="onSpeciesClick(this)" style="background:none;border:none;width:100%;font-family:inherit;cursor:pointer;display:flex;align-items:center;justify-content:space-between;">
          종족<span style="font-size:14px;opacity:0.5;">▶</span>
        </button>
        <div id="bodySpecies" style="display:none;"></div>
        <a href="character-list.html" class="sidebar-subitem ${path === 'character-list.html' || path === 'character.html'                                                    ? 'active' : ''}">개체</a>
        <a href="adoption.html"       class="sidebar-subitem ${path === 'adoption.html'       || path === 'adoption-detail.html'   || path === 'adoption-write.html'          ? 'active' : ''}">분양</a>
        <a href="users.html"          class="sidebar-subitem ${path === 'users.html'          || (path === 'profile.html' && new URLSearchParams(window.location.search).get('user')) ? 'active' : ''}">유저</a>
      </div>
    </div>

    <!-- ── 연구과제 아코디언 (리스트 아래, MY 위 — 2026-11-06 갤러리 → 2026-11-07 연구과제) ── -->
    <div class="sidebar-accordion" id="accGallery">
      <button class="sidebar-accordion-btn" onclick="toggleAccordion('accGallery')">
        연구과제<svg class="sidebar-accordion-arrow" id="arrGallery" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
      </button>
      <div class="sidebar-accordion-body" id="bodyGallery">
        <a href="research-tasks.html"   data-gallery-board="tasks"    class="sidebar-subitem ${galleryBoardOfPage(path) === 'tasks'    ? 'active' : ''}">연구 과제</a>
        <a href="gallery-research.html" data-gallery-board="research" class="sidebar-subitem ${galleryBoardOfPage(path) === 'research' ? 'active' : ''}">연구 자료 보관소</a>
        <a href="gallery-free.html"     data-gallery-board="free"     class="sidebar-subitem ${galleryBoardOfPage(path) === 'free'     ? 'active' : ''}">자유 갤러리</a>
      </div>
    </div>

    <!-- ── MY 아코디언 (로그인 전용) ────────────────── -->
    <div class="sidebar-accordion sidebar-login" id="accMy">
      <button class="sidebar-accordion-btn" onclick="toggleAccordion('accMy')">
        MY<svg class="sidebar-accordion-arrow" id="arrMy" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
      </button>
      <div class="sidebar-accordion-body" id="bodyMy">
        <a href="my-species.html"       class="sidebar-subitem ${path === 'my-species.html'       ? 'active' : ''}">내 종족</a>
        <a href="my-characters.html"    class="sidebar-subitem ${path === 'my-characters.html' || path === 'research-settings.html' ? 'active' : ''}">내 캐릭터</a>
        <a href="my-designs.html"       class="sidebar-subitem ${path === 'my-designs.html'       ? 'active' : ''}">내 디자인</a>
        <a href="my-slots.html"         class="sidebar-subitem ${path === 'my-slots.html'         ? 'active' : ''}">내 디자인권</a>
        <a href="my-adoptions.html"     class="sidebar-subitem ${path === 'my-adoptions.html'     ? 'active' : ''}">내 분양</a>
        <a href="my-research.html"      class="sidebar-subitem ${path === 'my-research.html'      ? 'active' : ''}">내 연구</a>
        <div class="sidebar-divider" style="margin:8px 0;"></div>
        <a href="profile.html"          class="sidebar-subitem ${path === 'profile.html' && !new URLSearchParams(window.location.search).get('user') ? 'active' : ''}">프로필</a>
        <a href="achievements.html"     class="sidebar-subitem ${path === 'achievements.html' ? 'active' : ''}">업적</a>
        <a href="my-wallet.html"        class="sidebar-subitem ${path === 'my-wallet.html' ? 'active' : ''}">지갑</a>
        <a href="my-bag.html"           class="sidebar-subitem ${path === 'my-bag.html'    ? 'active' : ''}">가방</a>
        <a href="collection.html"       class="sidebar-subitem ${path === 'collection.html' ? 'active' : ''}">콜렉션</a>
        <a href="item-transfer-history.html" class="sidebar-subitem ${path === 'item-transfer-history.html' ? 'active' : ''}">아이템 전송 내역</a>
        <div class="sidebar-divider" style="margin:8px 0;"></div>
        <a href="settings.html"         class="sidebar-subitem ${path === 'settings.html' ? 'active' : ''}">설정</a>
        <a href="notifications.html"    class="sidebar-subitem ${path === 'notifications.html'    ? 'active' : ''}" style="display:flex;justify-content:space-between;align-items:center;">알림함<span class="sidebar-notif-badge" id="sidebarNotifBadge" style="display:none">0</span></a>
        <a href="transfer-history.html" class="sidebar-subitem ${path === 'transfer-history.html' ? 'active' : ''}">캐릭터 이전 내역</a>
      </div>
    </div>

    <!-- ── LABBER 아코디언 (MY 바로 아래) ──────────── -->
    <div class="sidebar-accordion" id="accLabber">
      <button class="sidebar-accordion-btn" onclick="toggleAccordion('accLabber')">
        <img src="../images/labber/labber_logo.png" alt="LABBER" class="labber-menu-logo">
        <svg class="sidebar-accordion-arrow" id="arrLabber" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
      </button>
      <div class="sidebar-accordion-body" id="bodyLabber">
        <a href="labber-lab.html"         class="sidebar-subitem ${path === 'labber-lab.html'         ? 'active' : ''}">관리소</a>
        <a href="labber-records.html"     class="sidebar-subitem ${path === 'labber-records.html'     ? 'active' : ''}">개체기록실</a>
        <!-- 아래 5개는 LABBER 런칭(LABBER_LAUNCH_AT) 이후에만 표시 -->
        <a href="labber-personal-lab.html" data-labber-launch="show" class="sidebar-subitem ${path === 'labber-personal-lab.html' ? 'active' : ''}">개인연구실</a>
        <a href="labber-crafting.html"    data-labber-launch="show" class="sidebar-subitem ${path === 'labber-crafting.html'    ? 'active' : ''}">조합소</a>
        <a href="labber-exploration.html" data-labber-launch="show" class="sidebar-subitem ${path === 'labber-exploration.html' ? 'active' : ''}">탐험</a>
        <a href="dogam.html"              data-labber-launch="show" class="sidebar-subitem ${path === 'dogam.html'              ? 'active' : ''}">도감</a>
        <a href="labber.html"             data-labber-launch="show" class="sidebar-subitem ${path === 'labber.html'             ? 'active' : ''}">수상한 연구실</a>
        <a href="labber-amplification.html" class="sidebar-subitem ${path === 'labber-amplification.html' ? 'active' : ''}">기록 증폭 실험</a>
      </div>
    </div>

    <!-- ── 상점 아코디언 ─────────────────────────── -->
    <div class="sidebar-accordion" id="accShop">
      <button class="sidebar-accordion-btn" onclick="toggleAccordion('accShop')">
        상점<svg class="sidebar-accordion-arrow" id="arrShop" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
      </button>
      <div class="sidebar-accordion-body" id="bodyShop">
        <a href="shop.html"        class="sidebar-subitem ${path === 'shop.html'        ? 'active' : ''}">연구소 상점</a>
        <a href="labber-shop.html" class="sidebar-subitem labber-menu-link ${path === 'labber-shop.html' ? 'active' : ''}">
          <span>LABBER 상점</span>
          <img src="../images/labber/labber_logo.png" alt="LABBER" class="labber-menu-logo">
        </a>
        <!-- 수상한 연구실: LABBER 런칭 전까지만 상점에 표시(런칭 후 LABBER 메뉴로 이동) -->
        <a href="labber.html" data-labber-launch="hide" class="sidebar-subitem labber-menu-link ${path === 'labber.html' ? 'active' : ''}">
          <span>수상한 연구실</span>
          <img src="../images/labber/labber_logo.png" alt="LABBER" class="labber-menu-logo">
        </a>
      </div>
    </div>

    <!-- ── 지원 아코디언 ─────────────────────────────── -->
    <div class="sidebar-accordion" id="accSupport">
      <button class="sidebar-accordion-btn" onclick="toggleAccordion('accSupport')">
        지원<svg class="sidebar-accordion-arrow" id="arrSupport" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
      </button>
      <div class="sidebar-accordion-body" id="bodySupport">
        <a href="inquiry.html"    class="sidebar-subitem ${path === 'inquiry.html'    || path === 'inquiry-write.html'    || path === 'inquiry-detail.html'    ? 'active' : ''}" style="display:flex;justify-content:space-between;align-items:center;">문의<span class="sidebar-notif-badge" id="sidebarInquiryBadge" style="display:none">0</span></a>
        <a href="bug-report.html" class="sidebar-subitem ${path === 'bug-report.html' || path === 'bug-report-write.html' || path === 'bug-report-detail.html' ? 'active' : ''}" style="display:flex;justify-content:space-between;align-items:center;">버그리포트<span class="sidebar-notif-badge" id="sidebarBugBadge" style="display:none">0</span></a>
      </div>
    </div>

    <!-- ── 종족주 신청 단일 메뉴 ─────────────────────── -->
    <a href="species-apply.html" class="sidebar-top-link ${path === 'species-apply.html' || path === 'species-apply-write.html' || path === 'species-apply-detail.html' ? 'active' : ''}">✨종족주 신청✨<span class="sidebar-notif-badge" id="sidebarApplyBadge" style="display:none">0</span></a>

    <!-- ── 서버 시간 ────────────────────────────────── -->
    <div class="sidebar-server-clock-wrap">
      <span class="server-clock server-clock--sidebar">서버시간 --:--:--</span>
    </div>

    <!-- ── 이번 주의 연구대상 카드 (서버 시간 아래, 후원 배너 위) — loadResearchSideCard() 가 채움 ── -->
    <div class="rs-side-card" id="rsSideCard" hidden></div>

    <!-- ── 서버비 후원 카드 ─────────────────────────── -->
    <a href="https://ctee.kr/place/thespecieslab/donation" target="_blank" rel="noopener noreferrer" class="sidebar-donate-card">
      <img src="../images/donate.png" alt="" class="sidebar-donate-card-img">
      <span class="sidebar-donate-card-text">
        <span class="sidebar-donate-card-title">서버비 후원이 열렸어요!</span>
        <span class="sidebar-donate-card-sub">연구소 운영에 큰 힘이 됩니다</span>
      </span>
      <span class="sidebar-donate-card-arrow">›</span>
    </a>
    ${isSidebarHomeAdPage(path) ? SIDEBAR_HOME_AD_HTML : ''}
  `;

  // 현재 페이지에 해당하는 아코디언 자동 열기
  const homePages    = ['notice.html','notice-detail.html','events.html','event-detail.html','guide.html','guide-detail.html',
                        'update-note.html','update-note-detail.html','update-note-write.html',
                        'dev-log.html','dev-log-detail.html','dev-log-write.html'];
  const listPages    = ['species.html','species-list.html','character-list.html','character.html',
                        'adoption.html','adoption-detail.html','adoption-write.html','users.html'];
  const myPages      = ['my-species.html','my-characters.html','my-designs.html','my-slots.html',
                        'my-adoptions.html','my-research.html','notifications.html','transfer-history.html','my-wallet.html','my-bag.html',
                        'collection.html','item-transfer-history.html','settings.html','research-settings.html'];
  const galleryPages = ['gallery-free.html','gallery-research.html','gallery-post.html','gallery-write.html','research-admin.html',
                        'research-tasks.html','research-task.html','research-submit.html','research-review.html','research-task-admin.html'];
  const supportPages = ['inquiry.html','inquiry-write.html','inquiry-detail.html',
                        'bug-report.html','bug-report-write.html','bug-report-detail.html',
                        'species-apply.html','species-apply-write.html','species-apply-detail.html'];
  // 사이드바 DOM 이 그려진 직후(첫 페인트 전) 런칭 여부 반영
  applyLabberLaunchState(sidebar);
  scheduleLabberLaunchRefresh();

  // 수상한 연구실은 런칭 전 상점, 런칭 후 LABBER 아코디언에 속한다
  const suspiciousLab = isLabberLaunched() ? 'labberPages' : 'shopPages';
  const shopPages     = ['shop.html','labber-shop.html', ...(suspiciousLab === 'shopPages' ? ['labber.html'] : [])];
  const labberPages   = [...(suspiciousLab === 'labberPages' ? ['labber.html'] : []),'labber-lab.html','labber-records.html','labber-personal-lab.html','labber-crafting.html','labber-exploration.html','labber-amplification.html','dogam.html'];

  const isUserProfile = path === 'profile.html' && new URLSearchParams(window.location.search).get('user');
  const isMyProfile   = path === 'profile.html' && !new URLSearchParams(window.location.search).get('user');

  function openAccordion(suffix) {
    const body  = document.getElementById('body'  + suffix);
    const arrow = document.getElementById('arr'   + suffix);
    if (body)  body.classList.add('open');
    if (arrow) arrow.style.transform = 'rotate(180deg)';
  }

  if (homePages.includes(path))              openAccordion('Home');
  if (listPages.includes(path) || isUserProfile) openAccordion('List');
  if (myPages.includes(path)   || isMyProfile)   openAccordion('My');
  if (galleryPages.includes(path))           openAccordion('Gallery');
  if (supportPages.includes(path))           openAccordion('Support');
  if (shopPages.includes(path))              openAccordion('Shop');
  if (labberPages.includes(path))            openAccordion('Labber');

  // 종족 관련 페이지: 종족 버튼 active 표시
  if (path === 'species.html' || path === 'species-list.html') {
    document.getElementById('btnSpecies')?.classList.add('active');
  }

  // 플라이아웃 패널 주입 (PC 전용)
  if (!document.getElementById('flyoutSpecies')) {
    const el = document.createElement('div');
    el.id = 'flyoutSpecies';
    el.className = 'species-flyout';
    document.body.appendChild(el);
  }

  // 바텀시트 주입 (모바일 전용)
  if (!document.getElementById('speciesSheetOverlay')) {
    const overlay = document.createElement('div');
    overlay.id = 'speciesSheetOverlay';
    overlay.className = 'species-sheet-overlay';
    overlay.addEventListener('click', dismissSpeciesSheet);
    document.body.appendChild(overlay);

    const panel = document.createElement('div');
    panel.id = 'speciesSheetPanel';
    panel.className = 'species-sheet-panel';
    document.body.appendChild(panel);
  }

  loadSpeciesSidebar();
  updateSidebarLogin();
  loadAdminBadges();
  refreshLabberDesignBadge();
  initEmailVerifyPopup();
  initHamburger();
  refreshEventAttendanceMenu();
  ensureGalleryStyles();
  loadResearchSideCard();
  initResearchNoticeLoader();
  initSidebarHomeAd();
}

// ── 홈 사이드바 수동 광고 (후원 카드 아래, PC·모바일 드로어 공통) ─────────────────
// 스크립트(adsbygoogle.js)는 새로 넣지 않는다 — 홈 콘텐츠 렌더 후 loadAdSense()(utils.js)가 로드한 것을 재사용.
// 초기화(push)는 ① 로더가 있고 ② 아직 안 한 슬롯일 때 한 번만.
// 호출 지점: initSidebar() 끝 + index.html 의 loadAdSense() 직후 (둘 중 늦게 오는 쪽에서 실제 초기화).
// 모바일 드로어는 닫혀 있어도 화면 밖(left:-280px)에 폭 260px 그대로라 닫힌 상태에서 초기화해도 폭 0 오류가 없다.
const SIDEBAR_HOME_AD_MOBILE_MQ = '(max-width: 767px)'; // 사이드바 반응형 기준(initHamburger·closeSidebar 와 동일)
const SIDEBAR_HOME_AD_HTML = `
    <div class="sidebar-home-ad" id="sidebarHomeAd">
      <!-- 세로형 -->
      <ins class="adsbygoogle"
           style="display:block"
           data-ad-client="ca-pub-1578944209330245"
           data-ad-slot="3978720441"
           data-ad-format="auto"
           data-full-width-responsive="true"></ins>
    </div>`;

function isSidebarHomeAdPage(path) {
  return path === 'index.html' || path === '';
}

function isSidebarHomeAdPreview() {
  return ['localhost', '127.0.0.1'].includes(window.location.hostname)
    && new URLSearchParams(window.location.search).get('adPreview') === '1';
}

function showSidebarHomeAdPreview(ins) {
  if (ins.dataset.slAdPreview === '1') return;
  ins.dataset.slAdPreview = '1';
  ins.style.textDecoration = 'none'; // <ins> 기본 밑줄은 자식에서 못 끔
  ins.innerHTML = `<div style="height:400px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;
    background:repeating-linear-gradient(45deg,#fff4cf 0 10px,#ffe9a8 10px 20px);border:1px dashed #c9a000;border-radius:10px;
    font-size:12px;color:#7a5b00;text-align:center;text-decoration:none;">광고 자리<br><span style="font-size:10.5px;">adPreview · slot 3978720441</span></div>`;
}

function initSidebarHomeAd() {
  const ins = document.querySelector('#sidebarHomeAd ins.adsbygoogle');
  if (!ins) return;
  // 로컬 확인용: localhost/127.0.0.1 + ?adPreview=1 → 광고 요청 없이 자리표시 상자만
  if (isSidebarHomeAdPreview()) { showSidebarHomeAdPreview(ins); return; }
  // 이미 초기화한 슬롯(우리 표시 또는 AdSense 가 붙인 상태값)은 다시 push 하지 않는다
  if (ins.dataset.slAdInit === '1' || ins.hasAttribute('data-adsbygoogle-status')) return;
  // 홈 콘텐츠가 렌더되어 loadAdSense() 가 스크립트를 넣었을 때만
  if (!document.querySelector('script[data-adsense-loader]')) return;

  // 모바일: full-width-responsive 가 켜져 있으면 광고가 화면 전체 폭으로 커져 260px 드로어 밖으로 튀어나간다
  // → 모바일에서만 드로어 폭에 맞추도록 끈다(push 전에만 효과 있음)
  if (window.matchMedia(SIDEBAR_HOME_AD_MOBILE_MQ).matches) ins.dataset.fullWidthResponsive = 'false';

  ins.dataset.slAdInit = '1';
  try {
    (window.adsbygoogle = window.adsbygoogle || []).push({});
  } catch (e) {
    console.warn('[sidebar ad] init failed', e);
  }
}

// ── 관리자 전용 사이드바 (2026-11-07) ─────────────────────────────
// admin.html 의 상단 탭을 왼쪽 메뉴로 옮겼다. admin.html 안의 메뉴는 주소 해시(admin.html#Events)로 탭을 고르고,
// 별도 관리 페이지(작성·연구과제 관리)는 그 페이지가 속한 메뉴를 강조한다.
// 메뉴 숨김은 표시용일 뿐 — 실제 권한은 각 페이지의 진입 검사와 서버(RLS/RPC)가 그대로 판정한다.
const ADMIN_NAV = [
  { tab: 'Notices',     label: '공지 관리',     pages: ['notice-write.html'] },
  { tab: 'Events',      label: '이벤트 관리',   pages: ['event-write.html'] },
  { tab: 'UpdateNotes', label: '업데이트 노트', pages: ['update-note-write.html'] },
  { tab: 'DevLogs',     label: '개발일지',      pages: ['dev-log-write.html'] },
  { tab: 'Users',       label: '유저 관리' },
  { tab: 'Species',     label: '종족 관리' },
  { tab: 'Characters',  label: '개체 관리' },
  { tab: 'Adoptions',   label: '분양 관리' },
  { tab: 'AdminLogs',   label: '관리자 로그' },
  { tab: 'Salary',      label: '월급계산기' },
  { tab: 'Research',    label: '연구과제', children: [
    { href: 'research-review.html',     label: '제출 심사' },
    { href: 'research-task-admin.html', label: '과제 관리',     adminOnly: true },
    { href: 'research-admin.html',      label: '연구대상 관리', adminOnly: true },
  ] },
];
window.ADMIN_TABS = ADMIN_NAV.map(n => n.tab);

function isAdminNavPage(path) {
  return path === 'admin.html' || ADMIN_NAV.some(n => (n.pages || []).includes(path) || (n.children || []).some(c => c.href === path));
}

// admin.html 의 현재 탭 = 주소 해시(없거나 모르는 값이면 첫 탭)
function adminTabFromHash() {
  let h;
  try { h = decodeURIComponent((window.location.hash || '').slice(1)); }
  catch (_) { return 'Notices'; }
  return window.ADMIN_TABS.includes(h) ? h : 'Notices';
}

function adminNavCurrent(path) {
  if (path === 'admin.html') return { tab: adminTabFromHash(), child: null };
  for (const n of ADMIN_NAV) {
    if ((n.pages || []).includes(path)) return { tab: n.tab, child: null };
    const c = (n.children || []).find(x => x.href === path);
    if (c) return { tab: n.tab, child: c.href };
  }
  return { tab: null, child: null };
}

function initAdminSidebar(sidebar, path) {
  sidebar.classList.add('sidebar--admin');
  const arrow = '<svg class="sidebar-accordion-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>';
  sidebar.innerHTML = `
    <div class="sidebar-user-block" id="sidebarUserBlock"></div>
    <nav class="admin-nav" id="adminNav" aria-label="관리자 메뉴" hidden>
      <p class="admin-nav-title">관리자</p>
      ${ADMIN_NAV.map(n => !n.children
        ? `<a href="admin.html#${n.tab}" class="sidebar-top-link" data-admin-tab="${n.tab}">${n.label}</a>`
        : `<div class="admin-nav-group" data-admin-group="${n.tab}">
            <div class="admin-nav-row">
              <a href="admin.html#${n.tab}" class="sidebar-top-link" data-admin-tab="${n.tab}">${n.label}</a>
              <button type="button" class="sidebar-accordion-btn admin-nav-toggle" aria-label="${n.label} 하위 메뉴 펼치기" aria-expanded="false">${arrow}</button>
            </div>
            <div class="sidebar-accordion-body admin-nav-sub">
              ${n.children.map(c => `<a href="${c.href}" class="sidebar-subitem" data-admin-child="${c.href}" ${c.adminOnly ? 'data-admin-only hidden' : ''}>${c.label}</a>`).join('')}
            </div>
          </div>`).join('')}
    </nav>
    <a href="index.html" class="admin-nav-back">← 일반 사이트로</a>
  `;
  ensureAdminNavStyles();

  sidebar.querySelectorAll('.admin-nav-toggle').forEach(btn => btn.addEventListener('click', () => {
    setAdminNavGroupOpen(btn.closest('.admin-nav-group'), !btn.closest('.admin-nav-group').classList.contains('is-open'));
  }));
  markAdminNav(path);
  if (path === 'admin.html') window.addEventListener('hashchange', () => markAdminNav(path));

  // 운영진일 때만 메뉴 표시(관리자 전용 하위 메뉴는 서버 기준 role = app_metadata 로, 연구과제 페이지 진입 검사와 같은 기준)
  getUser().then(user => {
    const um = user?.user_metadata?.role, am = user?.app_metadata?.role;
    if (!user || !(isAdminOrStaff(um) || isAdminOrStaff(am))) return;
    sidebar.querySelectorAll('[data-admin-only]').forEach(a => { a.hidden = am !== 'admin'; });
    document.getElementById('adminNav').hidden = false;
  });

  updateSidebarLogin();
  initEmailVerifyPopup();
  initHamburger();
  ensureGalleryStyles();   // 연구과제 관리 화면이 gallery.css 를 사이드바 주입에 기대고 있음
}

function setAdminNavGroupOpen(group, open) {
  if (!group) return;
  group.classList.toggle('is-open', open);
  group.querySelector('.admin-nav-sub')?.classList.toggle('open', open);
  const btn = group.querySelector('.admin-nav-toggle');
  if (btn) {
    btn.setAttribute('aria-expanded', String(open));
    const svg = btn.querySelector('svg'); if (svg) svg.style.transform = open ? 'rotate(180deg)' : '';
  }
}

function markAdminNav(path) {
  const cur = adminNavCurrent(path);
  document.querySelectorAll('#adminNav [data-admin-tab]').forEach(a => {
    const on = a.dataset.adminTab === cur.tab && !cur.child;   // 하위 메뉴 페이지면 하위 항목만 강조
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  document.querySelectorAll('#adminNav [data-admin-child]').forEach(a => {
    const on = a.dataset.adminChild === cur.child;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  document.querySelectorAll('#adminNav .admin-nav-group').forEach(g => {
    g.classList.toggle('has-current', g.dataset.adminGroup === cur.tab);
    if (g.dataset.adminGroup === cur.tab) setAdminNavGroupOpen(g, true);
  });
}

function ensureAdminNavStyles() {
  if (document.getElementById('adminNavStyles')) return;
  const st = document.createElement('style');
  st.id = 'adminNavStyles';
  st.textContent = `
    .sidebar--admin .admin-nav { display:flex; flex-direction:column; gap:2px; }
    .sidebar--admin .admin-nav[hidden] { display:none; }
    .sidebar--admin .admin-nav-title { font-size:11px; font-weight:700; color:var(--text-mute); letter-spacing:.8px; padding:0 12px; margin:0 0 6px; }
    .sidebar--admin .sidebar-top-link, .sidebar--admin .sidebar-subitem { white-space:nowrap; word-break:keep-all; overflow:hidden; text-overflow:ellipsis; }
    .sidebar--admin .admin-nav-row { display:flex; align-items:center; gap:2px; }
    .sidebar--admin .admin-nav-row .sidebar-top-link { flex:1 1 auto; min-width:0; }
    .sidebar--admin .admin-nav-toggle { width:auto; flex:0 0 auto; padding:9px 8px; }
    .sidebar--admin .admin-nav-group.has-current > .admin-nav-row .sidebar-top-link:not(.active) { color:var(--sky-deep); font-weight:700; }
    .sidebar--admin .admin-nav-sub .sidebar-subitem[hidden] { display:none; }
    .sidebar--admin .admin-nav-back { display:block; margin-top:16px; padding:9px 12px; border-top:1px solid var(--border); font-size:13px; font-weight:600; color:var(--sky-dark); white-space:nowrap; }
    .sidebar--admin .admin-nav-back:hover { color:var(--sky-deep); }
    @media (min-width: 768px) {
      .sidebar--admin { position:sticky; top:60px; align-self:flex-start; max-height:calc(100vh - 60px); overflow-y:auto; overscroll-behavior:contain; }
    }
  `;
  document.head.appendChild(st);
}

// ── 갤러리 (2026-11-06) ─────────────────────────────────────────
// 현재 페이지가 어느 갤러리인지 — 목록/관리 페이지는 경로로, 상세·작성은 ?board= / ?b= 힌트로.
// (상세 페이지는 글을 불러온 뒤 markGalleryMenu(board) 로 서버 값 기준으로 다시 맞춘다)
function galleryBoardOfPage(path) {
  if (path === 'gallery-free.html') return 'free';
  if (path === 'gallery-research.html') return 'research';
  if (['research-tasks.html', 'research-task.html', 'research-submit.html',
       'research-admin.html', 'research-review.html', 'research-task-admin.html'].includes(path)) return 'tasks';
  if (path === 'gallery-post.html' || path === 'gallery-write.html') {
    const q = new URLSearchParams(window.location.search);
    const b = q.get('board') || q.get('b');
    return b === 'research' ? 'research' : b === 'free' ? 'free' : null;
  }
  return null;
}

function markGalleryMenu(board) {
  document.querySelectorAll('#bodyGallery [data-gallery-board]').forEach(a =>
    a.classList.toggle('active', a.dataset.galleryBoard === board));
}

// 사이드바 카드 스타일(css/gallery.css)을 모든 페이지에 1회 주입 — style.css(압축 산출물)는 건드리지 않는다
function ensureGalleryStyles() {
  if (document.querySelector('link[href$="css/gallery.css"]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '../css/gallery.css';
  document.head.appendChild(link);
}

// ── 이번 주의 연구대상 안내 문구 — 사이드바·연구갤러리·작성 화면·관리 화면 공통(서버 오류 문구도 같은 뜻) ──
const RESEARCH_TEXT = {
  preparing:      '이번 주 연구대상을 준비 중이에요.',
  preparingSub:   '연구대상이 정해지면 참여할 수 있어요.',
  unavailable:    '이번 주 연구대상 정보를 볼 수 없어요.',
  unavailableSub: '개체가 삭제되었거나 조회할 수 없는 상태라 지금은 참여할 수 없어요.',
};
window.RESEARCH_TEXT = RESEARCH_TEXT;

// 주차 상태 → 'ok' | 'preparing'(주차 없음·추첨 전·후보 없음) | 'unavailable'(선정됐지만 개체 조회 불가)
function researchWeekState(week) {
  if (!week || week.status !== 'selected') return 'preparing';
  return week.character ? 'ok' : 'unavailable';
}
window.researchWeekState = researchWeekState;

// ── 이번 주의 연구대상 카드 ──
// 서버 RPC research_get_current 의 작은 정보(대상 1개의 이름·종족·썸네일 경로)만 조회한다.
// 캐시(탭 세션):
//   · 대상 없음(준비 중)  → 5분 캐시, 그동안 다시 묻지 않는다.
//   · 대상 있음           → 캐시로 이름·종족만 먼저 그리고(이미지 없이), 페이지마다 서버에 다시 확인한 뒤에만 이미지를 붙인다.
//     → 선정 뒤 민감 요소로 바뀌거나 삭제된 개체의 이미지가 캐시 때문에 보이지 않는다.
// 이미지는 개체의 썸네일(thumbnail_url)만 쓴다. 민감 요소 개체는 이미지 대신 표시만.
const RS_SIDE_CACHE_KEY = 'rsCurrentCache';
const RS_SIDE_CACHE_MS  = 5 * 60 * 1000;

async function loadResearchSideCard() {
  const box = document.getElementById('rsSideCard');
  if (!box || typeof sb === 'undefined') return;
  let cached = null;
  try {
    const c = JSON.parse(sessionStorage.getItem(RS_SIDE_CACHE_KEY) || 'null');
    const endsAt = c?.data?.week?.ends_at ? Date.parse(c.data.week.ends_at) : Infinity;
    if (c && Date.now() - c.at < RS_SIDE_CACHE_MS && Date.now() < endsAt) cached = c.data;
  } catch (e) { /* 캐시 없음 */ }

  if (cached && researchWeekState(cached.week) !== 'ok') {   // 준비 중은 캐시만으로 충분
    renderResearchSideCard(box, cached.week, { withImage: false });
    return;
  }
  if (cached) renderResearchSideCard(box, cached.week, { withImage: false });   // 이름만 먼저(깜빡임 방지)

  // 로컬(localhost)에서 미리보기가 켜져 있으면(기본) 갤러리 화면과 같은 미리보기 데이터를 쓴다(js/gallery-preview.js, 운영 저장 없음)
  const res = await galleryPreviewWanted()
    ? await window.__galleryPreview.rpc('research_get_current', {})
    : await sb.rpc('research_get_current');
  if (res.error) return;   // 기능 미배포/오류 — 카드 숨김 유지(또는 이름만, 이미지 없이) — 기존 메뉴 영향 없음
  try { sessionStorage.setItem(RS_SIDE_CACHE_KEY, JSON.stringify({ at: Date.now(), data: res.data })); } catch (e) { /* 무시 */ }
  renderResearchSideCard(box, res.data?.week || null, { withImage: true });
}

function renderResearchSideCard(box, week, { withImage = true } = {}) {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const state = researchWeekState(week);
  const c = state === 'ok' ? week.character : null;
  if (!c) {
    box.innerHTML = `<span class="rs-side-card-title">이번 주의 연구대상</span>
      <p class="rs-side-card-empty">${esc(state === 'unavailable' ? RESEARCH_TEXT.unavailable : RESEARCH_TEXT.preparing)}</p>`;
    box.hidden = false;
    return;
  }
  const name = (c.owner_custom_name || '').trim() || c.name || '';
  const href = `character.html?id=${encodeURIComponent(c.id)}`;
  const realImg = !c.default_image_index && (c.thumbnail_url || c.image_url);
  const imgUrl = typeof resolveCharacterImage === 'function' ? resolveCharacterImage(c, { thumb: true }) : (c.thumbnail_url || '');
  // 세로형(2026-11-07): 제목 → 큰 정사각 이미지(contain, 잘림 없음) → 개체명 → 종족명 → 마감일 → 버튼(전체 너비)
  const img = !withImage
    ? ''                                                           // 서버 확인 전 — 이미지 없이 자리만
    : c.is_sensitive && realImg
    ? '<span class="rs-side-card-sens">민감한 이미지</span>'
    : `<img src="${esc(imgUrl)}" alt="" loading="lazy" decoding="async">`;
  box.innerHTML = `<span class="rs-side-card-title">이번 주의 연구대상</span>
    <a class="rs-side-card-img" href="${href}" aria-label="${esc(name)} 개체 상세">${img}</a>
    <a class="rs-side-card-name" href="${href}">${esc(name)}</a>
    ${c.species_name ? `<span class="rs-side-card-species">${esc(c.species_name)}</span>` : ''}
    ${week.ends_at ? `<span class="rs-side-card-until">~ ${esc(rsUntilText(week.ends_at))}</span>` : ''}
    <a class="rs-side-card-btn" href="research-task.html">연구 참여하기</a>`;
  box.hidden = false;
}

// 끝 시각 직전 날짜(KST) — 2026-11-16 00:00 KST → '11월 15일까지'
function rsUntilText(endsAt) {
  const k = new Date(new Date(endsAt).getTime() - 1 + 9 * 3600000);
  return `${k.getUTCMonth() + 1}월 ${k.getUTCDate()}일까지`;
}

// ── 로컬 미리보기 로더 — localhost·127.0.0.1 에서만. 운영 호스트에서는 항상 false(아무것도 불러오지 않음) ──
function isGalleryPreviewHost() {
  return ['localhost', '127.0.0.1'].includes(window.location.hostname);
}
async function galleryPreviewWanted() {
  if (!isGalleryPreviewHost()) return false;
  const q = new URLSearchParams(location.search).get('preview');
  let mode = q || null;
  try { mode = mode || localStorage.getItem('galleryPreviewMode') || 'on'; } catch (e) { mode = mode || 'on'; }
  if (mode !== 'on') return false;
  if (window.__galleryPreview) return true;
  await new Promise(resolve => {
    const s = document.createElement('script');
    s.src = '../js/gallery-preview.js';
    s.onload = resolve; s.onerror = resolve;
    document.head.appendChild(s);
  });
  return !!window.__galleryPreview;
}

// ── 연구대상 안내 팝업 — 로그인 유저만 js/research-notice.js 를 불러온다(비로그인은 추가 요청 없음) ──
async function initResearchNoticeLoader() {
  const user = await getUser();
  if (!user) return;
  const run = () => window.initResearchNotice?.(user);
  if (window.initResearchNotice) { run(); return; }
  const s = document.createElement('script');
  s.src = '../js/research-notice.js?v=20261107-research';
  s.onload = run;
  document.head.appendChild(s);
}

// ── 이벤트 출석 데이터 조회 (사이드바 + 출석 페이지 공용) ───────────
// PUBLIC  : get_event_attendance_status 만 — 서버 KST 날짜가 노출 기간일 때만 이벤트를 준다.
// LOCAL/DEV: hostname 허용 목록(기존 isLabberAchievementsEnv 와 동일, 모르는 호스트는 차단)일 때만
//            get_event_attendance_preview 를 먼저 호출 — 서버가 admin/staff(app_metadata)에게만 시작 전 데이터를 준다.
//            UI 미리보기 전용. 보상 수령(claim_event_attendance)은 환경과 무관하게 서버 기간 검증 그대로.
// URL 파라미터 / localStorage 등 사용자가 조작 가능한 값은 판정에 쓰지 않는다.
function isEventPreviewEnv() {
  return ['localhost', '127.0.0.1', 'thespecieslab-dev.pages.dev'].includes(window.location.hostname);
}

async function fetchEventAttendanceStatus(includeDetail) {
  if (typeof sb === 'undefined') return null;
  if (isEventPreviewEnv()) {
    try {
      const { data, error } = await sb.rpc('get_event_attendance_preview', { p_include_detail: includeDetail });
      if (!error && data && Array.isArray(data.events) && data.events.length > 0) return data;
    } catch (e) { /* 미리보기 RPC 없음/권한 없음 → 공개 정책으로 */ }
  }
  const { data, error } = await sb.rpc('get_event_attendance_status', { p_include_detail: includeDetail });
  if (error || !data || !Array.isArray(data.events)) return null;
  return data;
}

// ── 출석 메뉴 depth (이벤트 출석) ──────────────────────────
// 서버 RPC 가 "서버 KST 날짜 >= 시작일" 인 이벤트만 돌려준다. 없으면(공개 전 포함) 기존 단일 '출석' 링크 그대로 —
// 이벤트명/메뉴 DOM 을 만들지 않는다. 클라이언트 시계·URL 파라미터·저장소 값으로 공개 여부를 판정하지 않는다.
async function refreshEventAttendanceMenu() {
  if (!document.getElementById('sidebarAttendanceLink') || typeof sb === 'undefined') return;

  let data = null;
  try {
    data = await fetchEventAttendanceStatus(false);
  } catch (e) {
    return;   // 실패 시 기존 단일 링크 유지
  }
  if (!data) return;
  scheduleEventAttendanceMidnightSync(data);   // 페이지를 열어 둔 채 KST 자정이 지나면 서버 기준으로 다시 맞춘다
  renderEventAttendanceMenu(data.events);
}

// ── 이벤트 출석: KST 자정 재동기화 (새로고침 없이 노출 시작 · 일차 갱신 · 노출 종료) ──
// 공개 여부는 여전히 서버 판정(get_event_attendance_status 의 서버 KST 날짜)만 따른다. 클라이언트는
// 서버가 알려준 server_now 로 "다음 KST 00:00" 까지 남은 시간만 계산해 그때 서버에 다시 묻는다
// (브라우저 시계/타임존과 무관). 서버 날짜가 아직 안 바뀌었으면 잠깐 뒤 재시도한다.
let _evtSyncTimer = null;
let _evtSyncToday = null;
function scheduleEventAttendanceMidnightSync(data) {
  const now = Date.parse(data && data.server_now);
  if (Number.isNaN(now)) return;
  _evtSyncToday = data.today;
  const DAY = 86400000, KST = 9 * 3600000;
  const nextMidnight = Math.floor((now + KST) / DAY) * DAY + DAY - KST;   // 다음 KST 00:00 (UTC ms)
  const wait = nextMidnight - now + 1500;
  if (wait <= 0 || wait > 2147483647) return;
  clearTimeout(_evtSyncTimer);
  _evtSyncTimer = setTimeout(() => runEventAttendanceMidnightSync(0), wait);
}

async function runEventAttendanceMidnightSync(attempt) {
  let data = null;
  try { data = await fetchEventAttendanceStatus(true); } catch (e) { data = null; }
  const RETRY = [3000, 10000, 30000, 60000];
  if ((!data || data.today === _evtSyncToday) && attempt < RETRY.length) {
    _evtSyncTimer = setTimeout(() => runEventAttendanceMidnightSync(attempt + 1), RETRY[attempt]);
    return;
  }
  if (!data) return;

  // 사이드바: 기존 depth 는 단일 링크로 되돌린 뒤 서버 응답대로 다시 그린다(이벤트 없으면 단일 링크 유지)
  const acc = document.getElementById('accAttendance');
  if (acc) {
    const link = document.createElement('a');
    link.href = 'attendance.html';
    link.id = 'sidebarAttendanceLink';
    link.className = 'sidebar-top-link' + (window.location.pathname.split('/').pop() === 'attendance.html' ? ' active' : '');
    link.textContent = '출석';
    acc.replaceWith(link);
  }
  renderEventAttendanceMenu(data.events);
  // 출석 페이지(js/event-attendance.js)가 열려 있으면 탭/출석판도 동기화
  if (typeof onEventAttendanceSync === 'function') onEventAttendanceSync(data);
  scheduleEventAttendanceMidnightSync(data);
}

function renderEventAttendanceMenu(events) {
  const link = document.getElementById('sidebarAttendanceLink');
  if (!link || !Array.isArray(events) || events.length === 0 || !document.body.contains(link)) return;

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const path     = window.location.pathname.split('/').pop();
  const curEvent = path === 'attendance.html' ? new URLSearchParams(window.location.search).get('event') : null;
  const onPage   = path === 'attendance.html';

  const acc = document.createElement('div');
  acc.className = 'sidebar-accordion';
  acc.id = 'accAttendance';
  acc.innerHTML = `
    <button class="sidebar-accordion-btn" onclick="toggleAccordion('accAttendance')">
      출석<svg class="sidebar-accordion-arrow" id="arrAttendance" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
    </button>
    <div class="sidebar-accordion-body${onPage ? ' open' : ''}" id="bodyAttendance">
      <a href="attendance.html" class="sidebar-subitem ${onPage && !events.some(e => e.code === curEvent) ? 'active' : ''}">일일 출석</a>
      ${events.map(e => `
      <a href="attendance.html?event=${encodeURIComponent(e.code)}" class="sidebar-subitem ${onPage && curEvent === e.code ? 'active' : ''}">${esc(e.title)}</a>`).join('')}
    </div>`;
  link.replaceWith(acc);
  if (onPage) document.getElementById('arrAttendance').style.transform = 'rotate(180deg)';

  // initHamburger 와 동일: 모바일에서 메뉴 링크 클릭 시 사이드바 닫기
  acc.querySelectorAll('a').forEach(el => el.addEventListener('click', () => {
    if (window.innerWidth <= 767) closeSidebar();
  }));

  // 출석 페이지에서 탭 전환 시 사이드바 active 동기화 (같은 페이지라 새로고침 없음)
  acc.querySelectorAll('a').forEach(el => el.addEventListener('click', (ev) => {
    if (!onPage || typeof switchAttendanceTab !== 'function') return;
    const code = new URL(el.href).searchParams.get('event');
    if (code && !document.querySelector(`#attnTabRow [data-tab="${CSS.escape(code)}"]`)) return;
    ev.preventDefault();
    switchAttendanceTab(code, true);
    acc.querySelectorAll('a').forEach(a => a.classList.toggle('active', a === el));
  }));
}

function initHamburger() {
  // 햄버거 버튼 주입
  const headerInner = document.querySelector('.header-inner');
  if (headerInner && !document.getElementById('hamburgerBtn')) {
    const btn = document.createElement('button');
    btn.id = 'hamburgerBtn';
    btn.className = 'hamburger-btn';
    btn.setAttribute('aria-label', '메뉴 열기');
    btn.innerHTML = '<span></span><span></span><span></span>';
    btn.addEventListener('click', toggleSidebar);
    headerInner.prepend(btn);
  }

  // 오버레이 주입
  if (!document.getElementById('sidebarOverlay')) {
    const overlay = document.createElement('div');
    overlay.id = 'sidebarOverlay';
    overlay.className = 'sidebar-overlay';
    overlay.addEventListener('click', closeSidebar);
    document.body.appendChild(overlay);
  }

  // 사이드바 링크 클릭 시 닫기 (모바일, 아코디언 버튼 제외)
  const sidebar = document.getElementById('sidebar');
  if (sidebar) {
    sidebar.querySelectorAll('a, button').forEach(el => {
      el.addEventListener('click', () => {
        if (window.innerWidth <= 767 && !el.classList.contains('sidebar-accordion-btn')) {
          closeSidebar();
        }
      });
    });
  }
}

function toggleSidebar() {
  const sidebar = document.getElementById('sidebar');
  const btn     = document.getElementById('hamburgerBtn');
  const overlay = document.getElementById('sidebarOverlay');
  if (!sidebar) return;

  const isOpen = sidebar.classList.toggle('sidebar--open');
  if (btn)     btn.classList.toggle('is-open', isOpen);
  if (overlay) overlay.classList.toggle('show', isOpen);
  document.body.style.overflow = isOpen ? 'hidden' : '';
}

function closeSidebar() {
  const sidebar = document.getElementById('sidebar');
  const btn     = document.getElementById('hamburgerBtn');
  const overlay = document.getElementById('sidebarOverlay');
  if (sidebar) sidebar.classList.remove('sidebar--open');
  if (btn)     btn.classList.remove('is-open');
  if (overlay) overlay.classList.remove('show');
  document.body.style.overflow = '';
}

// 초성/문자 그룹 반환
function getSpeciesGroup(name) {
  const ch   = name?.[0] || '';
  const code = ch.charCodeAt(0);
  if ((code >= 0x41 && code <= 0x5A) || (code >= 0x61 && code <= 0x7A)) return 'A-Z';
  if (code >= 0xAC00 && code <= 0xD7A3) {
    const cho = ['ㄱ','ㄲ','ㄴ','ㄷ','ㄸ','ㄹ','ㅁ','ㅂ','ㅃ','ㅅ','ㅆ','ㅇ','ㅈ','ㅉ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ'];
    return cho[Math.floor((code - 0xAC00) / (21 * 28))];
  }
  return '#';
}

const FLYOUT_GROUP_ORDER = ['A-Z','ㄱ','ㄲ','ㄴ','ㄷ','ㄸ','ㄹ','ㅁ','ㅂ','ㅃ','ㅅ','ㅆ','ㅇ','ㅈ','ㅉ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ','#'];

async function loadSpeciesSidebar() {
  const body       = document.getElementById('bodySpecies');
  const flyout     = document.getElementById('flyoutSpecies');
  const sheetPanel = document.getElementById('speciesSheetPanel');
  if (!body) return;

  // LABBER 종족은 일반 종족 목록/플라이아웃에 노출하지 않는다 (개체기록실 전용 — utils.js LABBER_SPECIES_ID).
  let speciesQuery = sb.from('species').select('id, name').order('name');
  if (typeof LABBER_SPECIES_ID !== 'undefined') speciesQuery = speciesQuery.neq('id', LABBER_SPECIES_ID);
  // 사용자 차단(js/user-block.js): 내가 차단한 연구원이 현재 소유한 종족은 사이드바 목록에서도 뺀다
  if (window.UserBlock) { await UserBlock.ready(); speciesQuery = UserBlock.applySpeciesQuery(speciesQuery); }
  const { data, error } = await speciesQuery;

  const q    = new URLSearchParams(window.location.search);
  const curr = q.get('id');

  const allLink       = `<a href="species-list.html" class="sidebar-subitem sidebar-subitem--all">전체보기</a>`;
  const allLinkFlyout = `<a href="species-list.html" class="flyout-all-link">전체보기</a>`;

  // ── 모바일 아코디언 body (숨겨져 있으나 혹시 모를 대비) ──
  if (error || !data || data.length === 0) {
    body.innerHTML = allLink;
  } else {
    body.innerHTML = allLink + data.map(s =>
      `<a href="species.html?id=${s.id}" class="sidebar-subitem ${curr === String(s.id) ? 'active' : ''}">${s.name}</a>`
    ).join('');
  }

  // ── 플라이아웃·바텀시트 공용 그룹화 HTML ──────────────────
  let groupedHtml = allLinkFlyout;
  if (error || !data || data.length === 0) {
    const dummy = ['드래곤','엘프','요정','늑대인간','슬라임','골렘'];
    groupedHtml += dummy.map(n =>
      `<a href="species-list.html" class="sidebar-subitem" style="opacity:0.45;">${n}</a>`
    ).join('');
  } else {
    const groups = {};
    data.forEach(s => {
      const g = getSpeciesGroup(s.name);
      (groups[g] = groups[g] || []).push(s);
    });
    FLYOUT_GROUP_ORDER.forEach(g => {
      if (!groups[g]) return;
      groupedHtml += `<div class="flyout-group-label">${g}</div>`;
      groupedHtml += groups[g].map(s =>
        `<a href="species.html?id=${s.id}" class="sidebar-subitem ${curr === String(s.id) ? 'active' : ''}">${s.name}</a>`
      ).join('');
    });
  }

  const searchHtml = `<div class="flyout-search-wrap"><input type="text" class="flyout-search-input" placeholder="종족 검색..."></div>`;
  const scrollWrapOpen  = '<div class="flyout-scroll-body">';
  const scrollWrapClose = '</div>';

  // 플라이아웃 (PC)
  if (flyout) {
    flyout.innerHTML = searchHtml + scrollWrapOpen + groupedHtml + scrollWrapClose;
    const input = flyout.querySelector('.flyout-search-input');
    const scrollBody = flyout.querySelector('.flyout-scroll-body');
    input.addEventListener('input', () => filterFlyout(scrollBody, input.value));
    flyout.querySelectorAll('a').forEach(el => {
      el.addEventListener('click', () => { if (window.innerWidth >= 768) closeFlyout(); });
    });
  }

  // 바텀시트 (모바일)
  if (sheetPanel) {
    sheetPanel.innerHTML = '<div class="species-sheet-handle"></div>' + searchHtml + scrollWrapOpen + groupedHtml + scrollWrapClose;
    const input = sheetPanel.querySelector('.flyout-search-input');
    const scrollBody = sheetPanel.querySelector('.flyout-scroll-body');
    input.addEventListener('input', () => filterFlyout(scrollBody, input.value));
    sheetPanel.querySelectorAll('a').forEach(el => {
      el.addEventListener('click', closeSpeciesSheet);
    });
  }
}

async function updateSidebarLogin() {
  const user = await getUser();
  const block = document.getElementById('sidebarUserBlock');

  if (user) {
    document.querySelectorAll('.sidebar-login').forEach(el => el.classList.remove('sidebar-login'));

    if (block) {
      const nickname = user.user_metadata?.display_name || user.user_metadata?.nickname || '유저';
      const admin = user.user_metadata?.role === 'admin';
      const staff = user.user_metadata?.role === 'staff';
      const TESTERS = ['Moulow', 'moulow', 'Sawol'];
      const STAFF_GEN1 = ['아요', '사월', '사월巳月'];
      const isTester = TESTERS.includes(nickname);
      const isStaffGen1 = STAFF_GEN1.includes(nickname);
      const roleIsSpeciesOwner = user.user_metadata?.role === 'species_owner';
      const isSpeciesOwner = await window._cachedIsSpeciesOwner?.(user.id, roleIsSpeciesOwner) ?? roleIsSpeciesOwner;

      const badges = [];
      if (admin)                                        badges.push(`<a href="admin.html" class="badge-admin">관리자</a>`);
      if (staff)                                        badges.push(`<a href="admin.html" class="badge-staff">스태프</a>`);
      if (isStaffGen1)                                  badges.push(`<span class="badge-staff-gen1">스태프(1기)</span>`);
      if (isTester && !staff)                           badges.push(`<span style="font-size:10px;padding:3px 8px;background:#dcfce7;color:#166534;border-radius:4px;font-weight:700;">테스터</span>`);
      if (isSpeciesOwner)                               badges.push(`<span class="badge-role">종족주</span>`);
      if (!admin && !staff && !isTester && !isSpeciesOwner && !isStaffGen1) badges.push(`<span class="badge-user">일반유저</span>`);

      const [{ data: wallet }, { data: repProfile }, repDeco] = await Promise.all([
        getMyWallet(user.id).catch(() => ({ data: null })),
        sb.from('user_profiles').select('representative_character_id').eq('user_id', user.id).maybeSingle(),
        loadSidebarRepDeco(user.id).catch(() => null),
      ]);
      const researchAmt = (wallet?.research_records ?? 0).toLocaleString();
      const keysAmt     = (wallet?.keys ?? 0).toLocaleString();

      let repChar = null;
      if (repProfile?.representative_character_id) {
        const { data: c } = await sb.from('characters_public')
          .select('id, name, owner_custom_name, species_name, image_url, thumbnail_url, default_image_index')
          .eq('id', repProfile.representative_character_id)
          .maybeSingle();
        repChar = c || null;
      }

      // 대표 캐릭터는 미설정이어도 항상 존재하는 슬롯 — placeholder로 자리를 유지해 레이아웃이 움직이지 않게 함
      const repCharHtml = repChar ? `
        <a href="character.html?id=${repChar.id}" class="sidebar-rep-char">
          <div class="sidebar-rep-char-img" style="background-image:url('${resolveCharacterImage(repChar)}')"></div>
        </a>` : `
        <a href="profile.html" class="sidebar-rep-char">
          <div class="sidebar-rep-char-img sidebar-rep-char-img--empty">＋</div>
        </a>`;
      const repCharCaption = repChar
        ? `<p class="sidebar-rep-char-caption">${representativeCharacterName(repChar)} · ${repChar.species_name || ''}</p>`
        : `<p class="sidebar-rep-char-caption">대표 캐릭터 미설정</p>`;

      block.innerHTML = `
        ${repCharHtml}
        ${repCharCaption}
        <div class="sidebar-user-row">
          <a href="profile.html" class="btn-username">${nickname}</a>
          ${badges.length ? `<div class="sidebar-user-badges">${badges.join('')}</div>` : ''}
        </div>
        <a href="my-wallet.html" class="sidebar-currencies">
          <span class="header-currency currency-record">
            <img src="../images/icons/currency-record.png" class="currency-icon" alt="연구기록">
            <span class="currency-amount">${researchAmt}</span>
            <span class="sidebar-currency-label">연구기록</span>
          </span>
          <span class="header-currency currency-key">
            <img src="../images/icons/currency-key.png" class="currency-icon" alt="열쇠">
            <span class="currency-amount">${keysAmt}</span>
            <span class="sidebar-currency-label">열쇠</span>
          </span>
        </a>
        <button class="btn-logout" onclick="showLogoutConfirm()">로그아웃</button>
      `;

      // 대표 캐릭터에 프로필과 같은 프레임 겹치기 (미설정 placeholder에는 적용 안 함)
      if (repChar) applySidebarRepDeco(block.querySelector('.sidebar-rep-char-img'), repDeco);
    }
  } else {
    if (block) {
      block.innerHTML = `<a href="login.html" class="btn-login">로그인</a>`;
    }
  }
}

// ── 모바일 메뉴 대표 캐릭터 프레임·스티커 ──────────────
// 개체 프로필 설정(user_equipment.equipped_char_frame_id / equipped_char_sticker_id — 이미지 프로필과 별도) 기준,
// 민감 아이템은 본인 설정(hide_sensitive_content)이 숨김이면 표시 안 함(설정 조회 실패 시 안전값=숨김)
// 반환: { frameKey, sticker: { url, name } | null }
async function loadSidebarRepDeco(userId) {
  const { data: equip } = await sb.from('user_equipment')
    .select('equipped_char_frame_id, equipped_char_sticker_id').eq('user_id', userId).maybeSingle();
  const ids = [equip?.equipped_char_frame_id, equip?.equipped_char_sticker_id].filter(Boolean);
  if (!ids.length) return { frameKey: null, sticker: null };
  const { data: items } = await sb.from('shop_items')
    .select('id, style_key, image_url, name, is_sensitive').in('id', ids);
  const byId = {};
  (items || []).forEach(it => { byId[it.id] = it; });
  let hide = null;
  const visible = async (it) => {
    if (!it) return false;
    if (!it.is_sensitive) return true;
    if (hide === null) {
      hide = true;
      try { hide = (await getUserSettings(userId)).hide_sensitive_content; } catch (e) {}
    }
    return !hide;
  };
  const frame   = byId[equip.equipped_char_frame_id];
  const sticker = byId[equip.equipped_char_sticker_id];
  return {
    frameKey: (frame?.style_key && await visible(frame)) ? frame.style_key : null,
    sticker:  (sticker?.image_url && await visible(sticker)) ? { url: sticker.image_url, name: sticker.name || '' } : null,
  };
}

function applySidebarRepDeco(imgEl, deco) {
  applyCharFrame(imgEl, deco?.frameKey || null, { fit: true });
  applyCharSticker(imgEl, deco?.sticker?.url || null, deco?.sticker?.name || '');
}

// 개체 프로필 프레임·스티커 착용·변경·해제 직후 호출 — 메뉴 전체를 다시 그리지 않고 꾸밈만 갱신
async function refreshSidebarRepFrame() {
  const imgEl = document.querySelector('#sidebarUserBlock .sidebar-rep-char-img:not(.sidebar-rep-char-img--empty)');
  if (!imgEl) return;
  const user = await getUser();
  if (!user) return;
  applySidebarRepDeco(imgEl, await loadSidebarRepDeco(user.id).catch(() => null));
}

// ── 종족 플라이아웃 (PC 전용) ─────────────────────────
function onSpeciesClick(btn) {
  if (window.innerWidth < 768) {
    closeSidebar();
    openSpeciesSheet();
  } else {
    const flyout = document.getElementById('flyoutSpecies');
    if (flyout && flyout.classList.contains('open')) {
      closeFlyout();
    } else {
      openFlyout(btn);
    }
  }
}

function resetFlyoutSearch(container) {
  const input = container?.querySelector('.flyout-search-input');
  if (input && input.value) {
    input.value = '';
    const scrollBody = container.querySelector('.flyout-scroll-body');
    if (scrollBody) filterFlyout(scrollBody, '');
  }
}

function openFlyout(btn) {
  const flyout = document.getElementById('flyoutSpecies');
  if (!flyout) return;

  resetFlyoutSearch(flyout);
  const rect = btn.getBoundingClientRect();
  flyout.style.top  = rect.top + 'px';
  flyout.style.left = (rect.right + 6) + 'px';
  flyout.classList.add('open');

  // 뷰포트 하단 벗어나면 위로 조정
  const fr = flyout.getBoundingClientRect();
  if (fr.bottom > window.innerHeight - 12) {
    flyout.style.top = Math.max(12, window.innerHeight - fr.height - 12) + 'px';
  }

  btn.classList.add('flyout-open');
  setTimeout(() => document.addEventListener('click', onFlyoutOutsideClick), 0);
}

function closeFlyout() {
  const flyout = document.getElementById('flyoutSpecies');
  const btn    = document.getElementById('btnSpecies');
  if (flyout) flyout.classList.remove('open');
  if (btn)    btn.classList.remove('flyout-open');
  document.removeEventListener('click', onFlyoutOutsideClick);
}

function openSpeciesSheet() {
  const overlay = document.getElementById('speciesSheetOverlay');
  const panel   = document.getElementById('speciesSheetPanel');
  if (overlay) overlay.classList.add('show');
  if (panel) {
    resetFlyoutSearch(panel);
    panel.classList.add('open');
    const scrollBody = panel.querySelector('.flyout-scroll-body');
    if (scrollBody) scrollBody.scrollTop = 0;
  }
  document.body.style.overflow = 'hidden';
}

function closeSpeciesSheet() {
  const overlay = document.getElementById('speciesSheetOverlay');
  const panel   = document.getElementById('speciesSheetPanel');
  if (overlay) overlay.classList.remove('show');
  if (panel)   panel.classList.remove('open');
  document.body.style.overflow = '';
}

function dismissSpeciesSheet() {
  closeSpeciesSheet();
  toggleSidebar();
}

function filterFlyout(scrollBody, query) {
  const q = query.trim().toLowerCase();
  const items  = scrollBody.querySelectorAll('.sidebar-subitem');
  const labels = scrollBody.querySelectorAll('.flyout-group-label');

  if (!q) {
    items.forEach(el => el.style.display = '');
    labels.forEach(el => el.style.display = '');
    const empty = scrollBody.querySelector('.flyout-empty');
    if (empty) empty.remove();
    return;
  }

  items.forEach(el => {
    if (el.classList.contains('sidebar-subitem--all') || el.classList.contains('flyout-all-link')) {
      el.style.display = '';
    } else {
      el.style.display = el.textContent.toLowerCase().includes(q) ? '' : 'none';
    }
  });

  labels.forEach(label => {
    let next = label.nextElementSibling;
    let hasVisible = false;
    while (next && !next.classList.contains('flyout-group-label')) {
      if (next.tagName === 'A' && next.style.display !== 'none') { hasVisible = true; break; }
      next = next.nextElementSibling;
    }
    label.style.display = hasVisible ? '' : 'none';
  });

  const allHidden = [...items].filter(el =>
    !el.classList.contains('sidebar-subitem--all') && !el.classList.contains('flyout-all-link')
  ).every(el => el.style.display === 'none');

  let empty = scrollBody.querySelector('.flyout-empty');
  if (allHidden) {
    if (!empty) {
      empty = document.createElement('p');
      empty.className = 'flyout-empty';
      empty.textContent = '검색 결과가 없어요.';
      scrollBody.appendChild(empty);
    }
  } else {
    if (empty) empty.remove();
  }
}

function onFlyoutOutsideClick(e) {
  const flyout = document.getElementById('flyoutSpecies');
  const btn    = document.getElementById('btnSpecies');
  if (flyout && btn && !flyout.contains(e.target) && !btn.contains(e.target)) {
    closeFlyout();
  }
}

function toggleAccordion(id) {
  const suffix  = id.replace('acc', '');
  const body    = document.getElementById('body' + suffix);
  const arrow   = document.getElementById('arr'  + suffix);
  if (!body) return;

  const isOpen = body.classList.toggle('open');
  if (arrow) arrow.style.transform = isOpen ? 'rotate(180deg)' : '';
}

async function loadAdminBadges() {
  const user = await getUser();
  if (!isAdminOrStaff(user?.user_metadata?.role)) return;

  const [{ count: inquiryCount }, { count: bugCount }, { data: applyRows }] = await Promise.all([
    sb.from('inquiries').select('*', { count: 'exact', head: true }).eq('status', '접수됨'),
    sb.from('bug_reports').select('*', { count: 'exact', head: true }).eq('status', '접수됨'),
    // 종족주 신청 뱃지는 "검토중 상태가 존재하는지"가 아니라
    // "관리자가 아직 확인하지 않은 신청자 측 변화가 있는지"로 판단한다.
    // (admin_checked_at이 없거나, 신청자가 admin_checked_at 이후에 다시 수정한 경우)
    sb.from('species_applications')
      .select('status, admin_checked_at, applicant_updated_at')
      .in('status', ['접수됨', '검토중']),
  ]);
  const applyCount = (applyRows || []).filter(row =>
    !row.admin_checked_at ||
    (row.applicant_updated_at && row.applicant_updated_at > row.admin_checked_at)
  ).length;

  const iBadge = document.getElementById('sidebarInquiryBadge');
  const bBadge = document.getElementById('sidebarBugBadge');
  const aBadge = document.getElementById('sidebarApplyBadge');

  if (iBadge && inquiryCount > 0) {
    iBadge.textContent  = inquiryCount > 99 ? '99+' : inquiryCount;
    iBadge.style.display = 'inline-flex';
  }
  if (bBadge && bugCount > 0) {
    bBadge.textContent  = bugCount > 99 ? '99+' : bugCount;
    bBadge.style.display = 'inline-flex';
  }
  if (aBadge && applyCount > 0) {
    aBadge.textContent  = applyCount > 99 ? '99+' : applyCount;
    aBadge.style.display = 'inline-flex';
  }
}

// ── LABBER 디자인 승인 "심사 대기" 배지 (MY 아래 LABBER 메뉴, admin/staff 전용) ──────────────
// 숫자 = DB 의 labber_design_applications.status='submitted' 건수. 0건이면 배지 요소를 제거한다.
// 노출 조건 = UI 운영진(user_metadata.role) && 서버 기준 운영진(app_metadata.role).
//   - app_metadata 는 서버(관리자 API)만 쓸 수 있고 RLS/RPC 판정과 같은 기준이다(pages/inquiry-detail.html 과 동일 방식).
//   - user_metadata 는 유저가 직접 고칠 수 있으므로 이것만으로는 배지를 만들지 않는다.
//   - 일반 유저/비로그인은 count 쿼리도, 배지 DOM 도 만들어지지 않는다.
// 이 함수는 전역이다: 페이지 로드 시 initSidebar() 가 호출하고, 관리소(labber-lab.js)가 승인/거절 처리 후 다시 호출한다.
async function refreshLabberDesignBadge() {
  const btn = document.querySelector('#accLabber > .sidebar-accordion-btn');
  if (!btn) return;                                   // 사이드바가 아직 없거나 LABBER 메뉴가 없는 페이지
  const user = await getUser();
  if (!isAdminOrStaff(user?.user_metadata?.role) || !isAdminOrStaff(user?.app_metadata?.role)) return;

  // LABBER 디자인 승인 대기 + SUBJECT 등록 승인 대기(가방, labber_subject_bag_registrations)를
  // 합산해서 같은 배지 하나로 보여준다(뽀 확정, 2026-09-24 — 새 배지 시스템을 만들지 않는다).
  // 2026-11: + SUBJECT 이미지 업데이트 승인 대기(labber_subject_image_updates). 테이블이 생기기 전(11/1 SQL 전)엔 오류 → 0 으로 센다.
  const [designRes, subjectRes, subjectUpdRes] = await Promise.all([
    sb.from('labber_design_applications').select('id', { count: 'exact', head: true }).eq('status', 'submitted'),
    sb.from('labber_subject_bag_registrations').select('id', { count: 'exact', head: true }).eq('status', 'submitted'),
    sb.from('labber_subject_image_updates').select('id', { count: 'exact', head: true }).eq('status', 'submitted'),
  ]);
  if (designRes.error) console.warn('[sidebar] LABBER 심사 대기 수 조회 실패:', designRes.error.message);
  if (subjectRes.error) console.warn('[sidebar] SUBJECT 승인 대기 수 조회 실패:', subjectRes.error.message);
  const count = (designRes.count || 0) + (subjectRes.count || 0) + (subjectUpdRes.error ? 0 : (subjectUpdRes.count || 0));

  let badge = document.getElementById('sidebarLabberBadge');
  if (!count) { if (badge) badge.remove(); return; }
  if (!badge) {
    badge = document.createElement('span');
    badge.id = 'sidebarLabberBadge';
    badge.className = 'sidebar-notif-badge';          // 기존 사이드바 빨간 원형 배지 재사용
    const arrow = document.getElementById('arrLabber');
    if (arrow && arrow.parentNode === btn) btn.insertBefore(badge, arrow);   // 로고 | 배지 | 화살표
    else btn.appendChild(badge);
  }
  badge.textContent = count > 99 ? '99+' : String(count);
  badge.setAttribute('aria-label', `LABBER 디자인·SUBJECT 등록 승인 대기 ${count}건`);
}

// ── 이메일 인증 안내 팝업 (기존 회원 대상) ──────────────────────
// pages/index.html의 굿즈 홍보 팝업(.goods-popup-*) 구조/CSS를 그대로 재사용한다
// (신규 CSS/팝업 시스템을 새로 만들지 않음). "오늘 하루 보지 않기"의 자정 판정도
// index.html의 getNextKstMidnightMs()와 동일한 KST 기준 로직을 쓰되, 함수명은
// index.html이 자체적으로 정의한 전역 함수와 겹치지 않도록 접두사를 붙였다.
const EMAIL_VERIFY_POPUP_HIDE_UNTIL_KEY = 'emailVerificationPopupHiddenUntil';

function _emailVerifyPopupNextKstMidnightMs() {
  const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
  const shifted = new Date(Date.now() + KST_OFFSET_MS);
  const nextMidnightShifted = Date.UTC(
    shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate() + 1, 0, 0, 0
  );
  return nextMidnightShifted - KST_OFFSET_MS;
}

// 로그아웃 확인 모달(js/auth.js의 ensureLogoutModal())과 동일한 방식 —
// 페이지 정적 HTML에 마크업을 추가하지 않고 JS에서 동적으로 생성해
// 모든 페이지에서 공통으로 동작하게 한다.
function ensureEmailVerifyPopup() {
  if (document.getElementById('emailVerifyPopupOverlay')) return;
  const overlay = document.createElement('div');
  overlay.className = 'goods-popup-overlay';
  overlay.id = 'emailVerifyPopupOverlay';
  overlay.style.display = 'none';
  overlay.innerHTML = `
    <div class="goods-popup-card" role="dialog" aria-modal="true" aria-labelledby="emailVerifyPopupTitle">
      <p class="goods-popup-title" id="emailVerifyPopupTitle">이메일을 인증해주세요!</p>
      <p class="goods-popup-desc">비밀번호를 잊어버렸을 때 이메일로 찾을 수 있어요.
인증을 완료하면 연구기록 200개를 드립니다!</p>
      <a href="settings.html#email-verification" class="goods-popup-cta">이메일 인증하기</a>
      <div class="goods-popup-footer">
        <button type="button" class="goods-popup-minor" id="emailVerifyPopupHideToday">오늘 하루 보지 않기</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
}

async function initEmailVerifyPopup() {
  const user = await getUser();
  if (!user) return; // 로그아웃 상태 — 노출 안 함

  // 대상 판정은 오직 현재 로그인 유저의 실제 email 값(@dogam.com 여부)만 기준으로 한다.
  // 새로운 보상/인증 상태를 DB에 만들지 않는다 — admin/staff도 예외 없이 동일 기준.
  const isUnverified = !!user.email && user.email.toLowerCase().endsWith('@dogam.com');
  if (!isUnverified) return;

  // 팝업의 "이메일 인증하기" 링크가 바로 이 위치(settings.html#email-verification)로
  // 이동시키므로, 이동 직후 같은 페이지에서 팝업이 자기 자신을 다시 가리지 않도록
  // 이 진입 상태에서는 표시하지 않는다. "오늘 하루 보지 않기"를 누른 것으로 취급하지
  // 않으므로 localStorage는 건드리지 않는다 — 다른 페이지로 가면 다시 정상 노출된다.
  if (location.pathname.endsWith('settings.html') && location.hash.includes('email-verification')) {
    return;
  }

  try {
    const until = Number(localStorage.getItem(EMAIL_VERIFY_POPUP_HIDE_UNTIL_KEY));
    if (Number.isFinite(until) && until > 0 && Date.now() < until) return; // 오늘 하루 숨김 처리됨
  } catch {}

  // 이미 다른 모달(굿즈 팝업 등, body 스크롤 잠금 관례를 따르는)이 열려 있으면
  // 이번 페이지 로드에서는 겹쳐 띄우지 않고 건너뛴다(다음 방문에서 다시 판정됨).
  if (document.body.style.overflow === 'hidden') return;

  ensureEmailVerifyPopup();
  const overlay = document.getElementById('emailVerifyPopupOverlay');
  if (!overlay) return;

  function closePopup() {
    overlay.style.display = 'none';
    document.body.style.overflow = '';
    document.removeEventListener('keydown', onKeydown);
  }
  function onKeydown(e) {
    if (e.key === 'Escape') closePopup();
  }

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closePopup();
  });
  document.getElementById('emailVerifyPopupHideToday').addEventListener('click', () => {
    try {
      localStorage.setItem(EMAIL_VERIFY_POPUP_HIDE_UNTIL_KEY, String(_emailVerifyPopupNextKstMidnightMs()));
    } catch {}
    closePopup();
  });

  overlay.style.display = 'flex';
  document.body.style.overflow = 'hidden';
  document.addEventListener('keydown', onKeydown);
}

document.addEventListener('DOMContentLoaded', () => {
  initSidebar();
  initServerClock();
});

// ── 가이드맵 동적 로드 (미구현, 추후 연결 예정) ────────────────────────────────
// function _loadGuideTour() {
//   if (typeof openCategoryModal !== 'undefined') return;
//   const s = document.createElement('script');
//   s.src = '../js/guide-tour.js';
//   document.head.appendChild(s);
// }
// document.addEventListener('DOMContentLoaded', _loadGuideTour);

function openGuideTour() {
  // guide-tour.js 미구현 — 추후 연결 예정
  // if (typeof openCategoryModal === 'function') {
  //   openCategoryModal();
  //   return;
  // }
  // const s = document.createElement('script');
  // s.src = '../js/guide-tour.js';
  // s.onload = () => openCategoryModal();
  // document.head.appendChild(s);
}
