/* ── 사용자 차단(일방향 · 개인화 숨김) 공통 모듈 — 2026-12-19 ─────────────────
   SQL: supabase/user_blocks_apply_1219.sql (public.user_blocks, notifications.actor_id)
   로드 순서: auth.js(sb·getUser) 바로 다음. 다른 페이지 스크립트보다 먼저 와야 한다.

   정책 요약
   · A 가 B 를 차단 → A 의 화면에서만 B 관련 콘텐츠를 숨긴다. B 는 아무것도 바뀌지 않는다.
   · 판정은 "현재 소유자" 기준. 원작자·디자이너·작가·최초 등록자·이전 소유자는 판정에 쓰지 않는다.
       종족: species.owner_user_id 가 차단 대상이면 숨김
       개체: characters.owner_user_id 가 차단 대상  OR  소속 종족(species_name)의 현재 소유자가 차단 대상 → 숨김
             단, 그 개체가 "내 소유"이고 내 개체 관리 화면이면 'masked'(차단 필터 오버레이)
   · 숨김 판정은 두 갈래.
       ① 서버 판정(권장): public.ub_hidden(species|adoptions|notifications) computed field + 개체는 뷰 characters_ub.ub_hidden.
          auth.uid() 의 차단 목록으로 DB 가 직접 판정 → 차단 목록을 URL 에 싣지 않음(500명이어도 요청 길이 일정),
          count·페이지네이션 정확, 클라이언트 목록 조회가 실패해도 정확.  applyServerFilter / selectCols / checkHidden / hiddenCharacterIds
       ② 클라이언트 판정: 작성자·프로필·연구원 목록처럼 user id 만 있는 곳. 내 차단 목록(≤500)을 한 번 받아 Map 으로 판정.
          이 목록 조회가 실패하면 status = failed → 해당 화면은 failGuard 로 콘텐츠 대신 재시도 안내.
   · 상태(status): loading | anon | unsupported(SQL 미적용) | ok | failed | partial(차단 대상 종족 조회 실패)
   · 영구 저장 없음(메모리). 계정 전환·로그아웃·다른 탭 변경 시 무효화, 이전 계정의 늦은 응답은 세대(gen) 비교로 버린다.
   · 차단 필터 오버레이는 민감한 요소 필터(.blurred/.sensitive-overlay)와 클래스가 완전히 다르다.
     html.show-sensitive(민감 요소 바로 표시 설정)로 풀리지 않고, 민감 필터를 풀어도 남는다(서로 독립).

   공개 API: window.UserBlock
     ready() / refresh() / invalidate()      상태: isLoggedIn() myId() hasBlocks() isFailed() needsServerFilter()
     서버 판정: applyServerFilter(builder) · selectCols(cols) · isRowHidden(row) · checkHidden(table, id) · hiddenCharacterIds(ids)
               charactersSource()  (개체 목록: 'characters_ub' | 'characters')
     클라이언트 판정: isUserBlocked(id) · isSpeciesBlocked(sp) · getCharacterBlockState(c, { context: public|mine|manage })
                     isCharacterBlocked(c) · isAdoptionBlocked(a) · filterUsers/filterSpecies/filterCharacters
     실패 안내: failGuard(el, onRetry) · renderLoadError(el, onRetry) · inlineErrorHtml()
     알림: queryNotifications(build) · isNotificationHidden(n)
     차단: blockUser / unblockUser / listBlocks / openBlockModal / openUnblockModal
     UI: renderAccessDenied(el) · maskOverlayHtml(charId?, kind?) · reveal(el, e) · markRevealed/consumeReveal/clearRevealTokens · toast(msg)
   ─────────────────────────────────────────────────────────────────────────── */
