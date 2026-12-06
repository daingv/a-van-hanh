// Máy chủ giả lập để xem thử giao diện khi chưa có API_URL. Mã đăng nhập: 111111 (Nguyên, head), 222222 (Anh), 333333 (Tú), 444444 (Châu, chủ quán); 6 số khác cũng đúng khi đã có tên, trừ 000000.
(() => {
  if (window.APP_CONFIG && window.APP_CONFIG.API_URL) return;
  const staff = { 'Đoàn Hạnh Nguyên': 'head-barista', 'Nguyễn Trâm Anh': 'barista', 'Hoàng Ngọc Tú': 'barista', 'Lê Minh Châu': 'chủ quán' };
  const level = { 'Đoàn Hạnh Nguyên': 3, 'Nguyễn Trâm Anh': 2, 'Hoàng Ngọc Tú': 1, 'Lê Minh Châu': '' };
  const cfg = {
    areas: ['Mặt quầy pha chế', 'Quầy thu ngân', 'Back bar', 'Gầm cầu thang', 'Sàn nhà vệ sinh', 'Đồ dùng cho khách trong nhà vệ sinh', 'Sân trước'],
    stock: ['Kem matcha', 'Kem mè đen', 'Sữa hạt dẻ cười', 'Sốt đào xay', 'Nước ép dưa lưới'].map((n, i) => ({ name: n, unit: ['ml', 'ml', 'ml', 'g', 'chai'][i], scope: 'cả hai' })),
    evening: [{ name: 'Bột matcha', group: 'trà', unit: 'g' }, { name: 'Bột hojicha', group: 'trà', unit: 'g' },
      { name: 'Trà ủ lạnh', group: 'nguyên liệu pha chế', unit: 'ml' }, { name: 'Sữa tươi', group: 'nguyên liệu pha chế', unit: 'ml' }],
    th: { note: 20000, comp: 100000, alert: 200000 }, aft: '14:30', eve: '20:00', openFrom: '07:00', openTo: '10:30',
    units: ['ml', 'g', 'chai'],
    shelf: [{ name: 'Sữa tươi', life: '3 ngày sau khi mở', note: 'ngăn mát 2–4°C, đóng nắp' }, { name: 'Trà ủ lạnh', life: '24 giờ', note: 'ngăn mát, ghi giờ ủ lên bình' },
      { name: 'Kem matcha', life: '2 ngày', note: 'ngăn mát' }, { name: 'Đường nước', life: '7 ngày', note: 'nhiệt độ phòng, bình kín' }],
    expenseGroups: ['Nguyên liệu', 'Đá', 'Vật dụng / đồ dùng', 'Ship / vận chuyển', 'Sửa chữa / bảo trì', 'Điện nước / dịch vụ', 'Khác'],
    // v35 · CaiDat AL:AQ: định mức (T2–T6 / T7–CN), số ngày dùng, tính từ, món dùng nguyên liệu này
    rules: {
      'kem matcha': { name: 'Kem matcha', wk: 300, we: 500, days: 2, from: 'ngày làm', dishes: ['Matcha latte đá', 'Matcha kem muối', 'Matcha affogato'] },
      'kem mè đen': { name: 'Kem mè đen', wk: 200, we: 300, days: 2, from: 'ngày làm', dishes: ['Hojicha mè đen', 'Mè đen latte'] },
      'sữa hạt dẻ cười': { name: 'Sữa hạt dẻ cười', wk: 500, we: 800, days: 2, from: 'ngày làm', dishes: ['Pistachio latte'] },
      'sốt đào xay': { name: 'Sốt đào xay', wk: null, we: null, days: 5, from: 'ngày làm', dishes: ['Trà đào', 'Soda đào'] },
      'sữa tươi': { name: 'Sữa tươi', wk: 2000, we: 3000, days: 3, from: 'ngày mở', dishes: ['Matcha latte đá', 'Hojicha latte nóng'] },
      'trà ủ lạnh': { name: 'Trà ủ lạnh', wk: null, we: null, days: 1, from: 'ngày làm', dishes: ['Trà ủ lạnh'] },
      'bột matcha': { name: 'Bột matcha', wk: 300, we: 400, days: null, from: 'ngày mở', dishes: [] }
    }
  };
  let open = {};
  let tasks = [{ id: 't1', text: 'nấu 2 nồi trân châu', from: 'Hoàng Ngọc Tú', at: Date.now() - 3 * 3600e3, to: ['Nguyễn Trâm Anh', 'Đoàn Hạnh Nguyên'] },
    { id: 't2', text: 'lau tủ mát', from: 'Hoàng Ngọc Tú', at: Date.now() - 3 * 3600e3, to: [] },
    { id: 't3', text: 'Đẩy bán kem matcha (hết hạn hôm nay) · ưu tiên: Matcha latte đá, Matcha kem muối', from: 'Hoàng Ngọc Tú', at: Date.now() - 10 * 3600e3, to: [], noPhoto: true },
    { id: 'R:v1:demo', text: 'Tưới cây', from: 'định kỳ', at: Date.now() - 2 * 3600e3, to: [], recur: true, noPhoto: false, rule: 'mỗi ' + ['chủ nhật', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][new Date().getDay()] + ' · ca sáng' }];
  let recur = [{ id: 'v1', text: 'Tưới cây', repeat: 'tuần', days: ['T2', 'T5'], ca: 'sáng', photo: true },
    { id: 'v2', text: 'Bỏ khăn cũ, thay khăn mới', repeat: 'tuần', days: ['CN'], ca: 'tối', photo: true },
    { id: 'v3', text: 'Lau quạt trần', repeat: 'tháng', days: ['1'], ca: 'sáng', photo: false }];
  const recurLabel = r => (r.repeat === 'tuần' ? (r.days.length === 7 ? 'mỗi ngày' : 'mỗi ' + r.days.map(x => x === 'CN' ? 'chủ nhật' : x).join(', ')) : 'ngày ' + r.days.join(', ') + ' hằng tháng') + ' · ca ' + r.ca;
  const recipes = [
    { id: 'r0', group: 'Món', sub: 'Matcha', name: 'Matcha latte đá', size: 'ly 16 oz', ing: [['Bột matcha', '2 g'], ['Nước 75°C', '40 ml'], ['Kem matcha', '30 ml'], ['Sữa tươi', '120 ml'], ['Đá', 'đầy ly']],
      steps: ['Rây bột matcha vào bát.', 'Rót nước, đánh chổi tre theo hình chữ M tới khi mịn.', 'Cho đá và sữa vào ly, rót matcha lên trên.', 'Phủ kem matcha.'], life: '', keep: '', note: 'Số liệu ví dụ.', img: false, uses: [] },
    { id: 'r1', group: 'Món', sub: 'Matcha', name: 'Matcha kem muối', size: 'ly 16 oz', ing: [['Bột matcha', '2 g'], ['Kem matcha', '40 ml']], steps: ['Pha matcha.', 'Phủ kem muối.'], life: '', keep: '', note: '', img: false, uses: [] },
    { id: 'r2', group: 'Món', sub: 'Hojicha', name: 'Hojicha mè đen', size: 'ly 16 oz', ing: [['Bột hojicha', '3 g'], ['Kem mè đen', '30 ml']], steps: ['Pha hojicha.', 'Phủ kem mè đen.'], life: '', keep: '', note: '', img: false, uses: [] },
    { id: 'r3', group: 'BTP cơ bản', sub: '', name: 'Đường nước', size: 'mẻ 1 L', ing: [['Đường', '1 kg'], ['Nước', '600 ml']], steps: ['Đun sôi nước.', 'Cho đường, khuấy tới khi tan.', 'Để nguội, đóng chai.'], life: '7 ngày từ ngày làm', keep: 'Nhiệt độ phòng, bình kín', note: '', img: false, uses: [] },
    { id: 'r4', group: 'BTP nâng cao', sub: '', name: 'Kem matcha', size: 'mẻ 500 ml', ing: [['Whipping cream', '400 ml'], ['Bột matcha', '12 g'], ['Đường nước', '60 ml']], steps: ['Đánh bông whipping cream.', 'Rây matcha, trộn đều.'], life: '2 ngày từ ngày làm', keep: 'Ngăn mát, hộp kín, dán nhãn', note: '', img: false, uses: ['Matcha latte đá', 'Matcha kem muối', 'Matcha affogato'] }];
  let reads = {}; // tên → [mã thông báo đã đọc]
  const at0 = (h, m) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.getTime(); };
  let approvals = [{ id: 'c0', date: new Date().toISOString().slice(0,10), name: 'Nguyễn Trâm Anh', shift: 'FT1', inTime: at0(8, 22), outTime: null, flags: 'đi trễ 22 phút', stage: 'in', selfieIn: null, selfieOut: null, plan: [{ startHM: '08:00', endHM: '16:00', codes: 'FT1' }] },
    { id: 'c2', date: '2026-11-18', name: 'Đoàn Hạnh Nguyên', shift: 'C', inTime: at0(16, 25) - 864e5, outTime: at0(18, 2) - 864e5, flags: 'đi trễ 205 phút; không có vị trí', stage: 'full', selfieIn: null, selfieOut: null, plan: [{ startHM: '13:00', endHM: '18:00', codes: 'C' }], note: 'Em tới quán 13:00, mạng lỗi nên tới 16:25 mới chấm được.' },
    { id: 'c1', date: '2026-11-17', name: 'Hoàng Ngọc Tú', shift: 'C', inTime: Date.now() - 26 * 3600e3,
    outTime: null, flags: 'không có vị trí; quên chấm ra', selfieIn: null, selfieOut: null,
    plan: [{ startHM: '13:00', endHM: '18:00', codes: 'C' }] }];
  let approvedDone = [{ id: 'c9', date: '2026-11-18', name: 'Hoàng Ngọc Tú', shift: 'T', inTime: Date.now() - 864e5 - 5 * 3600e3, outTime: Date.now() - 864e5,
    flags: 'về sớm 12 phút', status: 'đã duyệt', by: 'Đoàn Hạnh Nguyên', reason: '' }];
  let doneTasks = [];
  let n = 0;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const ok = data => ({ ok: true, data });
  const err = e => ({ ok: false, error: e });
  const fmt = v => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + 'đ';

  const summary = (name, isHead) => {
    const d0 = new Date(); d0.setHours(0, 0, 0, 0);
    const at = (dayOff, h, m) => d0.getTime() + dayOff * 864e5 + (h * 60 + (m || 0)) * 6e4;
    const hh = x => String(x).padStart(2, '0') + ':00';
    const blk = (dayOff, s, e, codes) => ({ date: '', start: at(dayOff, s), end: at(dayOff, e), startHM: hh(s), endHM: hh(e), codes });
    const since = open[name] || null;
    const inNow = !!since;
    const out = {
      now: Date.now(),
      today: { block: { ...blk(0, 8, 16, 'FT1'), keeper: isHead }, clock: inNow ? { state: 'in', since } : { state: 'out' },
        workedMin: inNow ? Math.round((Date.now() - since) / 6e4) : 0, mates: ['Nguyễn Trâm Anh'],
        items: [{ text: 'chấm vào', act: 'clock', done: inNow }, { text: 'báo cáo đầu ca', act: 'opening', note: cfg.openFrom + '–' + cfg.openTo, done: true },
          ...tasks.filter(t => !t.to.length || t.to.includes(name)).map(t => ({ ...t, note: t.recur ? t.rule + (t.noPhoto ? '' : ' · chụp ảnh khi xong') : 'bàn giao từ ' + t.from.split(' ').pop(), done: false, act: 'task' })),
          ...doneTasks.map(t => ({ text: t.text, note: t.recur ? 'định kỳ' : 'bàn giao từ ' + t.from.split(' ').pop(), done: true, recur: !!t.recur })),
          { text: 'báo cáo chốt ca chiều', act: 'closing', slot: 1, note: closed[1].by ? 'đã chốt bởi ' + closed[1].by.split(' ').pop() : '14:30–20:00 · ai trong ca chốt cũng được', done: !!closed[1].by }, { text: 'chấm ra', act: 'clock', done: false }],
        closing: [
          ...CLOSE_PLAN.map((p, i) => ({ ...p, idx: i, from: CLOSE_FROM[i], to: CLOSE_TO[i], by: closed[i].by, byAt: closed[i].at, now: slotNow() === i }))] },
      next: { ...blk(1, 15, 23, 'C+T'), keeper: !isHead },
      month: { label: 'tháng ' + (new Date().getMonth() + 1), recap: new Date().getDate() === 1, days: 14, minutes: 6420, nightMinutes: 95,
        late: 2, lateMin: 17, early: 0, earlyMin: 0, forgot: 1, pending: 0 },
      noticeTags: [['Chung', 'xám'], ['Lịch ca', 'xanh dương'], ['Công thức', 'xanh lá'], ['Quy định', 'vàng cam'], ['Sự kiện', 'tím'], ['Khẩn', 'đỏ'], ['Đào tạo', 'hồng']].map(([name, color]) => ({ name, color })),
      notices: noticesOut(name, NOTICES || (NOTICES = [
        { id: 'n3', title: 'Từ thứ Hai, mở cửa sớm 30 phút', body: 'Từ thứ Hai tuần sau quán mở cửa lúc 7:00.\nCa sáng chấm vào trước 6:50 để kịp setup quầy.\n\nAi vướng lịch báo head-barista trước Chủ nhật nhé.', date: at(0, 9, 0), img: false, tag: 'Lịch ca', by: 'Đoàn Hạnh Nguyên' },
        { id: 'n2', title: 'Menu trà mùa đông', body: 'Ba món mới lên menu từ 1/12. Xem ảnh công thức bên dưới, tuần này mỗi bạn pha thử ít nhất một lần.', date: at(-2, 10, 0), img: true, tag: 'Công thức', by: 'Lê Minh Châu', edited: at(-1, 16, 20) },
        { id: 'n1', title: 'Lịch vệ sinh máy pha tháng 12', body: 'Ca tối thứ bảy vệ sinh máy pha theo checklist dán ở back bar.', date: at(-5, 9, 0), img: false, tag: 'Quy định', by: 'Đoàn Hạnh Nguyên' },
        { id: 'n0', title: 'Đồng phục mới', body: 'Nhận áo mới ở quầy thu ngân.', date: at(-9, 9, 0), img: false, tag: 'Chung', by: 'Lê Minh Châu' }]))
    };
    if (isHead) out.team = { openingDone: true, notIn: [{ name: 'Hoàng Ngọc Tú', start: '08:00' }],
      lastClosing: { at: at(-1, 22, 40), by: 'Nguyễn Trâm Anh', shift: 'T', diffCash: -50000, uCash: 0, diffBank: -100000, uBank: -100000 } };
    return out;
  };

  let NOTICES = null;
  // đã đọc theo tài khoản; người đăng / chủ quán thấy số người đã đọc
  if (!reads['Hoàng Ngọc Tú']) reads = { 'Hoàng Ngọc Tú': ['n0', 'n1'], 'Nguyễn Trâm Anh': ['n0', 'n1', 'n2'], 'Đoàn Hạnh Nguyên': ['n0', 'n1', 'n3'], 'Lê Minh Châu': ['n0', 'n2'] };
  const noticesOut = (name, list) => list.map(n => {
    const o = { ...n, read: (reads[name] || []).includes(n.id) };
    if (n.by === name || staff[name] === 'chủ quán') {
      const others = Object.keys(staff).filter(x => x !== n.by);
      o.canEdit = true; o.readM = others.length; o.readN = others.filter(x => (reads[x] || []).includes(n.id)).length;
    }
    return o;
  });
  // 3 ca chốt mỗi ngày (phút tính từ 0h; ca tối kéo tới 6h sáng hôm sau)
  const CLOSE_FROM = [360, 870, 1200], CLOSE_TO = [870, 1200, 1800];
  const CLOSE_PLAN = [
    { key: 'sáng', label: 'ca sáng', window: 'trước 14:30', names: ['Hoàng Ngọc Tú'] },
    { key: 'chiều', label: 'ca chiều', window: '14:30–20:00', names: ['Đoàn Hạnh Nguyên', 'Nguyễn Trâm Anh'] },
    { key: 'tối', label: 'ca tối', window: 'từ 20:00', names: ['Hoàng Ngọc Tú'] }];
  const slotNow = () => { let m = new Date().getHours() * 60 + new Date().getMinutes(); if (m < 360) m += 1440; return m < 870 ? 0 : m < 1200 ? 1 : 2; };
  const closed = [{ by: '', at: null }, { by: '', at: null }, { by: '', at: null }];
  if (slotNow() > 0) closed[0] = { by: 'Hoàng Ngọc Tú', at: at0(13, 5) };
  window.MOCK_API = async (b) => {
    await wait(b.action === 'uploadPhoto' ? 500 : 300);
    if (b.action === 'staffList') return ok(Object.keys(staff));
    if (b.action === 'welcome') return ok({ quotes: [
      { text: 'Ichi-go ichi-e: mỗi lần gặp gỡ chỉ có một lần. Hãy pha từng ly như thể đó là ly duy nhất khách được uống.', by: 'Trà đạo Nhật Bản' },
      { text: 'Kaizen: hôm nay làm tốt hơn hôm qua một chút là đủ.', by: 'Triết lý Nhật Bản' }], bg: null });
    if (b.action === 'pinLogin') {
      const name = { 111111: 'Đoàn Hạnh Nguyên', 222222: 'Nguyễn Trâm Anh', 333333: 'Hoàng Ngọc Tú', 444444: 'Lê Minh Châu' }[b.pin];
      return name ? ok({ name }) : err('Mã không đúng (lần 1/5). Nếu chắc chắn đúng, báo chủ quán kiểm tra.');
    }
    if (!staff[b.name] || !/^\d{6}$/.test(b.pin || '') || b.pin === '000000') return err('Sai tên hoặc PIN');
    const isHead = staff[b.name] === 'head-barista' || staff[b.name] === 'chủ quán';
    const isOwner = staff[b.name] === 'chủ quán';
    switch (b.action) {
      case 'login':
        return ok({ name: b.name, role: staff[b.name], isHead, serverNow: Date.now(),
          shifts: [{ code: 'FT1', start: '08:00', end: '16:00' }], openSince: open[b.name] || null,
          pendingTasks: tasks.length, pendingApprovals: isHead ? approvals.length : 0, cfg: { ...cfg, level: String(level[b.name]) }, staff: Object.keys(staff), summary: summary(b.name, isHead) });
      case 'summary': return ok(summary(b.name, isHead));
      case 'noticeImg': return ok({ ver: 'demo', data: 'bg-welcome.webp' });
      case 'week': {
        const mon = new Date(); mon.setHours(0, 0, 0, 0); mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7) + 7 * (b.week || 0));
        const plan = { 'Đoàn Hạnh Nguyên': ['FT1', 'FT1', '', 'FT2', 'FT1+16-18', 'S+T', ''],
          'Nguyễn Trâm Anh': ['S', 'C', 'S+C', '', 'T', 'FT2', 'S'], 'Hoàng Ngọc Tú': ['FT2', '', 'FT1', 'S', '', '10-14', 'FT2'] };
        const def = { S: [8, 13], C: [13, 18], T: [18, 23], FT1: [8, 16], FT2: [15, 23] };
        const hm2 = x => String(Math.floor(x)).padStart(2, '0') + ':' + String(Math.round((x % 1) * 60)).padStart(2, '0');
        const days = [...Array(7)].map((_, i) => {
          const d = new Date(mon); d.setDate(d.getDate() + i);
          const people = Object.entries(plan).map(([name, row]) => {
            const parts = row[(i + (b.week || 0) * 2) % 7].split('+').filter(Boolean).map(t => def[t] || t.split('-').map(Number)).sort((x, y) => x[0] - y[0]);
            const blocks = [];
            parts.forEach(([s0, e0], k) => { const last = blocks[blocks.length - 1];
              if (last && s0 <= last.e) { last.e = Math.max(last.e, e0); last.codes += '+' + row[(i + (b.week || 0) * 2) % 7].split('+')[k]; }
              else blocks.push({ s: s0, e: e0, codes: row[(i + (b.week || 0) * 2) % 7].split('+')[k] }); });
            return { name, me: name === b.name, blocks: blocks.map(x => ({ start: d.getTime() + x.s * 36e5, end: d.getTime() + x.e * 36e5, startHM: hm2(x.s), endHM: hm2(x.e), codes: x.codes })) };
          }).filter(p => p.blocks.length).sort((x, y) => x.blocks[0].start - y.blocks[0].start);
          return { date: '', ts: d.getTime(), people };
        });
        return ok({ week: b.week || 0, days });
      }
      case 'uploadPhoto': return ok({ id: 'mock' + (++n) + 'xxxxxxxx' });
      case 'tasks': return ok(tasks.filter(t => !t.to.length || t.to.includes(b.name)));
      case 'completeTask': {
        const t = tasks.find(x => x.id === b.id);
        if (!t) return err('Việc này đã được xử lý');
        if (!b.photoId && !b.skip && !(t.noPhoto && b.done)) return err('Chụp ảnh kết quả, hoặc ghi lý do không làm.');
        tasks = tasks.filter(x => x !== t); doneTasks.push(t);
        return ok({ text: t.text });
      }
      case 'clock': {
        const t = b.at || Date.now();
        if (b.type === 'in') open[b.name] = t; else delete open[b.name];
        const flags = b.loc ? [] : ['không có vị trí'];
        if (!b.selfieId) flags.push('không có selfie');
        if (Date.now() - t > 5 * 6e4) flags.push('gửi muộn');
        return ok({ id: 'cc' + (++n), type: b.type, time: t, flags, distance: b.loc ? 12 : '', selfie: !!b.selfieId, loc: !!b.loc });
      }
      case 'clockNote': return ok({ ok: true });
      case 'makeupOptions': {
        const d = new Date(Date.now() - 864e5), ymd = x => x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
        const d2 = new Date(Date.now() - 2 * 864e5); d2.setHours(18, 2, 0, 0);
        return ok([{ date: ymd(d), startHM: '13:00', endHM: '18:00', codes: 'C', rowId: '', inTime: null, outTime: null, open: false },
          { date: ymd(d2), startHM: '18:00', endHM: '23:00', codes: 'T', rowId: 'cc-old', inTime: d2.getTime(), outTime: null, open: false }]);
      }
      case 'makeup':
        if (String(b.reason || '').trim().length < 5) return err('Ghi lý do quên chấm (ít nhất vài chữ)');
        approvals.push({ id: 'mk' + (++n), date: b.date, name: b.name, shift: '', inTime: b.inTime ? new Date(b.date + 'T' + b.inTime).getTime() : null,
          outTime: b.outTime ? new Date(b.date + 'T' + b.outTime).getTime() : null, flags: 'chấm bù ' + ({ in: 'giờ vào', out: 'giờ ra', both: 'vào + ra' })[b.kind], stage: 'full', note: b.reason, plan: [{ startHM: b.startHM, endHM: '23:00', codes: '' }] });
        return ok({ id: 'mk' + n, flags: ['chấm bù'] });
      case 'markRead': reads[b.name] = (reads[b.name] || []).filter(x => x !== b.id).concat(b.id); return ok({ ok: true });
      case 'editNotice': {
        const i = NOTICES.findIndex(x => x.id === b.id);
        if (i < 0) return err('Thông báo đã được gỡ');
        const x = NOTICES[i];
        if (x.by !== b.name && !isOwner) return err('Chỉ người đăng hoặc chủ quán sửa được thông báo này');
        Object.assign(x, { title: b.title.trim(), body: b.body.trim(), tag: b.tag, edited: Date.now(), img: b.removePhoto ? false : (x.img || !!b.photo) });
        if (b.renotify) { x.id = 'n' + (++n) + 'x'; reads[b.name] = (reads[b.name] || []).concat(x.id); }
        return ok({ id: x.id, notices: noticesOut(b.name, NOTICES) });
      }
      case 'noticePhoto': { const x = NOTICES.find(y => y.id === b.id); if (x) x.img = true; return ok({ notices: noticesOut(b.name, NOTICES) }); }
      case 'recipes': return ok({ adv: isHead || Number(level[b.name]) >= 2, list: recipes.filter(r => r.group !== 'BTP nâng cao' || isHead || Number(level[b.name]) >= 2), shelf: cfg.shelf });
      case 'recipeImg': return ok({ ver: 'demo', data: 'bg-welcome.webp' });
      case 'recurList': return isOwner ? ok(recur.map(r => ({ ...r, label: recurLabel(r) }))) : err('Chỉ chủ quán làm được việc này');
      case 'recurSave': {
        if (!isOwner) return err('Chỉ chủ quán làm được việc này');
        if (!String(b.text || '').trim()) return err('Ghi việc cần làm');
        const r = { id: b.id || 'v' + (++n), text: b.text.trim(), repeat: b.repeat, days: b.days, ca: b.ca, photo: b.photo !== false };
        recur = b.id ? recur.map(x => x.id === b.id ? r : x) : recur.concat(r);
        return ok(recur.map(x => ({ ...x, label: recurLabel(x) })));
      }
      case 'recurDelete': recur = recur.filter(x => x.id !== b.id); return ok(recur.map(x => ({ ...x, label: recurLabel(x) })));
      case 'submitOpening':
        tasks = tasks.filter(t => !(b.completed || []).some(c => c.id === t.id));
        return ok({ id: 'r' + n, zaloText: `(á) · Đầu ca sáng · (thử)\nMở quầy: ${b.name}\n[${Object.keys(b.photos).length} ảnh]` });
      case 'submitClosing': {
        const m = b.money;
        const sp = (b.expenses || []).reduce((s, x) => s + (Number(x.amount) || 0), 0);
        const dC = m.cash - (m.opening || 0) - m.ipCash + sp;
        const miss = (b.expenses || []).find(x => !x.photoId);
        if (miss) return err('Chụp phiếu chi cho khoản "' + miss.name + '"');
        const sl = b.slot === undefined ? slotNow() : b.slot;
        if (!b.editOf && closed[sl].by) return err('Chốt ' + CLOSE_PLAN[sl].label + ' (' + CLOSE_PLAN[sl].window + ') đã có báo cáo của ' + closed[sl].by + '. Mỗi ca chỉ chốt một lần.');
        if (!b.editOf) closed[sl] = { by: b.name, at: Date.now() };
        return ok({ id: b.editOf || 'r' + n, edited: !!b.editOf, alert: dC < -200000, compEach: 0, flags: [], people: [b.name],
          zaloText: `(á) · Chốt ca (thử)\nGiữ ca: ${b.name}\nDoanh thu iPOS: ${fmt(m.ipRevenue)}\nKét: lệch ${fmt(dC)}\nGiao ca sau: ${(b.handover || []).map(h => h.text).join(' · ') || '—'}` });
      }
      case 'approvals':
        if (!isHead) return err('Chỉ head-barista hoặc chủ quán được làm việc này');
        if (b.id) { const x = approvals.find(a => a.id === b.id) || approvedDone.find(a => a.id === b.id); return x ? ok([{ plan: [], stage: 'full', ...x, selfieIn: x.selfieIn || null, selfieOut: x.selfieOut || null }]) : err('Không tìm thấy lượt này'); }
        // lite: không kèm ảnh, app tải ảnh sau
        return ok(b.lite ? approvals.map(({ selfieIn, selfieOut, ...x }) => x) : approvals);
      case 'postNotice': {
        if (!isHead) return err('Chỉ head-barista hoặc chủ quán được làm việc này');
        const id = 'n' + (++n) + 'p';
        NOTICES.unshift({ id, title: b.title.trim(), body: b.body.trim(), date: Date.now(), img: !!b.photo, tag: b.tag, by: b.name || 'Bạn' });
        reads[b.name] = (reads[b.name] || []).concat(id);
        return ok({ id, notices: noticesOut(b.name, NOTICES) });
      }
      case 'deleteNotice': {
        const i = b.id ? NOTICES.findIndex(x => x.id === b.id) : b.i;
        if (i >= 0) NOTICES.splice(i, 1);
        return ok({ notices: noticesOut(b.name, NOTICES) });
      }
      case 'approvalsDone': return isHead ? ok(approvedDone.map(x => ({ plan: [], stage: 'full', ...x, selfieIn: undefined, selfieOut: undefined }))) : err('Chỉ head-barista hoặc chủ quán được làm việc này');
      case 'approve':
        if (b.op === 'reopen') { const x = approvedDone.find(a => a.id === b.id); approvedDone = approvedDone.filter(a => a.id !== b.id);
          if (x) approvals.push({ id: x.id, date: x.date, name: x.name, shift: x.shift, inTime: x.inTime, outTime: x.outTime, flags: x.flags, stage: 'full', selfieIn: null, selfieOut: null, plan: [] });
          return ok({ status: 'chờ duyệt' }); }
        { const z = approvals.find(a => a.id === b.id); if (z && z.stage === 'in' && b.op === 'edit' && b.outTime) return err('Nhân viên còn trong ca: chỉ sửa được giờ vào. Giờ ra duyệt sau khi chấm ra.'); }
        { const y = b.op === 'reject' ? null : approvedDone.find(a => a.id === b.id);
          if (y) { // vòng 2
            if (b.op === 'edit') { y.status = 'đã sửa'; y.reason = (y.reason ? y.reason + ' → ' : '') + b.reason; y.inTime = new Date(new Date(y.inTime).toDateString() + ' ' + b.inTime).getTime(); if (b.outTime) y.outTime = new Date(new Date(y.outTime).toDateString() + ' ' + b.outTime).getTime(); y.flags = ''; }
            y.by = b.name; return ok({ status: y.status }); } }
        { const x = approvals.find(a => a.id === b.id); if (x) approvedDone.unshift({ ...x, status: b.op === 'edit' ? 'đã sửa' : 'đã duyệt', by: b.name, reason: b.reason || '', flags: b.op === 'edit' ? String(x.flags || '').split('; ').filter(f => !/^(đi trễ|về sớm)/.test(f)).join('; ') : x.flags, plan: x.plan && x.plan.length ? x.plan : [{ startHM: '13:00', endHM: '18:00', codes: 'C' }] }); }
        if (b.op === 'reject') {
          if (String(b.reason || '').trim().length < 3) return err('Không duyệt cần ghi lý do');
          const x = approvals.find(a => a.id === b.id) || approvedDone.find(a => a.id === b.id);
          approvals = approvals.filter(a => a.id !== b.id); approvedDone = approvedDone.filter(a => a.id !== b.id);
          if (x) approvedDone.unshift({ ...x, status: 'không duyệt', by: b.name, reason: b.reason });
          return ok({ status: 'không duyệt' });
        }
        approvals = approvals.filter(a => a.id !== b.id);
        if (b.op === 'edit' && !b.outTime) return ok({ status: 'đã duyệt vào' });
        return ok({ status: b.op === 'edit' ? 'đã sửa' : 'đã duyệt' });
    }
    return err('Yêu cầu không hợp lệ');
  };
})();
