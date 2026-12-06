/* (á) đội hình — giao diện nhập liệu. Không lưu PIN trên máy; nháp báo cáo lưu trong IndexedDB. */
(() => {
  'use strict';
  const CFG = window.APP_CONFIG || {};
  const MOCK = !CFG.API_URL;
  // tự đăng xuất khi để máy không dùng: 10 phút ở các màn thường, 40 phút khi đang điền báo cáo (bản nháp vẫn lưu trên máy);
  // đang tải ảnh lên thì đợi tải xong mới tính
  const IDLE_MIN = 30, IDLE_FORM_MIN = 40;
  const NO_ZALO = []; // ảnh chỉ lưu Drive, không gửi vào nhóm Zalo

  const S = { name: null, pin: null, info: null, offset: 0 };
  const $app = document.getElementById('app');

  // ---------- tiện ích ----------
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    if (props) for (const [k, v] of Object.entries(props)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat(Infinity)) {
      if (c === null || c === undefined || c === false) continue;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  }
  const pad = n => String(n).padStart(2, '0');
  const now = () => new Date(Date.now() + S.offset);
  const hm = d => pad(d.getHours()) + ':' + pad(d.getMinutes());
  const money = n => (n < 0 ? '−' : '') + String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + 'đ';
  const firstName = n => String(n).trim().split(/\s+/).pop();

  let toastTimer;
  function toast(msg, bad) {
    document.querySelectorAll('.toast').forEach(t => t.remove());
    const t = h('div', { class: 'toast' + (bad ? ' bad' : ''), role: 'status', text: msg });
    document.body.append(t);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      t.classList.add('out');
      setTimeout(() => t.remove(), 220);
    }, bad ? 5000 : 2500);
  }

  async function api(action, payload = {}, auth = true) {
    const body = Object.assign({ action }, payload);
    if (auth) { body.name = S.name; body.pin = S.pin; }
    let res;
    try {
      if (MOCK) res = await window.MOCK_API(body);
      else {
        // quá thời gian thì báo lỗi kèm nút Thử lại, không quay mãi
        const ctl = window.AbortController ? new AbortController() : null;
        // chỉ các lệnh đọc mới bị cắt sau 45 giây; lệnh ghi (chấm công, gửi báo cáo…) thì đợi tới cùng để không gửi trùng
        const readOnly = /^(welcome|pinLogin|login|summary|week|tasks|approvals|noticeImg|staffList)$/.test(action);
        const timer = ctl && readOnly && setTimeout(() => ctl.abort(), 45000);
        try {
          const r = await fetch(CFG.API_URL, { method: 'POST', body: JSON.stringify(body), signal: ctl ? ctl.signal : undefined });
          res = await r.json();
        } finally { clearTimeout(timer); }
      }
    } catch (e) {
      throw new Error('Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.');
    }
    if (!res || !res.ok) throw new Error((res && res.error) || 'Có lỗi, thử lại');
    if (CHANGES_SUMMARY.includes(action)) loaded.keys.delete('summary');
    if (CHANGES_TASKS.includes(action)) { loaded.keys.delete('tasks'); try { localStorage.removeItem(memo.key('tasks')); } catch (e) { /* bỏ qua */ } }
    return res.data;
  }

  // ---------- logic dùng chung (bản sao của server/Logic.js, chỉ để xem trước) ----------
  function parseMoney(raw) {
    if (raw === null || raw === undefined) return null;
    const s = String(raw).toLowerCase().replace(/vnđ|vnd|đ|đồng|dong/g, '').replace(/\s+/g, '');
    if (!s) return null;
    let m = s.match(/^(\d+)(?:[.,](\d+))?(tr|triệu|trieu|m)(\d{0,3})$/);
    if (m) {
      if (m[2] && m[4]) return null;
      let v = parseInt(m[1], 10) * 1e6;
      if (m[2]) v += Math.round(parseFloat('0.' + m[2]) * 1e6);
      if (m[4]) v += parseInt(m[4], 10) * Math.pow(10, 6 - m[4].length);
      return v;
    }
    m = s.match(/^(\d+)(?:[.,](\d+))?(k|n|ng|nghìn|nghin|ngàn|ngan)$/);
    if (m) return Math.round(parseFloat(m[1] + '.' + (m[2] || '0')) * 1000);
    if (/^\d{1,3}([.,]\d{3})+$/.test(s)) return parseInt(s.replace(/[.,]/g, ''), 10);
    if (/^\d+$/.test(s)) { const n = parseInt(s, 10); return n > 0 && n < 1000 ? n * 1000 : n; }
    return null;
  }
  // lệch có chiều: âm = thiếu, dương = thừa
  // nhấn số liệu trong câu: giờ, tiền, thời lượng, số lần → đậm; thiếu / thừa / chưa giải trình → đỏ cam; khớp → xanh
  const EM_RE = /((?:thiếu|thừa) \d{1,3}(?:\.\d{3})*đ|\(?(?:còn [^()]*?)?chưa giải trình\)?|khớp|\d{1,2}:\d{2}(?:\s?[–-]\s?\d{1,2}:\d{2})?|\d{1,3}(?:\.\d{3})+đ|\d+đ|\d+ giờ(?: \d+ phút)?|\d+ phút|\d+h(?:\d{2})?(?:–\d+h(?:\d{2})?)?|\d+ (?:lần|buổi|ngày))/g;
  function em(text) {
    const out = []; let last = 0; text = String(text == null ? '' : text);
    text.replace(EM_RE, (m, _g, i) => {
      if (i > last) out.push(text.slice(last, i));
      const tone = /chưa giải trình/.test(m) || (/^(thiếu|thừa)/.test(m) && !/^ \(đã giải trình\)/.test(text.slice(i + m.length))) ? ' warn' : m === 'khớp' ? ' ok' : '';
      out.push(h('b', { class: 'num' + tone, text: m }));
      last = i + m.length; return m;
    });
    if (last < text.length) out.push(text.slice(last));
    return out;
  }
  const diffText = n => (!n ? 'khớp' : (n < 0 ? 'thiếu ' : 'thừa ') + money(Math.abs(n)));
  const hmToMin = s => { const p = String(s).split(':'); return +p[0] * 60 + +(p[1] || 0); };
  /**
   * Ca đang chốt: theo giờ, từ 0h tới 6h sáng vẫn là ca tối (của ngày hôm trước).
   * Người ca trước chưa chốt mà mở báo cáo trễ sau mốc (tối đa 90 phút) thì vẫn chốt ca của mình.
   */
  const CLOSING_LATE_MIN = 90, CLOSING_KEYS = ['sáng', 'chiều', 'tối'];
  function closingTarget() {
    const c = S.info.cfg, d = now();
    let m = d.getHours() * 60 + d.getMinutes();
    const night = m < 360;
    if (night) m += 1440;
    let idx = m < hmToMin(c.aft) ? 0 : m < hmToMin(c.eve) ? 1 : 2;
    const plan = (S.info.summary && S.info.summary.today && S.info.summary.today.closing) || [];
    const prev = plan[idx - 1];
    if (!night && prev && !prev.by && (prev.names || []).includes(S.name) && typeof prev.to === 'number' &&
      m >= prev.to && m - prev.to <= CLOSING_LATE_MIN) idx--;
    return { idx, key: CLOSING_KEYS[idx], p: plan[idx] || null, late: idx < (m < hmToMin(c.aft) ? 0 : m < hmToMin(c.eve) ? 1 : 2) };
  }

  // ---------- nháp (IndexedDB) ----------
  const DB = (() => {
    let p;
    const open = () => p || (p = new Promise((res, rej) => {
      const r = indexedDB.open('a-drafts', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('d');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    }));
    // bộ nhớ nháp của máy bị treo (hiếm): chờ tối đa 3 giây rồi coi như không có nháp, để màn báo cáo vẫn mở được
    const tx = (mode, fn) => Promise.race([tx0(mode, fn), new Promise(res => setTimeout(() => { p = null; res(undefined); }, 3000))]);
    const tx0 = async (mode, fn) => {
      try {
        const db = await open();
        return await new Promise((res, rej) => {
          const t = db.transaction('d', mode);
          const req = fn(t.objectStore('d'));
          t.oncomplete = () => res(req && req.result);
          t.onerror = () => rej(t.error);
        });
      } catch (e) { return undefined; }
    };
    // iPhone hay lỗi khi cất thẳng ảnh (File) vào IndexedDB ("Error preparing Blob/File data"), và ảnh cất được
    // cũng có thể hỏng sau khi tắt app. Nên ảnh được cất dạng byte, đọc ra thì dựng lại File mới.
    const packed = new WeakMap();
    const plain = v => v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;
    const pack = async v => {
      if (v instanceof Blob) {
        if (!packed.has(v)) packed.set(v, v.arrayBuffer().then(buf => ({ __blob: 1, name: v.name || '', type: v.type || '', buf }), () => null));
        return packed.get(v);
      }
      if (Array.isArray(v)) return Promise.all(v.map(pack));
      if (plain(v)) { const o = {}; for (const k of Object.keys(v)) o[k] = await pack(v[k]); return o; }
      return v;
    };
    const unpack = v => {
      if (Array.isArray(v)) return v.map(unpack);
      if (plain(v) && v.__blob) return new File([v.buf], v.name || 'anh.jpg', { type: v.type || 'image/jpeg' });
      if (plain(v)) { const o = {}; for (const k of Object.keys(v)) o[k] = unpack(v[k]); return o; }
      return v;
    };
    return {
      get: k => tx('readonly', s => s.get(k)).then(unpack),
      set: async (k, v) => { const p = await pack(v); return tx('readwrite', s => s.put(p, k)); },
      del: k => tx('readwrite', s => s.delete(k)),
    };
  })();
  const draftKey = form => S.name + '|' + form + '|' + new Date(now().getTime() - 4 * 3600e3).toDateString();
  // dòng "đã lưu nháp" + nút Lưu tạm dưới mỗi báo cáo. Nháp nằm trong máy, tắt app mở lại vẫn còn (tới 4 giờ sáng hôm sau).
  function draftBar(saveNow) {
    const at = h('span', { class: 'hint', text: 'Điền tới đâu app tự lưu tới đó, thoát ra vào lại vẫn còn.' });
    const btn = h('button', { type: 'button', class: 'btn ghost', onclick: async () => {
      btn.disabled = true;
      const ok = await saveNow();
      btn.disabled = false;
      if (ok === undefined) return toast('Chưa lưu được nháp trên máy này. Đừng thoát app, gửi luôn nếu được.', true);
      toast('Đã lưu tạm. Lúc nào vào lại cũng điền tiếp được.');
      viewHome('back');
    } }, 'Lưu tạm, điền tiếp sau');
    const bar = h('div', { class: 'draftbar' }, at, btn);
    bar.mark = () => { at.textContent = 'Đã tự lưu nháp lúc ' + hm(now()) + ' · thoát ra vào lại vẫn còn'; };
    return bar;
  }

  // ---------- ảnh ----------
  function loadImg(file) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(img.src); res(img); };
      img.onerror = () => rej(new Error('Không đọc được ảnh'));
      img.src = URL.createObjectURL(file);
    });
  }

  async function compress(file, label, max) {
    const img = await loadImg(file);
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale), ht = Math.round(img.naturalHeight * scale);
    const c = document.createElement('canvas');
    c.width = w; c.height = ht;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, w, ht);
    const d = now();
    const text = `(á) · ${label} · ${S.name} · ${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${hm(d)}`;
    const fs = Math.max(13, Math.round(w / 36));
    ctx.font = `${fs}px -apple-system, Helvetica, Arial, sans-serif`;
    const p = Math.round(fs * 0.55);
    const tw = Math.min(w, ctx.measureText(text).width + p * 2);
    ctx.fillStyle = 'rgba(0,0,0,.5)';
    ctx.fillRect(0, ht - fs - p * 2, tw, fs + p * 2);
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, p, ht - p - fs / 2, w - p * 2);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.62));
    if (!blob) throw new Error('Không nén được ảnh');
    return new File([blob], `${label.replace(/[^\p{L}\p{N}]+/gu, '-')}.jpg`, { type: 'image/jpeg' });
  }

  const toB64 = blob => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1]);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });

  async function upload(file, label) {
    const data = await toB64(file);
    try { return (await api('uploadPhoto', { label, data })).id; }
    catch (e) {
      // mạng chập chờn: tự thử lại một lần
      await new Promise(r => setTimeout(r, 1200));
      return (await api('uploadPhoto', { label, data })).id;
    }
  }

  // Ảnh tải ngầm: chụp xong điền tiếp, bấm gửi lúc nào cũng được; lúc gửi app đợi nốt ảnh đang tải.
  const upPending = new Map(); // File → Promise
  const hasPhoto = s => !!(s && (s.id || (s.file && upPending.has(s.file))));
  async function waitUploads(store, btn) {
    const list = Object.values(store).filter(p => p && p.file && !p.id && upPending.has(p.file));
    if (list.length && btn) btn.replaceChildren(h('span', { class: 'spin' }), `đang tải nốt ${list.length} ảnh…`);
    await Promise.allSettled(list.map(p => upPending.get(p.file)));
    const failed = Object.values(store).filter(p => p && p.file && !p.id);
    if (failed.length) throw new Error(`Ảnh ${failed.map(p => p.label || '').filter(Boolean).join(', ') || ''} chưa tải lên được. Chạm vào ô ảnh để chụp lại.`);
  }

  /**
   * Ô chụp ảnh. store[key] = {id, file}. onChange gọi sau mỗi lần đổi trạng thái.
   * Mỗi ô chỉ còn 1 dòng chữ (tên khu vực); trạng thái nói bằng hình:
   * trống = dấu + · đang tải = vòng xoay ở góc · đã tải = dấu tích xanh · lỗi = viền đỏ cam + "Chạm để chụp lại".
   */
  function photoSlot(store, key, label, opts = {}) {
    const input = h('input', { type: 'file', accept: 'image/*', capture: opts.selfie ? 'user' : 'environment', 'aria-label': 'Chụp ảnh ' + label });
    const img = h('img', { alt: '', hidden: true });
    const plus = h('span', { class: 'plus', 'aria-hidden': 'true' }, ico('add'));
    const badge = h('span', { class: 'badge', hidden: true });
    const retry = h('span', { class: 'retry', text: 'Chạm để chụp lại', hidden: true });
    const name = h('span', { class: 'name', text: label });
    const el = h('label', { class: 'slot' + (opts.required ? '' : ' opt') + (opts.wide ? ' wide' : '') }, img, plus, badge, retry, name, input);
    const setState = s => {
      el.dataset.state = s;
      plus.hidden = s !== 'empty';
      retry.hidden = s !== 'err';
      badge.hidden = s !== 'ok' && s !== 'load';
      badge.className = 'badge ' + s;
      badge.setAttribute('aria-label', s === 'ok' ? 'Đã tải' : 'Đang tải');
      badge.replaceChildren(s === 'ok' ? ico('check') : s === 'load' ? h('i') : '');
    };
    const show = file => {
      if (!file) return;
      if (img.src) URL.revokeObjectURL(img.src);
      img.src = URL.createObjectURL(file);
      img.hidden = false;
    };
    setState('empty');
    async function doUpload(file) {
      setState('load');
      store[key] = { file, id: null, label };
      opts.onChange && opts.onChange();
      const p = upload(file, label);
      upPending.set(file, p);
      try {
        const id = await p;
        if (store[key] && store[key].file === file) { store[key].id = id; setState('ok'); }
      } catch (e) {
        setState('err');
        toast(e.message, true);
      } finally { upPending.delete(file); }
      opts.onChange && opts.onChange();
    }
    // chọn ảnh có sẵn trong album (không có capture: iPhone mở Thư viện ảnh)
    const lib = h('input', { type: 'file', accept: 'image/*', hidden: true, 'aria-hidden': 'true', tabindex: '-1' });
    const onPick = inp => async () => {
      const f = inp.files && inp.files[0];
      inp.value = '';
      if (!f) return;
      // hiện ảnh vừa chụp ngay, nén và tải ngầm phía sau
      show(f); setState('load');
      try {
        const small = await compress(f, label, opts.selfie ? 640 : 1080);
        show(small);
        await doUpload(small);
      } catch (e) { if (!store[key] || !store[key].file) setState('err'); toast(e.message, true); }
    };
    input.addEventListener('change', onPick(input));
    lib.addEventListener('change', onPick(lib));
    el.append(lib);
    if (store[key] && store[key].file) {
      show(store[key].file);
      setState(store[key].id ? 'ok' : 'err');
    }
    el.trigger = () => input.click();
    el.pickLib = () => lib.click();
    el.clear = () => {
      delete store[key];
      if (img.src) URL.revokeObjectURL(img.src);
      img.removeAttribute('src'); img.hidden = true;
      setState('empty');
      opts.onChange && opts.onChange();
    };
    return el;
  }

  // ---------- khung ----------
  let idleTimer, lastActive = Date.now();
  const onForm = () => !!document.querySelector('.draftbar, #app .slot');
  function idleCheck() {
    clearTimeout(idleTimer);
    if (!S.pin) return;
    const lim = (onForm() ? IDLE_FORM_MIN : IDLE_MIN) * 60000, left = lastActive + lim - Date.now();
    if (left > 0 || upPending.size) { idleTimer = setTimeout(idleCheck, Math.max(left, 30000)); return; }
    logout();
    toast(`Đã tự đăng xuất sau ${lim / 60000} phút không dùng${lim > IDLE_MIN * 60000 ? ' (bản nháp vẫn còn, đăng nhập lại là điền tiếp)' : ''}`);
  }
  function bumpIdle() { lastActive = Date.now(); idleCheck(); }
  ['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, bumpIdle, { passive: true }));
  // iPhone dừng hẹn giờ khi app ở nền: mở lại app thì xét ngay
  document.addEventListener('visibilitychange', () => { if (!document.hidden) idleCheck(); });

  // ---------- không cho phóng to / thu nhỏ màn hình (như app thật) ----------
  // iPhone bỏ qua user-scalable=no trong trang, nên chặn thẳng cử chỉ hai ngón (gesture*) và chạm hai ngón khi kéo.
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(ev => document.addEventListener(ev, e => e.preventDefault(), { passive: false }));
  document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
  // nhấn giữ: không hiện menu sao chép (trừ trong ô nhập)
  const editable = el => el && el.closest && el.closest('input, textarea, [contenteditable="true"]');
  document.addEventListener('contextmenu', e => { if (!editable(e.target)) e.preventDefault(); });
  document.addEventListener('selectstart', e => { if (!editable(e.target)) e.preventDefault(); });

  // ---------- kéo trang xuống để tải lại ----------
  // Ở đầu trang, kéo xuống quá 70px rồi thả: tải lại dữ liệu của trang đang xem (trang chính, lịch tuần, duyệt công).
  // Trang đang điền báo cáo không kéo tải lại (tránh mất ảnh đang tải).
  let reloadView = null;
  const pullable = fn => { reloadView = fn; };
  (function pullToRefresh() {
    const MAX = 110, TRIGGER = 70;
    const ind = h('div', { class: 'ptr', 'aria-hidden': 'true' }, h('i'));
    document.body.append(ind);
    let p = null, busy = false;
    const setPull = d => {
      ind.style.transform = 'translate(-50%, ' + (d - 44) + 'px) rotate(' + (d * 3) + 'deg)';
      ind.style.opacity = String(Math.min(1, d / TRIGGER));
      ind.classList.toggle('ready', d >= TRIGGER);
      $app.style.transform = d ? 'translateY(' + d * 0.5 + 'px)' : '';
    };
    const end = (animate) => {
      ind.style.transition = $app.style.transition = animate ? 'transform .3s cubic-bezier(.2,.8,.2,1), opacity .3s' : '';
      setPull(0);
      setTimeout(() => { ind.style.transition = $app.style.transition = ''; }, 320);
    };
    document.addEventListener('touchstart', e => {
      p = null;
      if (busy || !reloadView || e.touches.length !== 1 || window.scrollY > 0 || editable(e.target)) return;
      if (e.touches[0].clientX <= 28) return; // mép trái là vuốt quay lại
      p = { y0: e.touches[0].clientY, x0: e.touches[0].clientX, d: 0, on: false };
    }, { passive: true });
    document.addEventListener('touchmove', e => {
      if (!p) return;
      const t = e.touches[0], dy = t.clientY - p.y0, dx = t.clientX - p.x0;
      if (!p.on) {
        if (Math.abs(dy) < 8 && Math.abs(dx) < 8) return;
        if (dy <= 0 || Math.abs(dx) > Math.abs(dy) || window.scrollY > 0) { p = null; return; }
        p.on = true;
      }
      e.preventDefault();
      // càng kéo càng nặng tay
      p.d = Math.min(MAX, dy * 0.55);
      setPull(p.d);
    }, { passive: false });
    const release = async () => {
      if (!p || !p.on) { p = null; return; }
      const go = p.d >= TRIGGER;
      p = null;
      if (!go || !reloadView) { end(true); return; }
      busy = true;
      ind.classList.add('spinning');
      ind.style.transition = $app.style.transition = 'transform .2s ease-out';
      ind.style.transform = 'translate(-50%, 16px)'; $app.style.transform = 'translateY(36px)';
      const fn = reloadView;
      try {
        loaded.keys.clear(); // lần này hỏi máy chủ bản mới hết
        await fn();
        if (navigator.vibrate) navigator.vibrate(8);
      } catch (e) { toast(e.message || 'Chưa tải lại được', true); }
      ind.classList.remove('spinning');
      busy = false;
      end(true);
    };
    document.addEventListener('touchend', release, { passive: true });
    document.addEventListener('touchcancel', release, { passive: true });
  })();

  // ---------- vuốt từ mép trái để quay lại ----------
  // Bắt đầu trong 28px sát mép trái, kéo sang phải: trang đi theo ngón tay 1:1.
  // Thả tay: đã kéo quá 1/3 màn hoặc vuốt nhanh thì quay lại, không thì trượt về chỗ cũ.
  (function edgeSwipe() {
    const EDGE = 28;
    let g = null;
    const backBtn = () => $app.querySelector('.back');
    const reset = () => { $app.style.transition = ''; $app.style.transform = ''; document.documentElement.classList.remove('swiping'); };
    document.addEventListener('touchstart', e => {
      g = null;
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      if (t.clientX > EDGE || !backBtn()) return;
      g = { x0: t.clientX, y0: t.clientY, dx: 0, on: false, hist: [{ x: t.clientX, t: e.timeStamp }] };
    }, { passive: true });
    document.addEventListener('touchmove', e => {
      if (!g) return;
      const t = e.touches[0], mx = t.clientX - g.x0, my = t.clientY - g.y0;
      if (!g.on) {
        if (Math.abs(mx) < 10 && Math.abs(my) < 10) return;
        if (Math.abs(my) > Math.abs(mx) || mx < 0) { g = null; return; } // cuộn dọc: để trình duyệt lo
        g.on = true;
        $app.style.transition = 'none';
        document.documentElement.classList.add('swiping');
      }
      e.preventDefault();
      g.dx = Math.max(0, mx);
      $app.style.transform = 'translateX(' + g.dx + 'px)';
      g.hist.push({ x: t.clientX, t: e.timeStamp });
      if (g.hist.length > 6) g.hist.shift();
    }, { passive: false });
    const end = () => {
      if (!g || !g.on) { g = null; return; }
      const a = g.hist[0], z = g.hist[g.hist.length - 1];
      const v = z.t > a.t ? (z.x - a.x) / (z.t - a.t) : 0; // px/ms
      const W = window.innerWidth, dx = g.dx;
      g = null;
      const reduced = reduceMotion && reduceMotion.matches;
      // đà tay: điểm dừng dự kiến = vị trí + vận tốc × hệ số giảm tốc (giống cuộn của iOS)
      const go = dx + Math.max(0, v) * 166 > W * 0.5 || dx > W * 0.35;
      const btn = backBtn();
      if (!go || !btn) {
        $app.style.transition = reduced ? 'none' : 'transform .32s cubic-bezier(.32,.72,0,1)';
        $app.style.transform = 'translateX(0)';
        setTimeout(reset, 340);
        return;
      }
      const ms = reduced ? 0 : Math.max(120, Math.min(260, (W - dx) / Math.max(v, 1.2)));
      $app.style.transition = 'transform ' + ms + 'ms cubic-bezier(.2,.8,.2,1)';
      $app.style.transform = 'translateX(' + W + 'px)';
      setTimeout(() => {
        gestureNav = true;
        btn.click();
        gestureNav = false;
        reset();
        if (!reduced && $app.animate) $app.animate([{ opacity: 0.4, transform: 'translateX(-32px)' }, { opacity: 1, transform: 'none' }],
          { duration: 240, easing: 'cubic-bezier(.32,.72,0,1)' });
      }, ms);
    };
    document.addEventListener('touchend', end, { passive: true });
    document.addEventListener('touchcancel', end, { passive: true });
  })();

  // chuyển trang: vào màn con trượt từ phải, quay về trượt sang phải (cùng đường), cùng màn thì mờ chéo nhẹ
  let navDir = 'fwd';
  const reduceMotion = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)');
  const titleOf = root => { if (!root.querySelector) return ''; const t = root.querySelector('h2.title'); return t ? t.textContent : root.querySelector('.brand:not(.small)') ? '(á)' : ''; };
  // Màn mới nằm tạm trong "probe" cho tới khi hiệu ứng chuyển trang gắn nó vào màn hình (iPhone: trễ một nhịp).
  let pendingView = null;
  // phần tử còn thuộc màn đang hiện (hoặc màn sắp hiện) thì mới cập nhật
  const alive = el => el.isConnected || !!(pendingView && pendingView.contains(el));
  // chạy fn khi phần tử đã thật sự lên màn hình (dùng cho cuộn tới hôm nay…)
  const whenShown = (el, fn, tries = 60) => { if (el.isConnected) setTimeout(fn, 0); else if (tries > 0 && alive(el)) setTimeout(() => whenShown(el, fn, tries - 1), 50); };
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  const LIGHT_TOP = '#f5f5f7';
  let welcomeTop = '#151312'; // mép trên ảnh nền mặc định sau lớp phủ tối
  const setTheme = c => { if (metaTheme && metaTheme.content !== c) metaTheme.content = c; };
  const syncTheme = () => setTheme($app.querySelector('.welcome.has-bg') ? welcomeTop : LIGHT_TOP);
  // màu trung bình dải trên cùng của ảnh (đã phủ tối 22% như CSS) để thanh trạng thái liền với ảnh
  function topColorOf(src) {
    return new Promise(res => {
      const im = new Image();
      im.onload = () => {
        try {
          const W = 120, H = 260, c = document.createElement('canvas'); c.width = W; c.height = H;
          const g = c.getContext('2d'), k = Math.max(W / im.width, H / im.height), w = im.width * k, hh = im.height * k;
          g.drawImage(im, (W - w) / 2, (H - hh) * 0.38, w, hh);
          const d = g.getImageData(0, 0, W, 10).data; let r = 0, gg = 0, b = 0, n = 0;
          for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++; }
          const hx = v => Math.round(v / n * 0.78).toString(16).padStart(2, '0');
          res('#' + hx(r) + hx(gg) + hx(b));
        } catch (e) { res(null); }
      };
      im.onerror = () => res(null);
      im.src = src;
    });
  }
  const scrollMemo = {};
  let gestureNav = false;
  function render(...nodes) {
    reloadView = null;
    const kids = nodes.flat(Infinity).filter(n => n !== null && n !== undefined && n !== false);
    const before = titleOf($app), had = $app.childElementCount > 0;
    const probe = document.createElement('div'); probe.append(...kids.map(k => typeof k === 'string' ? document.createTextNode(k) : k));
    pendingView = probe;
    const after = titleOf(probe);
    const dir = !had ? 'none' : before && before === after ? 'same' : navDir;
    navDir = 'fwd';
    if (had && before && dir !== 'same') scrollMemo[before] = window.scrollY;
    // về trang trước: cuộn đúng chỗ đã xem; sang trang mới: lên đầu; vẽ lại cùng trang: giữ nguyên
    const y = dir === 'back' && scrollMemo[after] != null ? scrollMemo[after] : dir === 'same' ? window.scrollY : 0;
    const wasLoading = had && !!$app.querySelector(':scope > p.sub > .spin');
    const swap = () => {
      $app.replaceChildren(...probe.childNodes); window.scrollTo(0, y); syncTheme();
      if (dir === 'none' || (dir === 'same' && wasLoading)) stagger($app);
    };
    if (dir === 'none') return swap();
    if (gestureNav) { gestureNav = false; return swap(); } // vuốt về: hoạt ảnh do cử chỉ lo
    const reduced = reduceMotion && reduceMotion.matches;
    document.documentElement.dataset.nav = reduced ? 'same' : dir;
    if (document.visibilityState !== 'visible') return swap(); // tab ẩn: không chạy hoạt ảnh
    if (document.startViewTransition) {
      try {
        // bấm chuyển màn liên tục: hiệu ứng trước bị bỏ qua, không phải lỗi (màn mới vẫn hiện đúng)
        const vt = document.startViewTransition(swap);
        [vt.ready, vt.finished].forEach(p => p && p.catch(() => {}));
        return;
      } catch (e) { /* trình duyệt cũ: làm bên dưới */ }
    }
    swap();
    if (!$app.animate) return;
    const x = reduced || dir === 'same' ? 0 : dir === 'back' ? -28 : 28;
    $app.animate([{ opacity: 0, transform: `translateX(${x}px)` }, { opacity: 1, transform: 'none' }],
      { duration: dir === 'same' ? 160 : 300, easing: 'cubic-bezier(.32,.72,0,1)' });
  }
  // ---------- hiệu ứng dùng chung ----------
  // Mở / thu gọn theo chiều cao (không giật), thay nội dung mờ chéo, danh sách hiện lần lượt.
  // Máy bật "Giảm chuyển động" thì đổi ngay, không chạy hiệu ứng.
  const EASE = 'cubic-bezier(.32,.72,0,1)';
  const still = () => !!(reduceMotion && reduceMotion.matches);
  const running = new WeakMap();
  function sizeTo(el, show, cb) {
    const prev = running.get(el);
    const from = prev ? el.getBoundingClientRect().height : null;
    if (prev) prev.cancel();
    if (show) el.hidden = false;
    if (still() || !el.animate || !el.isConnected) { if (!show) el.hidden = true; cb && cb(); return; }
    const cs = getComputedStyle(el);
    const full = show ? el.getBoundingClientRect().height : 0;
    const start = from !== null ? from : show ? 0 : el.getBoundingClientRect().height;
    const mt = cs.marginTop, mb = cs.marginBottom;
    el.style.overflow = 'hidden';
    const a = el.animate([
      { height: start + 'px', opacity: show ? 0 : 1, marginTop: show ? '0px' : mt, marginBottom: show ? '0px' : mb },
      { height: full + 'px', opacity: show ? 1 : 0, marginTop: show ? mt : '0px', marginBottom: show ? mb : '0px' }
    ], { duration: show ? 320 : 220, easing: EASE });
    running.set(el, a);
    a.onfinish = () => { running.delete(el); el.style.overflow = ''; if (!show) el.hidden = true; cb && cb(); };
    a.oncancel = () => { el.style.overflow = ''; };
  }
  const reveal = (el, cb) => { if (el) sizeTo(el, true, cb); };
  const conceal = (el, cb) => { if (!el) return; if (el.hidden) { cb && cb(); return; } sizeTo(el, false, cb); };
  const collapseAway = el => conceal(el, () => el.remove());
  // thay một khối bằng khối khác: khối mới phóng nhẹ + rõ dần
  function swapIn(oldEl, newEl) {
    oldEl.replaceWith(newEl);
    if (still() || !newEl.animate) return;
    newEl.animate([{ opacity: 0, transform: 'scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: EASE });
  }
  // các khối của trang hiện lần lượt (sau màn "đang tải…" hoặc lần mở đầu)
  function stagger(root) {
    if (still() || !root.animate) return;
    [...root.children].slice(0, 14).forEach((c, i) => {
      if (c.classList && c.classList.contains('back')) return;
      c.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }],
        { duration: 340, delay: Math.min(i, 8) * 35, easing: EASE, fill: 'backwards' });
    });
  }

  const brand = (small) => h('header', { class: 'brand' + (small ? ' small' : '') },
    h('div', { class: 'mark', text: '(á)' }), h('h1', { text: 'Đội hình bạn pha trà' }));
  // chỉ 5 biểu tượng nét mảnh: tiếp, quay lại, xong, xoá, thêm
  const ICO = { search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM20 20l-4.8-4.8', next: 'M9 5l7 7-7 7', back: 'M15 5l-7 7 7 7', check: 'M5 12.5l4.5 4.5L19 7.5', close: 'M6 6l12 12M18 6L6 18', add: 'M12 5v14M5 12h14',
    camera: 'M4 8.5h3.2L9 6h6l1.8 2.5H20V19H4zM12 16.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z', photo: 'M4 5h16v14H4zM4 16l4.5-4.5 4 4 2.5-2.5L20 18M15.5 9h.01' };
  const ico = n => {
    const NS = 'http://www.w3.org/2000/svg', v = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
    v.setAttribute('viewBox', '0 0 24 24'); v.setAttribute('class', 'ico'); v.setAttribute('aria-hidden', 'true');
    p.setAttribute('d', ICO[n]); v.append(p); return v;
  };
  const back = () => h('button', { class: 'back', onclick: () => viewHome() }, ico('back'), 'Trang chính');
  const spinner = txt => h('p', { class: 'sub' }, h('span', { class: 'spin' }), txt);

  function logout() {
    memo.clear();
    loaded.keys.clear();
    S.name = S.pin = S.info = null;
    clearTimeout(idleTimer);
    viewLogin();
  }

  async function refreshInfo() {
    const info = await api('login');
    const sm = S.info && S.info.summary;
    S.info = info;
    if (sm && !info.summary) S.info.summary = sm;
    S.offset = info.serverNow - Date.now();
    clockOverlay();
    return info;
  }

  // ---------- đăng nhập ----------
  // Danh sách tên lưu sẵn trên máy (không có PIN) để mở app là chọn được ngay; vẫn tải bản mới ở nền.
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* bỏ qua */ } }
  };
  // Dữ liệu tải lần trước (trong ngày, theo từng người): hiện ngay, tải bản mới ở nền rồi thay vào.
  const memo = {
    key: k => 'c:' + S.name + ':' + k,
    get(k, maxAgeMs) {
      const c = store.get(memo.key(k));
      return c && Date.now() - c.at < maxAgeMs && new Date(c.at).toDateString() === new Date().toDateString() ? c.v : null;
    },
    set(k, v) { store.set(memo.key(k), { at: Date.now(), v }); },
    clear() { try { Object.keys(localStorage).filter(k => k.startsWith('c:')).forEach(k => localStorage.removeItem(k)); } catch (e) { /* bỏ qua */ } }
  };
  const inflight = {};
  // Đã tải trong lần mở app này thì dùng lại, không hỏi máy chủ nữa. Tắt hẳn app (hoặc sang ngày mới) là tải lại.
  const loaded = { keys: new Set(), day: '' };
  const isLoaded = k => {
    const d = new Date().toDateString();
    if (loaded.day !== d) { loaded.keys.clear(); loaded.day = d; }
    return loaded.keys.has(k);
  };
  const markLoaded = k => { isLoaded(k); loaded.keys.add(k); };
  // các việc làm thay đổi số ở trang chủ: xong việc là tải lại trang chủ
  const CHANGES_SUMMARY = ['clock', 'completeTask', 'submitOpening', 'submitClosing', 'approve', 'postNotice', 'deleteNotice', 'editNotice', 'noticePhoto'];
  // cùng một yêu cầu đang chạy thì dùng chung, không gọi máy chủ lần hai
  function fresh(action, payload, k) {
    if (!inflight[k]) inflight[k] = api(action, payload).then(v => { memo.set(k, v); markLoaded(k); return v; }).finally(() => { delete inflight[k]; });
    return inflight[k];
  }
  // việc bàn giao (dùng ở báo cáo đầu ca / chốt ca): tải sẵn ở trang chủ, mỗi lần mở app một lần
  const prefetchTasks = () => { if (!isLoaded('tasks') && !inflight.tasks) fresh('tasks', {}, 'tasks').catch(() => {}); };
  const prefetchWeek = () => {
    prefetchTasks();
    if (!isLoaded('week0') && !inflight.week0) fresh('week', { week: 0 }, 'week0').catch(() => {});
  };
  // Đã tải trong lần mở app này: trả ngay. Có bản trong ngày trên máy: trả ngay, tải bản mới ở nền.
  // Chưa có gì: chờ máy chủ (thường đã được tải sẵn từ trang chủ nên không phải chờ).
  async function getTasks() {
    const had = memo.get('tasks', 14 * 3600e3);
    if (had && (isLoaded('tasks') || !inflight.tasks)) {
      if (!isLoaded('tasks')) fresh('tasks', {}, 'tasks').catch(() => {});
      return had;
    }
    try { return await fresh('tasks', {}, 'tasks'); } catch (e) { toast(e.message, true); return had || []; }
  }
  // gửi báo cáo / báo xong việc: danh sách việc bàn giao đổi, lần sau tải lại
  const CHANGES_TASKS = ['completeTask', 'submitOpening', 'submitClosing'];
  let loginToken = 0;
  // màn chào: lời chào theo giờ + 1 câu động lực (tab CaiDat, mục Màn đăng nhập) + nút Đăng nhập. Không hiện tên nhân viên.
  const QUOTE_FALLBACK = [{ text: 'Ichi-go ichi-e: mỗi lần gặp gỡ chỉ có một lần. Hãy pha từng ly như thể đó là ly duy nhất khách được uống.', by: 'Trà đạo Nhật Bản' }];
  const greeting = () => {
    const hr = new Date().getHours();
    return hr >= 4 && hr < 11 ? 'Chào buổi sáng' : hr < 13 ? 'Chào buổi trưa' : hr < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';
  };
  // màn chào để lâu / mở lại app từ nền (iPhone giữ nguyên trang cũ): cập nhật lời chào theo giờ lúc đang xem
  let liveGreet = null;
  const tickGreet = () => { if (liveGreet) liveGreet(); };
  setInterval(tickGreet, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tickGreet(); });
  window.addEventListener('pageshow', tickGreet);
  window.addEventListener('focus', tickGreet);
  const deviceId = () => {
    let id = store.get('a-dev');
    if (!id) { id = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()).replace(/[^\w-]/g, ''); store.set('a-dev', id); }
    return id;
  };
  function viewLogin() {
    navDir = 'back';
    const token = ++loginToken;
    // bản cũ lưu danh sách tên trên máy: xoá đi
    try { localStorage.removeItem('a-names'); localStorage.removeItem('a-last'); } catch (e) { /* bỏ qua */ }
    const cached = store.get('a-quotes');
    const pool = cached && cached.length ? cached : QUOTE_FALLBACK;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    const quoteText = h('p', { class: 'q-text', text: pick.text });
    const quoteBy = h('p', { class: 'q-by', text: pick.by || '', hidden: !pick.by });
    const bgSaved = store.get('a-bg');
    const bgEl = h('div', { class: 'w-bg', 'aria-hidden': 'true' });
    const setBg = src => {
      bgEl.style.backgroundImage = 'url("' + String(src).replace(/"/g, '%22') + '")';
      topColorOf(src).then(c => { if (c) { welcomeTop = c; syncTheme(); } });
    };
    const firstOpen = !$app.childElementCount; // vừa mở app (không phải bấm Quay lại từ màn PIN)
    const greetEl = h('h2', { class: 'title', text: greeting() });
    liveGreet = () => { if (!greetEl.isConnected) return; const g = greeting(); if (greetEl.textContent !== g) greetEl.textContent = g; };
    setBg(bgSaved && bgSaved.data ? bgSaved.data : 'bg-welcome.webp');
    render(h('div', { class: 'welcome has-bg' + (firstOpen ? ' intro' : '') }, bgEl, h('div', { class: 'w-shade', 'aria-hidden': 'true' }),
      h('div', { class: 'w-mark', role: 'img', 'aria-label': '(á)' }),
      h('div', { class: 'w-mid' },
        greetEl,
        h('p', { class: 'w-sub', text: 'Đội hình bạn pha trà' }),
        h('blockquote', { class: 'quote' }, quoteText, quoteBy)),
      h('button', { class: 'btn', onclick: () => viewPin() }, 'Đăng nhập')));
    // cập nhật câu mới từ Sheet cho lần mở sau; chưa có câu nào trên máy thì thay luôn
    api('welcome', { have: bgSaved && bgSaved.ver || '' }, false).then(d => {
      // ảnh nền: null = ảnh mặc định; { ver } = máy đã có; { ver, data } = ảnh mới từ Sheet
      if (!(d && d.bg)) { if (bgSaved) { try { localStorage.removeItem('a-bg'); } catch (e) { /* bỏ qua */ } if (token === loginToken) setBg('bg-welcome.webp'); } }
      else if (d.bg.data) { store.set('a-bg', d.bg); if (token === loginToken) setBg(d.bg.data); }
      const qs = (d && d.quotes || []).filter(q => q && q.text);
      store.set('a-quotes', qs);
      if (token === loginToken && !(cached && cached.length) && qs.length) {
        const q = qs[Math.floor(Math.random() * qs.length)];
        quoteText.textContent = q.text; quoteBy.textContent = q.by || ''; quoteBy.hidden = !q.by;
      }
    }).catch(() => { /* mất mạng: giữ câu đang hiện */ });
  }

  // nhập mã định danh (PIN 6 số) → máy chủ tìm đúng người
  function viewPin() {
    loginToken++;
    let pin = '', busy = false;
    const dots = h('div', { class: 'dots', role: 'img', 'aria-label': 'Đã nhập 0 trên 6 số' }, [0, 1, 2, 3, 4, 5].map(() => h('span')));
    const HINT = 'Nhập mã định danh 6 số của bạn';
    const msg = h('p', { class: 'pin-msg', 'aria-live': 'polite' }, HINT);
    const del = h('button', { type: 'button', class: 'del', 'aria-label': 'Xoá số vừa nhập', hidden: true, onclick: () => press('del') }, 'Xoá');
    const paint = () => {
      [...dots.children].forEach((d, i) => d.classList.toggle('on', i < pin.length));
      dots.setAttribute('aria-label', `Đã nhập ${pin.length} trên 6 số`);
      del.hidden = !pin.length || busy;
    };
    const setMsg = (text, cls) => { msg.className = 'pin-msg' + (cls ? ' ' + cls : ''); msg.replaceChildren(...[].concat(text)); };
    const fail = (text) => {
      pin = ''; busy = false; paint();
      dots.classList.remove('shake', 'checking'); void dots.offsetWidth; dots.classList.add('shake', 'bad');
      setMsg(text, 'bad');
    };
    async function press(k) {
      if (busy) return;
      if (dots.classList.contains('bad')) { dots.classList.remove('bad', 'shake'); setMsg(HINT); }
      if (k === 'del') pin = pin.slice(0, -1);
      else if (pin.length < 6) pin += k;
      paint();
      if (pin.length < 6) return;
      busy = true; paint();
      dots.classList.add('checking');
      setMsg([h('span', { class: 'spin' }), 'Đang kiểm tra…']);
      try {
        const who = await api('pinLogin', { pin, dev: deviceId() }, false);
        S.name = who.name; S.pin = pin;
        if (who.info) { S.info = who.info; S.offset = who.info.serverNow - Date.now(); } // máy chủ mới: có sẵn dữ liệu
        if (S.info && who.summary) { S.info.summary = who.summary; S.info.summaryAt = Date.now(); memo.set('summary', who.summary); markLoaded('summary'); }
        else await refreshInfo();
        document.removeEventListener('keydown', onKey);
        bumpIdle();
        await loadClockQueue().catch(() => {});
        clockOverlay();
        if (CQMEM.length) runClockQueue();
        viewHome('fwd');
      } catch (e) {
        S.name = S.pin = null;
        fail(e.message);
      }
    }
    // bàn phím rời / máy tính: gõ số, Backspace để xoá
    const onKey = (e) => {
      if (!alive(dots)) { document.removeEventListener('keydown', onKey); return; }
      if (/^[0-9]$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('del');
    };
    document.addEventListener('keydown', onKey);
    const key = d => h('button', { type: 'button', class: 'k', onclick: () => press(d) }, d);
    render(h('div', { class: 'pinscreen' },
      h('div', { class: 'pin-top' }, h('button', { class: 'back', onclick: () => { document.removeEventListener('keydown', onKey); viewLogin(); } }, ico('back'), 'Quay lại')),
      h('div', { class: 'pin-head' },
        h('h2', { class: 'title', text: 'Đăng nhập' }),
        dots, msg),
      h('div', { class: 'keypad' },
        ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(key),
        h('span', { class: 'blank' }), key('0'), del)));
  }

  // ---------- trang chính ----------
  // ---------- bảng tóm tắt trang chủ ----------
  const WD = ['Chủ nhật', 'thứ Hai', 'thứ Ba', 'thứ Tư', 'thứ Năm', 'thứ Sáu', 'thứ Bảy'];
  const dur = min => { min = Math.max(0, Math.round(min)); const g = Math.floor(min / 60), p = min % 60; return g ? `${g} giờ${p ? ' ' + p + ' phút' : ''}` : `${p} phút`; };
  const day0 = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime(); };
  function dayLabel(ts) {
    const diff = Math.round((day0(ts) - day0(now())) / 86400000);
    const d = new Date(ts);
    if (diff === 0) return 'hôm nay';
    if (diff === 1) return 'ngày mai';
    if (diff === -1) return 'hôm qua';
    return `${WD[d.getDay()]} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  }
  function countdown(ts) {
    const min = Math.round((ts - now().getTime()) / 60000);
    if (min <= 0) return 'đang tới giờ';
    if (min < 60) return `còn ${min} phút`;
    if (min < 48 * 60) return `còn ${dur(min)}`;
    return `còn ${Math.round(min / 1440)} ngày`;
  }

  // bấm vào việc chưa làm → mở đúng trang để làm / báo
  function itemAction(x) {
    if (x.act === 'clock') return viewClock;
    if (x.act === 'opening') return viewOpening;
    if (x.act === 'closing') return viewClosing;
    if (x.act === 'task' && x.id) return () => viewTaskDone(x);
    return null;
  }

  const cap = s => s ? s[0].toLocaleUpperCase('vi') + s.slice(1) : s;
  const chev = () => h('span', { class: 'chev', 'aria-hidden': 'true' });

  // trang chủ 3 cấp: ca hôm nay (khối đen) → việc trong ca (thẻ trắng, việc kế tiếp nổi lên) → ca tới / tháng / cả quán (nhẹ)
  // ---------- thông báo chung (tab ThongBao) ----------
  // việc đẩy bán: "Đẩy bán X (hết hạn …) · ưu tiên: món A, món B" → tên việc + dòng phụ
  const PRIO = ' · ưu tiên: ';
  const taskParts = text => {
    text = String(text);
    const i = text.indexOf(PRIO);
    let title = i < 0 ? text : text.slice(0, i);
    const extra = [];
    const m = /^(Đẩy bán .+?) \((hết hạn [^)]+)\)$/.exec(title);
    if (m) { title = m[1]; extra.push(cap(m[2])); }
    if (i >= 0) extra.push('Ưu tiên: ' + text.slice(i + PRIO.length));
    return { title, extra: extra.join(' · ') };
  };
  const noticeKey = n => n.id || (n.title + '|' + (n.date || '') + '|' + (n.body || '').length);
  const ddmm = ts => { const d = new Date(ts); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`; };
  // đã đọc: máy chủ lưu theo tài khoản; trên máy nhớ thêm để bấm đọc xong là nhạt ngay, khỏi đợi tải lại
  // theo từng tài khoản: máy dùng chung thì người này đọc không làm người kia mất chữ "Mới"
  const seenKey = () => 'a-seen:' + (S.name || '');
  const localRead = () => store.get(seenKey()) || [];
  // bản cũ (v34) nhớ đã đọc theo tiêu đề|ngày|độ dài nội dung: vẫn tính, để cập nhật xong không hiện "Mới" lại cả loạt
  const oldKey = n => n.title + '|' + (n.date || '') + '|' + (n.body || '').length;
  const isRead = n => !!n.read || localRead().includes(noticeKey(n)) || (store.get('a-seen') || []).includes(oldKey(n));
  const markRead = n => {
    const key = noticeKey(n);
    if (!localRead().includes(key)) store.set(seenKey(), localRead().concat(key).slice(-80));
    if (n.id && !n.read) { n.read = true; api('markRead', { id: n.id }).catch(() => {}); }
  };
  // full = màn chi tiết (đủ ngày đăng + ngày sửa); trang chủ thì thông báo đã sửa chỉ hiện ngày sửa cho gọn một dòng
  const noticeMeta = (n, full) => [tagPill(n.tag), n.date && (full || !n.edited) ? h('span', { text: ddmm(n.date) }) : '',
    n.edited ? h('span', { class: 'edited', text: 'đã sửa ' + (ddmm(n.edited) === ddmm(Date.now()) ? hm(new Date(n.edited)) : ddmm(n.edited)) }) : '',
    n.canEdit && n.readM ? h('span', { text: `đã đọc ${n.readN}/${n.readM}` }) : ''];
  let noticeOpen = false; // "Thông báo cũ hơn" đang mở
  // trang chủ: thông báo chưa đọc + thông báo mới nhất; thông báo đã đọc cũ hơn gom vào một hàng bấm mở / thu gọn
  function noticesBox(list) {
    if (!list || !list.length) return '';
    const item = (n, k) => h('li', { class: isRead(n) ? 'read' : '' },
      h('button', { type: 'button', class: 'row', onclick: () => viewNotice(n, k) },
        h('span', { class: 'txt' }, h('span', { class: 'nt', text: n.title }), h('small', { class: 'nmeta' }, noticeMeta(n))),
        isRead(n) ? '' : h('span', { class: 'new', text: 'Mới' }),
        chev()));
    const shown = [], older = [];
    list.forEach((n, k) => (k === 0 || !isRead(n) ? shown : older).push([n, k]));
    const ul = h('ul', { class: 'notices' });
    const draw = () => {
      ul.replaceChildren(...shown.map(([n, k]) => item(n, k)),
        ...(noticeOpen ? older.map(([n, k]) => item(n, k)) : []),
        older.length ? h('li', null, h('button', { type: 'button', class: 'older' + (noticeOpen ? ' open' : ''), 'aria-expanded': noticeOpen ? 'true' : 'false',
          onclick: () => { noticeOpen = !noticeOpen; draw(); } },
          noticeOpen ? 'Thu gọn' : ['Thông báo cũ hơn', h('span', { class: 'cnt', text: String(older.length) })],
          h('span', { class: 'dn', 'aria-hidden': 'true' }))) : '');
    };
    draw();
    return [h('div', { class: 'sec sec-top' }, h('span', { text: 'Thông báo' })), h('div', { class: 'card' }, ul)];
  }
  // chủ đề thông báo → màu nhãn
  // danh sách chủ đề + màu do chủ quán đặt ở tab CaiDat (mục Chủ đề thông báo); máy chủ gửi kèm trang chủ và lúc đăng nhập
  const TAG_DEFAULT = [['Chung', 'xám'], ['Lịch ca', 'xanh dương'], ['Công thức', 'xanh lá'], ['Quy định', 'vàng cam'], ['Sự kiện', 'tím'], ['Khẩn', 'đỏ']]
    .map(([name, color]) => ({ name, color }));
  const COLOR_CLASS = { 'xám': 'gray', 'xanh dương': 'blue', 'xanh lá': 'green', 'vàng cam': 'amber', 'cam': 'amber', 'vàng': 'amber',
    'tím': 'violet', 'đỏ': 'red', 'hồng': 'pink', 'xanh ngọc': 'teal', 'nâu': 'brown' };
  const noticeTags = () => {
    const sm = (S.info && S.info.summary) || memo.get('summary', 24 * 3600e3);
    const l = (sm && sm.noticeTags) || (S.info && S.info.cfg && S.info.cfg.noticeTags);
    return l && l.length ? l : TAG_DEFAULT;
  };
  const tagInfo = name => noticeTags().find(t => t.name.toLocaleLowerCase('vi') === String(name || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi'));
  const tagClass = name => { const t = tagInfo(name); return t && COLOR_CLASS[String(t.color || '').trim().toLowerCase()] || 'gray'; };
  const normTag = tag => { const s = String(tag || '').trim().replace(/\s+/g, ' '); if (!s) return 'Chung';
    const t = tagInfo(s); return t ? t.name : s; };
  const tagPill = tag => { const t = normTag(tag); return h('span', { class: 'tag ' + tagClass(t), text: t }); };
  // cập nhật danh sách thông báo đang nhớ trên máy sau khi gửi / gỡ
  const setNotices = list => {
    const sm = memo.get('summary', 24 * 3600e3);
    if (sm) { sm.notices = list; memo.set('summary', sm); }
    if (S.info && S.info.summary) S.info.summary.notices = list;
  };
  const NOTICE_IMG = {}; // ảnh thông báo đã xem trong lần mở app này
  async function viewNotice(n, k) {
    markRead(n);
    const img = h('div', { class: 'n-img' });
    const del = S.info && S.info.isHead ? h('button', { class: 'btn ghost danger', type: 'button', onclick: async () => {
      if (!confirm('Gỡ thông báo "' + n.title + '"? Cả quán sẽ không thấy thông báo này nữa.')) return;
      del.disabled = true; del.replaceChildren(h('span', { class: 'spin' }), 'đang gỡ…');
      try { const r = await api('deleteNotice', n.id ? { id: n.id } : { i: k, t: n.title }); setNotices(r.notices); toast('Đã gỡ thông báo'); viewHome('back'); }
      catch (e) { toast(e.message, true); del.disabled = false; del.textContent = 'Gỡ thông báo'; }
    } }, 'Gỡ thông báo') : '';
    const edit = n.canEdit && n.id ? h('button', { class: 'btn ghost', type: 'button', onclick: () => viewPostNotice(n) }, 'Sửa') : '';
    render(back(), h('p', { class: 'date nmeta' }, noticeMeta(n, true)), h('h2', { class: 'title', text: n.title }),
      n.body ? h('div', { class: 'n-body', text: n.body }) : '', img,
      n.by ? h('p', { class: 'hint n-by', text: 'Đăng bởi ' + n.by }) : '',
      edit || del ? h('div', { class: 'btnrow' }, edit, del) : '');
    if (!n.img) return;
    img.replaceChildren(spinner('Đang tải ảnh…'));
    try {
      const ik = (n.id || k) + '|' + n.title + '|' + (n.edited || '');
      const d = NOTICE_IMG[ik] || (NOTICE_IMG[ik] = await api('noticeImg', n.id ? { id: n.id } : { i: k, t: n.title }));
      if (alive(img)) img.replaceChildren(h('img', { src: d.data, alt: 'Ảnh kèm thông báo' }));
    } catch (e) {
      if (alive(img)) img.replaceChildren(h('p', { class: 'alert bad', text: e.message }));
    }
  }

  // Gửi thông báo mới, hoặc sửa thông báo ed (người đăng / chủ quán). Ảnh đang tải dở thì gửi chữ trước, ảnh tự gắn vào sau.
  function viewPostNotice(ed) {
    const F = { tag: ed ? normTag(ed.tag) : '', photos: {}, renotify: false, removePhoto: false };
    const title = h('input', { type: 'text', maxlength: 120, placeholder: 'Ví dụ: Đổi giờ họp tuần này', 'aria-label': 'Tiêu đề', value: ed ? ed.title : '' });
    const body = h('textarea', { maxlength: 3000, placeholder: 'Nội dung chi tiết (không bắt buộc)', 'aria-label': 'Nội dung', style: 'min-height:140px' });
    if (ed) body.value = ed.body || '';
    const tags = h('div', { class: 'chips tagpick', role: 'radiogroup', 'aria-label': 'Chủ đề' });
    const drawTags = () => tags.replaceChildren(...noticeTags().map(x => x.name).map(t => h('button', { type: 'button', role: 'radio',
      class: 'chip tagchip ' + tagClass(t) + (F.tag === t ? ' on' : ''), 'aria-checked': F.tag === t ? 'true' : 'false',
      onclick: () => { F.tag = t; drawTags(); check(); } }, t)));
    const missing = h('p', { class: 'missing' });
    const photo = () => F.photos.p;
    let slot = null;
    const pbtn = (icon, text, fn, cls) => h('button', { type: 'button', class: 'chip pbtn' + (cls ? ' ' + cls : ''), onclick: fn }, ico(icon), text);
    const pickRow = h('div', { class: 'chips pickrow' });
    const hadImg = () => ed && ed.img && !F.removePhoto && !photo();
    // ảnh đang dùng (khi sửa): hiện ảnh thật, khung chụp mới chỉ hiện khi chưa có ảnh hoặc đã chọn ảnh khác
    const cur = ed && ed.img ? h('div', { class: 'n-img curimg' }, spinner('Đang tải ảnh…')) : '';
    const photosWrap = h('div', { class: 'photos' });
    if (cur) {
      const ik = ed.id + '|' + ed.title + '|' + (ed.edited || '');
      (NOTICE_IMG[ik] ? Promise.resolve(NOTICE_IMG[ik]) : api('noticeImg', { id: ed.id }).then(d => (NOTICE_IMG[ik] = d)))
        .then(d => { if (alive(cur)) cur.replaceChildren(h('img', { src: d.data, alt: 'Ảnh đang dùng' })); })
        .catch(() => { if (alive(cur)) cur.replaceChildren(h('p', { class: 'hint', text: 'Có 1 ảnh đính kèm (chưa tải được để xem).' })); });
    }
    const showPhotos = () => { if (cur) { cur.hidden = !hadImg(); photosWrap.hidden = hadImg(); } };
    const drawPick = () => (showPhotos(), pickRow.replaceChildren(
      pbtn('camera', hadImg() ? 'Chụp ảnh khác' : 'Chụp ảnh', () => slot.trigger()),
      pbtn('photo', 'Chọn từ album', () => slot.pickLib()),
      photo() ? pbtn('close', 'Bỏ ảnh', () => slot.clear(), 'plain') : '',
      hadImg() ? pbtn('close', 'Bỏ ảnh đang có', () => { F.removePhoto = true; drawPick(); }, 'plain') : '',
      ed && ed.img && F.removePhoto && !photo() ? pbtn('photo', 'Giữ ảnh cũ', () => { F.removePhoto = false; drawPick(); }, 'plain') : ''));
    const check = () => {
      const lack = [!F.tag && 'chủ đề', !title.value.trim() && 'tiêu đề'].filter(Boolean);
      if (slot) drawPick();
      missing.textContent = lack.length ? 'còn thiếu: ' + lack.join(', ') : '';
      submit.disabled = lack.length > 0;
    };
    title.addEventListener('input', check);
    const sw = h('span', { class: 'sw', role: 'switch', 'aria-checked': 'false' });
    const swRow = ed ? h('label', { class: 'swrow', onclick: e => { e.preventDefault(); F.renotify = !F.renotify; sw.classList.toggle('on', F.renotify); sw.setAttribute('aria-checked', String(F.renotify)); } },
      h('span', null, 'Báo lại cho cả quán', h('small', { text: 'Bật: cả quán thấy "Mới" lại và nhận thông báo. Tắt: chỉ sửa, không làm phiền ai.' })), sw) : '';
    const label = ed ? 'Lưu thay đổi' : 'Gửi cho cả quán';
    const submit = h('button', { class: 'btn', onclick: async () => {
      submit.disabled = true;
      const p = photo();
      // ảnh còn đang tải: gửi chữ ngay, ảnh gắn sau
      const later = p && !p.id && p.file && upPending.has(p.file) ? p : null;
      submit.replaceChildren(h('span', { class: 'spin' }), ed ? 'đang lưu…' : 'đang gửi…');
      try {
        const pay = { tag: F.tag, title: title.value, body: body.value, photo: p && p.id || '' };
        const r = ed ? await api('editNotice', Object.assign(pay, { id: ed.id, renotify: F.renotify, removePhoto: F.removePhoto }))
          : await api('postNotice', pay);
        setNotices(r.notices);
        if (later) {
          toast(ed ? 'Đã lưu · ảnh đang tải, xong sẽ tự gắn vào' : 'Đã gửi · ảnh đang tải, xong sẽ tự gắn vào');
          upPending.get(later.file).then(id => api('noticePhoto', { id: r.id, photo: id }))
            .then(x => { setNotices(x.notices); toast('Đã gắn ảnh vào thông báo "' + title.value.trim().slice(0, 30) + '"'); })
            .catch(() => toast('Ảnh của thông báo chưa tải lên được. Mở thông báo → Sửa để thêm lại ảnh.', true));
        } else toast(ed ? 'Đã lưu thông báo' : 'Đã gửi thông báo cho cả quán');
        viewHome('back');
      } catch (e) { toast(e.message, true); submit.textContent = label; check(); }
    } }, label);
    photosWrap.append(slot = photoSlot(F.photos, 'p', ed ? 'Ảnh mới' : 'Thêm ảnh (không bắt buộc)', { wide: true, onChange: check }));
    drawTags();
    fresh('summary', {}, 'summary').then(sm => { if (S.info) S.info.summary = sm; if (alive(tags)) drawTags(); }).catch(() => {});
    render(back(), h('h2', { class: 'title', text: ed ? 'Sửa thông báo' : 'Gửi thông báo' }),
      h('p', { class: 'sub', text: ed ? 'Thông báo sẽ ghi "đã sửa" kèm giờ sửa.' : 'Cả quán sẽ thấy ở đầu trang chính.' }),
      h('label', { class: 'f', text: 'Chủ đề' }), tags,
      h('label', { class: 'f', text: 'Tiêu đề' }), title,
      h('label', { class: 'f', text: 'Nội dung' }), body,
      h('label', { class: 'f', text: 'Hình ảnh' }),
      cur, photosWrap,
      pickRow, swRow, missing, submit);
    check();
  }

  function summaryPanel(sm) {
    if (!sm) return h('div', { class: 'summary' }, h('div', { class: 'hero' }, h('div', { class: 'lab' }, h('span', { class: 'spin' }), 'Đang tải ca hôm nay…')));
    clockOverlay(sm);
    const t = sm.today, b = t.block, mo = sm.month;
    const parts = [...[].concat(noticesBox(sm.notices))].filter(Boolean);
    const sec = (title, right) => h('div', { class: 'sec' }, h('span', { text: title }), right ? h('small', { text: right }) : '');

    // cấp 1 · ca hôm nay
    let stat = null;
    const st = (cls, text, right) => h('div', { class: 'stat' }, h('span', { class: 'dot ' + cls }), h('span', null, em(text)), right ? h('span', { class: 'r' }, em(right)) : '');
    if (t.clock.state === 'in') stat = st('ok', `Đang trong ca từ ${hm(new Date(t.clock.since))}`, dur(t.workedMin));
    else if (t.clock.state === 'late' && b) stat = st('warn', 'Chưa chấm vào', `Ca bắt đầu ${b.startHM}`);
    else if (b && b.start > now().getTime()) stat = st('idle', cap(countdown(b.start)) + ' tới giờ ca');
    else if (t.workedMin) stat = st('idle', `Đã làm hôm nay: ${dur(t.workedMin)}`);
    parts.push(h('div', { class: 'hero' },
      h('div', { class: 'lab' }, h('span', { text: 'Ca hôm nay' }), S.info && S.info.role ? h('span', { class: 'role', text: cap(S.info.role) }) : ''),
      h('div', { class: 'time', text: b ? `${b.startHM} – ${b.endHM}` : 'Bạn nghỉ' }),
      b && b.keeper ? h('div', { class: 'keeper', text: 'Bạn là người giữ ca hôm nay' }) : '',
      stat,
      t.mates.length ? h('div', { class: 'mates' }, 'Đang trong ca: ', h('b', { text: t.mates.map(firstName).join(', ') })) : ''));

    // cấp 2 · việc trong ca
    if (t.items.length) {
      const done = t.items.filter(x => x.done).length;
      const open = t.items.filter(x => !x.done), closed = t.items.filter(x => x.done);
      const nextIdx = open.findIndex(x => itemAction(x));
      const next = nextIdx >= 0 ? open[nextIdx] : null;
      const rest = open.filter((x, i) => i !== nextIdx);
      const li = x => {
        const go = !x.done && itemAction(x);
        const tp = taskParts(x.text);
        const body = [h('span', { class: 'm' }, x.done ? ico('check') : h('span', { class: 'ring' })),
          h('span', { class: 'txt' }, h('span', { text: cap(tp.title) }), tp.extra ? h('small', { text: tp.extra }) : '', x.note ? h('small', null, em(cap(x.note))) : '')];
        return h('li', { class: x.done ? 'done' : '' }, go ? h('button', { type: 'button', onclick: go }, ...body, chev()) : body);
      };
      parts.push(sec('Việc trong ca', `${done}/${t.items.length} xong`), h('div', { class: 'card tcard' },
        h('div', { class: 'prog' }, h('i', { style: `width:${Math.round(100 * done / t.items.length)}%` })),
        next ? h('button', { type: 'button', class: 'next', onclick: itemAction(next) },
          h('span', { class: 'txt' }, h('span', { class: 'eyebrow', text: 'Làm ngay' }), h('span', { class: 'main', text: cap(next.text) }),
            next.note ? h('small', null, em(cap(next.note))) : ''),
          h('span', { class: 'go', text: 'Làm' })) : '',
        rest.length || closed.length ? h('ul', { class: 'tasks' }, rest.map(li), closed.map(li)) : ''));
    }

    // cấp 3 · ca tiếp theo
    if (sm.next) {
      const n = sm.next;
      parts.push(sec('Ca tiếp theo'), h('div', { class: 'card' },
        h('button', { type: 'button', class: 'row', onclick: () => viewWeek(0) },
          h('span', { class: 'txt' }, h('span', null, `${cap(dayLabel(n.start))} `, h('b', { class: 'num', text: `${n.startHM}–${n.endHM}` })), h('small', null, em(cap(countdown(n.start)) + (n.keeper ? ' · bạn giữ ca' : '')))),
          chev())));
    }

    // cấp 3 · tháng: lưới số, chỉ số xấu mới đỏ cam
    const cell = (n, l, bad) => h('div', null, h('div', { class: 'l', text: l }), h('div', { class: 'n' + (bad ? ' warn' : ''), text: n }));
    parts.push(sec(cap(mo.recap ? `tổng kết ${mo.label}` : mo.label)), h('div', { class: 'card' }, h('div', { class: 'grid' },
      cell(`${mo.days} buổi`, 'Số buổi'),
      cell(dur(mo.minutes), 'Giờ công'),
      cell(mo.late ? `${mo.late} lần · ${mo.lateMin} phút` : 'Không', 'Đi muộn', mo.late),
      cell(mo.early ? `${mo.early} lần · ${mo.earlyMin} phút` : 'Không', 'Về sớm', mo.early),
      mo.over ? cell(`${mo.over} lần · ${mo.overMin} phút`, 'Về muộn', true) : '',
      cell(mo.forgot ? `${mo.forgot} lần` : 'Không', 'Quên chấm ra', mo.forgot),
      mo.nightMinutes ? cell(dur(mo.nightMinutes), 'Làm sau 23:00') : '',
      mo.pending ? cell(String(mo.pending), 'Đang chờ duyệt', true) : '')));

    return h('div', { class: 'summary' }, ...parts);
  }

  // ---------- thông báo đẩy ----------
  // iPhone: cần iOS 16.4+ và mở app từ màn hình chính. Máy chủ chỉ gửi tín hiệu; service worker hỏi hộp tin của máy
  // bằng mã bí mật lưu trong máy (IndexedDB, chỗ service worker đọc được).
  const pushOK = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const isStandalone = () => navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
  const b64uBytes = s => { const t = s.replace(/-/g, '+').replace(/_/g, '/'); const b = atob(t + '='.repeat((4 - t.length % 4) % 4)); return Uint8Array.from(b, c => c.charCodeAt(0)); };
  let pushChecked = false;
  async function pushRegister(ask) {
    if (MOCK) { if (ask) toast('Bản thử trên máy tính không gửi thông báo thật'); return false; }
    const key = S.info && S.info.cfg && S.info.cfg.pushKey;
    if (!pushOK() || !key) return false;
    if (ask) { if ((await Notification.requestPermission()) !== 'granted') return false; }
    else if (Notification.permission !== 'granted') return false;
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (sub && store.get('a-push-key') && store.get('a-push-key') !== key) { await sub.unsubscribe(); sub = null; }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uBytes(key) });
    let cfg = await DB.get('push');
    if (!cfg || !cfg.secret) cfg = { secret: [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join('') };
    cfg.api = CFG.API_URL;
    await DB.set('push', cfg);
    const mark = S.name + '|' + sub.endpoint + '|' + cfg.secret.slice(0, 8);
    if (!ask && store.get('a-push') === mark) return true;
    await api('pushSubscribe', { sub: sub.toJSON(), secret: cfg.secret });
    store.set('a-push', mark); store.set('a-push-key', key);
    return true;
  }
  // nút ở trang chính: chỉ hiện khi máy này chưa bật thông báo cho người đang đăng nhập
  function pushItem(item) {
    if (MOCK) return item('Bật thông báo', () => pushRegister(true), h('span', { class: 'soon', text: 'Bản thử' }));
    if (!pushOK()) return isIOS() && !isStandalone()
      ? item('Bật thông báo', () => toast('Mở app từ biểu tượng (á) trên màn hình chính rồi bật thông báo. Cần iOS 16.4 trở lên.'), null) : null;
    if (Notification.permission === 'denied') return item('Thông báo đang bị chặn',
      () => toast('Vào Cài đặt iPhone → Thông báo → (á) → bật Cho phép thông báo, rồi mở lại app.'), null);
    if (Notification.permission === 'granted' && String(store.get('a-push') || '').startsWith(S.name + '|')) return null;
    const btn = item('Bật thông báo', async () => {
      try {
        if (await pushRegister(true)) { toast('Đã bật thông báo trên máy này'); viewHome('same'); }
        else if (Notification.permission === 'denied') toast('Bạn đã chặn thông báo. Vào Cài đặt iPhone → Thông báo → (á) để bật lại.', true);
      } catch (e) { toast('Chưa bật được thông báo: ' + e.message, true); }
    }, h('span', { class: 'soon', text: 'Nhắc chấm công, báo cáo' }));
    return btn;
  }

  function viewHome(dir) {
    navDir = typeof dir === 'string' ? dir : 'back';
    const i = S.info;
    const c = i.cfg;
    const m = now().getHours() * 60 + now().getMinutes();
    const openWindow = m >= hmToMin(c.openFrom) && m <= hmToMin(c.openTo);
    const item = (label, fn, extra) => h('li', null, h('button', { onclick: fn }, h('span', { class: 'ml' }, label), extra));
    // máy đã cho phép thông báo: âm thầm đăng ký lại (đổi người dùng máy, đổi khoá…), mỗi lần mở app một lần
    if (!pushChecked) { pushChecked = true; setTimeout(() => pushRegister(false).catch(() => {}), 1500); }
    if (!isLoaded('summary')) i.summary = memo.get('summary', 12 * 3600e3) || i.summary;
    else if (memo.get('summary', 24 * 3600e3)) i.summary = memo.get('summary', 24 * 3600e3);
    const panel = h('div', null, summaryPanel(i.summary));
    const resend = h('div');
    // chấm công: lượt đang chờ gửi, hoặc lượt vừa bị gắn cờ (mời giải trình, không bắt buộc)
    const clockBox = h('div');
    const paintClockBox = () => {
      if (!alive(clockBox)) { clockSubs.delete(paintClockBox); return; }
      const wait = CQMEM[CQMEM.length - 1], last = store.get('clock-last:' + S.name);
      if (wait) {
        const L = clockLive[wait.k] || {};
        clockBox.replaceChildren(h('div', { class: 'alert', style: 'margin-bottom:22px' },
          h('div', { text: `Lượt chấm ${wait.type === 'in' ? 'vào' : 'ra'} lúc ${hm(new Date(wait.at))} ${L.offline ? 'đang chờ có mạng để gửi' : 'đang gửi'}. Giờ vẫn tính lúc bấm.` })));
      } else if (last && Date.now() - last.at < 3 * 86400000) {
        clockBox.replaceChildren(h('div', { class: 'alert', style: 'margin-bottom:22px' },
          h('div', { text: `Lượt chấm ${last.type === 'in' ? 'vào' : 'ra'} lúc ${hm(new Date(last.at))} bị gắn cờ: ${last.flags.join(', ')}.` }),
          h('button', { class: 'btn', style: 'margin-top:10px', onclick: () => render(back(), h('h2', { class: 'title', text: 'Giải trình chấm công' }), clockNoteBox(last, () => viewHome('back'))) }, 'Giải trình (không bắt buộc)')));
      } else clockBox.replaceChildren();
    };
    clockSubs.add(paintClockBox);
    paintClockBox();
    const resendItem = h('li', { hidden: true });
    Promise.all([loadShare(), loadSentClosing()]).then(([rec, sent]) => {
      if ((!rec && !sent) || !alive(resend)) return;
      if (!rec) {
        // chỉ còn bản chốt ca đã gửi (tin Zalo không lưu được trên máy): vẫn sửa được
        resendItem.hidden = false;
        resendItem.replaceChildren(h('button', { onclick: () => editClosing(sent) }, 'Sửa báo cáo chốt ca gần nhất'));
        return;
      }
      if (sent && /chốt ca/.test(rec.title)) rec.closing = sent;
      const open = () => viewShare(rec.r, rec.files || [], rec);
      const left = [!rec.sent.text ? 'tin' : '', !rec.sent.photos && (rec.files || []).length ? 'ảnh' : ''].filter(Boolean);
      if (left.length) {
        resend.replaceChildren(h('div', { class: 'alert', style: 'margin-bottom:22px' },
          h('div', { text: `${rec.title} lúc ${hm(new Date(rec.at))} chưa gửi ${left.join(' và ')} vào Zalo.` }),
          h('button', { class: 'btn', style: 'margin-top:10px', onclick: open }, 'Mở lại để gửi')));
      }
      resendItem.hidden = false;
      resendItem.replaceChildren(h('button', { onclick: open }, rec.closing ? 'Gửi lại hoặc sửa báo cáo gần nhất' : 'Gửi lại báo cáo gần nhất vào Zalo'));
    });
    // lấy số mới nhất mỗi lần về trang chủ (sau khi chấm công, gửi báo cáo…), không chặn màn hình
    if (i.summary && isLoaded('summary')) setTimeout(prefetchWeek, 300);
    else fresh('summary', {}, 'summary').then(sm => {
      i.summary = sm; i.summaryAt = Date.now();
      if (alive(panel)) panel.replaceChildren(summaryPanel(sm));
      prefetchWeek();
    }).catch(() => {});
    render(
      h('div', { class: 'greet' }, h('p', { class: 'date', text: `${WD[now().getDay()]}, ${pad(now().getDate())}/${pad(now().getMonth() + 1)}` }),
        h('h2', { class: 'title', text: 'Chào ' + firstName(i.name) })),
      clockBox,
      resend,
      panel,
      h('ul', { class: 'menu' },
        item('Báo cáo đầu ca', viewOpening, openWindow ? null : h('span', { class: 'soon', text: `Ngoài giờ ${c.openFrom}–${c.openTo}` })),
        item('Chấm công', viewClock),
        item('Báo cáo chốt ca', viewClosing),
        item('Lịch tuần', () => viewWeek(0)),
        item('Công thức', viewRecipes),
        resendItem,
        i.isHead ? item('Duyệt công', viewApprovals, i.pendingApprovals ? h('span', { class: 'count', text: i.pendingApprovals }) : null) : null,
        i.isHead ? item('Gửi thông báo', viewPostNotice) : null,
        i.role === 'chủ quán' ? item('Việc định kỳ', viewRecur) : null,
        pushItem(item),
      ),
      h('ul', { class: 'menu' },
        item('Đăng xuất', logout)));
    pullable(async () => {
      const [sm] = await Promise.all([fresh('summary', {}, 'summary'), refreshInfo().catch(() => null)]);
      S.info.summary = sm; S.info.summaryAt = Date.now(); markLoaded('summary');
      viewHome('same');
    });
  }

  // ---------- công thức (chủ quán nhập ở tab CongThuc, app chỉ xem) ----------
  const RGROUPS = [['Món', 'Món'], ['BTP cơ bản', 'BTP cơ bản'], ['BTP nâng cao', 'BTP nâng cao'], ['Bảo quản và sử dụng', 'Bảo quản']];
  let recipeTab = 'Món', recipeQ = '';
  const fold = s => String(s || '').toLocaleLowerCase('vi').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  async function viewRecipes() {
    const body = h('div', null, spinner('Đang tải công thức…'));
    const q = h('input', { type: 'search', placeholder: 'Tìm món, nguyên liệu…', 'aria-label': 'Tìm công thức', value: recipeQ });
    const tabs = h('div', { class: 'seg rtabs', role: 'tablist' });
    render(back(), h('h2', { class: 'title', text: 'Công thức' }), h('div', { class: 'search' }, ico('search'), q), tabs, body);
    let data = memo.get('recipes', 12 * 3600e3);
    const draw = () => {
      if (!data || !alive(body)) return;
      const groups = RGROUPS.filter(([g]) => g !== 'BTP nâng cao' || data.adv);
      if (!groups.some(([g]) => g === recipeTab)) recipeTab = 'Món';
      const k = fold(recipeQ.trim());
      tabs.hidden = !!k;
      tabs.replaceChildren(...groups.map(([g, label]) => h('button', { type: 'button', role: 'tab', class: recipeTab === g ? 'on' : '',
        'aria-selected': recipeTab === g ? 'true' : 'false', onclick: () => { recipeTab = g; draw(); } }, label)));
      const hit = r => !k || fold(r.name).includes(k) || r.ing.some(([n]) => fold(n).includes(k)) || fold(r.sub).includes(k);
      const list = data.list.filter(r => (k ? true : r.group === recipeTab) && hit(r));
      const btpNames = data.list.filter(r => r.group !== 'Món').map(r => r.name);
      const meta = r => {
        if (r.group === 'Món') {
          const uses = r.ing.map(([n]) => n).filter(n => btpNames.some(b => fold(b) === fold(n)));
          return [r.steps.length ? r.steps.length + ' bước' : '', uses.length ? 'dùng ' + uses.join(', ').toLocaleLowerCase('vi') : ''].filter(Boolean).join(' · ');
        }
        return [r.size, r.life ? 'dùng ' + r.life : ''].filter(Boolean).join(' · ');
      };
      const item = r => h('li', null, h('button', { onclick: () => viewRecipe(r) },
        h('span', { class: 'ml' }, r.name, k ? h('span', { class: 'rmeta', text: r.group + (meta(r) ? ' · ' + meta(r) : '') }) : meta(r) ? h('span', { class: 'rmeta', text: meta(r) }) : '')));
      const out = [];
      if (!k && recipeTab === 'Bảo quản và sử dụng' && (data.shelf || []).length) {
        out.push(h('ul', { class: 'shelf card', style: 'padding:0 16px;margin-top:14px' }, data.shelf.map(x => h('li', null,
          h('div', { class: 'top' }, h('b', { text: x.name }), h('span', { class: 'life', text: x.life || '—' })), x.note ? h('small', { text: x.note }) : null))));
      }
      const subs = [...new Set(list.map(r => r.sub))];
      if (subs.length > 1 || (subs[0] && !k)) subs.forEach(sb => { out.push(h('div', { class: 'rgroup', text: sb || 'Khác' }), h('ul', { class: 'menu' }, list.filter(r => r.sub === sb).map(item))); });
      else if (list.length) out.push(h('ul', { class: 'menu', style: 'margin-top:14px' }, list.map(item)));
      if (!out.length) out.push(h('p', { class: 'hint', style: 'margin-top:14px', text: k ? 'Không tìm thấy công thức nào.' : 'Nhóm này chưa có công thức. Chủ quán điền ở tab CongThuc trên Sheet.' }));
      if (!k && recipeTab === 'BTP nâng cao') out.push(h('p', { class: 'lockline', text: 'Nhóm này chỉ hiện với bậc 2 trở lên, head-barista và chủ quán.' }));
      body.replaceChildren(...out);
    };
    q.addEventListener('input', () => { recipeQ = q.value; draw(); });
    draw();
    try {
      if (!data || !isLoaded('recipes')) { data = await fresh('recipes', {}, 'recipes'); draw(); }
    } catch (e) { if (!data && alive(body)) body.replaceChildren(h('p', { class: 'alert bad', text: e.message })); }
  }
  const RECIPE_IMG = {};
  async function viewRecipe(r) {
    const img = h('div');
    const rows = (list, cls) => h('div', { class: 'ing' + (cls ? ' ' + cls : ''), style: 'margin-top:14px' }, list.map(([k, v]) => h('div', { class: 'srow' }, h('span', { class: 'k', text: k }), h('span', { class: 'v', text: v }))));
    const info = [r.life && ['Hạn dùng', r.life], r.keep && ['Bảo quản', r.keep]].filter(Boolean);
    render(h('button', { class: 'back', onclick: viewRecipes }, ico('back'), 'Công thức'),
      h('h2', { class: 'title', text: r.name }),
      h('p', { class: 'sub', style: 'margin:0', text: [r.group, r.size].filter(Boolean).join(' · ') }),
      img,
      info.length ? rows(info, 'info') : '',
      r.ing.length ? [h('h3', { style: 'margin-top:18px', text: r.group === 'Món' ? 'Thành phần' : 'Nguyên liệu' }), rows(r.ing)] : '',
      r.steps.length ? [h('h3', { style: 'margin-top:18px', text: 'Các bước' }), h('ol', { class: 'steps' }, r.steps.map(s => h('li', { text: s })))] : '',
      r.uses && r.uses.length ? [h('h3', { style: 'margin-top:18px', text: 'Dùng trong món' }), h('div', { class: 'uses' }, r.uses.map(u => h('span', { class: 'chip', text: u })))] : '',
      r.note ? h('p', { class: 'hint', style: 'margin-top:14px', text: r.note }) : '');
    if (!r.img) return;
    img.replaceChildren(spinner('Đang tải ảnh…'));
    try {
      const d = RECIPE_IMG[r.id] || (RECIPE_IMG[r.id] = await api('recipeImg', { id: r.id }));
      if (alive(img)) img.replaceChildren(h('div', { class: 'n-img' }, h('img', { src: d.data, alt: 'Ảnh ' + r.name })));
    } catch (e) { if (alive(img)) img.replaceChildren(); }
  }

  // ---------- việc định kỳ (chủ quán) ----------
  const RWD = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
  async function viewRecur() {
    render(back(), h('h2', { class: 'title', text: 'Việc định kỳ' }), spinner('Đang tải…'));
    let list;
    try { list = await api('recurList'); } catch (e) { render(back(), h('h2', { class: 'title', text: 'Việc định kỳ' }), h('p', { class: 'alert bad', text: e.message })); return; }
    drawRecur(list);
  }
  function drawRecur(list) {
    render(back(), h('h2', { class: 'title', text: 'Việc định kỳ' }),
      h('p', { class: 'sub', text: 'Tự hiện trong việc của ca, đúng thứ và đúng ca.' }),
      list.length ? h('ul', { class: 'menu' }, list.map(r => h('li', null, h('button', { onclick: () => viewRecurEdit(r) },
        h('span', { class: 'ml' }, r.text, h('span', { class: 'rep', text: r.label + (r.photo ? ' · cần ảnh' : '') })))))) : h('p', { class: 'hint', text: 'Chưa có việc định kỳ nào.' }),
      h('button', { class: 'add', type: 'button', onclick: () => viewRecurEdit(null) }, ico('add'), 'Thêm việc định kỳ'));
  }
  function viewRecurEdit(r) {
    const F = r ? { repeat: r.repeat, days: r.days.slice(), ca: r.ca, photo: r.photo } : { repeat: 'tuần', days: [], ca: '', photo: true };
    const text = h('input', { type: 'text', maxlength: 200, placeholder: 'Ví dụ: Bỏ khăn cũ, thay khăn mới', value: r ? r.text : '' });
    const seg = h('div', { class: 'seg', style: 'margin-bottom:10px' });
    const days = h('div', { class: 'chips daypick', style: 'margin-top:0' });
    const cas = h('div', { class: 'chips capick', style: 'margin-top:0' });
    const sw = h('span', { class: 'sw' + (F.photo ? ' on' : ''), role: 'switch', 'aria-checked': String(F.photo) });
    const missing = h('p', { class: 'missing' });
    const toggleDay = d => { F.days = F.days.includes(d) ? F.days.filter(x => x !== d) : F.days.concat(d); draw(); };
    const draw = () => {
      seg.replaceChildren(...[['tuần', 'Hằng tuần'], ['tháng', 'Hằng tháng']].map(([k, t]) => h('button', { type: 'button', class: F.repeat === k ? 'on' : '',
        onclick: () => { if (F.repeat !== k) { F.repeat = k; F.days = []; draw(); } } }, t)));
      const opts = F.repeat === 'tuần' ? RWD : Array.from({ length: 31 }, (_, i) => String(i + 1));
      days.replaceChildren(...opts.map(d => h('button', { type: 'button', class: 'chip' + (F.days.includes(d) ? ' on' : ''), 'aria-pressed': String(F.days.includes(d)), onclick: () => toggleDay(d) }, d)));
      cas.replaceChildren(...['sáng', 'chiều', 'tối'].map(c => h('button', { type: 'button', class: 'chip' + (F.ca === c ? ' on' : ''), onclick: () => { F.ca = c; draw(); } }, cap(c))));
      const lack = [!text.value.trim() && 'việc cần làm', !F.days.length && (F.repeat === 'tuần' ? 'thứ' : 'ngày'), !F.ca && 'ca'].filter(Boolean);
      missing.textContent = lack.length ? 'còn thiếu: ' + lack.join(', ') : '';
      save.disabled = lack.length > 0;
    };
    text.addEventListener('input', draw);
    const save = h('button', { class: 'btn', onclick: async () => {
      save.disabled = true; save.replaceChildren(h('span', { class: 'spin' }), 'đang lưu…');
      try { const list = await api('recurSave', { id: r ? r.id : '', text: text.value, repeat: F.repeat, days: F.days, ca: F.ca, photo: F.photo }); toast('Đã lưu'); drawRecur(list); }
      catch (e) { toast(e.message, true); save.textContent = 'Lưu'; draw(); }
    } }, 'Lưu');
    const del = r ? h('button', { class: 'btn ghost danger', style: 'margin-top:0', onclick: async () => {
      if (!confirm('Xoá việc "' + r.text + '"? Từ nay việc này không tự hiện nữa.')) return;
      del.disabled = true;
      try { const list = await api('recurDelete', { id: r.id }); toast('Đã xoá'); drawRecur(list); } catch (e) { toast(e.message, true); del.disabled = false; }
    } }, 'Xoá việc này') : '';
    render(h('button', { class: 'back', onclick: viewRecur }, ico('back'), 'Việc định kỳ'),
      h('h2', { class: 'title', text: r ? 'Sửa việc định kỳ' : 'Thêm việc định kỳ' }),
      h('label', { class: 'f', text: 'Việc cần làm' }), text,
      h('label', { class: 'f', text: 'Lặp lại' }), seg, days,
      h('label', { class: 'f', text: 'Ca' }), cas,
      h('label', { class: 'swrow', onclick: e => { e.preventDefault(); F.photo = !F.photo; sw.classList.toggle('on', F.photo); sw.setAttribute('aria-checked', String(F.photo)); } },
        h('span', null, 'Cần ảnh kết quả', h('small', { text: 'Tắt thì chỉ cần bấm "đã xong"' })), sw),
      missing, save, del);
    draw();
  }

  // ---------- lịch tuần ----------
  async function viewWeek(week) {
    const seg = h('div', { class: 'seg', style: 'margin:4px 0 6px' }, ['tuần này', 'tuần sau'].map((t, k) =>
      h('button', { type: 'button', class: k === week ? 'on' : '', onclick: () => k !== week && viewWeek(k) }, t)));
    const body = h('div', null, spinner('Đang tải lịch…'));
    render(back(), h('h2', { class: 'title', text: 'Lịch tuần' }), seg, h('div', { style: 'height:14px' }), body);
    pullable(() => viewWeek(week));
    const k = 'week' + week, had = memo.get(k, 12 * 3600e3);
    let first = true;
    const draw = data => { if (alive(body)) { drawWeek(data, first); first = false; } };
    if (had) draw(had);
    if (had && isLoaded(k)) {
      if (week === 0 && !isLoaded('week1')) fresh('week', { week: 1 }, 'week1').catch(() => {});
      return;
    }
    fresh('week', { week }, k).then(d => {
      if (!had || JSON.stringify(d) !== JSON.stringify(had)) draw(d);
      if (week === 0 && !isLoaded('week1')) fresh('week', { week: 1 }, 'week1').catch(() => {});
    }).catch(e => {
      if (had || !alive(body)) return;
      body.replaceChildren(h('p', { class: 'alert bad', text: e.message }), h('button', { class: 'btn', onclick: () => viewWeek(week) }, 'Thử lại'));
    });
    function drawWeek(data, first) {
    const today = day0(now());
    // giờ dạng 8h, 16h30
    const hh = min => Math.floor(min / 60) + 'h' + (min % 60 ? pad(min % 60) : '');
    const periods = data.periods || [{ label: 'sáng', start: 480, end: 780 }, { label: 'chiều', start: 780, end: 1080 }, { label: 'tối', start: 1080, end: 1380 }];
    // Một buổi: ai có mặt, ghi chú "từ 13h" / "tới 16h" khi không làm trọn buổi.
    function periodLine(d, P, k) {
      const first = k === 0, last = k === periods.length - 1;
      const lo = first ? 0 : P.start, hi = last ? 1440 : P.end;
      const groups = new Map();
      d.people.forEach(p => {
        const mins = p.blocks.map(b => [(b.start - d.ts) / 60000, (b.end - d.ts) / 60000]).filter(([a, z]) => a < hi && z > lo);
        if (!mins.length) return;
        let a = Math.min(...mins.map(x => x[0])), z = Math.max(...mins.map(x => x[1]));
        if (!first) a = Math.max(a, P.start);
        if (!last) z = Math.min(z, P.end);
        const from = a !== P.start && (a > P.start || first), to = z !== P.end && (z < P.end || last);
        const note = from && to ? `${hh(a)}–${hh(z)}` : from ? 'từ ' + hh(a) : to ? 'tới ' + hh(z) : '';
        if (!groups.has(note)) groups.set(note, []);
        groups.get(note).push(p);
      });
      if (!groups.size) return null;
      const order = [...groups.keys()].sort((x, y) => (x === '' ? -1 : y === '' ? 1 : 0));
      const parts = [];
      order.forEach((note, i) => {
        if (i) parts.push(h('span', { class: 'sep', text: ' · ' }));
        groups.get(note).forEach((p, j) => {
          if (j) parts.push(', ');
          parts.push(p.me ? h('strong', { class: 'me', text: 'bạn' }) : firstName(p.name));
        });
        if (note) parts.push(h('span', { class: 'note', text: ' ' + note }));
      });
      return h('li', null, h('span', { class: 'p', text: P.label }), h('span', { class: 'who' }, parts));
    }
    let todayCard = null;
    const cards = data.days.map(d => {
      const mine = (d.people.find(p => p.me) || {}).blocks || [];
      const dt = new Date(d.ts);
      const isToday = day0(d.ts) === today, past = day0(d.ts) < today;
      const lines = periods.map((P, k) => periodLine(d, P, k)).filter(Boolean);
      const mineTxt = mine.map(b => `${hh((b.start - d.ts) / 60000)}–${hh((b.end - d.ts) / 60000)}`).join(' và ');
      const card = h('div', { class: 'sbox day' + (isToday ? ' today' : '') + (past ? ' past' : '') },
        h('div', { class: 'stitle' }, `${WD[dt.getDay()]} · ${pad(dt.getDate())}/${pad(dt.getMonth() + 1)}`, isToday ? h('span', { class: 'scount', text: 'Hôm nay' }) : ''),
        h('div', { class: 'mine' + (mine.length ? '' : ' off') }, mine.length ? ['Bạn làm ', h('b', { class: 'num', text: mineTxt })] : 'Bạn nghỉ'),
        lines.length ? h('ul', { class: 'shifts' }, lines) : h('p', { class: 'hint', text: 'Chưa xếp lịch' }));
      if (isToday) todayCard = card;
      return card;
    });
    body.replaceChildren(h('div', { class: 'weekdays' }, cards));
    if (first && todayCard && todayCard !== cards[0]) whenShown(todayCard, () => todayCard.scrollIntoView({ block: 'start' }));
    }
  }

  // ---------- chấm công ----------
  // ---------- chấm công: bấm là ghi giờ ngay, selfie + vị trí gửi ngầm phía sau ----------
  // Mỗi lượt bấm là một "việc chờ gửi" cất trong máy (IndexedDB, kèm ảnh). Mất mạng / tắt app thì lần mở sau gửi tiếp,
  // giờ vẫn tính lúc bấm; tới máy chủ trễ quá 5 phút thì máy chủ gắn cờ "gửi muộn".
  const CQ = () => 'clockq:' + S.name;
  let CQMEM = [];             // bản sao trong bộ nhớ của hàng chờ (để trang chủ hiện trạng thái ngay)
  const clockLive = {};       // k → {selfie, loc, result, error, offline}
  const clockLocP = {};       // k → Promise vị trí (chỉ có trong lần mở app này)
  const clockSubs = new Set();
  const clockEmit = () => clockSubs.forEach(f => { try { f(); } catch (e) { /* bỏ qua */ } });
  let clockRunning = false, clockRetry = null;
  const NET_ERR = /Không kết nối được máy chủ/;
  async function loadClockQueue() { CQMEM = (S.name && (await DB.get(CQ()))) || []; return CQMEM; }
  async function saveClockQueue() { await DB.set(CQ(), CQMEM); }
  // trạng thái trong ca nhìn từ máy: lượt chờ gửi cuối cùng thắng số liệu máy chủ
  function clockOverlay(sm0) {
    const last = CQMEM[CQMEM.length - 1];
    if (!last || !S.info) return;
    S.info.openSince = last.type === 'in' ? last.at : null;
    const sm = sm0 || S.info.summary;
    if (sm && sm.today) sm.today.clock = last.type === 'in' ? { state: 'in', since: last.at } : { state: 'out' };
  }
  async function runClockQueue() {
    if (clockRunning || !S.name) return;
    clockRunning = true;
    clearTimeout(clockRetry);
    try {
      await loadClockQueue();
      while (CQMEM.length) {
        const j = CQMEM[0];
        const live = clockLive[j.k] || (clockLive[j.k] = {});
        live.offline = false;
        // 1. selfie: đợi lượt tải đang chạy, không có thì tải lại (tối đa 2 lần)
        if (!j.selfieId && !j.selfieErr && j.file) {
          live.selfie = 'load'; clockEmit();
          try {
            j.selfieId = upPending.has(j.file) ? await upPending.get(j.file) : await upload(j.file, 'selfie ' + (j.type === 'in' ? 'vào' : 'ra'));
          } catch (e) {
            if (!navigator.onLine || NET_ERR.test(e.message)) { live.offline = true; live.selfie = 'wait'; clockEmit(); break; }
            j.tries = (j.tries || 0) + 1;
            if (j.tries >= 2) j.selfieErr = 'không tải lên được';
            await saveClockQueue();
            continue;
          }
          j.file = null; // đã có mã ảnh: khỏi giữ ảnh trong máy
          await saveClockQueue();
        }
        live.selfie = j.selfieId ? 'ok' : 'err';
        // 2. vị trí: lấy lúc mở màn chấm công (chỉ có trong lần mở app này)
        if (!j.locDone) {
          live.loc = 'load'; clockEmit();
          j.loc = clockLocP[j.k] ? await clockLocP[j.k] : null;
          j.locDone = true;
          await saveClockQueue();
        }
        live.loc = j.loc ? 'ok' : 'none'; clockEmit();
        // 3. gửi lên máy chủ
        let r;
        try {
          r = await api('clock', { type: j.type, at: j.at, selfieId: j.selfieId || '', selfieErr: j.selfieErr || '', loc: j.loc || null });
        } catch (e) {
          if (NET_ERR.test(e.message)) { live.offline = true; clockEmit(); break; }
          live.error = e.message;
          toast('Chấm công lúc ' + hm(new Date(j.at)) + ' không ghi được: ' + e.message, true);
        }
        CQMEM.shift();
        await saveClockQueue();
        if (r) {
          live.result = r;
          if (r.flags.length) store.set('clock-last:' + S.name, { id: r.id, type: r.type, at: r.time, flags: r.flags });
          else store.set('clock-last:' + S.name, null);
        }
        clockEmit();
      }
    } finally {
      clockRunning = false;
      if (CQMEM.length) clockRetry = setTimeout(runClockQueue, 30000);
      else {
        loaded.keys.delete('summary');
        refreshInfo().then(() => { clockOverlay(); clockEmit(); }).catch(() => {});
      }
    }
  }
  window.addEventListener('online', () => { if (CQMEM.length) runClockQueue(); });

  function getLocation() {
    return new Promise(res => {
      if (!navigator.geolocation) return res(null);
      const t = setTimeout(() => res(null), 12000);
      navigator.geolocation.getCurrentPosition(
        p => { clearTimeout(t); res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }); },
        () => { clearTimeout(t); res(null); },
        { enableHighAccuracy: true, timeout: 11000, maximumAge: 0 });
    });
  }

  function viewClock() {
    clockOverlay();
    const type = S.info.openSince ? 'out' : 'in';
    const verb = type === 'in' ? 'Chấm vào' : 'Chấm ra';
    const locP = getLocation(); // xin vị trí ngay khi mở màn hình
    const store = {};
    const status = h('p', { class: 'sub' });
    const slot = photoSlot(store, 'selfie', 'selfie ' + verb.toLowerCase(), { selfie: true, wide: true, required: true, onChange: () => {
      btn.disabled = !(store.selfie && store.selfie.file);
    } });
    const btn = h('button', { class: 'btn', disabled: true, onclick: async () => {
      btn.disabled = true;
      const s = store.selfie;
      const j = { k: 'c' + Date.now(), type, at: now().getTime(), selfieId: s.id || '', file: s.id ? null : s.file };
      clockLocP[j.k] = locP;
      clockLive[j.k] = { selfie: s.id ? 'ok' : 'load', loc: 'load' };
      await loadClockQueue();
      CQMEM.push(j);
      await saveClockQueue();
      clockOverlay();
      if (navigator.vibrate) navigator.vibrate(10);
      viewClockDone(j);
      runClockQueue();
    } }, verb);
    status.textContent = type === 'in' ? 'Chụp selfie rồi bấm chấm vào. Giờ ghi đúng lúc bấm, ảnh và vị trí tự gửi sau.'
      : `Đang trong ca từ ${hm(new Date(S.info.openSince))}. Chụp selfie rồi bấm chấm ra.`;
    render(back(), h('h2', { class: 'title', text: 'Chấm công' }), status,
      h('div', { class: 'photos' }, slot), btn,
      h('p', { class: 'hint', text: 'Nếu điện thoại hỏi quyền vị trí, chọn Cho phép. Không cho phép vẫn chấm được, người duyệt sẽ xem lại.' }),
      h('ul', { class: 'menu', style: 'margin-top:22px' }, h('li', null, h('button', { onclick: viewMakeup },
        h('span', { class: 'ml' }, 'Quên chấm công ca trước?', h('span', { class: 'rmeta', text: 'Chấm bù trong 3 ngày, head-barista duyệt' }))))));
  }

  // Ô giải trình cho lượt bị gắn cờ (không bắt buộc). onDone gọi sau khi gửi hoặc bỏ qua.
  function clockNoteBox(last, onDone) {
    const ta = h('textarea', { maxlength: 500, placeholder: 'Chỉ ghi khi giờ trên app chưa đúng. Ví dụ: em tới 13:00, mạng lỗi nên chấm muộn.' });
    const send = h('button', { class: 'btn', onclick: async () => {
      if (!ta.value.trim()) { toast('Gõ giải trình trước, hoặc bấm Bỏ qua', true); return; }
      send.disabled = true; send.replaceChildren(h('span', { class: 'spin' }), 'đang gửi…');
      try { await api('clockNote', { id: last.id, note: ta.value }); store.set('clock-last:' + S.name, null); toast('Đã gửi giải trình'); onDone(); }
      catch (e) { toast(e.message, true); send.disabled = false; send.textContent = 'Gửi giải trình'; }
    } }, 'Gửi giải trình');
    return h('div', null,
      h('div', { class: 'alert' }, h('div', { text: `Lượt ${last.type === 'in' ? 'vào' : 'ra'} lúc ${hm(new Date(last.at))} được ghi chú để duyệt lại:` }),
        h('ul', null, last.flags.map(f => h('li', { text: f })))),
      h('label', { class: 'f' }, 'Giải trình ', h('span', { class: 'optl', text: '· không bắt buộc' })), ta,
      h('p', { class: 'hint', text: `Không ghi gì thì lượt này được duyệt theo đúng giờ trên app (${hm(new Date(last.at))}).` }),
      send, h('button', { class: 'linkbtn quiet', type: 'button', onclick: () => { store.set('clock-last:' + S.name, null); onDone(); } }, 'Bỏ qua'));
  }

  function viewClockDone(j) {
    const t = new Date(j.at);
    const list = h('ul', { class: 'bgsend' });
    const tail = h('div');
    const st = (cls, text, spin) => h('span', { class: 'st' + (cls ? ' ' + cls : '') }, spin ? h('span', { class: 'spin' }) : '', text);
    const paint = () => {
      if (!alive(list)) { clockSubs.delete(paint); return; }
      const L = clockLive[j.k] || {}, r = L.result;
      const selfie = L.selfie === 'ok' || (r && r.selfie) ? st('ok', 'đã gửi') : L.selfie === 'err' ? st('warn', 'không gửi được') : L.offline ? st('', 'chờ có mạng') : st('', 'đang gửi', true);
      let loc;
      if (r) loc = !r.loc ? st('warn', 'không lấy được') : r.distance !== '' && r.distance !== null && r.distance !== undefined
        ? st(r.flags.some(f => /cách quán|vị trí/.test(f)) ? 'warn' : 'ok', (r.flags.some(f => /cách quán/.test(f)) ? 'cách quán ' : 'ở quán · ') + r.distance + ' m') : st('ok', 'đã gửi');
      else loc = L.loc === 'none' ? st('warn', 'không lấy được') : L.loc === 'ok' ? st('', L.offline ? 'chờ có mạng' : 'đang gửi', !L.offline) : st('', 'đang lấy', true);
      list.replaceChildren(h('li', null, 'Ảnh selfie', selfie), h('li', null, 'Vị trí', loc));
      if (L.error) tail.replaceChildren(h('p', { class: 'alert bad', text: L.error }), h('button', { class: 'btn', onclick: () => viewHome() }, 'Về trang chính'));
      else if (r && r.flags.length) tail.replaceChildren(clockNoteBox({ id: r.id, type: r.type, at: r.time, flags: r.flags }, () => viewHome()));
      else if (r) tail.replaceChildren(h('p', { class: 'hint ok', style: 'margin-top:12px', text: 'Mọi thứ đều khớp.' }), h('button', { class: 'btn', onclick: () => viewHome() }, 'Về trang chính'));
      else tail.replaceChildren(L.offline ? h('p', { class: 'hint', style: 'margin-top:12px', text: 'Chưa có mạng. App tự gửi khi có mạng, giờ vẫn tính lúc bấm.' }) : '',
        h('button', { class: 'btn', onclick: () => viewHome() }, 'Về trang chính'));
    };
    clockSubs.add(paint);
    render(back(),
      h('div', { class: 'big-ok', text: j.type === 'in' ? 'Đã chấm vào' : 'Đã chấm ra' }),
      h('h2', { class: 'title', text: `${j.type === 'in' ? 'Vào ca' : 'Ra ca'} lúc ${hm(t)}` }),
      h('p', { class: 'sub', style: 'margin-bottom:0', text: 'Giờ đã được ghi. Bạn có thể đi làm việc, app tự gửi nốt phần còn lại.' }),
      list, tail);
    paint();
  }

  // ---------- chấm bù (quên chấm ca trong 3 ngày gần nhất) ----------
  async function viewMakeup() {
    render(back(), h('h2', { class: 'title', text: 'Chấm bù' }), spinner('Đang tải ca của bạn…'));
    let opts;
    try { opts = await api('makeupOptions'); } catch (e) { render(back(), h('h2', { class: 'title', text: 'Chấm bù' }), h('p', { class: 'alert bad', text: e.message })); return; }
    if (!opts.length) {
      render(back(), h('h2', { class: 'title', text: 'Chấm bù' }), h('p', { class: 'sub', text: 'Trong 3 ngày qua bạn không có ca nào thiếu giờ chấm.' }),
        h('button', { class: 'btn', onclick: viewClock }, 'Quay lại chấm công'));
      return;
    }
    const WDS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
    const label = o => { const p = o.date.split('-'); const d = new Date(+p[0], p[1] - 1, +p[2]); return `${WDS[d.getDay()]} ${p[2]}/${p[1]} · ${o.startHM}–${o.endHM}`; };
    const F = { o: opts[0], kind: '', reason: '' };
    const tin = h('input', { type: 'time', class: 'tin' }), tout = h('input', { type: 'time', class: 'tin' });
    const reason = h('textarea', { maxlength: 300, placeholder: 'Ví dụ: dọn xong vội về, quên bấm chấm ra' });
    const chips = h('div', { class: 'chips' });
    const seg = h('div', { class: 'seg' });
    const range = h('div', { class: 'arange', style: 'margin-top:12px' });
    const missing = h('p', { class: 'missing' });
    const kinds = o => [['in', 'Vào'], ['out', 'Ra'], ['both', 'Cả hai']].filter(([k]) =>
      k === 'both' ? !o.inTime && !o.outTime : k === 'in' ? !o.inTime : !o.outTime || o.open);
    const draw = () => {
      chips.replaceChildren(...opts.map(o => h('button', { type: 'button', class: 'chip' + (F.o === o ? ' on' : ''), onclick: () => { F.o = o; F.kind = ''; draw(); } }, label(o))));
      const ks = kinds(F.o);
      if (!ks.some(([k]) => k === F.kind)) F.kind = ks.length === 1 ? ks[0][0] : (ks.find(([k]) => k === 'both') || ks.find(([k]) => k === 'out') || ks[0] || [''])[0];
      seg.replaceChildren(...ks.map(([k, t]) => h('button', { type: 'button', class: F.kind === k ? 'on' : '', onclick: () => { F.kind = k; draw(); } }, t)));
      const o = F.o;
      if (o.inTime && F.kind === 'out') { tin.value = hm(new Date(o.inTime)); tin.disabled = true; } else { tin.disabled = F.kind === 'out'; if (tin.disabled) tin.value = ''; else if (!tin.value) tin.value = o.startHM; }
      if (o.outTime && F.kind === 'in') { tout.value = hm(new Date(o.outTime)); tout.disabled = true; } else { tout.disabled = F.kind === 'in'; if (tout.disabled) tout.value = ''; else if (!tout.value) tout.value = o.endHM; }
      range.replaceChildren(h('label', null, h('span', { text: o.inTime && F.kind === 'out' ? 'Giờ vào (đã chấm)' : 'Giờ vào' }), tin),
        h('span', { class: 'arr', text: '→' }), h('label', null, h('span', { text: o.outTime && F.kind === 'in' ? 'Giờ ra (đã chấm)' : 'Giờ ra' }), tout));
      check();
    };
    const check = () => {
      const lack = [!F.kind && 'vào / ra', (F.kind === 'in' || F.kind === 'both') && !tin.value && 'giờ vào',
        (F.kind === 'out' || F.kind === 'both') && !tout.value && 'giờ ra', reason.value.trim().length < 5 && 'lý do'].filter(Boolean);
      missing.textContent = lack.length ? 'còn thiếu: ' + lack.join(', ') : '';
      submit.disabled = lack.length > 0;
    };
    [tin, tout].forEach(x => x.addEventListener('change', check));
    reason.addEventListener('input', check);
    const submit = h('button', { class: 'btn', onclick: async () => {
      submit.disabled = true; submit.replaceChildren(h('span', { class: 'spin' }), 'đang gửi…');
      try {
        await api('makeup', { date: F.o.date, startHM: F.o.startHM, kind: F.kind, inTime: tin.value.slice(0, 5), outTime: tout.value.slice(0, 5), reason: reason.value });
        toast('Đã gửi chấm bù, chờ head-barista duyệt');
        await refreshInfo().catch(() => {});
        viewHome('back');
      } catch (e) { toast(e.message, true); submit.textContent = 'Gửi để duyệt'; check(); }
    } }, 'Gửi để duyệt');
    render(back(), h('h2', { class: 'title', text: 'Chấm bù' }),
      h('p', { class: 'sub', text: 'Chọn ca bạn quên chấm. Lượt này sẽ được head-barista duyệt.' }),
      h('label', { class: 'f', text: 'Ca nào' }), chips,
      h('label', { class: 'f', text: 'Quên chấm' }), seg, range,
      h('label', { class: 'f', text: 'Lý do (bắt buộc)' }), reason, missing, submit);
    draw();
  }

  // ---------- bàn giao (dùng chung đầu ca / chốt ca) ----------
  // Việc được bàn giao: chụp ảnh kết quả = xong; hoặc bấm "không làm" + ghi lý do (giao sai / không làm được) = đóng việc kèm giải trình.
  function taskList(tasks, store, onChange) {
    if (!tasks.length) return h('p', { class: 'hint', text: 'Không có việc nào giao cho bạn.' });
    return h('div', null, tasks.map(t => {
      const sk = store['skip:' + t.id] || (store['skip:' + t.id] = { on: false, reason: '' });
      const body = h('div');
      const toggle = h('button', { class: 'linkbtn more', type: 'button' });
      const draw = () => {
        toggle.textContent = sk.on ? 'Quay lại, mình sẽ làm việc này' : 'Không làm việc này (giao sai / không làm được)';
        if (sk.on) {
          const ta = h('textarea', { placeholder: 'Ghi lý do, ví dụ: trân châu còn đủ, không cần nấu', value: sk.reason });
          ta.addEventListener('input', () => { sk.reason = ta.value; onChange(); });
          body.replaceChildren(h('label', { class: 'f', text: 'Lý do không làm (bắt buộc)' }), ta);
        } else if (t.noPhoto) {
          // việc không cần ảnh (đẩy bán, việc định kỳ chủ quán tắt "cần ảnh"): bấm "đã xong"
          const dn = store['done:' + t.id] === true;
          body.replaceChildren(h('div', { class: 'chips', style: 'margin-top:10px' }, h('button', { type: 'button', class: 'chip' + (dn ? ' on' : ''), 'aria-pressed': String(dn),
            onclick: () => { store['done:' + t.id] = !dn; draw(); onChange(); } }, dn ? ico('check') : '', 'Đã xong')));
        } else {
          body.replaceChildren(h('div', { class: 'photos', style: 'margin-top:10px' },
            photoSlot(store, 'task:' + t.id, 'việc: ' + t.text.slice(0, 40), { onChange })));
        }
      };
      toggle.addEventListener('click', () => { sk.on = !sk.on; draw(); onChange(); });
      draw();
      const toTxt = t.to && t.to.length ? ' · cho ' + t.to.map(firstName).join(', ') : ' · cho cả ca sau';
      return h('div', { class: 'card' },
        h('div', null, taskParts(t.text).title, t.recur ? h('span', { class: 'recur', text: 'định kỳ' }) : ''),
        taskParts(t.text).extra ? h('div', { class: 'meta', text: taskParts(t.text).extra }) : '',
        h('div', { class: 'meta' }, em(t.recur ? cap(t.rule || 'việc định kỳ') + (t.noPhoto ? '' : ' · chụp ảnh khi xong')
          : `${firstName(t.from)} giao${t.at ? ' lúc ' + hm(new Date(t.at)) : ''}${toTxt}${t.noPhoto ? ' · không cần ảnh' : ''}`)),
        body, toggle);
    }));
  }
  const toText = t => t.to && t.to.length ? 'cho ' + t.to.map(firstName).join(', ') : 'cho cả ca sau';
  const taskInfo = tasks => h('ul', { class: 'checks info' }, tasks.map(t => h('li', null,
    h('span', { class: 'mark' }),
    h('span', { class: 'txt' }, t.text, h('small', null, em(`${firstName(t.from)} giao${t.at ? ' lúc ' + hm(new Date(t.at)) : ''} · ${toText(t)}`))))));
  const skipOf = (store, t) => { const sk = store['skip:' + t.id]; return sk && sk.on ? sk : null; };
  const completedTasks = (tasks, store) => tasks.map(t => {
    const sk = skipOf(store, t);
    if (sk) return sk.reason.trim().length >= 5 ? { id: t.id, skip: sk.reason.trim() } : null;
    if (t.noPhoto) return store['done:' + t.id] === true ? { id: t.id, done: true } : null;
    return store['task:' + t.id] && store['task:' + t.id].id ? { id: t.id, photoId: store['task:' + t.id].id } : null;
  }).filter(Boolean);
  const skipLacking = (tasks, store) => tasks.filter(t => { const sk = skipOf(store, t); return sk && sk.reason.trim().length < 5; })
    .map(t => 'lý do không làm: ' + t.text.slice(0, 30));

  // Việc đã báo xong giữa ca: nhớ trên máy (kèm ảnh) để chốt ca tự gộp vào tin + ảnh Zalo.
  const doneKey = () => 'taskdone:' + S.name;
  async function loadDone() {
    const l = (await DB.get(doneKey())) || [];
    return l.filter(x => Date.now() - x.at < 14 * 3600e3);
  }
  async function rememberDone(x) {
    const l = (await loadDone()).filter(y => y.id !== x.id);
    l.push(x);
    await DB.set(doneKey(), l);
  }

  function viewTaskDone(t) {
    const store = {};
    const missing = h('p', { class: 'missing' });
    const submit = h('button', { class: 'btn', onclick: async () => {
      submit.disabled = true;
      try {
        await waitUploads(store, submit);
        const d = completedTasks([t], store)[0];
        if (!d) throw new Error('Chụp ảnh kết quả hoặc ghi lý do không làm');
        submit.replaceChildren(h('span', { class: 'spin' }), 'đang gửi…');
        await api('completeTask', d);
        const ph = store['task:' + t.id];
        await rememberDone({ id: t.id, text: t.text, skip: d.skip || '', file: !d.skip && ph ? ph.file : null, at: Date.now() });
        S.info.pendingTasks = Math.max(0, (S.info.pendingTasks || 0) - 1);
        toast(d.skip ? 'Đã ghi: không làm việc này' : 'Đã báo xong. Ảnh sẽ tự vào báo cáo chốt ca.');
        viewHome();
      } catch (e) { toast(e.message, true); submit.textContent = 'Báo đã xong'; check(); }
    } }, 'Báo đã xong');
    const check = () => {
      const ok = completedTasks([t], store).length > 0 || hasPhoto(store['task:' + t.id]);
      submit.disabled = !ok;
      missing.textContent = ok ? '' : skipLacking([t], store).length
        ? 'ghi lý do không làm (ít nhất vài chữ)' : t.noPhoto ? 'bấm "Đã xong", hoặc "không làm việc này" và ghi lý do' : 'chụp ảnh kết quả, hoặc bấm "không làm việc này" và ghi lý do';
    };
    render(back(), h('h2', { class: 'title', text: 'Báo việc đã làm' }),
      h('p', { class: 'sub', text: 'Báo xong ở đây thì lúc chốt ca việc này và ảnh tự vào báo cáo, không cần báo lại.' }),
      taskList([t], store, check), missing, submit);
    check();
  }

  // ---------- báo cáo đầu ca ----------
  async function viewOpening() {
    if (!memo.get('tasks', 14 * 3600e3)) render(back(), h('h2', { class: 'title', text: 'Báo cáo đầu ca' }), spinner('Đang tải…'));
    let tasks = [];
    tasks = await getTasks();
    const areas = S.info.cfg.areas;
    const key = draftKey('dau-ca');
    const saved = (await DB.get(key)) || {};
    const store = saved.photos || {};
    const note = h('textarea', { placeholder: 'Ghi chú (không bắt buộc)', value: saved.note || '' });
    const missing = h('p', { class: 'missing' });
    const bar = draftBar(() => DB.set(key, { photos: store, note: note.value }));
    const save = () => DB.set(key, { photos: store, note: note.value }).then(r => { if (r !== undefined) bar.mark(); return r; });
    const check = () => {
      const lack = areas.filter(a => !hasPhoto(store[a])).map(a => 'ảnh ' + a);
      missing.textContent = lack.length ? `còn thiếu ${lack.length} mục: ${lack.join(', ')}` : '';
      submit.disabled = lack.length > 0;
      save();
    };
    note.addEventListener('input', save);
    const submit = h('button', { class: 'btn', onclick: async () => {
      submit.disabled = true;
      try {
        await waitUploads(store, submit);
        submit.replaceChildren(h('span', { class: 'spin' }), 'đang gửi…');
        const photos = Object.fromEntries(areas.map(a => [a, store[a].id]));
        const r = await api('submitOpening', { photos, completed: [], note: note.value });
        const files = areas.filter(a => store[a] && store[a].file).map(a => store[a].file);
        await DB.del(key);
        await saveShare(r, files, 'báo cáo đầu ca');
        viewShare(r, files);
      } catch (e) { toast(e.message, true); submit.textContent = 'Gửi báo cáo'; check(); }
    } }, 'Gửi báo cáo');
    render(back(), h('h2', { class: 'title', text: 'Báo cáo đầu ca' }),
      h('p', { class: 'sub', text: 'Chụp trực tiếp 7 khu vực sau khi mở quầy.' }),
      tasks.length ? [h('h3', { text: 'Ca trước bàn giao' }), taskInfo(tasks),
        h('p', { class: 'hint', text: 'Chỉ để biết, không cần làm ngay. Làm xong thì bấm vào việc đó ở trang chủ (việc trong ca) để báo.' })] : null,
      h('h3', { text: 'Ảnh khu vực' }),
      h('div', { class: 'photos' }, areas.map(a => photoSlot(store, a, a, { required: true, onChange: check }))),
      h('h3', { text: 'Ghi chú' }), note,
      missing, submit, bar);
    check();
  }

  // ---------- báo cáo chốt ca ----------
  // Bản chốt ca vừa gửi (giữ trên máy 24 giờ) để sửa lại và gửi lại.
  const sentKey = () => 'sent-closing:' + S.name;
  async function loadSentClosing() {
    const rec = await DB.get(sentKey());
    return rec && rec.id && Date.now() - rec.at < 24 * 3600e3 ? rec : null;
  }
  const editClosing = rec => viewClosing({ editOf: rec.id, rec });
  // Mỗi ngày 3 lần chốt (sáng · chiều · tối). Ai cũng chốt được; ca đang tới đã có người chốt thì báo, không mở form.
  const closingPlanRows = plan => h('ul', { class: 'card cplans' }, plan.map(p => h('li', { class: 'cplan' + (p.now ? ' me' : '') },
    h('b', { text: cap(p.key || '') }), h('span', { text: (p.names || []).map(firstName).join(', ') || 'chưa xếp lịch' }),
    h('small', { text: p.by ? 'đã chốt · ' + firstName(p.by) + (p.byAt ? ' ' + hm(new Date(p.byAt)) : '') : p.window || '' }))));
  const closingRule = () => { const c = S.info.cfg; return `Mỗi ngày 3 lần chốt: ca sáng gửi trước ${c.aft}, ca chiều ${c.aft}–${c.eve}, ca tối từ ${c.eve}. Một người trong ca gửi là cả ca được tính xong.`; };
  async function closingGate() {
    const plan = (S.info.summary && S.info.summary.today && S.info.summary.today.closing) || [];
    const cur = closingTarget().p;
    if (!cur || !cur.by) return false;
    const sent = await loadSentClosing();
    const mine = cur.by === S.name;
    render(back(), h('h2', { class: 'title', text: 'Báo cáo chốt ca' }),
      h('p', { class: 'sub', text: `Chốt ${cur.label} đã có báo cáo của ${mine ? 'bạn' : cur.by}${cur.byAt ? ' lúc ' + hm(new Date(cur.byAt)) : ''}. Mỗi ca chỉ chốt một lần.` }),
      closingPlanRows(plan),
      mine && sent ? h('button', { class: 'btn', onclick: () => editClosing(sent) }, 'Sửa báo cáo chốt ca đã gửi') : null,
      h('p', { class: 'hint', text: closingRule() }));
    return true;
  }
  // Bảng tra hạn sử dụng (tab MatHang) hiện dạng bảng nổi
  function openSheet(title, body) {
    let gone = false;
    const close = () => {
      if (gone) return; gone = true;
      ov.classList.remove('in');
      document.removeEventListener('keydown', onKey);
      setTimeout(() => ov.remove(), still() ? 0 : 300);
    };
    const onKey = e => { if (e.key === 'Escape') close(); };
    const panel = h('div', { class: 'msheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'msheet-head' }, h('h3', { text: title }),
        h('button', { class: 'x', type: 'button', 'aria-label': 'đóng', onclick: close }, ico('close'))),
      h('div', { class: 'msheet-body' }, body));
    const ov = h('div', { class: 'mover', onclick: e => { if (e.target === ov) close(); } }, panel);
    document.body.append(ov);
    requestAnimationFrame(() => requestAnimationFrame(() => ov.classList.add('in')));
    document.addEventListener('keydown', onKey);
    return close;
  }
  function showShelf() {
    const list = (S.info.cfg.shelf || []);
    openSheet('Bảng tra hạn sử dụng', list.length
      ? h('ul', { class: 'shelf' }, list.map(x => h('li', null, h('div', { class: 'top' }, h('b', { text: x.name }), h('span', { class: 'life', text: x.life || '' })),
          x.note ? h('small', { text: x.note }) : null)))
      : h('p', { class: 'hint', text: 'Chưa có bảng tra. Chủ quán điền số ngày dùng ở tab MatHang.' }));
  }
  const shelfLink = () => h('button', { type: 'button', class: 'linkbtn shelfbtn', onclick: showShelf }, 'Bảng tra hạn sử dụng');

  async function viewClosing(opt) {
    const ed = opt && opt.editOf ? opt : null;
    if (!ed && !(opt && opt.again) && await closingGate()) return;
    if (!ed && !memo.get('tasks', 14 * 3600e3)) render(back(), h('h2', { class: 'title', text: 'Báo cáo chốt ca' }), spinner('Đang tải…'));
    let tasks = [];
    // sửa: việc bàn giao đã báo xong giữ nguyên ở máy chủ, không báo lại
    tasks = ed ? [] : await getTasks();
    const earlier = ed ? [] : await loadDone();
    const c = S.info.cfg;
    const target = ed ? null : closingTarget();
    const shift = ed ? ed.rec.shift || closingTarget().key : target.key;
    const evening = shift === 'tối';
    const items = c.stock.filter(s => s.scope === 'cả hai' || (evening ? s.scope === 'tối' : s.scope === 'ngày'));
    const key = ed ? 'edit-closing:' + ed.editOf : draftKey('chot-ca');
    const saved = (await DB.get(key)) || (ed ? { F: JSON.parse(JSON.stringify(ed.rec.F || {})), photos: Object.assign({}, ed.rec.photos) } : {});
    const F = Object.assign({ money: {}, explains: [], reason: '', stock: {}, discards: [], expenses: [], others: [], handover: [{ text: '', to: [] }], incident: '', note: '' }, saved.F || {});
    if (!Array.isArray(F.discards)) F.discards = [];
    if (!Array.isArray(F.expenses)) F.expenses = [];
    // tóm tắt trang chủ có thể cũ: tải lại ngầm, ca này đã có người chốt thì báo ngay trên form
    const dupWarn = h('div');
    if (!ed) fresh('summary', {}, 'summary').then(sm => {
      if (!sm || !alive(dupWarn)) return;
      S.info.summary = sm; S.info.summaryAt = Date.now();
      const cur = ((sm.today && sm.today.closing) || [])[target.idx];
      if (!cur || !cur.by) return;
      if (cur) dupWarn.replaceChildren(h('div', { class: 'alert bad', style: 'margin-bottom:16px' },
        `Chốt ${cur.label} đã có báo cáo của ${cur.by === S.name ? 'bạn' : cur.by}${cur.byAt ? ' lúc ' + hm(new Date(cur.byAt)) : ''}. Mỗi ca chỉ chốt một lần, không cần gửi nữa.`));
    }).catch(() => {});
    const store = saved.photos || {};
    delete store['két tiền']; delete store['lịch sử ngân hàng']; delete store['phiếu chi']; // bản nháp từ bản cũ (v34: phiếu chi theo từng khoản)
    const bar = draftBar(() => DB.set(key, { F, photos: store }));
    const save = () => DB.set(key, { F, photos: store }).then(r => { if (r !== undefined) bar.mark(); return r; });

    // tiền
    const moneyField = (k, label, opt) => {
      const inp = h('input', { type: 'text', inputmode: 'numeric', class: 'money', autocomplete: 'off',
        placeholder: opt ? 'Không bắt buộc' : '0', value: F.money[k] !== undefined && F.money[k] !== '' ? money(F.money[k]).replace('đ', '') : '' });
      inp.addEventListener('input', () => {
        const digits = inp.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
        F.money[k] = digits === '' ? '' : Number(digits);
        inp.value = digits === '' ? '' : money(Number(digits)).replace('đ', '');
        update();
      });
      return [h('label', { class: 'f', text: label }), inp];
    };

    const cashBox = h('div', { class: 'cash' });
    const reasonWrap = h('div');
    const reason = h('textarea', { placeholder: 'Ví dụ: chưa rõ, đang xem lại camera', value: F.reason });
    reason.addEventListener('input', () => { F.reason = reason.value; update(); });

    // giải trình: nằm ngay trong ô lệch của từng loại tiền (TM / CK)
    // chiều mặc định của dòng giải trình mới: theo chiều đang lệch của loại tiền đó
    const curDir = kind => {
      const m = F.money;
      const d = kind === 'CK' ? (m.bank || 0) - (m.ipBank || 0) : (m.cash || 0) - (m.opening || 0) - (m.ipCash || 0) + spendTotal();
      return d > 0 ? 'thừa' : 'thiếu';
    };
    function exRow(e) {
      if (!e.dir) e.dir = curDir(e.kind);
      const segBtns = (list, get, set) => {
        const box = h('div', { class: 'seg' }, list.map(k => h('button', { type: 'button', class: get() === k ? 'on' : '',
          onclick: () => { set(k); [...box.children].forEach(b => b.classList.toggle('on', b.textContent === k)); paint(); update(); } }, k)));
        return box;
      };
      const dirSeg = segBtns(['thiếu', 'thừa'], () => e.dir, k => { e.dir = k; });
      const amt = h('input', { type: 'text', placeholder: '50k', value: e.raw, autocomplete: 'off' });
      const prev = h('div', { class: 'hint' });
      const rsn = h('input', { type: 'text', placeholder: 'Lý do, ví dụ: khách ship chưa chuyển khoản', value: e.reason, autocomplete: 'off' });
      const unk = h('button', { type: 'button', class: 'chip' + (e.unknown ? ' on' : ''), onclick: () => {
        e.unknown = !e.unknown; unk.classList.toggle('on', e.unknown); rsn.disabled = e.unknown;
        rsn.value = e.unknown ? 'chưa rõ nguyên nhân' : e.reason; update();
      } }, 'Chưa rõ nguyên nhân');
      if (e.unknown) { rsn.disabled = true; rsn.value = 'chưa rõ nguyên nhân'; }
      const paint = () => {
        const v = parseMoney(amt.value);
        amt.classList.toggle('invalid', !!amt.value.trim() && v === null);
        prev.textContent = !amt.value.trim() ? '' : v === null ? 'không hiểu số này'
          : `= ${e.kind === 'CK' ? 'chuyển khoản' : 'tiền mặt'} ${e.dir} ${money(v)}`;
        prev.className = 'hint' + (v === null && amt.value.trim() ? ' bad' : e.dir === 'thiếu' ? ' minus' : ' plus');
      };
      amt.addEventListener('input', () => { e.raw = amt.value; paint(); update(); });
      rsn.addEventListener('input', () => { e.reason = rsn.value; update(); });
      paint();
      const row = h('div', { class: 'exrow' },
        h('div', { class: 'row' }, dirSeg, h('div', { class: 'grow' }, amt),
          h('button', { class: 'x', type: 'button', 'aria-label': 'xoá dòng', onclick: () => { F.explains.splice(F.explains.indexOf(e), 1); drawEx(); update(); } }, ico('close'))),
        prev, h('div', { style: 'margin-top:6px' }, rsn), h('div', { class: 'chips', style: 'margin-top:6px' }, unk));
      row.focusAmount = () => amt.focus();
      row.focusReason = () => rsn.focus();
      return row;
    }

    // mỗi loại tiền một ô cố định; chỉ phần số được vẽ lại khi gõ, ô nhập giải trình giữ nguyên
    const mkBlock = (kind, label) => {
      const b = { kind, label, sum: h('div'), rows: h('div', { class: 'exrows' }), rest: h('div') };
      b.add = h('button', { class: 'add exadd', type: 'button', onclick: () => {
        const cc = cashCalc();
        const left = cc ? (kind === 'CK' ? cc.uB : cc.uC) : 0;
        const e = { kind, dir: left > 0 ? 'thừa' : 'thiếu', raw: left ? money(Math.abs(left)).replace('đ', '') : '', reason: '', unknown: false };
        F.explains.push(e); drawEx(); update();
        const el = b.rows.lastElementChild;
        if (el) (e.raw ? el.focusReason : el.focusAmount)();
      } });
      b.el = h('div', { class: 'cblock' }, b.sum, b.rows, b.add, b.rest);
      return b;
    };
    const blockC = mkBlock('TM', 'Tiền mặt trong két'), blockB = mkBlock('CK', 'Chuyển khoản');
    const cashHint = h('div', { class: 'hint' }), cashWarn = h('div');
    function drawEx() {
      [blockC, blockB].forEach(b => b.rows.replaceChildren(...F.explains.filter(e => (e.kind === 'CK') === (b.kind === 'CK')).map(exRow)));
    }
    cashBox.append(cashHint, blockC.el, blockB.el, cashWarn);

    function cashCalc() {
      const m = F.money;
      const filled = ['ipCash', 'ipBank', 'opening', 'cash', 'bank'].every(k => m[k] !== undefined && m[k] !== '');
      if (!filled) return null;
      let exC = 0, exB = 0, unkC = 0, unkB = 0, bad = false;
      F.explains.forEach(e => {
        if (!String(e.raw || '').trim()) return;
        const v = parseMoney(e.raw);
        if (v === null) { bad = true; return; }
        const sv = (e.dir === 'thừa' ? 1 : -1) * v;
        if (e.kind === 'CK') exB += sv; else exC += sv;
        if (e.unknown) { if (e.kind === 'CK') unkB += sv; else unkC += sv; }
      });
      // két phải có = đầu ca + tiền mặt iPOS − tiền đã chi từ két
      const dC = m.cash - m.opening - m.ipCash + spendTotal(), dB = m.bank - m.ipBank;
      const uC = dC - exC, uB = dB - exB;
      const note = c.th.note;
      // phần "chưa rõ nguyên nhân" (hoặc chưa khai) dùng cho cảnh báo
      const kC = uC + unkC, kB = uB + unkB;
      const misKey = Math.abs(kC) > note && Math.abs(kB) > note && (kC > 0) !== (kB > 0) && Math.abs(kC + kB) <= note;
      return { dC, dB, exC, exB, uC, uB, bad, misKey, needReason: false, over: kC < -c.th.alert };
    }

    // chi tiền mặt từ két: mỗi khoản một dòng (chi việc gì, nhóm, số tiền). Két phải có = đầu ca + TM iPOS − tổng chi.
    const groupsX = c.expenseGroups && c.expenseGroups.length ? c.expenseGroups : ['Khác'];
    const spendWrap = h('div'), spendSum = h('div', { class: 'hint spendsum' });
    function spendTotal() { return F.expenses.reduce((s, x) => s + (Number(x.amount) || 0), 0); }
    const spendStarted = x => !!(String(x.name || '').trim() || x.amount || store[x.k]);
    function drawSpend() {
      spendWrap.replaceChildren(...F.expenses.map((x, idx) => {
        if (!groupsX.includes(x.group)) x.group = groupsX[0];
        x.k = x.k || 'spend:' + Date.now() + ':' + idx;
        const note = h('input', { type: 'text', autocomplete: 'off', value: x.note || '', placeholder: 'Ghi chú (không bắt buộc), ví dụ: mua ở đâu, cho món gì', 'aria-label': 'ghi chú khoản chi' });
        note.addEventListener('input', () => { x.note = note.value; save(); });
        const name = h('input', { type: 'text', autocomplete: 'off', value: x.name || '', placeholder: 'Chi cho việc gì, ví dụ: mua đá', 'aria-label': 'khoản chi' });
        name.addEventListener('input', () => { x.name = name.value; update(); });
        const amt = h('input', { type: 'text', inputmode: 'numeric', class: 'money', autocomplete: 'off', placeholder: 'Số tiền',
          value: x.amount ? money(x.amount).replace('đ', '') : '', 'aria-label': 'số tiền chi' });
        amt.addEventListener('input', () => {
          const dg = amt.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
          x.amount = dg === '' ? '' : Number(dg);
          amt.value = dg === '' ? '' : money(Number(dg)).replace('đ', '');
          update();
        });
        const sel = h('select', { 'aria-label': 'nhóm chi' }, groupsX.map(g => h('option', { value: g }, g)));
        sel.value = x.group;
        sel.addEventListener('change', () => { x.group = sel.value; save(); });
        return h('div', { class: 'card spend' },
          h('div', { class: 'row' }, h('div', { class: 'grow' }, name),
            h('button', { class: 'x', type: 'button', 'aria-label': 'xoá khoản chi', onclick: () => { delete store[x.k]; F.expenses.splice(F.expenses.indexOf(x), 1); drawSpend(); update(); } }, ico('close'))),
          h('div', { class: 'row spendrow' }, h('div', { class: 'grow' }, sel), h('div', { class: 'grow' }, amt)),
          note,
          h('div', { class: 'photos', style: 'margin-top:10px' }, photoSlot(store, x.k, 'phiếu chi / hoá đơn', { required: true, onChange: update })));
      }));
    }

    // tồn: đơn vị theo Sheet (MatHang), nhân viên không đổi; số lẻ dùng dấu chấm
    const numIn = v => {
      let x = String(v === undefined || v === null ? '' : v).replace(',', '.').replace(/[^\d.]/g, '');
      const k = x.indexOf('.');
      if (k >= 0) x = x.slice(0, k + 1) + x.slice(k + 1).replace(/\./g, '');
      return x.replace(/^0+(?=\d)/, '');
    };
    const unitTag = u => u ? h('span', { class: 'unit', text: u }) : null;
    const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    // hạn dùng (không bắt buộc, mặt hàng chưa có "số ngày dùng" trong MatHang): ca tối hiện sẵn ô ngày; ca trong ngày bấm "+ hạn dùng" mới hiện
    const early = !evening && !!F.early;
    const showDates = evening || early;
    const expField = (get, set, name) => {
      const inp = h('input', { type: 'date', class: 'exp', value: get() || '', 'aria-label': 'hạn sử dụng ' + name });
      const paintExp = () => inp.classList.toggle('past', !!inp.value && inp.value < ymd(now()));
      inp.addEventListener('change', () => { set(inp.value); paintExp(); save(); });
      paintExp();
      const wrap = h('label', { class: 'expbox', hidden: !showDates && !get() }, h('span', { text: 'Hạn dùng' }), inp);
      // nút "+ hạn dùng" nằm dưới tên món để các ô số luôn thẳng hàng
      const chip = showDates || get() ? null : h('button', { type: 'button', class: 'linkbtn expchip', onclick: () => { chip.remove(); wrap.hidden = false; } }, '+ hạn dùng');
      return { chip, wrap };
    };
    // v35 · định mức của ngày bán kế tiếp (ca tối / đóng cửa sớm: ngày mai) và hạn dùng tính từ ngày làm (tab MatHang)
    const rules = c.rules || {};
    const ruleOf = name => rules[String(name).toLowerCase()] || null;
    const d0 = new Date(now().getTime() - (now().getHours() < 6 ? 86400000 : 0)); d0.setHours(0, 0, 0, 0);
    const sellDay = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + (showDates ? 1 : 0));
    const weekend = sellDay.getDay() === 0 || sellDay.getDay() === 6;
    const parOf = name => { const r = ruleOf(name); if (!r) return null; const p = weekend ? r.we : r.wk; return p === null || p === undefined ? null : p; };
    const hasPar = items.concat(showDates ? (c.evening || []) : []).some(it => parOf(it.name) !== null);
    const parHint = hasPar ? `Định mức theo ${showDates ? 'ngày mai' : 'hôm nay'} (${WD[sellDay.getDay()].toLowerCase()}, ${weekend ? 'cuối tuần' : 'ngày thường'}).` : '';
    const ymdAdd = (v, n) => { const p = v.split('-'); return ymd(new Date(+p[0], p[1] - 1, +p[2] + n)); };
    const dayDiff = (a, b) => { const pa = a.split('-'), pb = b.split('-'); return Math.round((new Date(+pa[0], pa[1] - 1, +pa[2]) - new Date(+pb[0], pb[1] - 1, +pb[2])) / 86400000); };
    const dmy = v => { const p = String(v || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] : ''; };
    // hạn của một mặt hàng: tính từ ngày làm khi MatHang có số ngày dùng, không thì lấy hạn ghi tay
    const expOf = (name, st) => { const r = ruleOf(name); return r && r.days && st.mfg ? ymdAdd(st.mfg, r.days) : st.exp || ''; };
    // quá hạn (hạn ≤ hôm nay) · sắp hết: hàng dùng trên 3 ngày báo khi còn ≤ 2 ngày, hàng hạn ngắn chỉ báo ngày cuối
    const expState = (name, st) => {
      const exp = expOf(name, st);
      if (!exp) return null;
      const left = dayDiff(exp, ymd(now())), r = ruleOf(name);
      if (left <= 0) return { exp, left, kind: 'bad', text: left === 0 ? 'hết hạn hôm nay' : `quá hạn ${-left} ngày` };
      const long = r && r.days ? r.days > 3 : left > 3;
      if (long ? left <= 2 : left === 1) return { exp, left, kind: 'near', text: (left === 1 ? 'hết hạn ngày mai' : `còn ${left} ngày`) + ' · đẩy bán' };
      return { exp, left, kind: 'ok', text: '' };
    };
    const underOf = (name, left) => { const p = parOf(name); return p !== null && left !== '' && left !== '.' && Number(left) < p; };
    const fmtQ = n => String(Math.round(n * 100) / 100);
    const WHY_STOCK = ['Hết nguyên liệu', 'Không kịp làm', 'Cần đặt thêm'];
    F.pushSell = Array.isArray(F.pushSell) ? F.pushSell : [];
    const stockRefs = [];
    // một dòng tồn. kind 's' = tồn nhanh (làm thêm hoặc lý do), 'e' = nguyên liệu ca tối / kiểm kê (chỉ lý do)
    const stockRow = (it, st, kind, onLeft) => {
      const r = ruleOf(it.name), p = parOf(it.name), unit = it.unit || '';
      const inp = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: st.left, 'aria-label': 'còn lại ' + it.name + (unit ? ' (' + unit + ')' : '') });
      inp.addEventListener('input', () => { st.left = numIn(inp.value); inp.value = st.left; if (onLeft) onLeft(st.left); paint(); update(); });
      const fl = h('div', { class: 'fl' });
      const rin = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0', autocomplete: 'off', value: st.refill || '', style: 'width:84px;text-align:right;padding:10px' });
      rin.addEventListener('input', () => { st.refill = numIn(rin.value); rin.value = st.refill; update(); });
      const refBox = h('div', { class: 'refill' }, h('span', { class: 'par', style: 'flex:1', text: kind === 's' && !underOf(it.name, st.left) ? 'Đã làm mới' : 'Đã làm thêm' }), rin, unitTag(unit) || h('span', { class: 'unit' }));
      const whyTa = h('textarea', { placeholder: kind === 's' ? 'Lý do không làm thêm, ví dụ: hết whipping cream' : 'Lý do dưới định mức, ví dụ: chưa tới hàng', value: st.why || '' });
      whyTa.addEventListener('input', () => { st.why = whyTa.value; drawWhy(); update(); });
      const whyChips = h('div', { class: 'chips', style: 'margin:0 0 8px' });
      const drawWhy = () => whyChips.replaceChildren(...WHY_STOCK.map(w => h('button', { type: 'button', class: 'chip sm' + (st.why === w ? ' on' : ''),
        onclick: () => { st.why = st.why === w ? '' : w; whyTa.value = st.why; drawWhy(); update(); } }, w)));
      drawWhy();
      const whyBox = h('div', { class: 'why' }, whyChips, whyTa);
      // ngày làm / ngày mở (mặt hàng có số ngày dùng) hoặc hạn dùng ghi tay
      let dateBox, chip = null;
      const calc = h('span', { class: 'calc' });
      if (r && r.days) {
        const di = h('input', { type: 'date', class: 'dt', value: st.mfg || '', max: ymd(now()), 'aria-label': (r.from === 'ngày mở' ? 'ngày mở ' : 'ngày làm ') + it.name });
        di.addEventListener('change', () => { st.mfg = di.value; paint(); update(); });
        dateBox = h('div', { class: 'mfg', hidden: !showDates && !st.mfg }, h('span', { text: r.from === 'ngày mở' ? 'Ngày mở' : 'Ngày làm' }), di, calc);
        dateBox.input = di;
        chip = showDates || st.mfg ? null : h('button', { type: 'button', class: 'linkbtn expchip', onclick: () => { chip.remove(); dateBox.hidden = false; } }, r.from === 'ngày mở' ? '+ ngày mở' : '+ ngày làm');
      } else {
        const ex = expField(() => st.exp, v => { st.exp = v; paint(); update(); }, it.name);
        dateBox = ex.wrap; chip = ex.chip;
      }
      const acts = h('div', { style: 'flex-basis:100%' });
      const row = h('div', { class: 'stock' },
        h('div', { class: 'name' }, h('span', { text: it.name }), p !== null ? h('span', { class: 'par', text: `định mức ${fmtQ(p)}${unit ? ' ' + unit : ''}` }) : '', chip),
        h('div', { class: 'mlbox' }, inp, unitTag(unit) || h('span', { class: 'unit' })),
        fl, refBox, whyBox, dateBox, acts);
      function paint() {
        const under = underOf(it.name, st.left);
        row.classList.toggle('under', under);
        if (p === null || st.left === '' || st.left === '.') { fl.hidden = true; }
        else if (under) {
          fl.hidden = false; fl.className = 'fl warn';
          fl.replaceChildren(`Dưới định mức ${fmtQ(p - Number(st.left))}${unit ? ' ' + unit : ''}`,
            kind === 's' ? h('button', { type: 'button', class: 'linkbtn', onclick: () => { st.whyOn = !st.whyOn; if (st.whyOn) { st.refill = ''; rin.value = ''; } else { st.why = ''; whyTa.value = ''; drawWhy(); } paint(); update(); } },
              st.whyOn ? 'Có làm thêm' : 'Không làm') : '');
        } else { fl.hidden = false; fl.className = 'fl ok'; fl.replaceChildren('Đủ định mức'); }
        // tồn nhanh: dưới định mức → ô "đã làm thêm" (hoặc lý do); ca tối vẫn ghi được "đã làm mới" như cũ
        refBox.hidden = kind !== 's' || (under ? !!st.whyOn : !(evening && st.on));
        refBox.firstChild.textContent = under ? 'Đã làm thêm' : 'Đã làm mới';
        whyBox.hidden = !under || (kind === 's' && !st.whyOn);
        const es = expState(it.name, st);
        const expTxt = es ? [h('span', null, 'hết hạn ', h('b', { text: dmy(es.exp) }))].concat(es.text ? [h('span', { class: 'pill warn', text: es.text })] : []) : [];
        if (r && r.days) {
          calc.replaceChildren(...[].concat(expTxt));
          if (dateBox.input) dateBox.input.style.cssText = es && es.kind === 'bad' ? 'border-color:var(--warn);color:var(--warn);background:var(--warn-bg)' : '';
        }
        const already = F.discards.some(d => d.name === it.name && /hết hạn/i.test(d.reason || ''));
        const sold = F.pushSell.some(x => x.item === it.name);
        acts.replaceChildren(
          es && es.kind === 'bad' && !(r && r.days) ? h('div', { class: 'fl warn' }, h('span', { class: 'pill warn', text: es.text })) : '',
          es && es.kind === 'bad' ? (already ? h('p', { class: 'hint', text: 'Đã thêm vào mục Hủy.' }) : h('button', { type: 'button', class: 'btn sm no', onclick: () => {
            F.discards.push({ kind: 'nvl', name: it.name, qty: st.left && st.left !== '.' ? st.left : '', unit, reason: 'Hết hạn' });
            drawHuy(); update(); paint(); toast('Đã thêm ' + it.name + ' vào mục Hủy, kiểm tra số lượng hủy');
          } }, 'Đưa vào mục Hủy')) : '',
          es && es.kind === 'near' && !(r && r.days) ? h('div', { class: 'fl warn' }, h('span', { class: 'pill warn', text: es.text })) : '',
          es && es.kind === 'near' ? (sold ? h('p', { class: 'hint', text: 'Đã bàn giao đẩy bán.' })
            : h('button', { type: 'button', class: 'btn sm ghost', onclick: () => openPushSell(it, st, es, paint) }, 'Bàn giao đẩy bán')) : '');
        acts.hidden = !acts.childNodes.length;
      }
      if (kind === 's' && evening) {
        const chipOn = h('button', { type: 'button', class: 'chip' + (st.on ? ' on' : ''), onclick: () => {
          st.on = !st.on; chipOn.classList.toggle('on', st.on); if (!st.on && !underOf(it.name, st.left)) { st.refill = ''; rin.value = ''; } paint(); save();
        } }, 'Đã làm mới');
        row.insertBefore(chipOn, refBox);
      }
      row.paint = paint;
      stockRefs.push(row);
      paint();
      return row;
    };
    const nameCol = (text, ex) => h('div', { class: 'name' }, h('span', { text }), ex.chip);
    const stockWrap = h('div', null, items.map(it => {
      const st = F.stock[it.name] = F.stock[it.name] || { left: '', refill: '', on: false };
      return stockRow(it, st, 's');
    }));

    // ca tối (hoặc hôm nay đóng cửa sớm): kiểm nguyên liệu chi tiết, chia theo nhóm (chủ quán sửa danh sách ở tab MatHang)
    const evItems = showDates ? (c.evening || []) : [];
    F.evening = F.evening || {};
    F.evExp = F.evExp || {};
    F.evMeta = F.evMeta || {};
    const evWrap = h('div');
    if (evItems.length) {
      const groups = [...new Set(evItems.map(it => it.group))];
      groups.forEach(g => {
        evWrap.append(h('div', { class: 'evgroup', text: g }));
        evItems.filter(it => it.group === g).forEach(it => {
          if (F.evening[it.name] === undefined) F.evening[it.name] = '';
          const st = F.evMeta[it.name] = F.evMeta[it.name] || {};
          st.left = F.evening[it.name];
          st.exp = F.evExp[it.name] || st.exp || '';
          evWrap.append(stockRow(it, st, 'e', v => { F.evening[it.name] = v; }));
        });
      });
    }
    const syncEvExp = () => evItems.forEach(it => { const st = F.evMeta[it.name] || {}; F.evExp[it.name] = st.exp || ''; });

    // bàn giao đẩy bán: chọn món ưu tiên giới thiệu (MatHang, cột Món dùng) và người nhận (cả ca sau / chọn người)
    const sellWrap = h('div');
    function drawSell() {
      sellWrap.replaceChildren(...F.pushSell.map(x => h('div', { class: 'card', style: 'margin:8px 0' },
        h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { text: sellText(x) }),
          h('div', { class: 'meta', text: (x.to.length ? 'cho ' + x.to.map(firstName).join(', ') : 'cho cả ca sau') + ' · ca sau chỉ cần bấm "Đã xong"' })),
          h('button', { class: 'x', type: 'button', 'aria-label': 'xoá', onclick: () => { F.pushSell.splice(F.pushSell.indexOf(x), 1); drawSell(); stockRefs.forEach(r => r.paint()); save(); } }, ico('close'))))));
    }
    const sellText = x => `Đẩy bán ${x.item.toLocaleLowerCase('vi')} (hết hạn ${dmy(x.exp)})${x.dishes.length ? ' · ưu tiên: ' + x.dishes.join(', ') : ''}`;
    function openPushSell(it, st, es, repaint) {
      const r = ruleOf(it.name);
      const dishes = (r && r.dishes) || [];
      const pick = { dishes: dishes.slice(0, 2), mode: 'all', to: [] };
      const dWrap = h('div', { class: 'chips', style: 'margin-top:0' });
      const wWrap = h('div', { class: 'chips', style: 'margin-top:0' });
      const pWrap = h('div', { class: 'chips' });
      const draw = () => {
        dWrap.replaceChildren(...(dishes.length ? dishes.map(d => h('button', { type: 'button', class: 'chip' + (pick.dishes.includes(d) ? ' on' : ''),
          onclick: () => { pick.dishes = pick.dishes.includes(d) ? pick.dishes.filter(x => x !== d) : pick.dishes.concat(d); draw(); } }, d))
          : [h('p', { class: 'hint', text: 'Chưa có món nào dùng nguyên liệu này. Chủ quán điền cột Món dùng ở tab MatHang.' })]));
        wWrap.replaceChildren(h('button', { type: 'button', class: 'chip' + (pick.mode === 'all' ? ' on' : ''), onclick: () => { pick.mode = 'all'; pick.to = []; draw(); } }, 'Cả ca sau'),
          h('button', { type: 'button', class: 'chip' + (pick.mode === 'pick' ? ' on' : ''), onclick: () => { pick.mode = 'pick'; draw(); } }, 'Chọn người'));
        pWrap.hidden = pick.mode !== 'pick';
        pWrap.replaceChildren(...staffNames.filter(n => n !== S.name).map(n => h('button', { type: 'button', class: 'chip' + (pick.to.includes(n) ? ' on' : ''),
          onclick: () => { pick.to = pick.to.includes(n) ? pick.to.filter(x => x !== n) : pick.to.concat(n); draw(); } }, firstName(n))));
        go.disabled = pick.mode === 'pick' && !pick.to.length;
      };
      const go = h('button', { class: 'btn', onclick: () => {
        F.pushSell.push({ item: it.name, exp: es.exp, dishes: pick.dishes.slice(), to: pick.mode === 'pick' ? pick.to.slice() : [] });
        drawSell(); repaint(); save(); close(); toast('Đã thêm việc đẩy bán vào phần giao việc cho ca sau');
      } }, 'Bàn giao');
      const close = openSheet('Bàn giao đẩy bán', h('div', null,
        h('p', { class: 'hint', style: 'margin-top:0', text: `${it.name}${st.left !== '' ? ' · còn ' + st.left + (it.unit ? ' ' + it.unit : '') : ''} · hết hạn ${dmy(es.exp)}` }),
        h('label', { class: 'f', text: 'Ưu tiên giới thiệu các món' }), dWrap,
        h('label', { class: 'f', text: 'Giao cho' }), wWrap, pWrap, go));
      draw();
    }
    // hôm nay đóng cửa sớm: bật tay ở ca trong ngày → thêm phần kiểm kê nguyên liệu của ca tối
    const swEarly = h('span', { class: 'sw' + (early ? ' on' : ''), role: 'switch', 'aria-checked': String(early) });
    const earlyRow = evening || ed ? '' : h('label', { class: 'swrow', style: 'margin-top:0', onclick: e => {
      e.preventDefault(); F.early = !early; save().then(() => viewClosing(Object.assign({}, opt || {}, { again: true })));
    } }, h('span', null, 'Hôm nay đóng cửa sớm', h('small', { text: 'Bật thì làm luôn phần kiểm kê nguyên liệu bên dưới' })), swEarly);

    // hủy: mỗi mục là 1 box, chọn Nguyên vật liệu hoặc Công cụ dụng cụ (cái); không có thì bỏ trống.
    // Nguyên liệu trùng tên món trong Sheet thì lấy đúng đơn vị của món đó, không thì chọn trong các đơn vị có ở Sheet.
    const knownUnit = nm => {
      const k = String(nm || '').trim().toLowerCase();
      const hit = (c.stock || []).concat(c.evening || []).find(s => s.name.toLowerCase() === k && s.unit);
      return hit ? hit.unit : '';
    };
    const unitOpts = c.units && c.units.length ? c.units : ['ml', 'g'];
    const HUY_REASONS = { nvl: ['Hết hạn', 'Hỏng / ôi', 'Pha lỗi', 'Đổ, rơi'], ccdc: ['Vỡ', 'Hỏng', 'Mất'] };
    const nvlNames = [...new Set(items.map(it => it.name).concat((c.evening || []).map(it => it.name)))];
    const huyList = h('datalist', { id: 'huy-nvl' }, nvlNames.map(n => h('option', { value: n })));
    const huyWrap = h('div');
    const huyStarted = d => !!(String(d.name || '').trim() || String(d.qty || '').trim() || String(d.reason || '').trim() || store[d.k]);
    function drawHuy() {
      huyWrap.replaceChildren(huyList, ...F.discards.map((d, idx) => {
        d.k = d.k || 'huy:' + Date.now() + ':' + idx;
        d.kind = d.kind === 'ccdc' ? 'ccdc' : 'nvl';
        const tool = d.kind === 'ccdc';
        const kindSeg = h('div', { class: 'seg huykind' }, [['nvl', 'Nguyên vật liệu'], ['ccdc', 'Công cụ dụng cụ']].map(([k, t]) =>
          h('button', { type: 'button', class: d.kind === k ? 'on' : '', 'aria-pressed': d.kind === k ? 'true' : 'false',
            onclick: () => { if (d.kind === k) return; d.kind = k; d.reason = ''; drawHuy(); update(); } }, t)));
        const name = h('input', { type: 'text', autocomplete: 'off', value: d.name || '', placeholder: tool ? 'Ví dụ: ly thuỷ tinh 350ml' : 'Ví dụ: sữa tươi',
          'aria-label': 'tên ' + (tool ? 'dụng cụ' : 'nguyên liệu'), list: tool ? null : 'huy-nvl' });
        const unitBox = h('span', { class: 'ubox' });
        let shownKu = null;
        const drawUnit = () => {
          if (tool) { unitBox.replaceChildren(unitTag('cái')); return; }
          const ku = knownUnit(d.name);
          if (ku === shownKu && unitBox.childElementCount) return;
          shownKu = ku;
          if (ku) { d.unit = ku; unitBox.replaceChildren(unitTag(ku)); return; }
          if (!unitOpts.includes(d.unit)) d.unit = unitOpts[0];
          const sel = h('select', { class: 'usel', 'aria-label': 'đơn vị' }, unitOpts.map(u => h('option', { value: u }, u)));
          sel.value = d.unit;
          sel.addEventListener('change', () => { d.unit = sel.value; save(); });
          unitBox.replaceChildren(sel);
        };
        drawUnit();
        name.addEventListener('input', () => { d.name = name.value; drawUnit(); update(); });
        const qty = h('input', { type: 'text', inputmode: tool ? 'numeric' : 'decimal', autocomplete: 'off', value: d.qty || '', 'aria-label': 'số lượng hủy' });
        qty.addEventListener('input', () => {
          let v = qty.value.replace(',', '.').replace(tool ? /\D/g : /[^\d.]/g, '');
          const p = v.indexOf('.'); if (p >= 0) v = v.slice(0, p + 1) + v.slice(p + 1).replace(/\./g, '');
          d.qty = v; qty.value = v; update();
        });
        const reason = h('input', { type: 'text', autocomplete: 'off', value: d.reason || '', placeholder: 'Lý do', 'aria-label': 'lý do hủy' });
        reason.addEventListener('input', () => { d.reason = reason.value; drawChips(); update(); });
        const chips = h('div', { class: 'chips' });
        const drawChips = () => chips.replaceChildren(...HUY_REASONS[d.kind].map(r => h('button', { type: 'button', class: 'chip' + (d.reason === r ? ' on' : ''),
          onclick: () => { d.reason = r; reason.value = r; drawChips(); update(); } }, r)));
        drawChips();
        return h('div', { class: 'card huy' + (tool ? ' tool' : '') },
          h('div', { class: 'row' }, kindSeg, h('div', { class: 'grow' }),
            h('button', { class: 'x', type: 'button', 'aria-label': 'xoá mục hủy', onclick: () => { delete store[d.k]; F.discards.splice(F.discards.indexOf(d), 1); drawHuy(); update(); } }, ico('close'))),
          h('div', { class: 'stock' }, h('div', { class: 'name' }, name), h('div', { class: 'mlbox' }, qty, unitBox)),
          h('div', { style: 'margin-top:10px' }, reason), chips,
          h('div', { class: 'photos', style: 'margin-top:10px' }, photoSlot(store, d.k, 'ảnh (không bắt buộc)', { onChange: update })));
      }));
    }

    // việc khác (tự điền) và giao ca sau
    const othersWrap = h('div');
    function drawOthers() {
      othersWrap.replaceChildren(...F.others.map((o, idx) => {
        o.k = o.k || 'other:' + Date.now() + ':' + idx;
        const inp = h('input', { type: 'text', placeholder: 'Việc đã làm', value: o.text });
        inp.addEventListener('input', () => { o.text = inp.value; save(); });
        return h('div', { class: 'card' },
          h('div', { class: 'row' }, h('div', { class: 'grow' }, inp),
            h('button', { class: 'x', type: 'button', 'aria-label': 'xoá', onclick: () => { delete store[o.k]; F.others.splice(F.others.indexOf(o), 1); drawOthers(); update(); } }, ico('close'))),
          h('div', { class: 'photos', style: 'margin-top:10px' }, photoSlot(store, o.k, 'việc khác (ảnh không bắt buộc)', { onChange: update })));
      }));
    }
    const handWrap = h('div');
    const staffNames = S.info.staff || [];
    function drawHand() {
      handWrap.replaceChildren(...F.handover.map(t => {
        const inp = h('input', { type: 'text', placeholder: 'Ví dụ: nấu 2 nồi trân châu', value: t.text });
        inp.addEventListener('input', () => { t.text = inp.value; save(); });
        t.to = Array.isArray(t.to) ? t.to.filter(n => staffNames.includes(n)) : [];
        const who = h('div', { class: 'chips' });
        const drawWho = () => who.replaceChildren(
          h('span', { class: 'hint', text: 'Giao cho:' }),
          ...staffNames.filter(n => n !== S.name).map(n => h('button', { type: 'button', class: 'chip' + (t.to.includes(n) ? ' on' : ''),
            'aria-pressed': t.to.includes(n) ? 'true' : 'false',
            onclick: () => { t.to = t.to.includes(n) ? t.to.filter(x => x !== n) : t.to.concat(n); drawWho(); save(); } }, firstName(n))),
          h('span', { class: 'hint', text: t.to.length ? '(chỉ người được chọn thấy việc này)' : '(chưa chọn ai = người ca sau thấy, người cùng ca không thấy)' }));
        drawWho();
        return h('div', { class: 'card', style: 'margin:8px 0' },
          h('div', { class: 'row' }, h('div', { class: 'grow' }, inp),
            h('button', { class: 'x', type: 'button', 'aria-label': 'xoá', onclick: () => { F.handover.splice(F.handover.indexOf(t), 1); drawHand(); save(); } }, ico('close'))),
          who);
      }));
    }

    const incident = h('textarea', { placeholder: 'Không có thì để trống', value: F.incident });
    incident.addEventListener('input', () => { F.incident = incident.value; save(); });
    const note = h('textarea', { placeholder: 'Không bắt buộc', value: F.note });
    note.addEventListener('input', () => { F.note = note.value; save(); });

    const moneyPhotos = ['phiếu chốt ca iPOS'];
    const missing = h('div', { class: 'missing' });
    const submit = h('button', { class: 'btn', onclick: send }, 'Gửi báo cáo');

    function lacking() {
      const out = [];
      const m = F.money;
      const ml = { ipRevenue: 'doanh thu iPOS', ipCash: 'tiền mặt iPOS', ipBank: 'chuyển khoản iPOS', opening: 'tiền mặt đầu ca', cash: 'tiền mặt đếm', bank: 'chuyển khoản ngân hàng' };
      Object.entries(ml).forEach(([k, l]) => { if (m[k] === undefined || m[k] === '') out.push(l); });
      const cc = cashCalc();
      if (cc && cc.bad) out.push('giải trình có số tiền không hiểu');
      if (F.explains.some(e => String(e.raw || '').trim() && !e.unknown && !String(e.reason || '').trim())) out.push('lý do của giải trình');
      if (cc && cc.uC) out.push('giải trình tiền mặt (còn ' + diffText(cc.uC) + ')');
      if (cc && cc.uB) out.push('giải trình chuyển khoản (còn ' + diffText(cc.uB) + ')');
      moneyPhotos.concat(c.areas).forEach(a => { if (!hasPhoto(store[a])) out.push('ảnh ' + a); });
      F.expenses.filter(spendStarted).forEach(x => {
        const nm = String(x.name || '').trim();
        if (!nm) out.push('khoản chi ' + (x.amount ? money(x.amount) : '') + ' chi cho việc gì');
        if (!(Number(x.amount) > 0)) out.push('số tiền chi ' + (nm || ''));
        if (!hasPhoto(store[x.k])) out.push('ảnh phiếu chi ' + (nm || ''));
      });
      items.forEach(it => {
        const st = F.stock[it.name];
        if (st.left === '' || st.left === '.') out.push('tồn ' + it.name);
        else if (underOf(it.name, st.left) && !(Number(st.refill) > 0) && String(st.why || '').trim().length < 3) out.push((st.whyOn ? 'lý do không làm thêm ' : 'lượng làm thêm ') + it.name);
      });
      evItems.forEach(it => {
        if (!String(F.evening[it.name] || '').length || F.evening[it.name] === '.') out.push(it.name);
        else if (underOf(it.name, F.evening[it.name]) && String((F.evMeta[it.name] || {}).why || '').trim().length < 3) out.push('lý do dưới định mức ' + it.name);
      });
      F.discards.filter(huyStarted).forEach(d => {
        const nm = String(d.name || '').trim() || (d.kind === 'ccdc' ? 'dụng cụ' : 'nguyên liệu');
        if (!String(d.name || '').trim()) out.push('tên mục hủy');
        if (!(Number(d.qty) > 0)) out.push('số lượng hủy ' + nm);
        if (!String(d.reason || '').trim()) out.push('lý do hủy ' + nm);
      });
      return out.concat(skipLacking(tasks, store));
    }

    function update() {
      const sp = spendTotal();
      spendSum.replaceChildren(...(sp ? ['Tổng chi ', h('b', { class: 'num', text: money(sp) }), ' · đã trừ vào tiền phải có trong két'] : ['Không chi gì thì bỏ qua.']));
      const cc = cashCalc();
      cashHint.textContent = cc ? '' : 'Điền đủ các ô tiền mặt (kể cả đầu ca) và chuyển khoản để xem chênh lệch.';
      blockC.el.hidden = blockB.el.hidden = !cc;
      if (cc) {
        const m = F.money;
        const paintBlock = (b, d, ex, u, detail) => {
          const has = b.rows.children.length > 0;
          b.sum.replaceChildren(
            h('div', { class: 'cline' }, h('span', { text: b.label }),
              h('strong', { class: !d ? 'ok' : d < 0 ? 'minus' : 'plus', text: !d ? 'khớp' : diffText(d) })),
            h('div', { class: 'hint' }, em(detail)));
          // chỉ hiện chỗ giải trình khi đang lệch (hoặc đã có dòng giải trình)
          b.rows.hidden = !d && !has;
          b.add.hidden = !u;
          b.add.replaceChildren(ico('add'), has ? 'Thêm lý do khác' : `Giải trình khoản ${d < 0 ? 'thiếu' : 'thừa'} này`);
          b.rest.replaceChildren(...(d || has ? [
            ex ? h('div', { class: 'hint' }, 'Đã giải trình ', h('b', { class: 'num', text: money(Math.abs(ex)) })) : '',
            h('div', { class: u ? 'warn' : 'ok' }, u ? ['Còn ', h('b', { text: diffText(u) }), ' chưa giải trình · phải khớp mới gửi được'] : 'Đã khớp')] : []));
        };
        paintBlock(blockC, cc.dC, cc.exC, cc.uC,
          `đầu ca ${money(m.opening)} + iPOS ${money(m.ipCash)}${sp ? ' − chi ' + money(sp) : ''} = phải có ${money(m.opening + m.ipCash - sp)} · đếm được ${money(m.cash)}`);
        paintBlock(blockB, cc.dB, cc.exB, cc.uB, `Ngân hàng ${money(m.bank)} · iPOS ${money(m.ipBank)}`);
      }
      cashWarn.replaceChildren(
        cc && cc.misKey ? h('div', { class: 'warn', text: 'Có thể bấm nhầm tiền mặt / chuyển khoản trên iPOS.' }) : '',
        cc && cc.over ? h('div', { class: 'bad', text: 'Lệch quá ' + money(c.th.alert) + ': nhắn riêng head-barista hoặc chủ quán ngay.' }) : '');
      const need = cc && cc.needReason;
      reasonWrap.replaceChildren(...(need ? [h('label', { class: 'f', text: 'Lý do lệch (bắt buộc vì vẫn lệch quá ' + money(c.th.note) + ')' }), reason] : []));
      const lack = lacking();
      missing.replaceChildren(...(lack.length ? [h('div', { text: `Còn thiếu ${lack.length} mục:` }), h('div', { text: lack.join(' · ') })] : []));
      submit.disabled = lack.length > 0;
      save();
    }

    async function send() {
      submit.disabled = true;
      try {
        await waitUploads(store, submit);
        submit.replaceChildren(h('span', { class: 'spin' }), 'đang gửi…');
        const photos = {};
        moneyPhotos.concat(c.areas).forEach(a => { if (store[a] && store[a].id) photos[a] = store[a].id; });
        const payload = {
          money: F.money,
          explains: F.explains.filter(e => String(e.raw || '').trim()).map(e => ({ kind: e.kind, dir: e.dir, raw: e.raw, reason: e.reason, unknown: !!e.unknown })),
          reason: F.reason,
          photos,
          expenses: F.expenses.filter(spendStarted).map(x => ({ name: x.name, group: x.group, amount: x.amount, note: x.note || '', photoId: store[x.k] && store[x.k].id || '' })),
          stock: Object.fromEntries(items.map(it => { const st = F.stock[it.name], under = underOf(it.name, st.left);
            return [it.name, { left: st.left, refill: (under && !st.whyOn) || (evening && st.on) ? st.refill : '', exp: st.exp || '', mfg: st.mfg || '',
              why: under && st.whyOn ? st.why || '' : '' }]; })),
          evening: Object.fromEntries(evItems.map(it => [it.name, F.evening[it.name]])),
          eveningExp: (syncEvExp(), Object.fromEntries(evItems.map(it => [it.name, F.evExp[it.name] || '']))),
          eveningMfg: Object.fromEntries(evItems.map(it => [it.name, (F.evMeta[it.name] || {}).mfg || ''])),
          eveningWhy: Object.fromEntries(evItems.map(it => [it.name, underOf(it.name, F.evening[it.name]) ? (F.evMeta[it.name] || {}).why || '' : ''])),
          early,
          completed: ed ? [] : completedTasks(tasks, store),
          discards: F.discards.filter(huyStarted).map(d => ({ kind: d.kind, name: d.name, qty: d.qty, unit: d.kind === 'ccdc' ? 'cái' : (knownUnit(d.name) || d.unit || ''),
            reason: d.reason, photoId: store[d.k] && store[d.k].id || '' })),
          others: F.others.filter(o => o.text.trim()).map(o => ({ text: o.text, photoId: store[o.k] && store[o.k].id })),
          handover: F.handover.filter(t => t.text.trim()).map(t => ({ text: t.text, to: t.to || [] }))
            .concat(F.pushSell.map(x => ({ text: sellText(x), to: x.to || [], noPhoto: true }))),
          incident: F.incident, note: F.note,
        };
        if (ed) payload.editOf = ed.editOf; else payload.slot = target.idx;
        const r = await api('submitClosing', payload);
        // giữ bản vừa gửi trên máy để sửa lại được (24 giờ)
        await DB.set(sentKey(), { id: r.id, at: ed ? ed.rec.at : Date.now(), shift, F: JSON.parse(JSON.stringify(F)), photos: store });
        const files = Object.entries(store).filter(([k, v]) => v.id && v.file && !NO_ZALO.includes(k)).map(([, v]) => v.file)
          .concat(earlier.filter(x => x.file).map(x => x.file));
        await DB.del(key);
        await DB.del(doneKey());
        S.info.pendingTasks = Math.max(0, S.info.pendingTasks - payload.completed.length);
        await saveShare(r, files, ed ? 'báo cáo chốt ca (bản sửa)' : 'báo cáo chốt ca');
        if (S.info.summary && S.info.summary.today) delete S.info.summary.today.closing;
        viewShare(r, files);
      } catch (e) {
        toast(e.message, true);
        submit.textContent = 'Gửi báo cáo';
        update();
      }
    }

    render(back(), h('h2', { class: 'title', text: ed ? 'Sửa báo cáo chốt ca' : 'Báo cáo chốt ca' }),
      h('p', { class: 'sub', text: ed ? `Bản gửi lúc ${hm(new Date(ed.rec.at))}. Sửa xong bấm gửi: bản trên Sheet được thay, tin Zalo ghi rõ là bản sửa.`
        : `Ca ${shift} · ${hm(now())}${target.late ? ' · gửi trễ sau mốc, vẫn tính ca ' + shift : ''}${saved.F ? ' · đã khôi phục bản nháp' : ''}` }),
      dupWarn,
      earlyRow,
      h('h3', { text: 'Tiền theo iPOS' }),
      moneyField('ipRevenue', 'Tổng doanh thu'), moneyField('ipCash', 'Tiền mặt'), moneyField('ipBank', 'Chuyển khoản'),
      h('h3', { text: 'Tiền thực tế' }),
      moneyField('opening', 'Tiền mặt đầu ca (tiền lẻ có sẵn trong két lúc nhận ca)'),
      moneyField('cash', 'Tiền mặt đếm trong két lúc chốt (tổng)'),
      moneyField('bank', 'Chuyển khoản đã về (xem app ngân hàng)'),
      h('h3', { text: 'Chi tiền mặt từ két' }),
      h('p', { class: 'hint', text: 'Mỗi khoản chi phải ghi rõ chi cho việc gì và chụp phiếu chi / hoá đơn của khoản đó. Tổng chi tự trừ vào tiền phải có trong két. Giải trình bên dưới chỉ dùng khi lệch bất thường.' }),
      spendWrap,
      h('button', { class: 'add', type: 'button', onclick: () => { F.expenses.push({ name: '', group: groupsX[0], amount: '' }); drawSpend(); update();
        const last = spendWrap.lastElementChild; const inp = last && last.querySelector('input'); if (inp) inp.focus(); } }, ico('add'), 'Thêm khoản chi'),
      spendSum,
      h('h3', { text: 'Đối soát két' }),
      cashBox,
      reasonWrap,
      moneyField('tip', 'Tip tiền mặt (để riêng)', true),
      h('h3', { text: 'Ảnh phiếu' }),
      h('div', { class: 'photos' },
        photoSlot(store, 'phiếu chốt ca iPOS', 'phiếu chốt ca iPOS', { required: true, onChange: update })),
      h('h3', { text: 'Ảnh khu vực' }),
      h('div', { class: 'photos' }, c.areas.map(a => photoSlot(store, a, a, { required: true, onChange: update }))),
      h('h3', { text: 'Tồn nhanh' + (evening ? ' · ca tối' : '') }),
      h('p', { class: 'hint', text: (showDates
        ? 'Gõ lượng còn lại của từng món theo đơn vị ghi bên cạnh (số lẻ dùng dấu chấm, ví dụ 12.5). Ghi ngày làm (hoặc ngày mở) của mẻ đang dùng, app tự tính hạn; hết hạn thì đưa vào mục Hủy.'
        : 'Gõ lượng còn lại của từng món theo đơn vị ghi bên cạnh. Ca trong ngày không bắt buộc ghi ngày làm (bấm "+ ngày làm" nếu cần).') + (parHint ? ' ' + parHint : '') }),
      shelfLink(),
      stockWrap,
      evItems.length ? [h('h3', { text: early ? 'Kiểm kê nguyên liệu' : 'Kiểm nguyên liệu ca tối' }),
        h('p', { class: 'hint', text: 'Cân hoặc nhìn vạch rồi gõ lượng còn lại theo đơn vị ghi bên cạnh, kèm ngày làm (không bắt buộc).' }),
        evWrap] : null,
      h('h3', { text: 'Hủy' }),
      h('p', { class: 'hint', text: 'Nguyên vật liệu hỏng, hết hạn, pha lỗi… hoặc công cụ dụng cụ bị vỡ, hỏng. Mỗi món một box, không có thì bỏ qua.' }),
      huyWrap,
      h('button', { class: 'add', type: 'button', onclick: () => { F.discards.push({ kind: 'nvl', name: '', qty: '', unit: '', reason: '' }); drawHuy(); update(); } }, ico('add'), 'Thêm mục hủy'),
      h('h3', { text: 'Việc được bàn giao' }),
      earlier.map(x => h('div', { class: 'card donecard' },
        x.file ? h('img', { src: URL.createObjectURL(x.file), alt: '' }) : null,
        h('div', null, h('div', { text: x.text }),
          h('div', { class: 'meta' }, em(`Đã báo lúc ${hm(new Date(x.at))}${x.skip ? ' · không làm: ' + x.skip : ' · ảnh tự gửi kèm'}`))))),
      tasks.length || !earlier.length ? taskList(tasks, store, update) : null,
      h('h3', { text: 'Việc khác đã làm' }), othersWrap,
      h('button', { class: 'add', type: 'button', onclick: () => { F.others.push({ text: '' }); drawOthers(); save(); } }, ico('add'), 'Thêm việc khác'),
      h('h3', { text: 'Giao việc cho ca sau' }), sellWrap, handWrap,
      h('button', { class: 'add', type: 'button', onclick: () => { F.handover.push({ text: '', to: [] }); drawHand(); save(); } }, ico('add'), 'Thêm việc'),
      h('h3', { text: 'Sự cố' }), incident,
      h('h3', { text: 'Ghi chú' }), note,
      missing, submit, bar);
    drawEx(); drawSpend(); drawHuy(); drawOthers(); drawHand(); drawSell(); update();
  }

  // ---------- gửi Zalo (2 bước, đã thử trên iPhone) ----------
  // Bản gửi Zalo gần nhất: thoát app giữa chừng vẫn mở lại được để gửi nốt tin / ảnh.
  const shareKey = () => 'share:' + S.name;
  async function saveShare(r, files, title) {
    await DB.set(shareKey(), { r: { zaloText: r.zaloText, alert: !!r.alert }, files, title, at: Date.now(), sent: { text: false, photos: false } });
  }
  async function loadShare() {
    const rec = await DB.get(shareKey());
    if (!rec || Date.now() - rec.at > 24 * 3600e3) return null;
    return rec;
  }
  async function markShare(part) {
    const rec = await DB.get(shareKey());
    if (rec) { rec.sent[part] = true; await DB.set(shareKey(), rec); }
  }

  // Gửi vào Zalo 2 bước. Trên iPhone chọn Zalo thường chuyển hẳn sang app Zalo nên không biết được "đã gửi xong":
  // vì vậy nút ảnh luôn bấm được, không chờ bước 1.
  function viewShare(r, files, again) {
    const canShare = !!navigator.share;
    // lỗi hay gặp trên iPhone: bảng chia sẻ lần trước (gửi tin) chưa đóng hẳn → InvalidStateError; bấm lại sau 1–2 giây là được
    const BUSY = 'Bảng chia sẻ lần trước chưa đóng hẳn. Đợi 1–2 giây rồi bấm lại nút này.';
    const shareFiles = async (list, btn, doneText) => {
      if (!canShare) { toast('Máy này không chia sẻ ảnh được. Mở app bằng Safari trên iPhone.', true); return false; }
      if (!list.length) { toast('Ảnh của báo cáo này không còn trên máy. Ảnh vẫn nằm trong thư mục báo cáo trên Drive.', true); return false; }
      // File mới, đúng tên đuôi .jpg: iPhone chia sẻ ổn định hơn
      const data = { files: list.map((f, i) => new File([f], /\.jpe?g$/i.test(f.name || '') ? f.name : 'anh-' + (i + 1) + '.jpg', { type: f.type || 'image/jpeg' })) };
      let can = true;
      try { can = !navigator.canShare || navigator.canShare(data); } catch (e) { can = true; }
      if (!can) throw new Error('máy không hỗ trợ chia sẻ nhóm ảnh này');
      const p = navigator.share(data);
      btn.classList.add('done'); btn.textContent = doneText; // bảng chia sẻ đã mở
      if (list === files) markShare('photos');
      try { await p; } catch (e) {
        if (e.name === 'AbortError' || e.name === 'InvalidStateError' || e.name === 'NotAllowedError') { btn.classList.remove('done'); btn.textContent = btn.dataset.label; }
        throw e;
      }
      return true;
    };
    const shareErr = e => e.name === 'InvalidStateError' ? toast(BUSY, true) : e.name === 'NotAllowedError' ? toast('Bấm lại nút để mở bảng chia sẻ.', true) : null;
    // gửi cả loạt bị lỗi → chia thành từng đợt 5 ảnh
    const batches = h('div');
    function showBatches() {
      const size = 5, groups = [];
      for (let i = 0; i < files.length; i += size) groups.push(files.slice(i, i + size));
      batches.replaceChildren(h('p', { class: 'hint', text: 'Gửi lần lượt từng đợt ảnh:' }),
        ...groups.map((g, k) => {
          const label = `ảnh ${k * size + 1}–${k * size + g.length}`;
          const b = h('button', { class: 'btn ghost', 'data-label': label }, label);
          b.addEventListener('click', () => {
            const p = shareFiles(g, b, label + ' · đã mở');
            if ([...batches.querySelectorAll('button')].every(x => x.classList.contains('done'))) markShare('photos');
            p.catch(e => { if (e.name === 'AbortError') return; if (shareErr(e) === null) toast('Không gửi được: ' + e.message, true); });
          });
          return b;
        }));
    }
    const b2Label = `2. Gửi ${files.length} ảnh vào Zalo`;
    const b2 = h('button', { class: 'btn', 'data-label': b2Label }, b2Label);
    b2.addEventListener('click', async () => {
      try { await shareFiles(files, b2, '2. Đã mở chia sẻ ảnh'); }
      catch (e) {
        if (e.name === 'AbortError') return;
        if (shareErr(e) !== null) return;
        toast('Gửi cả loạt không được, thử gửi từng đợt bên dưới.', true);
        showBatches();
      }
    });
    const b1Label = '1. Gửi tin vào Zalo';
    const b1 = h('button', { class: 'btn', 'data-label': b1Label }, b1Label);
    b1.addEventListener('click', async () => {
      if (!canShare) {
        try { await navigator.clipboard.writeText(r.zaloText); toast('Đã chép tin. Dán vào Zalo.'); } catch (e) { toast('Hãy chép tin ở trên', true); }
        b1.classList.add('done');
        return;
      }
      const p = navigator.share({ text: r.zaloText });
      b1.classList.add('done'); b1.textContent = '1. Đã mở chia sẻ tin';
      markShare('text');
      try { await p; } catch (e) {
        if (e.name === 'AbortError' || e.name === 'InvalidStateError' || e.name === 'NotAllowedError') { b1.classList.remove('done'); b1.textContent = b1Label; }
        if (e.name !== 'AbortError' && shareErr(e) === null) toast('Không mở được chia sẻ: ' + e.message, true);
      }
    });
    render(
      again ? h('h2', { class: 'title', text: 'Gửi lại vào Zalo' }) : h('div', { class: 'big-ok', text: 'Đã gửi' }),
      h('p', { class: 'sub', text: again
        ? `${again.title} lúc ${hm(new Date(again.at))} đã lưu trên Sheet. Gửi nốt phần còn thiếu vào nhóm á daily report.`
        : 'Báo cáo đã lưu. Giờ gửi vào nhóm á daily report.' }),
      r.alert ? h('div', { class: 'alert bad', text: 'Két lệch lớn: nhắn riêng head-barista hoặc chủ quán ngay.' }) : null,
      h('pre', { class: 'msg', text: r.zaloText }),
      b1, b2, batches,
      h('p', { class: 'hint', text: 'Gửi tin trước, quay lại app này rồi bấm gửi ảnh. Chọn đúng nhóm ở cả hai bước.' }),
      again && again.closing ? h('button', { class: 'btn ghost', onclick: () => editClosing(again.closing) }, 'Sửa báo cáo chốt ca') : null,
      h('button', { class: 'btn ghost', onclick: viewHome }, 'Xong, về trang chính'));
  }

  // ---------- duyệt công ----------
  // Ô chọn giờ: 2 danh sách giờ / phút (iPhone không tự điền giờ hiện tại như ô time).
  async function viewApprovals() {
    render(back(), h('h2', { class: 'title', text: 'Duyệt công' }), spinner('Đang tải…'));
    let list;
    // lite: danh sách về ngay, ảnh selfie tải sau từng thẻ
    try { list = await api('approvals', { lite: 1 }); } catch (e) { render(back(), h('p', { class: 'alert bad', text: e.message })); return; }
    S.info.pendingApprovals = list.length;
    const mins = v => v ? hmToMin(v) : null;
    const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
    const dayLabel = d => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ''); if (!m) return d || ''; const x = new Date(+m[1], m[2] - 1, +m[3]); return WD[x.getDay()] + ', ' + m[3] + '/' + m[2]; };
    // "đi trễ 205 phút" → "Đi trễ 3 giờ 25 phút"
    const flagText = t => { t = t.trim().replace(/(\d+) phút/g, (_, n) => dur(+n)); return t.charAt(0).toUpperCase() + t.slice(1); };
    const ST = { 'đã duyệt': 'Đã duyệt', 'đã sửa': 'Đã sửa giờ', 'đã duyệt vào': 'Đã duyệt giờ vào', 'tự duyệt': 'Tự duyệt', 'không duyệt': 'Không duyệt' };
    const timeInput = v => {
      const el = h('input', { type: 'time', value: v || '', class: 'tin' });
      el.get = () => el.value ? el.value.slice(0, 5) : '';
      el.set = x => { el.value = x || ''; el.dispatchEvent(new Event('change', { bubbles: true })); };
      return el;
    };
    // ảnh selfie: tải tối đa 3 thẻ một lúc
    const photoQ = [];
    let photoBusy = 0;
    const pumpPhotos = () => {
      while (photoBusy < 3 && photoQ.length) {
        const job = photoQ.shift();
        photoBusy++;
        api('approvals', { id: job.id }).then(([one]) => job.done(one || {}), () => job.done({ failed: true }))
          .finally(() => { photoBusy--; pumpPhotos(); });
      }
    };
    const loadPhotos = (el, id, done) => { photoQ.push({ el, id, done }); pumpPhotos(); };

    const card = (it, review, onClose) => {
      const tIn = it.inTime ? hm(new Date(it.inTime)) : '', tOut = it.outTime ? hm(new Date(it.outTime)) : '';
      const onlyIn = it.stage === 'in';
      const plan = it.plan || [];
      const el = h('div', { class: 'card appr' + (review ? ' review' : '') });

      // gợi ý: khối ca chứa giờ vào → giờ ra = hết ca đó (chỉ khi sau giờ vào)
      const inM = mins(tIn), outM = mins(tOut);
      const blk = plan.map(b => ({ ...b, s: hmToMin(b.startHM), e: hmToMin(b.endHM) }));
      const mine = inM !== null ? blk.find(b => inM >= b.s - 120 && inM < b.e)
        : outM !== null ? blk.reduce((x, b) => !x || Math.abs(b.e - outM) < Math.abs(x.e - outM) ? b : x, null) : blk[0];
      const pIn = timeInput(tIn || (mine ? mine.startHM : ''));
      const pOut = timeInput(tOut || (mine && (inM === null || mine.e > inM) ? mine.endHM : ''));
      const preview = h('span', { class: 'apv' });
      const reason = h('input', { type: 'text', placeholder: 'Lý do sửa', autocomplete: 'off', 'aria-label': 'lý do sửa giờ' });
      const save = h('button', { class: 'btn' }, onlyIn ? 'Lưu giờ vào' : 'Lưu giờ đã sửa');
      const calc = () => {
        const a = mins(pIn.get()), b = mins(pOut.get());
        if (onlyIn) { preview.textContent = ''; save.disabled = a === null || !reason.value.trim(); return; }
        if (a === null || b === null) { preview.className = 'apv warn'; preview.textContent = 'Chọn đủ giờ vào và ra'; save.disabled = true; return; }
        const next = b <= a, w = (next ? b + 1440 : b) - a;
        const long = w > 12 * 60;
        preview.className = 'apv' + (long ? ' warn' : '');
        preview.textContent = `Làm ${dur(w)}${next ? ' · ra hôm sau' : ''}${long ? ' · quá 12 giờ' : ''}`;
        save.disabled = !reason.value.trim();
      };
      [pIn, pOut].forEach(p => p.addEventListener('change', calc));
      [pIn, pOut].forEach(p => p.addEventListener('input', calc));
      reason.addEventListener('input', () => { drawReasons(); calc(); });
      const REASONS = onlyIn ? ['Xác nhận qua camera', 'Lỗi app', 'Đến đúng giờ, chấm muộn'] : ['Quên chấm ra', 'Về đúng giờ, chấm muộn', 'Ở lại theo yêu cầu', 'Xác nhận qua camera', 'Lỗi app'];
      const reasonChips = h('div', { class: 'chips' });
      const drawReasons = () => reasonChips.replaceChildren(...REASONS.map(r => h('button', { type: 'button', class: 'chip sm' + (reason.value === r ? ' on' : ''),
        onclick: () => { reason.value = r; drawReasons(); calc(); } }, r)));
      drawReasons();
      const fill = mine ? h('button', { type: 'button', class: 'linkbtn', onclick: () => {
        if (onlyIn) pIn.set(mine.startHM);
        else { if (!pIn.get() || !tIn) pIn.set(mine.startHM); pOut.set(mine.endHM); }
        calc();
      } }, onlyIn ? 'Theo lịch ' + mine.startHM : 'Theo lịch ' + mine.startHM + '–' + mine.endHM) : null;
      save.addEventListener('click', async () => {
        save.disabled = true;
        save.replaceChildren(h('span', { class: 'spin' }), 'đang lưu…');
        try {
          await api('approve', { id: it.id, op: 'edit', inTime: pIn.get(), outTime: onlyIn ? '' : pOut.get(), reason: reason.value });
          done(onlyIn ? 'đã sửa giờ vào' : 'đã sửa giờ');
        } catch (e) { toast(e.message, true); save.replaceChildren(onlyIn ? 'Lưu giờ vào' : 'Lưu giờ đã sửa'); calc(); }
      });
      const missingTime = !onlyIn && (!it.inTime || !it.outTime);
      // một lúc chỉ một nút chính: đang xem thì "Duyệt", đang sửa thì "Lưu"
      const cancel = missingTime ? null : h('button', { type: 'button', class: 'linkbtn quiet', onclick: () => editMode(false) }, 'Không sửa nữa');
      const form = h('div', { class: 'aform', hidden: !missingTime },
        h('div', { class: 'arange' },
          h('label', null, h('span', { text: 'Vào' }), pIn),
          onlyIn ? null : h('span', { class: 'arr', text: '→' }),
          onlyIn ? null : h('label', null, h('span', { text: 'Ra' }), pOut)),
        h('div', { class: 'ameta' }, preview, fill),
        reason, reasonChips, save, cancel);
      calc();
      const okBtn = h('button', { class: 'btn' }, review ? 'Giữ nguyên' : onlyIn ? 'Duyệt giờ vào' : 'Duyệt');
      okBtn.addEventListener('click', async () => {
        okBtn.disabled = true;
        okBtn.replaceChildren(h('span', { class: 'spin' }), 'đang duyệt…');
        try { await api('approve', { id: it.id, op: 'approve' }); done(review ? 'đã giữ nguyên' : onlyIn ? 'đã duyệt giờ vào' : 'đã duyệt'); }
        catch (e) { toast(e.message, true); okBtn.disabled = false; okBtn.replaceChildren(review ? 'Giữ nguyên' : onlyIn ? 'Duyệt giờ vào' : 'Duyệt'); }
      });
      // không duyệt: bắt buộc lý do, lượt này không tính công, nhân viên nhận thông báo kèm lý do
      const NO_REASONS = ['Không có mặt ở quán', 'Chấm hộ', 'Không có ca'];
      const noPick = { r: '' };
      const noText = h('textarea', { style: 'margin-top:8px;min-height:60px', placeholder: 'Ghi thêm (nếu cần)', maxlength: 300 });
      const noChips = h('div', { class: 'chips' });
      const noGo = h('button', { class: 'btn warnfill' }, 'Không duyệt lượt này');
      const noWhy = () => [noPick.r, noText.value.trim()].filter(Boolean).join(' · ');
      const drawNo = () => { noChips.replaceChildren(...NO_REASONS.map(r => h('button', { type: 'button', class: 'chip sm' + (noPick.r === r ? ' on' : ''),
        onclick: () => { noPick.r = noPick.r === r ? '' : r; drawNo(); } }, r))); noGo.disabled = noWhy().length < 3; };
      noText.addEventListener('input', drawNo);
      noGo.addEventListener('click', async () => {
        noGo.disabled = true; noGo.replaceChildren(h('span', { class: 'spin' }), 'đang gửi…');
        try { await api('approve', { id: it.id, op: 'reject', reason: noWhy() }); done('không duyệt'); }
        catch (e) { toast(e.message, true); noGo.textContent = 'Không duyệt lượt này'; drawNo(); }
      });
      const noForm = h('div', { class: 'aform', hidden: true },
        h('label', { class: 'f', style: 'margin-top:0', text: 'Lý do không duyệt (bắt buộc)' }), noChips, noText,
        h('p', { class: 'hint' }, 'Lượt này sẽ ', h('b', { text: 'không được tính công' }), `. ${firstName(it.name)} nhận thông báo kèm lý do.`),
        noGo, h('button', { type: 'button', class: 'linkbtn quiet', onclick: () => { conceal(noForm); reveal(act); } }, 'Thôi'));
      drawNo();
      const noBtn = h('button', { type: 'button', class: 'linkbtn quiet nobtn', onclick: () => { conceal(act); if (!form.hidden && !missingTime) conceal(form); reveal(noForm); } }, 'Không duyệt');
      const act = h('div', null, missingTime ? null : h('div', { class: 'aact' }, okBtn,
        h('button', { class: 'btn ghost', onclick: () => editMode(true) }, onlyIn ? 'Sửa giờ vào' : 'Sửa giờ')), noBtn);
      const editMode = on => {
        if (on) { conceal(act); reveal(form); setTimeout(() => (onlyIn ? pIn : reason).focus({ preventScroll: true }), 260); }
        else { conceal(form); reveal(act); }
      };
      const done = st => {
        if (navigator.vibrate) navigator.vibrate(8);
        const note = h('div', { class: 'adone' }, h('span', { class: 'tick' }, ico('check')), h('span', { text: `${it.name} · ${dayLabel(it.date)}: ${st}` }));
        swapIn(el, note);
        if (review) setTimeout(() => { if (alive(note)) loadDoneList(); }, 1100);
        else { S.info.pendingApprovals--; setTimeout(() => { if (alive(note)) { collapseAway(note); loadDoneList(); } }, 1600); }
      };

      // ảnh + giờ: chỉ hiện phần đang cần duyệt; ảnh tải sau nên hiện khung chờ
      const shot = (b64, label, time, ok) => {
        const box = b64 ? h('img', { src: 'data:image/jpeg;base64,' + b64, alt: 'selfie ' + label.toLowerCase() })
          : b64 === undefined && time ? h('div', { class: 'noimg wait' }) : h('div', { class: 'noimg', text: time ? 'Không ảnh' : 'Chưa chấm' });
        const pt = h('div', { class: 'pt' }, box,
          h('div', { class: 'ptx' }, h('small', { text: label }), h('b', { class: time ? '' : 'none', text: time || '—' }),
            ok ? h('span', { class: 'okt', text: 'đã duyệt' }) : null));
        pt.setPhoto = v => {
          if (!pt.firstChild || !pt.firstChild.classList || !pt.firstChild.classList.contains('wait')) return;
          const img = v ? h('img', { src: 'data:image/jpeg;base64,' + v, alt: 'selfie ' + label.toLowerCase(), class: 'fadein' }) : h('div', { class: 'noimg', text: 'Không ảnh' });
          pt.firstChild.replaceWith(img);
        };
        return pt;
      };
      const flags = String(it.flags || '').split(';').map(x => x.trim()).filter(Boolean);
      const onTime = (it.inTime || it.outTime) && plan.length && !flags.some(f => /^(đi trễ|về sớm|về muộn|chấm khi không có ca|chấm ra không có lượt vào)/.test(f));
      const sched = plan.length ? plan.map(b => b.startHM + '–' + b.endHM).join(', ') : 'không có lịch';
      const sIn = shot(it.selfieIn, 'Vào', tIn, it.inOk && !onlyIn && !review);
      const sOut = onlyIn ? null : shot(it.selfieOut, 'Ra', tOut);
      if (it.selfieIn === undefined && it.selfieOut === undefined && (it.inTime || it.outTime)) {
        loadPhotos(el, it.id, one => { sIn.setPhoto(one.selfieIn); if (sOut) sOut.setPhoto(one.selfieOut); });
      }
      el.append(...[
        h('div', { class: 'ahead' },
          h('div', null, h('strong', { text: it.name }),
            h('span', { class: 'asub', text: `${dayLabel(it.date)} · ca ${it.shift || '—'} · ${sched}` })),
          onClose ? h('button', { type: 'button', class: 'aclose', 'aria-label': 'thu gọn', onclick: onClose }, ico('close')) : null),
        review ? h('p', { class: 'hint', text: `${ST[it.status] || it.status}${it.by ? ' bởi ' + firstName(it.by) : ''}${it.reason ? ' · ' + it.reason : ''}` }) : null,
        flags.length || onTime ? h('div', { class: 'aflags' }, onTime ? h('span', { class: 'aflag ok', text: 'Đúng giờ' }) : null,
          flags.map(t => h('span', { class: 'aflag', text: flagText(t) }))) : null,
        h('div', { class: 'ptimes' + (onlyIn ? ' one' : '') }, sIn, sOut),
        it.note ? h('div', { class: 'quote-box' }, h('small', { text: 'Giải trình của ' + firstName(it.name) }), it.note) : null,
        onlyIn ? h('p', { class: 'instate', text: `Đang trong ca. Giờ ra sẽ duyệt sau khi ${firstName(it.name)} chấm ra.` }) : null,
        missingTime ? h('p', { class: 'hint', text: 'Thiếu giờ chấm: nhập giờ thực tế rồi lưu.' }) : null,
        ...(missingTime ? [form, act, noForm] : [act, noForm, form])].filter(Boolean));
      return el;
    };

    // đã duyệt gần đây: bấm vào một dòng là mở thẻ ngay tại chỗ để xem lại / sửa nhanh
    const doneWrap = h('div');
    // dòng đã duyệt: cờ giờ giấc nếu còn, không thì "đúng giờ"
    const doneTag = d => {
      const t = String(d.flags || '').split('; ').find(f => /^(đi trễ|về sớm|về muộn)/.test(f));
      return t ? flagText(t) : 'Đúng giờ';
    };
    const doneRow = d => {
      const tIn = d.inTime ? hm(new Date(d.inTime)) : '—', tOut = d.outTime ? hm(new Date(d.outTime)) : '—';
      const li = h('li', { class: 'drow' });
      const row = h('button', { type: 'button', class: 'dbtn', 'aria-expanded': 'false' },
        h('div', null, h('strong', { text: d.name }), h('span', { class: 'asub', text: `${dayLabel(d.date)} · ${tIn}–${tOut}` }),
          h('span', { class: 'asub', text: `${ST[d.status] || d.status}${d.by ? ' · ' + firstName(d.by) : ''}${' · ' + doneTag(d)}` })),
        h('span', { class: 'dchev' }, ico('next')));
      let open = null;
      const close = () => { if (!open) return; const o = open; open = null; li.classList.remove('open'); row.setAttribute('aria-expanded', 'false'); conceal(o, () => o.remove()); reveal(row); };
      row.addEventListener('click', () => {
        if (open) return close();
        li.classList.add('open');
        row.setAttribute('aria-expanded', 'true');
        open = card(d, true, close);
        open.hidden = true;
        li.append(open);
        conceal(row);
        reveal(open);
      });
      li.append(row);
      return li;
    };
    function loadDoneList() {
      return api('approvalsDone').then(ds => {
        if (!alive(doneWrap)) return;
        const next = ds.length ? [h('h3', { text: 'Đã duyệt gần đây' }),
          h('p', { class: 'hint', text: 'Bấm vào một lượt để xem lại và sửa nhanh. Sửa giờ thì cột Cờ tính lại.' }),
          h('ul', { class: 'card dlist' }, ds.map(doneRow))] : [];
        doneWrap.replaceChildren(...next);
        if (next.length && doneWrap.animate && !reduceMotion.matches) doneWrap.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 280, easing: EASE });
      }).catch(() => {});
    }
    render(back(), h('h2', { class: 'title', text: 'Duyệt công' }),
      h('p', { class: 'sub', text: list.length ? `${list.length} lượt cần xem. Lượt bình thường đã tự duyệt.` : 'Không có lượt nào cần duyệt.' }),
      list.map(it => card(it)), doneWrap);
    loadDoneList();
    pullable(() => viewApprovals());
  }

  // ---------- khởi động ----------
  if (MOCK) document.body.append(h('div', { class: 'demo', text: 'Bản xem thử · dữ liệu giả' }));
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  viewLogin();
})();