(function () {
  'use strict';
  if (window.UserBlock) return;

  const TABLE = 'user_blocks';
  const RETRY_DELAYS = [300, 900, 2000];
  const PAGE = 1000;                       // PostgREST max-rows(운영 1000) 이하로 끊어 받는다
  const REVEAL_TTL_MS = 10 * 60 * 1000;    // 목록에서 [표시하기] → 상세로 이어지는 1회용 표시 토큰 유효 시간
  // 일반(소셜) 알림만 차단 대상. 거래·분양·디자인권·운영·문의 알림은 진행 중인 절차를 위해 그대로 둔다.
  // (서버 public.ub_hidden(notifications) 와 같은 목록 — 바꾸면 SQL 도 같이 바꿀 것)
  const BLOCKABLE_NOTIF_TYPES = ['mention', 'adoption_comment', 'adoption_reply', 'adoption_mention'];

  // status
  //   'loading'     : 조회 중
  //   'anon'        : 비로그인 — 차단 기능 없음(아무것도 숨기지 않음)
  //   'unsupported' : SQL 미적용 DB(user_blocks 없음) — 아무것도 숨기지 않음(사이트 정상 동작)
  //   'ok'          : 정상 조회 완료(blocked.size 0 = 차단 없음 / >0 = 차단 있음)
  //   'failed'      : 차단 목록 조회 실패 — 차단 대상일 수 있는 콘텐츠는 그리지 않고 재시도 안내(failGuard)
  //   'partial'     : 차단 목록은 받았지만 "차단 대상 종족" 조회가 일부/전부 실패 — failed 와 같게 취급
  // 서버 판정(public.ub_hidden(...) computed field)은 클라이언트 목록과 무관하게 auth.uid() 기준이므로
  // failed/partial 에서도 DB 필터(applyServerFilter / selectCols)는 그대로 정확하다.
  const empty = (status = 'loading') => ({
    status, userId: null, loaded: false,
    blocked: new Map(),               // blocked_id → created_at
    speciesNames: new Set(),          // 차단 대상이 "현재" 소유한 종족 이름(서버 ub_hidden 기준)
    speciesIds: new Set(),
    get failed() { return this.status === 'failed' || this.status === 'partial'; },
    get unsupported() { return this.status === 'unsupported'; },
  });
  let state = empty();
  let loading = null;
  let gen = 0;                        // 계정 전환·무효화 세대 — 이전 세대의 늦은 응답은 버린다
  let failToastShown = false;
  let raceRetries = 0;

  const hasSb = () => { try { return typeof sb !== 'undefined' && sb && typeof sb.from === 'function'; } catch (e) { return false; } };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  // 테이블이 아직 없는 DB(SQL 적용 전) — 기능 미적용으로 보고 아무것도 숨기지 않는다(사이트는 정상 동작).
  function isMissingRelation(err) {
    const code = String(err?.code || '');
    const msg = String(err?.message || '');
    return code === '42P01' || code === 'PGRST205' || (/user_blocks/.test(msg) && /(does not exist|not find|schema cache)/i.test(msg));
  }
  // ub_hidden computed field / actor_id 가 없는 DB(42703·PGRST100·PGRST200 등)
  const isMissingColumn = err => {
    const code = String(err?.code || '');
    const msg = String(err?.message || '');
    return code === '42703' || code === '42883' || /ub_hidden|actor_id|characters_ub/.test(msg);
  };

  async function withRetry(fn) {
    let lastErr = null;
    for (let i = 0; i <= RETRY_DELAYS.length; i++) {
      let res;
      // supabase-js(2.1xx)는 GET 503 등을 자체 재시도(지수 백오프)한다 → 여기 재시도와 겹치면 실패 판정까지
      // 수십 초가 걸리므로 라이브러리 재시도는 끄고 이 함수의 짧은 재시도(약 3초)만 쓴다(구버전엔 retry() 없음 → 그대로).
      try { const q = fn(); if (q && typeof q.retry === 'function') q.retry(false); res = await q; } catch (e) { res = { data: null, error: e }; }
      const { data, error } = res;
      if (!error) return { data, error: null };
      if (isMissingRelation(error)) return { data: null, error, missing: true };
      lastErr = error;
      if (i < RETRY_DELAYS.length) await sleep(RETRY_DELAYS[i]);
    }
    return { data: null, error: lastErr };
  }

  // range 로 끝까지 받는다(행 수 상한 초과 대비). build(from, to) → 쿼리
  async function fetchAll(build) {
    const out = [];
    for (let from = 0; ; from += PAGE) {
      const res = await withRetry(() => build(from, from + PAGE - 1));
      if (res.error) return { data: out, error: res.error, missing: res.missing };
      const rows = res.data || [];
      out.push(...rows);
      if (rows.length < PAGE) return { data: out, error: null };
    }
  }

  async function currentUserId() {
    try { const u = typeof getUser === 'function' ? await getUser() : null; return u?.id || null; }
    catch (e) { return null; }
  }
  // 지금 로그인한 회원: 세션 기준(로그아웃·계정 전환 직후에도 정확). 세션을 못 읽으면 getUser() 로 대신.
  async function liveUserId() {
    try {
      const { data, error } = await sb.auth.getSession();
      if (!error) return data?.session?.user?.id || null;
    } catch (e) { /* ignore */ }
    return currentUserId();
  }

  async function fetchState() {
    if (!hasSb()) return Object.assign(empty('anon'), { loaded: true });
    const uid = await liveUserId();
    if (!uid) return Object.assign(empty('anon'), { loaded: true });   // 비로그인 = 차단 기능 없음
    const next = empty('ok');
    next.userId = uid;

    // 1) 내 차단 목록 (RLS 가 본인 행만 주지만, 명시 필터도 건다). 상한 500 이지만 range 로 끝까지 받는다.
    const res = await fetchAll((a, b) => sb.from(TABLE).select('blocked_id, created_at')
      .eq('blocker_id', uid).order('created_at', { ascending: false }).order('id', { ascending: false }).range(a, b));
    if (res.missing) { next.status = 'unsupported'; next.loaded = true; return next; }
    if (res.error) { next.status = 'failed'; next.loaded = true; console.warn('[UserBlock] 차단 목록 조회 실패:', res.error); return next; }
    (res.data || []).forEach(r => { if (r.blocked_id) next.blocked.set(String(r.blocked_id), r.created_at); });

    // 2) 차단 대상이 "지금" 소유한 종족 — 서버 판정(ub_hidden)으로 받는다(UUID 를 URL 에 싣지 않음, LABBER 제외는 서버가 처리)
    if (next.blocked.size) {
      const sp = await fetchAll((a, b) => sb.from('species').select('id, name').eq('ub_hidden', true).order('id').range(a, b));
      if (sp.error) { next.status = 'partial'; console.warn('[UserBlock] 차단 대상 종족 조회 실패:', sp.error); }
      (sp.data || []).forEach(s => {
        if (s.name) next.speciesNames.add(s.name);
        if (s.id != null) next.speciesIds.add(String(s.id));
      });
    }
    next.loaded = true;
    return next;
  }

  function invalidate() { gen++; state = empty(); loading = null; }

  function ready() {
    if (state.loaded) return Promise.resolve(state);
    if (!loading) {
      const myGen = gen;
      const p = fetchState().then(async s => {
        // 조회 중 계정 전환·무효화가 있었으면 이 결과는 버리고 새로 조회(이전 계정 목록이 덮어쓰지 않게)
        if (myGen !== gen) return ready();
        // 조회하는 동안 세션이 바뀌었으면(로그아웃·다른 계정) 버리고 다시
        const sid = await liveUserId();
        if (myGen !== gen) return ready();
        if ((sid || null) !== (s.userId || null) && raceRetries < 3) { raceRetries++; invalidate(); return ready(); }
        raceRetries = 0;
        state = s; loading = null;
        if (s.blocked.size || s.failed) ensureStyle();
        if (s.failed && !failToastShown) {
          failToastShown = true;
          toast('차단 목록을 불러오지 못했어요. 새로고침해 주세요.');
        }
        return state;
      }).catch(e => {
        console.warn('[UserBlock] 초기화 실패:', e);
        if (myGen !== gen) return ready();
        loading = null; state = Object.assign(empty('failed'), { loaded: true });
        return state;
      });
      loading = p;
    }
    return loading;
  }

  function refresh() { invalidate(); failToastShown = false; return ready(); }

  // 로그인·로그아웃·계정 전환 시 메모리 상태 초기화(이전 계정 정보가 남지 않게)
  try {
    if (hasSb() && sb.auth?.onAuthStateChange) {
      sb.auth.onAuthStateChange((event, session) => {
        const uid = session?.user?.id || null;
        // 조회 중(loading) 전환은 ready() 가 세션을 다시 확인해 걸러낸다
        if (event === 'SIGNED_OUT' || (state.loaded && uid !== state.userId)) invalidate();
      });
    }
  } catch (e) { /* ignore */ }

  // 다른 탭에서 차단/해제 → 이 탭도 다음 판정부터 최신 목록 사용
  window.addEventListener('storage', e => { if (e.key === 'ub:changed') invalidate(); });
  function broadcastChange() { try { localStorage.setItem('ub:changed', String(Date.now())); } catch (e) { /* ignore */ } }

  // ── 상태 ──────────────────────────────────────────────
  const isLoggedIn = () => !!state.userId;
  const myId = () => state.userId;
  const hasBlocks = () => state.blocked.size > 0;
  // isFailed       : 차단 목록(사용자 id) 자체를 모름 → 작성자·프로필·연구원 목록 등 사용자 기준 판정 불가
  // isSpeciesFailed: 위 + 차단 대상 종족 목록 실패(partial) → 종족 이름 기준 판정은 서버(ub_hidden)로 대신
  const isFailed = () => state.status === 'failed';
  const isSpeciesFailed = () => state.status === 'failed' || state.status === 'partial';
  // DB 필터를 붙여야 하는가: 로그인 + SQL 적용 + (차단 있음 또는 목록 조회 실패=모름)
  const needsServerFilter = () => !!state.userId && state.status !== 'unsupported' && state.status !== 'anon'
    && (state.blocked.size > 0 || state.failed);

  // ── 판정 (클라이언트 목록 기준 — failed 면 먼저 failGuard) ─────────────
  function isUserBlocked(userId) {
    return !!userId && state.blocked.has(String(userId));
  }

  function isSpeciesBlocked(sp) {
    if (!sp || !hasBlocks()) return false;
    if (typeof sp === 'string') return state.speciesNames.has(sp);
    if (typeof LABBER_SPECIES_ID !== 'undefined' && sp.id != null && Number(sp.id) === Number(LABBER_SPECIES_ID)) return false;
    if (sp.ub_hidden === true) return true;
    if (sp.owner_user_id && isUserBlocked(sp.owner_user_id)) return true;
    if (sp.id != null && state.speciesIds.has(String(sp.id))) return true;
    return !!sp.name && state.speciesNames.has(sp.name);
  }

  // c: { owner_user_id, species_name, ub_hidden? }  — ub_hidden(서버 판정)이 있으면 그것을 우선
  function getCharacterBlockState(c, opts = {}) {
    if (!c) return 'visible';
    const ownerBlocked = isUserBlocked(c.owner_user_id);
    const speciesBlocked = !!c.species_name && state.speciesNames.has(c.species_name);
    const serverHidden = c.ub_hidden === true;
    if (!ownerBlocked && !speciesBlocked && !serverHidden) return 'visible';
    const ctx = opts.context || 'public';
    if (ctx === 'mine' && !ownerBlocked && c.owner_user_id && c.owner_user_id === state.userId) return 'masked';
    if (ctx === 'manage') return 'masked';
    return 'hidden';
  }
  const isCharacterBlocked = c => getCharacterBlockState(c) !== 'visible';

  // 분양글: 작성자 / 분양 개체의 현재 소유자 / 분양 개체 종족의 현재 소유자 중 하나라도 차단 대상이면 숨김
  function isAdoptionBlocked(a) {
    if (!a) return false;
    if (a.ub_hidden === true) return true;
    if (!hasBlocks()) return false;
    if (isUserBlocked(a.user_id)) return true;
    if (a.species_name && state.speciesNames.has(a.species_name)) return true;
    const ch = Array.isArray(a.characters) ? a.characters[0] : a.characters;
    return !!(ch && isUserBlocked(ch.owner_user_id));
  }

  function filterUsers(list, key = 'id') {
    if (!hasBlocks() || !Array.isArray(list)) return list || [];
    return list.filter(u => !isUserBlocked(typeof key === 'function' ? key(u) : u?.[key]));
  }
  function filterSpecies(list) {
    if (!Array.isArray(list)) return list || [];
    return list.filter(s => !isSpeciesBlocked(s) && s?.ub_hidden !== true);
  }
  function filterCharacters(list, opts = {}) {
    if (!Array.isArray(list)) return list || [];
    return list.filter(c => getCharacterBlockState(c, opts) !== 'hidden');
  }

  // ── DB 단계 판정 ──
  //   species / adoptions / notifications : computed field public.ub_hidden(<행>)
  //   개체 : public.characters 는 컬럼 단위 권한이라 computed field 를 못 붙인다 → 목록용 뷰 public.characters_ub 의 ub_hidden 컬럼
  //          (characters 의 공개 컬럼만, security_invoker). 차단 필터가 필요할 때만 charactersSource() 로 바꿔 조회한다.
  // 차단 목록을 URL 에 싣지 않는다 → 차단 수·종족 수와 무관하게 요청 길이 일정, 정확한 count/페이지네이션.
  // 비로그인·SQL 미적용·차단 0명이면 아무것도 붙이지 않는다(기존 쿼리 그대로).
  function applyServerFilter(builder) {
    if (!builder || !needsServerFilter()) return builder;
    return builder.eq('ub_hidden', false);
  }
  // 개체 목록 조회 대상: 필터가 필요할 때만 characters_ub(같은 행, 공개 컬럼 + ub_hidden), 아니면 기존 characters
  const CHAR_VIEW = 'characters_ub';
  const charactersSource = () => (needsServerFilter() ? CHAR_VIEW : 'characters');
  // select 컬럼에 ub_hidden 을 덧붙인다(행 단위로 받아 클라이언트가 가리거나 masked 처리할 때)
  function selectCols(cols) {
    return needsServerFilter() ? `${cols}, ub_hidden` : cols;
  }
  const isRowHidden = r => !!r && r.ub_hidden === true;

  // 단건 판정: table ∈ species | characters | adoptions. → { hidden: bool, error }
  async function checkHidden(table, id) {
    await ready();
    if (!needsServerFilter() || id == null) return { hidden: false, error: null };
    const src = table === 'characters' ? CHAR_VIEW : table;
    const res = await withRetry(() => sb.from(src).select('id, ub_hidden').eq('id', id).maybeSingle());
    if (res.error) {
      if (isMissingColumn(res.error)) return { hidden: false, error: null };
      return { hidden: false, error: res.error };
    }
    return { hidden: !!res.data?.ub_hidden, error: null };
  }

  // 여러 개체 id 중 숨김 대상 → { hidden: Set<string>, error }. id 를 150개씩 끊어 URL 길이를 제한한다.
  async function hiddenCharacterIds(ids) { return hiddenIds(CHAR_VIEW, ids); }
  async function hiddenSpeciesIds(ids) { return hiddenIds('species', ids); }
  async function hiddenIds(src, ids) {
    await ready();
    const hidden = new Set();
    const list = [...new Set((ids || []).filter(v => v != null).map(String))];
    if (!needsServerFilter() || !list.length) return { hidden, error: null };
    for (let i = 0; i < list.length; i += 150) {
      const chunk = list.slice(i, i + 150);
      const res = await withRetry(() => sb.from(src).select('id').in('id', chunk).eq('ub_hidden', true));
      if (res.error) {
        if (isMissingColumn(res.error)) return { hidden: new Set(), error: null };
        return { hidden, error: res.error };
      }
      (res.data || []).forEach(r => hidden.add(String(r.id)));
    }
    return { hidden, error: null };
  }

  // 하위 호환 이름(기존 호출부) — 모두 서버 판정으로 통일
  const applySpeciesQuery = b => applyServerFilter(b);
  const applyCharacterQuery = b => applyServerFilter(b);
  const applyAdoptionQuery = b => applyServerFilter(b);

  // ── 알림 ──────────────────────────────────────────────
  function isNotificationHidden(n) {
    if (!n) return false;
    if (n.ub_hidden === true) return true;
    return hasBlocks() && !!n.actor_id && isUserBlocked(n.actor_id) && BLOCKABLE_NOTIF_TYPES.includes(n.type);
  }
  const applyNotificationQuery = b => applyServerFilter(b);
  // build: 매번 새 쿼리 빌더를 돌려주는 함수. 필요하면 서버 필터를 붙여 실행하고,
  // ub_hidden/actor_id 가 없는 DB(SQL 부분 적용·스키마 캐시 지연)면 필터 없이 다시 실행.
  async function queryNotifications(build) {
    await ready();
    if (!needsServerFilter()) return build();
    const res = await applyServerFilter(build());
    if (res && res.error && isMissingColumn(res.error)) return build();
    return res;
  }

  // ── 조회 실패 안내 (차단 대상일 수 있는 콘텐츠 대신) ─────────────
  // el 에 안내 + [다시 시도]. 다시 시도: 차단 목록을 새로 받고, 성공하면 onRetry(없으면 새로고침).
  function renderLoadError(el, onRetry) {
    ensureStyle();
    if (!el) return;
    el.style.display = '';
    el.innerHTML = `
      <div class="ub-denied ub-load-error" role="alert">
        <div class="ub-denied-icon">⚠️</div>
        <p class="ub-denied-title">정보를 불러오지 못했어요.</p>
        <p class="ub-denied-desc">잠시 후 다시 시도해 주세요.</p>
        <button type="button" class="btn-ghost ub-retry-btn">다시 시도</button>
      </div>`;
    const btn = el.querySelector('.ub-retry-btn');
    btn.addEventListener('click', async () => {
      btn.disabled = true; btn.textContent = '불러오는 중...';
      const s = await refresh();
      if (s.failed) { btn.disabled = false; btn.textContent = '다시 시도'; toast('다시 불러오지 못했어요. 잠시 후 시도해 주세요.'); return; }
      if (typeof onRetry === 'function') onRetry(); else location.reload();
    });
  }
  // 차단 목록이 필요한 화면: 실패 상태면 안내를 그리고 true(호출부는 렌더를 멈춘다)
  function failGuard(el, onRetry) {
    if (!isFailed()) return false;
    renderLoadError(el, onRetry);
    return true;
  }

  // ── 목록 → 상세 1회용 표시 토큰 ───────────────────────
  // 내 개체 목록에서 [표시하기]를 누른 개체는 바로 이어지는 상세 진입 1번만 필터를 생략한다.
  // 새로고침·직접 주소 입력·다른 경로 진입(referrer 가 목록이 아님)·10분 경과 → 다시 필터.
  const REVEAL_KEY = id => `ub:rv:${id}`;
  function markRevealed(charId) {
    try { sessionStorage.setItem(REVEAL_KEY(charId), String(Date.now())); } catch (e) { /* ignore */ }
  }
  function consumeReveal(charId) {
    let at = 0;
    try { at = Number(sessionStorage.getItem(REVEAL_KEY(charId))) || 0; sessionStorage.removeItem(REVEAL_KEY(charId)); } catch (e) { /* ignore */ }
    if (!at || Date.now() - at > REVEAL_TTL_MS) return false;
    let nav = '';
    try { nav = performance.getEntriesByType('navigation')[0]?.type || ''; } catch (e) { /* ignore */ }
    if (nav === 'reload') return false;
    try {
      const ref = document.referrer ? new URL(document.referrer) : null;
      return !!ref && ref.origin === location.origin && /\/(my-characters|species)\.html$/.test(ref.pathname);
    } catch (e) { return false; }
  }
  // 목록 화면이 새로 그려질 때: 남은 토큰 정리(이전 목록에서의 해제가 새 진입에 이어지지 않게)
  function clearRevealTokens() {
    try {
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith('ub:rv:')) sessionStorage.removeItem(k);
      }
    } catch (e) { /* ignore */ }
  }

  // ── 차단 / 해제 ───────────────────────────────────────
  async function blockUser(userId) {
    await ready();
    if (!state.userId) return { error: { message: '로그인이 필요해요.' } };
    if (state.unsupported) return { error: { message: '차단 기능을 사용할 수 없어요.' } };
    if (!userId || userId === state.userId) return { error: { message: '자기 자신은 차단할 수 없어요.' } };
    if (isUserBlocked(userId)) return { error: null, already: true };
    const { error } = await sb.from(TABLE).insert({ blocker_id: state.userId, blocked_id: userId });
    if (error && String(error.code) !== '23505') return { error };   // 23505 = 이미 차단됨(중복) → 성공으로 취급
    await refresh(); broadcastChange();
    return { error: null };
  }

  async function unblockUser(userId) {
    await ready();
    if (!state.userId) return { error: { message: '로그인이 필요해요.' } };
    const { error } = await sb.from(TABLE).delete().eq('blocker_id', state.userId).eq('blocked_id', userId);
    if (error) return { error };
    await refresh(); broadcastChange();
    return { error: null };
  }

  // 설정 화면용: [{ blocked_id, created_at }] (최신순). 실패는 error 로 그대로 돌려준다(빈 목록으로 위장하지 않음).
  async function listBlocks() {
    const uid = await liveUserId();
    if (!uid) return { data: [], error: null };
    const res = await fetchAll((a, b) => sb.from(TABLE).select('blocked_id, created_at')
      .eq('blocker_id', uid).order('created_at', { ascending: false }).order('id', { ascending: false }).range(a, b));
    if (res.missing) return { data: [], error: null, unsupported: true };
    return { data: res.data || [], error: res.error };
  }

  // ── UI: 스타일 (style.css 를 건드리지 않고 기존 변수·컴포넌트 톤을 따른다) ──
  function ensureStyle() {
    if (document.getElementById('userBlockStyle')) return;
    const st = document.createElement('style');
    st.id = 'userBlockStyle';
    st.textContent = `
      .ub-mask-wrap{position:relative;overflow:hidden;border-radius:inherit;}
      .ub-mask-wrap > .ub-blurred{filter:blur(16px);}
      .ub-overlay{position:absolute;inset:0;z-index:7;display:flex;align-items:center;justify-content:center;
        background:#fff;padding:12px;cursor:pointer;border-radius:inherit;overflow-y:auto;}
      .ub-overlay-inner{display:flex;flex-direction:column;align-items:center;gap:5px;text-align:center;}
      .ub-overlay-title{color:var(--text-sub,#64748B);font-size:14px;font-weight:700;word-break:keep-all;line-height:1.5;}
      .ub-overlay-btn{margin-top:2px;padding:4px 12px;border:1px solid var(--border,#E2E8F0);border-radius:999px;
        background:#fff;color:var(--text-sub,#64748B);font-size:11px;font-weight:700;font-family:inherit;cursor:pointer;}
      .ub-overlay-btn:hover{border-color:var(--sky-dark,#0EA5E9);color:var(--sky-dark,#0EA5E9);}
      .vc-char-grid[data-cols] .ub-overlay{padding:6px;}
      @media (max-width:640px){ .ub-overlay-title{font-size:12px;} }
      .ub-denied{display:flex;flex-direction:column;align-items:center;justify-content:center;padding:72px 16px;gap:12px;text-align:center;}
      .ub-denied-icon{font-size:40px;opacity:.4;}
      .ub-denied-title{font-size:16px;font-weight:700;color:var(--text-sub,#64748B);}
      .ub-denied-desc{font-size:14px;color:var(--text-mute,#94A3B8);}
      .ub-modal-desc{white-space:pre-line;}
      .ub-detail-mask{position:relative;min-height:320px;}
      .ub-detail-mask > .ub-overlay{position:absolute;inset:0;align-items:flex-start;padding-top:120px;border-radius:16px;}
      .ub-detail-mask > *:not(.ub-overlay){visibility:hidden;}
      .ub-inline-error{font-size:13px;color:var(--text-mute,#94A3B8);padding:10px 0;}
      .ub-inline-error button{margin-left:6px;border:1px solid var(--border,#E2E8F0);background:#fff;border-radius:999px;
        padding:3px 10px;font-size:12px;font-weight:700;color:var(--text-sub,#64748B);cursor:pointer;font-family:inherit;}
      .ub-menu-wrap{position:relative;display:inline-flex;}
      .ub-menu-btn{border:none;background:none;cursor:pointer;font-size:18px;line-height:1;color:var(--text-mute,#94A3B8);
        padding:4px 8px;border-radius:8px;font-family:inherit;}
      .ub-menu-btn:hover{background:var(--sky-pale,#F0F9FF);color:var(--text-sub,#64748B);}
      .ub-menu-dropdown{position:absolute;top:100%;right:0;z-index:50;min-width:140px;background:#fff;border:1px solid var(--border,#E2E8F0);
        border-radius:10px;box-shadow:var(--shadow-md,0 4px 16px rgba(0,0,0,.1));padding:4px;}
      .ub-menu-item{display:block;width:100%;text-align:left;border:none;background:none;padding:9px 12px;border-radius:8px;
        font-size:13px;font-weight:600;color:#EF4444;cursor:pointer;font-family:inherit;white-space:nowrap;}
      .ub-menu-item:hover{background:#FEF2F2;}
      .ub-list{display:flex;flex-direction:column;}
      .ub-row{display:flex;align-items:center;gap:12px;padding:10px 0;}
      .ub-row + .ub-row{border-top:1px solid var(--border,#E2E8F0);}
      .ub-avatar{width:36px;height:36px;border-radius:50%;flex-shrink:0;background:var(--sky-light,#E0F2FE) center/cover no-repeat;}
      .ub-row-text{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;}
      .ub-row-name{font-size:14px;font-weight:700;color:var(--text,#1E293B);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
      .ub-row-date{font-size:12px;color:var(--text-mute,#94A3B8);}
      .ub-row-btn{flex-shrink:0;padding:7px 14px;border:1px solid var(--border,#E2E8F0);background:#fff;border-radius:9px;
        font-size:12px;font-weight:700;color:var(--text-sub,#64748B);cursor:pointer;font-family:inherit;}
      .ub-row-btn:hover{border-color:#EF4444;color:#EF4444;}
      .ub-row-btn:disabled{opacity:.5;cursor:default;}
      .ub-empty{font-size:14px;color:var(--text-mute,#94A3B8);padding:6px 0;}
    `;
    (document.head || document.documentElement).appendChild(st);
  }

  // 차단 필터 오버레이 (내 개체 관리 화면 전용). 감싸는 요소: .ub-mask-wrap, 가릴 이미지: .ub-blurred
  //   charId 를 주면(내 개체 목록) [표시하기] 후 바로 이어지는 상세 진입 1번은 필터를 생략한다(markRevealed)
  //   kind: 'species'(기본 — 차단한 연구원의 종족에 속한 내 개체) | 'character'(내 종족 관리 — 차단한 연구원이 소유한 개체). 문구만 다르다.
  function maskOverlayHtml(charId, kind) {
    ensureStyle();
    const idAttr = charId != null ? ` data-ub-id="${esc(charId)}"` : '';
    const title = kind === 'character' ? '🚫 차단한 연구원의 개체입니다.' : '🚫 차단한 연구원의 종족입니다.';
    return '<div class="ub-overlay"' + idAttr + ' onclick="UserBlock.reveal(this,event)"><div class="ub-overlay-inner">'
      + '<span class="ub-overlay-title">' + title + '</span>'
      + '<button type="button" class="ub-overlay-btn">표시하기</button></div></div>';
  }
  // 이 개체 하나만 차단 필터 해제(메모리에만 — 새로고침·재진입 시 다시 가려진다). 민감 필터는 건드리지 않는다.
  function reveal(el, e) {
    if (e) { e.preventDefault(); e.stopPropagation(); }
    const ov = el?.closest ? el.closest('.ub-overlay') : null;
    const wrap = ov?.parentElement;
    if (ov?.dataset.ubId) markRevealed(ov.dataset.ubId);
    if (wrap?.classList.contains('ub-detail-mask')) {      // 상세 화면 전체 필터(maskDetail) 해제
      try { wrap._ubMo?.disconnect(); } catch (err) { /* ignore */ }
      wrap.classList.remove('ub-detail-mask');
    }
    if (wrap) wrap.querySelectorAll('.ub-blurred').forEach(n => n.classList.remove('ub-blurred'));
    ov?.remove();
    if (wrap && typeof wrap._ubOnReveal === 'function') wrap._ubOnReveal();
  }

  // 내 개체 상세(차단 대상 종족 소속) — 화면 전체에 차단 필터. 내용은 그대로 그려지되 [표시하기] 전까지 보이지 않는다.
  //   el 안의 내용이 나중에 다시 그려져도(innerHTML 교체) 필터 안내를 다시 붙인다. 민감 필터와 독립.
  function maskDetail(el) {
    if (!el) return;
    ensureStyle();
    el.classList.add('ub-detail-mask');
    const attach = () => {
      if (!el.classList.contains('ub-detail-mask')) return;
      if (!el.querySelector(':scope > .ub-overlay')) el.insertAdjacentHTML('afterbegin', maskOverlayHtml());
    };
    attach();
    try { el._ubMo?.disconnect(); el._ubMo = new MutationObserver(attach); el._ubMo.observe(el, { childList: true }); } catch (e) { /* ignore */ }
  }

  // 직접 URL 접근 등 — 접근 불가 안내(차단 사실 자체는 말하지 않는다)
  function renderAccessDenied(el) {
    ensureStyle();
    if (!el) return;
    el.style.display = '';
    el.innerHTML = `
      <div class="ub-denied">
        <div class="ub-denied-icon">🔒</div>
        <p class="ub-denied-title">접근할 수 없는 연구 기록입니다.</p>
        <p class="ub-denied-desc">현재 해당 정보를 열람할 수 없습니다.</p>
        <button type="button" class="btn-ghost" onclick="UserBlock.goBack()">이전으로 돌아가기</button>
      </div>`;
    try { document.title = '종족연구소'; } catch (e) { /* ignore */ }
    if (typeof applySeoNoIndex === 'function') { try { applySeoNoIndex(); } catch (e) { /* ignore */ } }
  }
  function goBack() {
    if (history.length > 1 && document.referrer && new URL(document.referrer).origin === location.origin) history.back();
    else location.href = 'index.html';
  }

  // 기존 .profile-toast(전역 스타일) 재사용
  function toast(msg) {
    let t = document.getElementById('ubToast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'ubToast';
      t.className = 'profile-toast';
      t.setAttribute('role', 'status');
      document.body.appendChild(t);
    }
    t.textContent = msg;
    requestAnimationFrame(() => t.classList.add('show'));
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  // 기존 .modal-overlay/.modal-card 공통 모달 재사용
  function confirmModal({ title, desc, confirmText, onConfirm }) {
    ensureStyle();
    document.getElementById('ubConfirmModal')?.remove();
    const ov = document.createElement('div');
    ov.className = 'modal-overlay';
    ov.id = 'ubConfirmModal';
    ov.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="ubConfirmTitle">
        <h3 class="modal-title" id="ubConfirmTitle">${esc(title)}</h3>
        <p class="modal-desc ub-modal-desc">${desc}</p>
        <p class="auth-error" id="ubConfirmError" style="margin:-12px 0 12px;"></p>
        <div class="modal-actions">
          <button type="button" class="btn-ghost" data-ub="cancel">취소</button>
          <button type="button" class="btn-danger" data-ub="ok">${esc(confirmText)}</button>
        </div>
      </div>`;
    const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape' && !busy) close(); };
    let busy = false;
    ov.addEventListener('click', async e => {
      if (e.target === ov && !busy) { close(); return; }
      const act = e.target.closest('[data-ub]')?.dataset.ub;
      if (act === 'cancel' && !busy) close();
      if (act === 'ok' && !busy) {
        busy = true;                                   // 중복 클릭 방지
        const okBtn = ov.querySelector('[data-ub="ok"]');
        const cancelBtn = ov.querySelector('[data-ub="cancel"]');
        okBtn.disabled = true; cancelBtn.disabled = true;
        const prev = okBtn.textContent; okBtn.textContent = '처리 중...';
        const errEl = ov.querySelector('#ubConfirmError');
        errEl.textContent = '';
        let ok = false;
        try { ok = await onConfirm(); }
        catch (err) { console.warn('[UserBlock] 처리 실패:', err); }
        if (ok) { close(); return; }
        busy = false; okBtn.disabled = false; cancelBtn.disabled = false; okBtn.textContent = prev;
        errEl.textContent = '처리하지 못했어요. 잠시 후 다시 시도해주세요.';
      }
    });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(ov);
    ov.querySelector('[data-ub="cancel"]').focus();
  }

  function openBlockModal({ userId, nickname, onDone } = {}) {
    const name = esc(nickname || '이 연구원');
    confirmModal({
      title: '사용자 차단',
      desc: `<strong>${name}</strong> 님을 차단하시겠습니까?\n\n`
        + '차단한 연구원의 프로필, 게시글, 댓글,\n소유한 종족 및 개체가 표시되지 않습니다.\n\n'
        + '해당 연구원의 종족에 소속된 다른 연구원의\n개체도 함께 표시되지 않습니다.\n\n'
        + '단, 내가 소유한 개체는 내 개체 관리에서\n필터 처리된 상태로 확인할 수 있습니다.\n\n'
        + '상대방에게 차단 사실은 전달되지 않습니다.\n\n'
        + '차단은 설정에서 언제든지 해제할 수 있습니다.',
      confirmText: '차단하기',
      onConfirm: async () => {
        const { error } = await blockUser(userId);
        if (error) { console.warn('[UserBlock] 차단 실패:', error); return false; }
        toast('해당 연구원을 차단했습니다.');
        onDone?.();
        return true;
      },
    });
  }

  function openUnblockModal({ userId, nickname, onDone } = {}) {
    const name = esc(nickname || '이 연구원');
    confirmModal({
      title: '차단 해제',
      desc: `<strong>${name}</strong> 님의 차단을 해제하시겠습니까?\n\n차단을 해제하면 해당 연구원의 콘텐츠가\n다시 표시됩니다.`,
      confirmText: '차단 해제',
      onConfirm: async () => {
        const { error } = await unblockUser(userId);
        if (error) { console.warn('[UserBlock] 차단 해제 실패:', error); return false; }
        toast('차단을 해제했습니다.');
        onDone?.();
        return true;
      },
    });
  }

  // 작은 영역(관련 목록 등)용 한 줄 실패 안내
  function inlineErrorHtml() {
    ensureStyle();
    return '<p class="ub-inline-error" role="alert">정보를 불러오지 못했어요.<button type="button" onclick="UserBlock.retryInline(this)">다시 시도</button></p>';
  }
  async function retryInline(btn) {
    if (btn) btn.disabled = true;
    const s = await refresh();
    if (!s.failed) { location.reload(); return; }
    if (btn) btn.disabled = false;
    toast('다시 불러오지 못했어요. 잠시 후 시도해 주세요.');
  }

  window.UserBlock = {
    ready, refresh, invalidate, isLoggedIn, myId, hasBlocks, isFailed, isSpeciesFailed, needsServerFilter,
    isUserBlocked, isSpeciesBlocked, getCharacterBlockState, isCharacterBlocked, isAdoptionBlocked,
    filterUsers, filterSpecies, filterCharacters,
    applyServerFilter, selectCols, isRowHidden, checkHidden, hiddenCharacterIds, hiddenSpeciesIds, charactersSource,
    applySpeciesQuery, applyCharacterQuery, applyAdoptionQuery,
    isNotificationHidden, applyNotificationQuery, isMissingColumn, queryNotifications,
    renderLoadError, failGuard, inlineErrorHtml, retryInline,
    markRevealed, consumeReveal, clearRevealTokens, maskDetail,
    blockUser, unblockUser, listBlocks,
    openBlockModal, openUnblockModal,
    maskOverlayHtml, reveal, renderAccessDenied, goBack, toast, ensureStyle,
    get state() { return state; },
  };

  // 스크립트 파싱 즉시 조회 시작(auth.js 의 _userPromise 와 병렬) — 페이지 렌더 전에 끝나 있도록
  ready();
})();
