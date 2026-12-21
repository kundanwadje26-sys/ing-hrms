/* ING Multitech HRMS — user interface.
   Plain JavaScript, no build step. Screens are functions that return HTML;
   clicks, changes and form submits are handled by delegation (data-act / data-change / data-form). */
(function () {
  'use strict';
  const P = window.Payroll;
  const app = document.getElementById('app');

  /* ---------- helpers ---------- */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = n => '₹' + Math.round(n || 0).toLocaleString('en-IN');
  const num = n => (Math.round((n || 0) * 100) / 100).toLocaleString('en-IN');
  const D = () => DB.data;
  const todayS = () => P.ymd(new Date());
  const curMonth = () => todayS().slice(0, 7);
  const addMonth = (ym, k) => { const [y, m] = ym.split('-').map(Number); return P.ymd(new Date(y, m - 1 + k, 1)).slice(0, 7); };
  const prevMonth = () => addMonth(curMonth(), -1);
  const monthName = ym => { const [y, m] = ym.split('-'); return new Date(+y, +m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }); };
  const dateFmt = s => s ? P.parse(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '–';
  const dShort = s => s ? P.parse(s).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }) : '–';
  const timeFmt = iso => iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '–';
  const dtFmt = iso => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const hrs = h => { h = h || 0; const H = Math.floor(h), M = Math.round((h - H) * 60); return M === 60 ? (H + 1) + 'h' : H + 'h' + (M ? ' ' + String(M).padStart(2, '0') + 'm' : ''); };
  const initials = n => String(n || '?').split(' ').map(x => x[0]).slice(0, 2).join('');
  const avatar = (e, size = '') => {
    const ph = e && typeof e.photo === 'string' && e.photo.startsWith('data:image/') ? e.photo : '';
    return `<span class="av${size ? ' ' + size : ''}" aria-hidden="true">${ph ? `<img src="${esc(ph)}" alt="">` : esc(initials(e?.name))}</span>`;
  };
  const mask = s => s ? '•••• ' + String(s).slice(-4) : '–';
  const haversine = (a, b) => {
    const R = 6371000, t = x => x * Math.PI / 180;
    const dLat = t(b.lat - a.lat), dLng = t(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(t(a.lat)) * Math.cos(t(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };

  const ROLE = { employee: 'Employee', manager: 'Manager', hr: 'HR', accounts: 'Accounts', management: 'Management' };
  const PERM = {
    allEmployees: ['hr', 'accounts', 'management'],
    editEmployees: ['hr'],
    approve: ['manager', 'hr'],
    approveAdvance: ['hr', 'accounts', 'management'],
    runPayroll: ['accounts'],
    viewPayroll: ['accounts', 'hr', 'management'],
    reports: ['manager', 'hr', 'accounts', 'management'],
    settings: ['hr', 'accounts'],
    users: ['hr'],
    audit: ['hr', 'management'],
    restore: ['hr']
  };
  let me = null;
  const can = p => !!me && PERM[p].includes(me.user.role);
  const empById = id => D().employees.find(e => e.id === id);
  const siteName = id => (D().sites.find(s => s.id === id) || {}).name || '–';
  const projName = id => (D().projects.find(p => p.id === id) || {}).name || '–';
  const isActive = e => e.status === 'Active';
  const locked = ym => !!D().payrollRuns[ym];
  const log = (action, entity, detail) => DB.audit(me && me.user, action, entity, detail);

  function scope() {
    const r = me.user.role, all = D().employees;
    if (PERM.allEmployees.includes(r)) return all;
    if (r === 'manager') return all.filter(e => e.id === me.emp?.id || e.managerId === me.emp?.id);
    return all.filter(e => e.id === me.emp?.id);
  }
  function canActOn(emp) {
    if (!emp || emp.id === me.emp?.id) return false;
    if (me.user.role === 'hr') return true;
    return me.user.role === 'manager' && emp.managerId === me.emp?.id;
  }
  const codeClass = c => ({ P: 'ok', HD: 'warn', A: 'bad', MP: 'bad', IN: 'info', LOP: 'bad', 'LOP½': 'bad' }[c] ||
    (/^(CL|SL|EL)/.test(c) ? 'info' : ''));
  const codeLabel = c => ({ P: 'Present', HD: 'Half day', A: 'Absent', MP: 'Missed punch', IN: 'Punched in', WO: 'Weekly off',
    H: 'Holiday', NJ: 'Not joined', EX: 'Exited', '-': '' }[c] || c + ' leave');

  /* ---------- UI primitives ---------- */
  function toast(msg) {
    $$('.toast').forEach(t => t.remove());
    const t = document.createElement('div');
    t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
    document.body.append(t); setTimeout(() => t.remove(), 3500);
  }
  function modal(title, html, wide) {
    closeModal();
    const m = document.createElement('div');
    m.className = 'modal' + (wide ? ' wide' : ''); m.id = 'modal';
    m.innerHTML = `<div role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="mh"><h2>${esc(title)}</h2><button class="btn sec sm" data-act="close">Close</button></div>${html}</div>`;
    m.addEventListener('click', e => { if (e.target === m) closeModal(); });
    document.body.append(m);
    return m;
  }
  function closeModal() { const m = $('#modal'); if (m) m.remove(); }
  function ask(title, msgHtml, { input, okText = 'Confirm', danger } = {}) {
    return new Promise(res => {
      const m = modal(title, `<form class="form" id="askf"><div>${msgHtml}</div>${input ? `<label>${esc(input)}<textarea id="askv" required></textarea></label>` : ''}
        <div class="row end"><button type="button" class="btn sec" id="askno">Cancel</button><button class="btn ${danger ? 'bad' : ''}">${esc(okText)}</button></div></form>`);
      let done = false;
      const fin = v => { if (done) return; done = true; closeModal(); res(v); };
      m.querySelector('#askno').onclick = () => fin(false);
      m.querySelector('#askf').onsubmit = e => { e.preventDefault(); fin(input ? m.querySelector('#askv').value.trim() : true); };
    });
  }
  const badge = (txt, cls = '') => `<span class="b ${cls}">${esc(txt)}</span>`;
  const statusBadge = s => badge(s, { Approved: 'ok', Pending: 'warn', Rejected: 'bad', Cancelled: '', Closed: 'info' }[s] || '');
  const opt = (v, label, sel) => `<option value="${esc(v)}"${String(v) === String(sel) ? ' selected' : ''}>${esc(label)}</option>`;
  const tabs = (stateKey, cur, list) => `<div class="tabs" role="tablist">${list.map(([v, l]) =>
    `<a role="tab" aria-selected="${v === cur}" class="${v === cur ? 'on' : ''}" data-act="set" data-s="${stateKey}" data-k="tab" data-val="${v}">${l}</a>`).join('')}</div>`;
  const bars = (rows, cls = '') => {
    const max = Math.max(1, ...rows.map(r => r[1]));
    return `<div class="bars">${rows.map(([l, v, t]) => `<div class="bar ${cls}"><span>${esc(l)}</span><i><b style="width:${(v / max * 100).toFixed(1)}%"></b></i><strong>${esc(t ?? num(v))}</strong></div>`).join('')}</div>`;
  };
  const kpi = (label, value, sub, hot) => `<div class="kpi${hot ? ' hot' : ''}"><small>${esc(label)}</small><strong>${value}</strong>${sub ? `<em>${sub}</em>` : ''}</div>`;

  // CSV / exports
  const EXPORTS = {};
  const csv = rows => rows.map(r => r.map(v => { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(',')).join('\r\n');
  function exportBtns(key, filename, rows) {
    EXPORTS[key] = { filename, text: csv(rows) };
    return `<button class="btn sec sm" data-act="dl" data-key="${key}">Download CSV</button><button class="btn ghost sm" data-act="cp" data-key="${key}">Copy</button>`;
  }
  function download(name, text, type = 'text/csv') {
    try {
      const blob = new Blob([type === 'text/csv' ? '\ufeff' + text : text], { type });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      toast('Downloading ' + name);
    } catch (e) { toast('Download was blocked here — use Copy instead'); }
  }
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); toast('Copied — paste into Excel or a text file'); }
    catch (e) { toast('The browser blocked copying'); }
  }

  /* ---------- icons ---------- */
  const IC = {
    home: 'M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z',
    pin: 'M12 22s-7-6.3-7-12a7 7 0 0 1 14 0c0 5.7-7 12-7 12zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
    cal: 'M4 5h16v16H4zM4 10h16M8 3v4M16 3v4',
    leaf: 'M5 20c0-9 6-15 15-15 0 9-6 15-15 15zM5 20l8-8',
    clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
    wallet: 'M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H3zM3 7l12-4v4M16 13.5h2',
    users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6s7 2 7 6M16 3.5a4 4 0 0 1 0 7.5M18 15c2.5.5 4 2.5 4 6',
    rupee: 'M6 4h12M6 9h12M9 4c6 0 6 10 0 10H6l9 7',
    doc: 'M6 2h9l5 5v15H6zM14 2v6h6M9 13h8M9 17h8',
    chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
    gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 12h2M18 12h2M12 4v2M12 18v2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M6.3 17.7l1.4-1.4M16.3 7.7l1.4-1.4',
    shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4',
    user: 'M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM3 22c0-5 4-8 9-8s9 3 9 8',
    more: 'M5 12h.01M12 12h.01M19 12h.01'
  };
  const icon = k => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${k === 'more' ? 3.5 : 2}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${IC[k]}"/></svg>`;

  /* ---------- routes ---------- */
  const ALL = Object.keys(ROLE);
  const ROUTES = [
    { id: 'dashboard', label: 'Home', ic: 'home', roles: ALL },
    { id: 'punch', label: 'Punch', ic: 'pin', roles: ALL, needEmp: true },
    { id: 'attendance', label: 'Attendance', ic: 'cal', roles: ALL },
    { id: 'leaves', label: 'Leave', ic: 'leaf', roles: ALL },
    { id: 'overtime', label: 'Overtime', ic: 'clock', roles: ALL },
    { id: 'advances', label: 'Advances', ic: 'wallet', roles: ALL },
    { id: 'employees', label: 'Employees', ic: 'users', roles: ['manager', 'hr', 'accounts', 'management'] },
    { id: 'payroll', label: 'Payroll', ic: 'rupee', roles: PERM.viewPayroll },
    { id: 'payslips', label: 'Payslips', ic: 'doc', roles: ALL },
    { id: 'reports', label: 'Reports', ic: 'chart', roles: PERM.reports },
    { id: 'settings', label: 'Settings', ic: 'gear', roles: PERM.settings },
    { id: 'security', label: 'Audit & backup', ic: 'shield', roles: PERM.audit },
    { id: 'profile', label: 'My profile', ic: 'user', roles: ALL }
  ];
  const allowed = r => r.roles.includes(me.user.role) && (!r.needEmp || me.emp);
  function currentRoute() {
    const id = (location.hash || '#dashboard').slice(1);
    return ROUTES.find(r => r.id === id && allowed(r)) || ROUTES[0];
  }

  // view state
  const freshState = () => ({
    att: { tab: null, date: todayS(), month: curMonth(), emp: null, proj: '', site: '' },
    lv: { tab: null },
    ot: { month: curMonth(), filter: 'Pending' },
    adv: { tab: null },
    emp: { proj: '', site: '', status: 'Active' },
    pay: { month: prevMonth() },
    slip: { month: '' },
    rep: { tab: 'att', month: prevMonth(), asOn: todayS(), from: curMonth() + '-01', to: todayS() },
    set: { tab: 'company' },
    sec: { tab: 'audit' }
  });
  let ST = freshState();
  const PS = { pos: null, err: '', busy: false, site: null, proj: null };
  let TICK = null;

  function render() {
    if (!me) return renderLogin();
    if (me.user.mustChange && location.hash !== '#profile') { location.hash = '#profile'; return; }
    const r = currentRoute(), nav = ROUTES.filter(allowed);
    const quick = ['dashboard', 'punch', 'attendance', 'leaves'].filter(id => nav.some(n => n.id === id));
    for (const n of nav) if (quick.length < 4 && !quick.includes(n.id)) quick.push(n.id);
    const link = n => `<a href="#${n.id}" class="${n.id === r.id ? 'on' : ''}"${n.id === r.id ? ' aria-current="page"' : ''}>${icon(n.ic)}<span>${n.label}</span></a>`;
    app.innerHTML = `<header class="top"><div class="brand"><b>ING</b>Multitech<span>HRMS</span></div>
      <div class="who"><span class="role">${ROLE[me.user.role]}</span>
        <button class="mebtn" data-act="menu" aria-haspopup="true" aria-expanded="false" aria-controls="umenu">${avatar(me.emp || { name: me.user.username }, 'sm')}<span class="nm">${esc(me.emp?.name || me.user.username)}</span></button></div></header>
      <div class="umenu" id="umenu" hidden role="menu">
        <div class="row">${avatar(me.emp || { name: me.user.username }, 'lg')}<div><b>${esc(me.emp?.name || me.user.username)}</b>
          <div class="small muted">${esc(me.emp?.designation || '')}${me.emp ? ' · ' + esc(me.emp.code) : ''}</div><div class="small muted">${ROLE[me.user.role]} access</div></div></div>
        ${me.emp ? `<button class="mi" data-act="org" data-id="${me.emp.id}" role="menuitem">${icon('users')}Hierarchy</button>
        <label class="mi" role="menuitem">${icon('user')}Change photo<input type="file" accept="image/*" data-change="photo" data-id="${me.emp.id}" hidden></label>` : ''}
        <a class="mi" href="#profile" role="menuitem">${icon('gear')}My profile & password</a>
        <button class="mi" data-act="logout" role="menuitem">${icon('shield')}Log out</button>
      </div>
      <div class="shell"><nav class="side" aria-label="Main menu">${nav.map(link).join('')}</nav><main id="main"></main></div>
      <nav class="bnav" aria-label="Quick menu">${quick.map(id => link(nav.find(n => n.id === id))).join('')}
        <a href="#" data-act="more">${icon('more')}<span>More</span></a></nav>
      <div class="drawer" id="drawer"><nav aria-label="All screens">${nav.map(link).join('')}</nav></div>`;
    clearInterval(TICK);
    const main = $('#main');
    try { main.innerHTML = VIEWS[r.id](); }
    catch (e) { console.error(e); main.innerHTML = `<div class="note bad">Something went wrong on this screen: ${esc(e.message)}</div>`; }
    if (r.id === 'punch') startClock();
  }

  /* ---------- login ---------- */
  const loginArt = () => `<svg viewBox="0 0 600 600" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs><pattern id="g" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0v40" fill="none" stroke="#ffffff14"/></pattern></defs>
    <rect width="600" height="600" fill="url(#g)"/>
    <path d="M120 420 C220 300 300 360 380 230 S520 140 540 90" fill="none" stroke="#ffd84a" stroke-width="3" stroke-dasharray="10 9" opacity=".8"/>
    ${[[120, 420, 'Pune'], [380, 230, 'Mumbai'], [540, 90, 'Nagpur']].map(([x, y, n]) => `<g transform="translate(${x} ${y})">
      <circle r="46" fill="#ffd84a" opacity=".12"/><circle r="24" fill="#ffd84a" opacity=".2"/>
      <path d="M0 6s-14-12-14-24a14 14 0 0 1 28 0c0 12-14 24-14 24z" fill="#ffd84a"/><circle cy="-18" r="5" fill="#101418"/>
      <text y="30" text-anchor="middle" fill="#f2f4f6" font-size="15" font-weight="700" font-family="Manrope,sans-serif">${n}</text></g>`).join('')}
  </svg>`;
  function renderLogin(msg) {
    clearInterval(TICK);
    const demo = D().meta && D().meta.demo;
    app.innerHTML = `<div class="login"><div class="art">${loginArt()}<div class="brand" style="font-size:20px"><b>ING</b>Multitech Group</div>
      <h1>Attendance, leave and payroll in one place.</h1><p>Punch in from site with GPS, apply for leave and get your payslip — on your phone or at your desk.</p></div>
      <form id="loginf" class="form" autocomplete="on"><h2 style="font-size:26px">Sign in</h2>
      ${msg ? `<div class="note bad" role="alert">${esc(msg)}</div>` : ''}
      <label>Username<input id="lu" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
      <label>Password<input id="lp" name="password" type="password" autocomplete="current-password" required></label>
      <button class="btn">Sign in</button>
      ${demo ? `<div class="demo"><p class="small muted" style="margin:4px 0">Demo accounts — tap one to sign in as that role (password Ing@2026):</p>
        ${D().users.filter(u => u.active).map(u => `<button type="button" data-fill="${esc(u.username)}"><b>${esc(u.username)}</b><span>${ROLE[u.role]} · ${esc(empById(u.empId)?.name || '')}</span></button>`).join('')}</div>` : ''}
      </form></div>`;
    $('#loginf').onsubmit = e => { e.preventDefault(); login($('#lu').value.trim(), $('#lp').value); };
    $$('[data-fill]').forEach(b => b.onclick = () => { $('#lu').value = b.dataset.fill; $('#lp').value = 'Ing@2026'; login(b.dataset.fill, 'Ing@2026'); });
  }
  async function login(u, p) {
    const k = u.toLowerCase(), f = DB.failures.get();
    if (f[k] && f[k].n >= 5 && Date.now() - f[k].t < 5 * 60000) return renderLogin('Too many wrong attempts. Try again in 5 minutes.');
    const user = D().users.find(x => x.username.toLowerCase() === k && x.active);
    const ok = user && (await DB.hashPw(p, user.salt)) === user.pw;
    if (!ok) {
      f[k] = { n: ((f[k] && f[k].n) || 0) + 1, t: Date.now() }; DB.failures.set(f);
      DB.audit({ username: k, role: '-' }, 'Login failed', 'User', k);
      return renderLogin('Wrong username or password.');
    }
    delete f[k]; DB.failures.set(f);
    DB.session.set({ uid: user.id, last: Date.now() });
    DB.audit(user, 'Login', 'User', user.username);
    start(user);
  }
  function start(user) {
    me = { user, emp: empById(user.empId) || null };
    DB.dailySnapshot();
    if (!location.hash || location.hash === '#') location.hash = '#dashboard';
    render();
  }
  function logout(msg) {
    if (me) DB.audit(me.user, 'Logout', 'User', msg ? 'auto' : '');
    me = null; DB.session.clear(); closeModal(); PS.pos = null; PS.site = PS.proj = null; PS.err = ''; ST = freshState();
    renderLogin(msg);
  }
  let lastAct = Date.now();
  ['pointerdown', 'keydown'].forEach(ev => addEventListener(ev, () => {
    lastAct = Date.now();
    const s = DB.session.get();
    if (me && s && Date.now() - s.last > 30000) { s.last = Date.now(); DB.session.set(s); }
  }, true));
  setInterval(() => { if (me && Date.now() - lastAct > D().settings.sessionMinutes * 60000) logout('You were signed out after a period of inactivity.'); }, 20000);

  /* ---------- pending approvals ---------- */
  function pending() {
    const emps = D().employees.filter(canActOn), ids = new Set(emps.map(e => e.id));
    const leaves = D().leaves.filter(l => l.status === 'Pending' && ids.has(l.empId)).length;
    let ot = 0;
    if (emps.length) {
      const ctx = DB.ctx();
      for (const ym of [prevMonth(), curMonth()]) {
        if (locked(ym)) continue;
        for (const e of emps) if (P.employedIn(e, ym)) ot += P.monthAttendance(ctx, e, ym).days.filter(x => x.ot > 0 && x.otApproved == null).length;
      }
    }
    const adv = can('approveAdvance') ? D().advances.filter(a => a.status === 'Pending' && a.empId !== me.emp?.id).length : 0;
    return { leaves, ot, adv, total: leaves + ot + adv };
  }

  /* ---------- org chart (Teams-style) ---------- */
  const orgCard = (e, cls = '') => `<button class="oc ${cls}" data-act="org" data-id="${e.id}" title="Show ${esc(e.name)}'s place in the organisation">
    ${avatar(e)}<span class="ot"><b>${esc(e.name)}</b><small>${esc(e.designation)}</small><small>${esc(e.dept)} · ${esc(siteName(e.siteId))}</small></span></button>`;
  function orgChart(id) {
    const all = D().employees.filter(isActive), byId = Object.fromEntries(all.map(e => [e.id, e]));
    const e = byId[id] || byId[me.emp?.id] || all[0];
    if (!e) return toast('No employees yet');
    const chain = [], seen = new Set([e.id]);
    for (let m = byId[e.managerId]; m && !seen.has(m.id); m = byId[m.managerId]) { chain.unshift(m); seen.add(m.id); }
    const reports = all.filter(x => x.managerId === e.id).sort((a, b) => a.name.localeCompare(b.name));
    const peers = e.managerId ? all.filter(x => x.managerId === e.managerId && x.id !== e.id) : [];
    const html = `<div class="org">
      ${chain.map(m => orgCard(m) + '<i class="ol"></i>').join('')}
      ${orgCard(e, 'focus')}
      ${reports.length ? `<i class="ol"></i><div class="olab">${reports.length} direct report${reports.length > 1 ? 's' : ''}</div><div class="orep">${reports.map(r => orgCard(r)).join('')}</div>` : '<p class="small muted" style="margin:10px 0 0">No direct reports</p>'}
      ${peers.length ? `<div class="olab mt">Works with (same manager)</div><div class="orep peers">${peers.map(r => orgCard(r)).join('')}</div>` : ''}
    </div>
    <div class="row end mt">${me.emp && e.id !== me.emp.id ? `<button class="btn sec sm" data-act="org" data-id="${me.emp.id}">Back to me</button>` : ''}
      ${can('allEmployees') || canActOn(e) || e.id === me.emp?.id ? `<button class="btn ghost sm" data-act="emp" data-id="${e.id}">Full profile</button>` : ''}</div>`;
    const m = $('#modal');
    if (m && m.dataset.org) { m.querySelector('.ob').innerHTML = html; m.firstElementChild.scrollTop = 0; return; }
    const md = modal('Organisation chart', `<p class="small muted" style="margin:-6px 0 12px">Tap anyone to see their manager and team.</p><div class="ob">${html}</div>`, true);
    md.dataset.org = '1';
  }
  function toggleMenu(open) {
    const m = $('#umenu'), b = $('.mebtn');
    if (!m) return;
    m.hidden = open === undefined ? !m.hidden : !open;
    b && b.setAttribute('aria-expanded', String(!m.hidden));
  }
  // shrink and centre-crop a photo to 192 x 192 JPEG (about 10-20 KB) before saving
  function readPhoto(file) {
    return new Promise((res, rej) => {
      if (!file || !/^image\//.test(file.type)) return rej(new Error('Please choose a photo (JPG or PNG)'));
      if (file.size > 15 * 1024 * 1024) return rej(new Error('That photo is larger than 15 MB'));
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        const S = 192, c = document.createElement('canvas'), k = Math.min(img.width, img.height);
        c.width = c.height = S;
        const g = c.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, S, S);
        g.drawImage(img, (img.width - k) / 2, (img.height - k) / 2, k, k, 0, 0, S, S);
        URL.revokeObjectURL(url);
        res(c.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Could not read that image')); };
      img.src = url;
    });
  }
  const canEditPhoto = e => e && (e.id === me.emp?.id || can('editEmployees'));
  const photoControls = e => canEditPhoto(e) ? `<div class="row"><label class="btn sec sm" style="cursor:pointer">${e.photo ? 'Change photo' : 'Add photo'}<input type="file" accept="image/*" data-change="photo" data-id="${e.id}" hidden></label>
    ${e.photo ? `<button class="btn ghost sm" data-act="photodel" data-id="${e.id}">Remove photo</button>` : ''}</div>` : '';

  /* =================== VIEWS =================== */
  const VIEWS = {};

  /* ----- dashboard ----- */
  VIEWS.dashboard = () => {
    const ctx = DB.ctx(), t = ctx.today, r = me.user.role, hr = new Date().getHours();
    const greet = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
    let h = `<div class="head"><h1>${greet}, ${esc((me.emp?.name || me.user.username).split(' ')[0])}</h1>
      <span class="muted">${new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span></div>`;
    if (me.emp) {
      const rec = ctx.attIndex[me.emp.id + '|' + t];
      const { summary: s } = P.monthAttendance(ctx, me.emp, curMonth());
      const lb = me.emp.leaveBal;
      const status = !rec ? 'Not punched in yet' : !rec.out ? 'In since ' + timeFmt(rec.in.t) : 'Done · ' + hrs(P.hoursBetween(rec.in.t, rec.out.t));
      h += `<div class="kpis">
        <a class="kpi hot" href="#punch" style="text-decoration:none"><small>Today</small><strong>${!rec ? 'Punch in' : !rec.out ? 'Punch out' : 'Day done'}</strong><em>${esc(status)}</em></a>
        ${kpi('Present this month', num(s.present), `of ${s.employed - s.wo - s.hol} working days so far`)}
        ${kpi('Hours this month', hrs(s.hours), `Overtime ${num(s.ot)} h · ${num(s.otApproved)} h approved`)}
        ${kpi('Leave balance', num(lb.CL + lb.SL + lb.EL) + ' days', `CL ${num(lb.CL)} · SL ${num(lb.SL)} · EL ${num(lb.EL)}`)}</div>`;
    }
    if (['manager', 'hr', 'management'].includes(r)) h += teamPanel(ctx);
    if (['accounts', 'hr', 'management'].includes(r)) h += payPanel();
    if (me.emp) h += myRequests();
    return h;
  };

  function teamPanel(ctx) {
    const t = ctx.today, emps = scope().filter(isActive).filter(e => !e.doj || e.doj <= t);
    const off = P.isOffDay(ctx.settings, ctx.holidays, t);
    let present = 0, onLeave = 0, outside = 0;
    const byProj = {}, inList = [];
    for (const e of emps) {
      const rec = ctx.attIndex[e.id + '|' + t];
      if (rec && rec.in) {
        present++; byProj[rec.projectId] = (byProj[rec.projectId] || 0) + 1;
        if (rec.in.inFence === false) outside++;
        inList.push([e, rec]);
      } else if (P.leaveOn(ctx.leaves, e.id, t)) onLeave++;
    }
    const pend = pending();
    const days = [];
    for (let d = new Date(), i = 0; days.length < 14 && i < 45; i++, d.setDate(d.getDate() - 1)) {
      const ds = P.ymd(d);
      if (!P.isOffDay(ctx.settings, ctx.holidays, ds)) days.unshift(ds);
    }
    const trend = days.map(ds => {
      const pool = emps.filter(e => e.doj <= ds);
      const n = pool.filter(e => { const x = ctx.attIndex[e.id + '|' + ds]; return x && x.in; }).length;
      return [ds, pool.length ? Math.round(n / pool.length * 100) : 0];
    });
    const label = me.user.role === 'manager' ? 'My team' : 'Workforce';
    return `<h2 class="mt">${label} today</h2>
      <div class="kpis">
        ${kpi('Active staff', emps.length, `${D().sites.length} locations`)}
        ${kpi('Present now', present, off ? 'Today is an off day' : `${emps.length ? Math.round(present / emps.length * 100) : 0}% of staff`, true)}
        ${kpi('On leave', onLeave, '')}
        ${kpi('Not punched in', off ? '–' : Math.max(0, emps.length - present - onLeave), outside ? `${outside} punched in outside geofence` : '')}
        <a class="kpi" href="#leaves" style="text-decoration:none"><small>Waiting for you</small><strong>${pend.total}</strong><em>${pend.leaves} leave · ${pend.ot} overtime · ${pend.adv} advance</em></a>
      </div>
      <div class="grid g2">
        <div class="card"><h3>Attendance, last 14 working days</h3>
          <div class="cols" role="img" aria-label="Daily attendance percentage">${trend.map(([ds, p], i) => `<div class="${i === trend.length - 1 ? 'last' : ''}" title="${dShort(ds)}: ${p}%"><span>${p}</span><span class="c" style="height:${Math.max(2, p)}px"></span><span>${P.parse(ds).getDate()}</span></div>`).join('')}</div></div>
        <div class="card"><h3>On site now, by project</h3>${present ? bars(Object.entries(byProj).map(([k, v]) => [projName(k), v])) : '<p class="muted">Nobody has punched in yet today.</p>'}</div>
      </div>
      ${inList.length ? `<div class="tbl scroll mt"><table class="stack"><thead><tr><th>Employee</th><th>In</th><th>Out</th><th>Site</th><th>GPS</th></tr></thead><tbody>
        ${inList.slice(0, 10).map(([e, x]) => `<tr><td><b>${esc(e.name)}</b> <span class="muted small">${esc(e.code)}</span></td><td>${timeFmt(x.in.t)}</td><td>${x.out ? timeFmt(x.out.t) : badge('Working', 'info')}</td><td>${esc(siteName(x.siteId))}</td><td>${x.in.inFence === false ? badge('Outside', 'bad') : badge('In geofence', 'ok')}</td></tr>`).join('')}
      </tbody></table></div>` : ''}`;
  }

  function payPanel() {
    const months = Object.keys(D().payrollRuns).sort();
    const adv = D().advances.filter(a => a.status === 'Approved').reduce((s, a) => s + a.balance, 0);
    if (!months.length) return `<h2 class="mt">Payroll</h2><div class="empty">No payroll has been locked yet. Open <a href="#payroll">Payroll</a> to run a month.</div>`;
    const ym = months[months.length - 1], run = D().payrollRuns[ym], S = sumSlips(run.slips);
    const byProj = {};
    for (const s of run.slips) byProj[s.emp.projectId] = (byProj[s.emp.projectId] || 0) + s.ctc;
    return `<h2 class="mt">Payroll · ${monthName(ym)}</h2>
      <div class="kpis">
        ${kpi('Net payout', inr(S.net), `${run.slips.length} employees`, true)}
        ${kpi('Gross + overtime', inr(S.total), `Overtime ${inr(S.ot)}`)}
        ${kpi('Employer PF + ESIC', inr(S.erPF + S.erESIC), `Cost to company ${inr(S.ctc)}`)}
        ${kpi('Statutory dues', inr(S.pf + S.erPF + S.esic + S.erESIC + S.pt + S.tds), 'PF, ESIC, PT and TDS to deposit')}
        ${kpi('Advances outstanding', inr(adv), 'Recovered through payroll')}
      </div>
      <div class="card"><h3>Payroll cost by project</h3>${bars(Object.entries(byProj).map(([k, v]) => [projName(k), v, inr(v)]), 'y')}</div>`;
  }

  function myRequests() {
    const lv = D().leaves.filter(l => l.empId === me.emp.id).slice(-4).reverse();
    const ad = D().advances.filter(a => a.empId === me.emp.id).slice(-3).reverse();
    if (!lv.length && !ad.length) return '';
    return `<h2 class="mt">My requests</h2><div class="tbl scroll"><table class="stack"><thead><tr><th>Request</th><th>Details</th><th>Status</th></tr></thead><tbody>
      ${lv.map(l => `<tr><td>${esc(l.type)} leave</td><td>${dateFmt(l.from)}${l.to !== l.from ? ' – ' + dateFmt(l.to) : ''} · ${num(l.days)} day(s)</td><td>${statusBadge(l.status)}</td></tr>`).join('')}
      ${ad.map(a => `<tr><td>Salary advance</td><td>${inr(a.amount)} · balance ${inr(a.balance)}</td><td>${statusBadge(a.status)}</td></tr>`).join('')}
      </tbody></table></div>`;
  }

  /* ----- punch ----- */
  function startClock() {
    const tick = () => {
      const t = $('#ptime'), d = $('#pdate');
      if (!t) { clearInterval(TICK); return; }
      const n = new Date();
      t.textContent = n.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      d.textContent = n.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
    };
    tick(); TICK = setInterval(tick, 1000);
  }
  function mapSvg(site, pos) {
    const W = 320, H = 200, cx = 160, cy = 100, R = 58;
    let dot = '';
    if (site && pos) {
      const dy = (pos.lat - site.lat) * 111320, dx = (pos.lng - site.lng) * 111320 * Math.cos(site.lat * Math.PI / 180);
      const k = R / site.radius;
      let x = cx + dx * k, y = cy - dy * k;
      const far = x < 10 || x > W - 10 || y < 10 || y > H - 10;
      x = Math.max(10, Math.min(W - 10, x)); y = Math.max(10, Math.min(H - 10, y));
      dot = `<circle cx="${x}" cy="${y}" r="${Math.max(9, Math.min(45, (pos.acc || 0) * k))}" fill="#2851b8" opacity=".18"/>
        <circle cx="${x}" cy="${y}" r="7" fill="#2851b8" stroke="#fff" stroke-width="3"/>
        <text x="${x}" y="${y > 30 ? y - 14 : y + 24}" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">${far ? 'You (far away)' : 'You'}</text>`;
    }
    return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Your position against the site geofence">
      <defs><pattern id="mg" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0v20" fill="none" stroke="currentColor" opacity=".08"/></pattern></defs>
      <rect width="${W}" height="${H}" fill="url(#mg)"/>
      <circle cx="${cx}" cy="${cy}" r="${R}" fill="#ffd84a" opacity=".35"/><circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="#c99f00" stroke-width="2" stroke-dasharray="6 5"/>
      <path transform="translate(${cx} ${cy})" d="M0 4s-11-9-11-18a11 11 0 0 1 22 0c0 9-11 18-11 18z" fill="#101418"/><circle cx="${cx}" cy="${cy - 14}" r="4" fill="#ffd84a"/>
      ${site ? `<text x="${cx}" y="${cy + R + 16}" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">${esc(site.name)} · ${site.radius} m radius</text>` : ''}
      ${dot}</svg>`;
  }
  VIEWS.punch = () => {
    const e = me.emp, t = todayS(), st = D().settings;
    const rec = D().attendance.find(a => a.empId === e.id && a.date === t);
    if (rec) { PS.site = rec.siteId; PS.proj = rec.projectId; }
    PS.site = PS.site || e.siteId; PS.proj = PS.proj || e.projectId;
    const site = D().sites.find(s => s.id === PS.site);
    let dist = null, inFence = null;
    if (PS.pos && site) { dist = Math.round(haversine(PS.pos, site)); inFence = dist <= site.radius + Math.min(PS.pos.acc || 0, 100); }
    const phase = !rec ? 'in' : !rec.out ? 'out' : 'done';
    const blocked = inFence === false && st.geofence === 'block';
    const week = D().attendance.filter(a => a.empId === e.id && a.date <= t).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 7);
    return `<div class="head"><h1>Punch in / out</h1></div>
      <div class="punch">
        <div class="clock">
          <div class="d" id="pdate"></div><div class="t" id="ptime">--:--</div>
          <div class="row">${badge(phase === 'in' ? 'Not punched in' : phase === 'out' ? 'In since ' + timeFmt(rec.in.t) : 'Day complete', 'yel')}
            ${rec && rec.out ? badge('Worked ' + hrs(P.hoursBetween(rec.in.t, rec.out.t))) : ''}</div>
          ${phase !== 'done'
            ? `<button class="btn bigbtn ${phase === 'out' ? 'out' : ''}" data-act="punch" ${PS.pos && !blocked ? '' : 'disabled'}>${phase === 'in' ? 'Punch in' : 'Punch out'}</button>
               <p class="small" style="margin:0;opacity:.8">${!PS.pos ? 'Step 1: get your location. Step 2: punch.' : blocked ? 'You are outside the site area, so punching is blocked.' : 'Location ready. Your GPS position is saved with the punch.'}</p>`
            : `<p style="margin:0">You're done for today.</p>`}
        </div>
        <div class="card grid">
          <div class="two form" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:10px">
            <label>Site<select id="psite" data-change="psite" ${rec ? 'disabled' : ''}>${D().sites.map(s => opt(s.id, s.name, PS.site)).join('')}</select></label>
            <label>Project<select id="pproj" data-change="pproj" ${rec ? 'disabled' : ''}>${D().projects.map(p => opt(p.id, p.name, PS.proj)).join('')}</select></label>
          </div>
          <div class="map">${mapSvg(site, PS.pos)}</div>
          <div class="loc">
            <div><span>Your position</span><b>${PS.pos ? PS.pos.lat.toFixed(5) + ', ' + PS.pos.lng.toFixed(5) : '–'}</b></div>
            <div><span>GPS accuracy</span><b>${PS.pos ? '± ' + PS.pos.acc + ' m' : '–'}</b></div>
            <div><span>Distance from site</span><b>${dist == null ? '–' : dist >= 1000 ? (dist / 1000).toFixed(1) + ' km' : dist + ' m'}</b></div>
            <div><span>Geofence</span><b>${inFence == null ? '–' : inFence ? badge('Inside', 'ok') : badge('Outside', 'bad')}${PS.pos && PS.pos.demo ? ' ' + badge('Demo', 'warn') : ''}</b></div>
          </div>
          <div class="row"><button class="btn sec" data-act="locate" ${PS.busy ? 'disabled' : ''}>${PS.busy ? 'Finding you…' : PS.pos ? 'Refresh location' : 'Get my location'}</button>
            ${st.demoLocation ? `<button class="btn ghost sm" data-act="demoloc">Use site location (demo)</button>` : ''}</div>
          ${PS.err ? `<div class="note warn" role="alert">${esc(PS.err)}</div>` : ''}
        </div>
      </div>
      <h2 class="mt">My last 7 punches</h2>
      ${week.length ? `<div class="tbl"><table class="stack"><thead><tr><th>Date</th><th>In</th><th>Out</th><th>Hours</th><th>Site</th></tr></thead><tbody>
        ${week.map(a => `<tr><td>${dShort(a.date)}</td><td>${timeFmt(a.in?.t)}</td><td>${a.out ? timeFmt(a.out.t) : a.date === t ? badge('Working', 'info') : badge('Missed', 'bad')}</td><td>${a.out ? hrs(P.hoursBetween(a.in.t, a.out.t)) : '–'}</td><td>${esc(siteName(a.siteId))}${a.in?.inFence === false ? ' ' + badge('Outside', 'bad') : ''}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty">No punches yet.</div>'}`;
  };
  function locate() {
    PS.err = '';
    if (!('geolocation' in navigator)) { PS.err = 'This browser cannot share location.'; return render(); }
    PS.busy = true; render();
    try {
      navigator.geolocation.getCurrentPosition(p => {
        PS.pos = { lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy), at: Date.now() };
        PS.busy = false; render();
      }, err => {
        PS.busy = false;
        PS.err = err.code === 1 ? 'Location permission is off. Allow location for this website in your phone or browser settings, then try again.'
          : 'Could not get your location (' + err.message + '). Step outside or near a window and try again.';
        render();
      }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
    } catch (e) { PS.busy = false; PS.err = 'Location is not available in this view.'; render(); }
  }
  function doPunch() {
    const e = me.emp, t = todayS(), st = D().settings, site = D().sites.find(s => s.id === PS.site);
    if (!PS.pos || Date.now() - PS.pos.at > 5 * 60000) { PS.pos = null; PS.err = 'Your location is more than 5 minutes old. Get it again.'; return render(); }
    const dist = Math.round(haversine(PS.pos, site));
    const inFence = dist <= site.radius + Math.min(PS.pos.acc, 100);
    if (!inFence && st.geofence === 'block') return toast('You are outside the site area');
    const stamp = { t: new Date().toISOString(), lat: +PS.pos.lat.toFixed(6), lng: +PS.pos.lng.toFixed(6), acc: PS.pos.acc, dist, inFence, demo: !!PS.pos.demo };
    let rec = D().attendance.find(a => a.empId === e.id && a.date === t);
    if (!rec) {
      rec = { id: DB.uid('t'), empId: e.id, date: t, projectId: PS.proj, siteId: PS.site, in: stamp, out: null, otApproved: null };
      D().attendance.push(rec);
      log('Punch in', e.code, `${siteName(PS.site)} · ${dist} m from site${inFence ? '' : ' · OUTSIDE geofence'}${stamp.demo ? ' · demo location' : ''}`);
      toast('Punched in at ' + timeFmt(stamp.t));
    } else if (!rec.out) {
      rec.out = stamp;
      log('Punch out', e.code, `${hrs(P.hoursBetween(rec.in.t, stamp.t))} · ${dist} m from site${inFence ? '' : ' · OUTSIDE geofence'}`);
      toast('Punched out · ' + hrs(P.hoursBetween(rec.in.t, stamp.t)) + ' today');
    }
    DB.save(); PS.pos = null; render();
  }

  /* ----- attendance ----- */
  VIEWS.attendance = () => {
    const S = ST.att, list = scope(), multi = list.length > 1;
    if (!S.tab) S.tab = multi ? 'daily' : 'month';
    if (!S.emp || !list.some(e => e.id === S.emp)) S.emp = me.emp?.id || list[0]?.id;
    let h = `<div class="head"><h1>Attendance</h1></div>`;
    if (multi) h += tabs('att', S.tab, [['daily', 'Daily register'], ['month', 'Monthly calendar']]);
    return h + (S.tab === 'daily' && multi ? attDaily(list) : attMonth(list));
  };
  function attDaily(list) {
    const S = ST.att, ctx = DB.ctx();
    const emps = list.filter(e => P.employedIn(e, S.date.slice(0, 7)) && (!e.dol || e.dol >= S.date) && e.doj <= S.date);
    const rows = emps.map(e => ({ e, x: P.classifyDay(ctx, e, S.date) }))
      .filter(({ e, x }) => (!S.proj || (x.rec?.projectId || e.projectId) === S.proj) && (!S.site || (x.rec?.siteId || e.siteId) === S.site));
    const cnt = c => rows.filter(r => r.x.code === c).length;
    return `<div class="filters">
        <label>Date<input type="date" value="${S.date}" max="${todayS()}" data-change="set" data-s="att" data-k="date"></label>
        <label>Project<select data-change="set" data-s="att" data-k="proj">${opt('', 'All projects', S.proj)}${D().projects.map(p => opt(p.id, p.name, S.proj)).join('')}</select></label>
        <label>Site<select data-change="set" data-s="att" data-k="site">${opt('', 'All sites', S.site)}${D().sites.map(s => opt(s.id, s.name, S.site)).join('')}</select></label>
      </div>
      <div class="row mb">${badge(cnt('P') + ' present', 'ok')}${badge(cnt('HD') + ' half day', 'warn')}${badge(cnt('A') + ' absent', 'bad')}${badge(cnt('MP') + ' missed punch', 'bad')}${badge(rows.filter(r => /^(CL|SL|EL|LOP)/.test(r.x.code)).length + ' on leave', 'info')}</div>
      ${rows.length ? `<div class="tbl scroll"><table class="stack"><thead><tr><th>Employee</th><th>Status</th><th>In</th><th>Out</th><th class="n">Hours</th><th>Site</th><th>GPS</th><th></th></tr></thead><tbody>
      ${rows.map(({ e, x }) => { const r = x.rec; return `<tr><td><b>${esc(e.name)}</b> <span class="muted small">${esc(e.code)}</span></td>
        <td>${badge(codeLabel(x.code), codeClass(x.code))}${r && r.reg ? ' ' + badge('Corrected', 'info') : ''}</td>
        <td>${timeFmt(r?.in?.t)}</td><td>${timeFmt(r?.out?.t)}</td><td class="n">${x.hours ? hrs(x.hours) : '–'}</td>
        <td>${esc(siteName(r?.siteId || e.siteId))}</td>
        <td>${r?.in?.lat ? `<a href="https://www.google.com/maps?q=${r.in.lat},${r.in.lng}" target="_blank" rel="noopener">${r.in.inFence === false ? badge('Outside · map', 'bad') : badge('Map', 'ok')}</a>` : '–'}</td>
        <td>${canActOn(e) && !locked(S.date.slice(0, 7)) ? `<button class="btn ghost sm" data-act="reg" data-emp="${e.id}" data-date="${S.date}">Correct</button>` : ''}</td></tr>`; }).join('')}
      </tbody></table></div>` : '<div class="empty">No employees match these filters.</div>'}`;
  }
  function attMonth(list) {
    const S = ST.att, ctx = DB.ctx(), e = empById(S.emp);
    if (!e) return '<div class="empty">Your login is not linked to an employee record.</div>';
    const { days, summary: s } = P.monthAttendance(ctx, e, S.month);
    const lead = P.parse(S.month + '-01').getDay(), t = todayS();
    const editable = canActOn(e) && !locked(S.month);
    return `<div class="filters">
        <label>Month<input type="month" value="${S.month}" max="${curMonth()}" data-change="set" data-s="att" data-k="month"></label>
        ${list.length > 1 ? `<label>Employee<select data-change="set" data-s="att" data-k="emp">${list.map(x => opt(x.id, x.name + ' · ' + x.code, S.emp)).join('')}</select></label>` : ''}
      </div>
      <div class="kpis">
        ${kpi('Present', num(s.present), `${s.missed} missed punch${s.missed === 1 ? '' : 'es'}`)}
        ${kpi('Paid leave', num(s.leave), `Unpaid leave ${num(s.lop)}`)}
        ${kpi('Paid days', num(s.paid), `${num(s.unpaid)} unpaid · ${s.D} days in month`, true)}
        ${kpi('Hours worked', hrs(s.hours), '')}
        ${kpi('Overtime', num(s.ot) + ' h', `${num(s.otApproved)} h approved · ${num(s.otPending)} h waiting`)}
      </div>
      <div class="cal" role="grid" aria-label="Attendance calendar">
        ${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => `<div class="h">${d}</div>`).join('')}
        ${'<div class="c x"></div>'.repeat(lead)}
        ${days.map(x => `<div class="c${x.date === t ? ' today' : ''}"${editable && x.date <= t && !['NJ', 'EX'].includes(x.code) ? ` data-act="reg" data-emp="${e.id}" data-date="${x.date}" role="button" tabindex="0" style="cursor:pointer"` : ''}>
          <b>${P.parse(x.date).getDate()}</b>${x.code !== '-' ? `<span class="b ${codeClass(x.code)}" title="${esc(codeLabel(x.code))}">${esc(x.code)}</span>` : ''}
          <span class="muted">${x.hours ? hrs(x.hours) : ''}${x.ot ? ' · OT ' + x.ot : ''}</span></div>`).join('')}
      </div>
      <p class="small muted">P present · HD half day (${D().settings.halfDayHours}–${D().settings.fullDayHours} h) · A absent · MP missed punch-out · WO weekly off · H holiday · CL/SL/EL leave · LOP unpaid leave${editable ? ' · Tap a day to correct it.' : ''}</p>`;
  }
  function regModal(empId, date) {
    const e = empById(empId), rec = D().attendance.find(a => a.empId === empId && a.date === date);
    const tv = iso => iso ? new Date(iso).toTimeString().slice(0, 5) : '';
    modal('Correct attendance', `<form class="form" data-form="reg"><input type="hidden" name="emp" value="${esc(empId)}"><input type="hidden" name="date" value="${esc(date)}">
      <p style="margin:0"><b>${esc(e.name)}</b> · ${dShort(date)}</p>
      ${rec?.in?.lat ? `<p class="small muted" style="margin:0">Original GPS punch in ${timeFmt((rec.orig || rec).in?.t)}${rec.out ? ', out ' + timeFmt((rec.orig || rec).out?.t) : ''}. The original is kept in the record.</p>` : ''}
      <div class="two"><label>In time<input type="time" name="in" value="${tv(rec?.in?.t)}" required></label><label>Out time<input type="time" name="out" value="${tv(rec?.out?.t)}" required></label></div>
      <div class="two"><label>Site<select name="site">${D().sites.map(s => opt(s.id, s.name, rec?.siteId || e.siteId)).join('')}</select></label>
      <label>Project<select name="proj">${D().projects.map(p => opt(p.id, p.name, rec?.projectId || e.projectId)).join('')}</select></label></div>
      <label>Reason (saved in the audit log)<textarea name="reason" required placeholder="For example: forgot to punch out, phone battery dead"></textarea></label>
      <div class="row end">${rec ? '<button type="button" class="btn ghost" data-act="regdel">Mark absent</button>' : ''}<button class="btn">Save correction</button></div></form>`);
  }

  /* ----- leaves ----- */
  const leaveDays = (from, to, half) => {
    if (!from || !to || to < from) return 0;
    if (half) return from === to ? 0.5 : 0;
    let n = 0;
    for (let d = P.parse(from); P.ymd(d) <= to; d.setDate(d.getDate() + 1)) if (!P.isOffDay(D().settings, D().holidays, P.ymd(d))) n++;
    return n;
  };
  VIEWS.leaves = () => {
    const S = ST.lv, appr = can('approve'), pend = appr ? D().leaves.filter(l => l.status === 'Pending' && canActOn(empById(l.empId))) : [];
    const t = [];
    if (me.emp) t.push(['apply', 'Apply & history']);
    if (appr) t.push(['approve', `Approvals${pend.length ? ' (' + pend.length + ')' : ''}`]);
    t.push(['hol', 'Holidays']);
    if (!S.tab || !t.some(x => x[0] === S.tab)) S.tab = pend.length ? 'approve' : t[0][0];
    let h = `<div class="head"><h1>Leave</h1></div>${tabs('lv', S.tab, t)}`;
    if (S.tab === 'apply') {
      const lb = me.emp.leaveBal, mine = D().leaves.filter(l => l.empId === me.emp.id).slice().reverse();
      h += `<div class="grid g2"><form class="card form" data-form="leave"><h2>Apply for leave</h2>
        <div class="row">${badge('CL ' + num(lb.CL), 'info')}${badge('SL ' + num(lb.SL), 'info')}${badge('EL ' + num(lb.EL), 'info')}</div>
        <label>Leave type<select name="type">${opt('CL', 'Casual leave (CL)')}${opt('SL', 'Sick leave (SL)')}${opt('EL', 'Earned leave (EL)')}${opt('LOP', 'Unpaid leave (LOP)')}</select></label>
        <div class="two"><label>From<input type="date" name="from" required data-change="lvcalc" value="${todayS()}"></label><label>To<input type="date" name="to" required data-change="lvcalc" value="${todayS()}"></label></div>
        <label class="chk"><input type="checkbox" name="half" data-change="lvcalc"> Half day (one date only)</label>
        <label>Reason<textarea name="reason" required></textarea></label>
        <p id="lvcalc" class="small muted" style="margin:0">Weekly offs and holidays are not counted.</p>
        <button class="btn">Send for approval</button></form>
        <div><h2>My leave</h2>${mine.length ? `<div class="tbl"><table class="stack"><thead><tr><th>Type</th><th>Dates</th><th class="n">Days</th><th>Status</th><th></th></tr></thead><tbody>
        ${mine.map(l => `<tr><td>${esc(l.type)}</td><td>${dateFmt(l.from)}${l.to !== l.from ? ' – ' + dateFmt(l.to) : ''}${l.remark ? `<div class="small muted">${esc(l.remark)}</div>` : ''}</td><td class="n">${num(l.days)}</td><td>${statusBadge(l.status)}</td>
          <td>${l.status === 'Pending' || (l.status === 'Approved' && l.from > todayS()) ? `<button class="btn ghost sm" data-act="lvcancel" data-id="${l.id}">Cancel</button>` : ''}</td></tr>`).join('')}
        </tbody></table></div>` : '<div class="empty">No leave applied yet.</div>'}</div></div>`;
    } else if (S.tab === 'approve') {
      const recent = D().leaves.filter(l => l.status !== 'Pending' && canActOn(empById(l.empId))).slice(-10).reverse();
      h += pend.length ? `<div class="grid g2">${pend.map(l => { const e = empById(l.empId); return `<div class="card grid">
        <div class="row">${avatar(e)}<div><b>${esc(e.name)}</b><div class="small muted">${esc(e.designation)} · ${esc(projName(e.projectId))}</div></div></div>
        <div><b>${esc(l.type)}${l.half ? ' (half day)' : ''}</b> · ${dateFmt(l.from)}${l.to !== l.from ? ' – ' + dateFmt(l.to) : ''} · ${num(l.days)} day(s)</div>
        <div class="muted">“${esc(l.reason)}”</div>
        <div class="small muted">Balance: CL ${num(e.leaveBal.CL)} · SL ${num(e.leaveBal.SL)} · EL ${num(e.leaveBal.EL)}</div>
        <div class="row"><button class="btn ok sm" data-act="lvok" data-id="${l.id}">Approve</button><button class="btn ghost sm" data-act="lvno" data-id="${l.id}">Reject</button></div></div>`; }).join('')}</div>`
        : '<div class="empty">No leave requests waiting.</div>';
      if (recent.length) h += `<h2 class="mt">Recently decided</h2><div class="tbl"><table class="stack"><thead><tr><th>Employee</th><th>Leave</th><th>Status</th><th>By</th><th></th></tr></thead><tbody>
        ${recent.map(l => `<tr><td>${esc(empById(l.empId)?.name)}</td><td>${esc(l.type)} · ${dateFmt(l.from)}${l.to !== l.from ? ' – ' + dateFmt(l.to) : ''} · ${num(l.days)} d</td><td>${statusBadge(l.status)}</td><td>${esc(l.actionBy)}</td>
          <td>${me.user.role === 'hr' && l.status === 'Approved' && !locked(l.from.slice(0, 7)) ? `<button class="btn ghost sm" data-act="lvcancel" data-id="${l.id}">Cancel</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
    } else {
      const hol = D().holidays.slice().sort((a, b) => a.date.localeCompare(b.date));
      h += `<p class="sub">Sample holiday list — HR should replace it with the company's official list.</p>
        ${can('editEmployees') ? `<form class="card form mb" data-form="hol" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));align-items:end"><label>Date<input type="date" name="date" required></label><label>Holiday name<input name="name" required></label><button class="btn">Add holiday</button></form>` : ''}
        <div class="tbl"><table class="stack"><thead><tr><th>Date</th><th>Holiday</th><th></th></tr></thead><tbody>
        ${hol.map(x => `<tr><td>${dShort(x.date)} ${x.date.slice(0, 4)}</td><td>${esc(x.name)}</td><td>${can('editEmployees') ? `<button class="btn ghost sm" data-act="holdel" data-date="${x.date}">Remove</button>` : ''}</td></tr>`).join('')}
        </tbody></table></div>`;
    }
    return h;
  };

  /* ----- overtime ----- */
  VIEWS.overtime = () => {
    const S = ST.ot, ctx = DB.ctx(), st = D().settings, list = scope(), money = can('viewPayroll');
    const rows = [];
    for (const e of list) {
      if (!P.employedIn(e, S.month)) continue;
      for (const x of P.monthAttendance(ctx, e, S.month).days) if (x.ot > 0) rows.push({ e, x });
    }
    const stOf = x => x.otApproved === true ? 'Approved' : x.otApproved === false ? 'Rejected' : 'Pending';
    const shown = rows.filter(r => S.filter === 'All' || stOf(r.x) === S.filter).sort((a, b) => b.x.date.localeCompare(a.x.date));
    const sum = f => rows.filter(f).reduce((s, r) => s + r.x.ot, 0);
    const rate = e => (st.otBase === 'basic' ? +e.salary.basic : P.fixedGross(e)) / P.daysInMonth(S.month) / st.fullDayHours * st.otMultiplier;
    const cost = rows.filter(r => r.x.otApproved === true).reduce((s, r) => s + rate(r.e) * r.x.ot, 0);
    const lk = locked(S.month);
    const bulk = rows.filter(r => r.x.otApproved == null && canActOn(r.e));
    return `<div class="head"><h1>Overtime</h1>${bulk.length && !lk ? `<button class="btn ok" data-act="otall">Approve all ${bulk.length} waiting</button>` : ''}</div>
      <p class="sub">Hours worked beyond ${st.shiftHours} h on a working day, and all hours on weekly offs and holidays, counted in half-hour blocks. Paid at ${st.otMultiplier}× the ordinary hourly rate once approved.</p>
      <div class="filters">
        <label>Month<input type="month" value="${S.month}" max="${curMonth()}" data-change="set" data-s="ot" data-k="month"></label>
        <label>Show<select data-change="set" data-s="ot" data-k="filter">${['Pending', 'Approved', 'Rejected', 'All'].map(v => opt(v, v, S.filter)).join('')}</select></label>
      </div>
      ${lk ? '<div class="note mb">Payroll for this month is locked, so overtime can no longer be changed.</div>' : ''}
      <div class="kpis">${kpi('Total overtime', num(sum(() => true)) + ' h', `${rows.length} day(s)`)}${kpi('Approved', num(sum(r => r.x.otApproved === true)) + ' h', money ? 'Estimated pay ' + inr(cost) : '', true)}${kpi('Waiting', num(sum(r => r.x.otApproved == null)) + ' h', '')}</div>
      ${shown.length ? `<div class="tbl scroll"><table class="stack"><thead><tr><th>Employee</th><th>Date</th><th>In – out</th><th class="n">Worked</th><th class="n">Overtime</th><th>Status</th><th></th></tr></thead><tbody>
      ${shown.map(({ e, x }) => `<tr><td><b>${esc(e.name)}</b></td><td>${dShort(x.date)}${['WO', 'H'].includes(x.code) ? ' ' + badge(x.code === 'WO' ? 'Weekly off' : 'Holiday') : ''}</td>
        <td>${timeFmt(x.rec?.in?.t)} – ${timeFmt(x.rec?.out?.t)}</td><td class="n">${hrs(x.hours)}</td><td class="n"><b>${num(x.ot)} h</b></td><td>${statusBadge(stOf(x))}</td>
        <td>${canActOn(e) && !lk ? `<div class="row">${x.otApproved !== true ? `<button class="btn ok sm" data-act="ot" data-id="${x.rec.id}" data-v="1">Approve</button>` : ''}${x.otApproved !== false ? `<button class="btn ghost sm" data-act="ot" data-id="${x.rec.id}" data-v="0">Reject</button>` : ''}</div>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : `<div class="empty">No ${S.filter === 'All' ? '' : S.filter.toLowerCase() + ' '}overtime in ${monthName(S.month)}.</div>`}`;
  };

  /* ----- advances ----- */
  VIEWS.advances = () => {
    const S = ST.adv, appr = can('approveAdvance');
    const t = [];
    if (me.emp) t.push(['mine', 'My advances']);
    if (appr) t.push(['approve', 'Approvals & ledger']);
    if (!S.tab || !t.some(x => x[0] === S.tab)) S.tab = t[0][0];
    let h = `<div class="head"><h1>Salary advances</h1></div>${t.length > 1 ? tabs('adv', S.tab, t) : ''}`;
    const row = a => `<tr><td>${esc(empById(a.empId)?.name)}</td><td class="n">${inr(a.amount)}</td><td class="n">${inr(a.emi)} × ${a.installments}</td><td>${a.startMonth ? monthName(a.startMonth) : '–'}</td><td class="n">${inr(a.balance)}</td><td>${statusBadge(a.status)}</td><td class="small">${(a.recoveries || []).map(r => monthName(r.month).slice(0, 3) + ' ' + inr(r.amt)).join(', ') || '–'}</td></tr>`;
    const head = '<thead><tr><th>Employee</th><th class="n">Amount</th><th class="n">Instalments</th><th>Recovery from</th><th class="n">Balance</th><th>Status</th><th>Recovered</th></tr></thead>';
    if (S.tab === 'mine') {
      const mine = D().advances.filter(a => a.empId === me.emp.id).slice().reverse();
      const fg = P.fixedGross(me.emp);
      h += `<div class="grid g2"><form class="card form" data-form="adv"><h2>Request an advance</h2>
        <p class="small muted" style="margin:0">It is recovered from your salary in equal monthly instalments after approval. Your monthly gross is ${inr(fg)}.</p>
        <div class="two"><label>Amount (₹)<input type="number" name="amount" min="500" step="100" required inputmode="numeric"></label>
        <label>Instalments<select name="inst">${[1, 2, 3, 4, 5, 6, 9, 12].map(n => opt(n, n + (n === 1 ? ' month' : ' months'), 3)).join('')}</select></label></div>
        <label>Reason<textarea name="reason" required></textarea></label><button class="btn">Send request</button></form>
        <div><h2>History</h2>${mine.length ? `<div class="tbl scroll"><table class="stack">${head}<tbody>${mine.map(row).join('')}</tbody></table></div>` : '<div class="empty">No advances yet.</div>'}</div></div>`;
    } else {
      const pend = D().advances.filter(a => a.status === 'Pending' && a.empId !== me.emp?.id);
      const out = D().advances.filter(a => a.status === 'Approved').reduce((s, a) => s + a.balance, 0);
      h += `<div class="kpis">${kpi('Outstanding', inr(out), 'To be recovered', true)}${kpi('Waiting for approval', pend.length, inr(pend.reduce((s, a) => s + a.amount, 0)))}</div>`;
      h += pend.length ? `<div class="grid g2 mb">${pend.map(a => { const e = empById(a.empId); return `<div class="card grid">
        <div><b>${esc(e.name)}</b> <span class="muted small">${esc(e.code)} · gross ${inr(P.fixedGross(e))}</span></div>
        <div style="font-size:22px;font-weight:800">${inr(a.amount)} <span class="small muted">in ${a.installments} instalment(s)</span></div>
        <div class="muted">“${esc(a.reason)}”</div>${a.amount > P.fixedGross(e) ? '<div class="note warn">More than one month\'s gross salary.</div>' : ''}
        <div class="row"><button class="btn ok sm" data-act="advok" data-id="${a.id}">Approve…</button><button class="btn ghost sm" data-act="advno" data-id="${a.id}">Reject</button></div></div>`; }).join('')}</div>` : '';
      const all = D().advances.slice().reverse();
      h += `<h2>Advance ledger</h2>${all.length ? `<div class="tbl scroll"><table class="stack">${head}<tbody>${all.map(row).join('')}</tbody></table></div>` : '<div class="empty">No advances.</div>'}`;
    }
    return h;
  };

  /* ----- employees ----- */
  VIEWS.employees = () => {
    const S = ST.emp, list = scope().filter(e => (!S.proj || e.projectId === S.proj) && (!S.site || e.siteId === S.site) && (!S.status || e.status === S.status));
    return `<div class="head"><h1>Employees</h1>${can('editEmployees') ? '<button class="btn" data-act="empnew">Add employee</button>' : ''}</div>
      <div class="filters">
        <label>Search<input type="search" placeholder="Name, code, designation" data-input="esearch"></label>
        <label>Project<select data-change="set" data-s="emp" data-k="proj">${opt('', 'All projects', S.proj)}${D().projects.map(p => opt(p.id, p.name, S.proj)).join('')}</select></label>
        <label>Location<select data-change="set" data-s="emp" data-k="site">${opt('', 'All locations', S.site)}${D().sites.map(s => opt(s.id, s.name, S.site)).join('')}</select></label>
        <label>Status<select data-change="set" data-s="emp" data-k="status">${opt('', 'All', S.status)}${opt('Active', 'Active', S.status)}${opt('Exited', 'Exited', S.status)}</select></label>
      </div>
      <p class="small muted">${list.length} employee(s)</p>
      <div class="people">${list.map(e => `<button class="person" data-act="emp" data-id="${e.id}" data-q="${esc((e.name + ' ' + e.code + ' ' + e.designation + ' ' + e.dept).toLowerCase())}">
        ${avatar(e)}<div class="meta"><b>${esc(e.name)}</b><small>${esc(e.designation)} · ${esc(e.code)}</small><small>${esc(projName(e.projectId))} · ${esc(siteName(e.siteId))}</small></div>
        ${e.status !== 'Active' ? badge('Exited', 'bad') : ''}</button>`).join('') || '<div class="empty">No employees.</div>'}</div>`;
  };
  function empDetail(id) {
    const e = empById(id), self = e.id === me.emp?.id, money = can('viewPayroll') || self, bank = ['hr', 'accounts'].includes(me.user.role) || self;
    const user = D().users.find(u => u.empId === e.id), mgr = empById(e.managerId), st = D().settings;
    const kv = rows => `<div class="kv" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:2px 20px">${rows.map(([k, v]) => `<div style="display:flex;justify-content:space-between;gap:10px;border-bottom:1px solid var(--line);padding:6px 0"><span class="muted">${k}</span><b style="text-align:end">${v}</b></div>`).join('')}</div>`;
    let est = '';
    if (money) {
      const fg = P.fixedGross(e);
      const pf = e.pfApplicable ? Math.round(Math.min(+e.salary.basic, st.pfCeiling) * st.pfRate / 100) : 0;
      const es = e.esicApplicable && fg <= st.esicCeiling ? Math.ceil(fg * st.esicEmp / 100) : 0;
      const pt = e.ptApplicable ? P.profTax(st.ptSlabs, e.state, e.gender, fg, 1) : 0;
      const tds = e.tdsMode === 'fixed' ? +e.tdsFixed : P.monthlyTDS(st.tax, fg);
      est = `<h3 class="mt">Salary (monthly, full attendance)</h3>${kv([['Basic', inr(e.salary.basic)], ['HRA', inr(e.salary.hra)], ['Conveyance', inr(e.salary.conveyance)], ['Special allowance', inr(e.salary.special)], ['Fixed gross', inr(fg)],
        ['PF (employee)', inr(pf)], ['ESIC (employee)', es ? inr(es) : 'Not applicable'], ['Professional tax', inr(pt)], ['TDS estimate', inr(tds)], ['Estimated take-home', inr(fg - pf - es - pt - tds - (+e.otherDed || 0))]])}`;
    }
    modal(e.name, `<div class="row mb">${avatar(e, 'lg')}<div class="grid" style="gap:6px"><div><b>${esc(e.designation)}</b><div class="muted small">${esc(e.code)} · ${esc(e.dept)}</div></div>${photoControls(e)}</div>
        <span class="sp"></span>${badge(e.status, e.status === 'Active' ? 'ok' : 'bad')}</div>
      <div class="row mb"><button class="btn sec sm" data-act="org" data-id="${e.id}">${icon('users')}Show in hierarchy</button></div>
      <h3>Work</h3>${kv([['Project', esc(projName(e.projectId))], ['Location', esc(siteName(e.siteId))], ['Reports to', esc(mgr?.name || '–')], ['Joined', dateFmt(e.doj)], ['Exit date', e.dol ? dateFmt(e.dol) : '–'], ['Login', user ? esc(user.username) + ' · ' + ROLE[user.role] : 'None']])}
      <h3 class="mt">Contact</h3>${kv([['Phone', esc(e.phone || '–')], ['Email', esc(e.email || '–')], ['Date of birth', e.dob ? dateFmt(e.dob) : '–'], ['Gender', e.gender === 'F' ? 'Female' : 'Male']])}
      <h3 class="mt">Statutory & bank</h3>${kv([['PAN', esc(bank ? e.pan || '–' : mask(e.pan))], ['UAN (PF)', esc(e.uan || '–')], ['ESIC number', esc(e.esicNo || '–')], ['Aadhaar (last 4)', esc(e.aadhaarLast4 || '–')], ['PT state', esc(e.state)],
        ['PF / ESIC / PT', [e.pfApplicable && 'PF', e.esicApplicable && 'ESIC', e.ptApplicable && 'PT'].filter(Boolean).join(' · ') || 'None'], ['Bank', esc(e.bankName || '–')], ['Account', esc(bank ? e.bankAcc || '–' : mask(e.bankAcc))], ['IFSC', esc(e.ifsc || '–')]])}
      <h3 class="mt">Leave balance</h3>${kv([['Casual', num(e.leaveBal.CL)], ['Sick', num(e.leaveBal.SL)], ['Earned', num(e.leaveBal.EL)]])}
      ${est}
      ${can('editEmployees') ? `<div class="row end mt"><button class="btn ghost" data-act="empexit" data-id="${e.id}">${e.status === 'Active' ? 'Record exit' : 'Reactivate'}</button><button class="btn" data-act="empedit" data-id="${e.id}">Edit</button></div>` : ''}`, true);
  }
  function empForm(id) {
    const e = id ? empById(id) : null, st = D().settings, user = e && D().users.find(u => u.empId === e.id);
    const nextCode = 'ING' + String(Math.max(0, ...D().employees.map(x => +x.code.replace(/\D/g, '') || 0)) + 1).padStart(3, '0');
    const v = (k, d = '') => esc(e ? (e[k] ?? d) : d);
    const sal = k => e ? e.salary[k] : '';
    const chk = (n, label, on) => `<label class="chk"><input type="checkbox" name="${n}" ${on ? 'checked' : ''}> ${label}</label>`;
    modal(e ? 'Edit ' + e.name : 'Add employee', `<form class="form" data-form="emp"><input type="hidden" name="id" value="${v('id')}">
      <fieldset><legend>Personal</legend><div class="two">
        <label>Full name<input name="name" required value="${v('name')}"></label>
        <label>Employee code<input name="code" required value="${v('code', nextCode)}"></label>
        <label>Gender<select name="gender">${opt('M', 'Male', e?.gender)}${opt('F', 'Female', e?.gender)}</select></label>
        <label>Date of birth<input type="date" name="dob" value="${v('dob')}"></label>
        <label>Mobile<input type="tel" name="phone" value="${v('phone')}" inputmode="tel"></label>
        <label>Email<input type="email" name="email" value="${v('email')}"></label></div></fieldset>
      <fieldset><legend>Work</legend><div class="two">
        <label>Department<select name="dept">${st.departments.map(d => opt(d, d, e?.dept)).join('')}</select></label>
        <label>Designation<input name="designation" required value="${v('designation')}"></label>
        <label>Project<select name="projectId">${D().projects.map(p => opt(p.id, p.name, e?.projectId)).join('')}</select></label>
        <label>Location<select name="siteId">${D().sites.map(s => opt(s.id, s.name, e?.siteId)).join('')}</select></label>
        <label>Reports to<select name="managerId">${opt('', '—', e?.managerId)}${D().employees.filter(x => x.id !== e?.id && isActive(x)).map(x => opt(x.id, x.name, e?.managerId)).join('')}</select></label>
        <label>Date of joining<input type="date" name="doj" required value="${v('doj', todayS())}"></label></div></fieldset>
      <fieldset><legend>Salary per month (₹)</legend><div class="two">
        <label>Basic<input type="number" name="basic" min="0" required value="${sal('basic')}"></label>
        <label>HRA<input type="number" name="hra" min="0" value="${sal('hra') || 0}"></label>
        <label>Conveyance<input type="number" name="conveyance" min="0" value="${sal('conveyance') || 0}"></label>
        <label>Special allowance<input type="number" name="special" min="0" value="${sal('special') || 0}"></label>
        <label>Other fixed deduction<input type="number" name="otherDed" min="0" value="${v('otherDed', 0)}"></label>
        <label>TDS<select name="tdsMode">${opt('auto', 'Calculate (new regime)', e?.tdsMode)}${opt('fixed', 'Fixed amount per month', e?.tdsMode)}</select></label>
        <label>Fixed TDS per month<input type="number" name="tdsFixed" min="0" value="${v('tdsFixed', 0)}"></label>
        <label>Professional tax state<select name="state">${opt('MH', 'Maharashtra', e?.state)}${opt('KA', 'Karnataka', e?.state)}${opt('TG', 'Telangana', e?.state)}${opt('GJ', 'Gujarat', e?.state)}${opt('NA', 'No PT', e?.state)}</select></label></div>
        <div class="row">${chk('pfApplicable', 'PF applies', e ? e.pfApplicable : true)}${chk('esicApplicable', 'ESIC applies (if gross ≤ ' + inr(st.esicCeiling) + ')', e ? e.esicApplicable : true)}${chk('ptApplicable', 'PT applies', e ? e.ptApplicable : true)}</div></fieldset>
      <fieldset><legend>Statutory & bank</legend><div class="two">
        <label>PAN<input name="pan" value="${v('pan')}" maxlength="10" style="text-transform:uppercase"></label>
        <label>UAN (PF)<input name="uan" value="${v('uan')}" inputmode="numeric"></label>
        <label>ESIC number<input name="esicNo" value="${v('esicNo')}"></label>
        <label>Aadhaar last 4 digits<input name="aadhaarLast4" value="${v('aadhaarLast4')}" maxlength="4" inputmode="numeric"></label>
        <label>Bank name<input name="bankName" value="${v('bankName')}"></label>
        <label>Account number<input name="bankAcc" value="${v('bankAcc')}" inputmode="numeric"></label>
        <label>IFSC<input name="ifsc" value="${v('ifsc')}" style="text-transform:uppercase"></label></div></fieldset>
      <fieldset><legend>Leave balance</legend><div class="two">
        <label>Casual (CL)<input type="number" step="0.5" name="CL" value="${e ? e.leaveBal.CL : st.leaveQuota.CL}"></label>
        <label>Sick (SL)<input type="number" step="0.5" name="SL" value="${e ? e.leaveBal.SL : st.leaveQuota.SL}"></label>
        <label>Earned (EL)<input type="number" step="0.5" name="EL" value="${e ? e.leaveBal.EL : st.leaveQuota.EL}"></label></div></fieldset>
      ${!user ? `<fieldset><legend>App login (optional)</legend><div class="two">
        <label>Username<input name="username" autocapitalize="none" autocomplete="off" placeholder="Leave blank for no login"></label>
        <label>Access level<select name="role">${Object.entries(ROLE).map(([k, l]) => opt(k, l, 'employee')).join('')}</select></label>
        <label>First password<input name="newpw" type="password" autocomplete="new-password" placeholder="At least 8 characters"></label></div>
        <p class="small muted" style="margin:0">The employee is asked to choose a new password on first sign-in.</p></fieldset>` : ''}
      <div class="row end"><button class="btn">Save employee</button></div></form>`, true);
  }

  /* ----- payroll ----- */
  function sumSlips(slips) {
    const S = { gross: 0, ot: 0, total: 0, pf: 0, esic: 0, pt: 0, tds: 0, adv: 0, other: 0, ded: 0, net: 0, erPF: 0, erESIC: 0, ctc: 0, paid: 0 };
    for (const s of slips) {
      S.gross += s.gross; S.ot += s.otPay; S.total += s.total; S.pf += s.ded.pf; S.esic += s.ded.esic; S.pt += s.ded.pt; S.tds += s.ded.tds;
      S.adv += s.ded.advance; S.other += s.ded.other; S.ded += s.totalDed; S.net += s.net; S.erPF += s.employer.eps + s.employer.epf;
      S.erESIC += s.employer.esic; S.ctc += s.ctc; S.paid += s.att.paid;
    }
    return S;
  }
  const slipEmp = s => s.emp || empById(s.empId) || {};
  function payrollRows(slips) {
    const head = ['Code', 'Name', 'Project', 'Location', 'Days in month', 'Paid days', 'Unpaid days', 'Basic', 'HRA', 'Conveyance', 'Special', 'Gross earned', 'OT hours', 'OT pay', 'Total earnings',
      'PF', 'ESIC', 'Prof. tax', 'TDS', 'Advance', 'Other', 'Total deductions', 'Net pay', 'Employer EPS', 'Employer EPF', 'Employer ESIC', 'CTC'];
    return [head, ...slips.map(s => { const e = slipEmp(s); return [e.code, e.name, projName(e.projectId), siteName(e.siteId), s.att.D, s.att.paid, s.att.unpaid,
      s.earn.basic, s.earn.hra, s.earn.conveyance, s.earn.special, s.gross, s.otHours, s.otPay, s.total, s.ded.pf, s.ded.esic, s.ded.pt, s.ded.tds, s.ded.advance, s.ded.other,
      s.totalDed, s.net, s.employer.eps, s.employer.epf, s.employer.esic, s.ctc]; })];
  }
  VIEWS.payroll = () => {
    const S = ST.pay, run = D().payrollRuns[S.month], slips = run ? run.slips : DB.draftSlips(S.month), T = sumSlips(slips);
    const warn = [];
    if (!run) {
      if (S.month >= curMonth()) warn.push(`${monthName(S.month)} is not over yet — days still to come are counted as unpaid. Run payroll after the month ends.`);
      const ctx = DB.ctx();
      let mp = 0, otp = 0;
      for (const s of slips) { mp += s.att.missed; otp += s.att.otPending; }
      if (mp) warn.push(`${mp} missed punch-out(s) are counted as unpaid. Correct them in Attendance first.`);
      if (otp) warn.push(`${num(otp)} overtime hour(s) are still waiting for approval and are not paid.`);
      const pl = D().leaves.filter(l => l.status === 'Pending' && l.from.slice(0, 7) <= S.month && l.to.slice(0, 7) >= S.month).length;
      if (pl) warn.push(`${pl} leave request(s) in this month are still pending.`);
      void ctx;
    }
    const table = `<div class="tbl scroll"><table><thead><tr><th>Employee</th><th class="n">Paid days</th><th class="n">Gross earned</th><th class="n">Overtime</th><th class="n">PF</th><th class="n">ESIC</th><th class="n">PT</th><th class="n">TDS</th><th class="n">Advance</th><th class="n">Other</th><th class="n">Net pay</th><th></th></tr></thead><tbody>
      ${slips.map(s => { const e = slipEmp(s); return `<tr><td><b>${esc(e.name)}</b><div class="small muted">${esc(e.code)}</div></td><td class="n">${num(s.att.paid)}/${s.att.D}</td><td class="n">${inr(s.gross)}</td><td class="n">${s.otPay ? inr(s.otPay) : '–'}</td>
        <td class="n">${inr(s.ded.pf)}</td><td class="n">${s.ded.esic ? inr(s.ded.esic) : '–'}</td><td class="n">${inr(s.ded.pt)}</td><td class="n">${s.ded.tds ? inr(s.ded.tds) : '–'}</td><td class="n">${s.ded.advance ? inr(s.ded.advance) : '–'}</td><td class="n">${s.ded.other ? inr(s.ded.other) : '–'}</td>
        <td class="n"><b>${inr(s.net)}</b></td><td><button class="btn ghost sm" data-act="slip" data-m="${S.month}" data-id="${s.empId}">Payslip</button></td></tr>`; }).join('')}
      </tbody><tfoot><tr><td>Total · ${slips.length}</td><td class="n">${num(T.paid)}</td><td class="n">${inr(T.gross)}</td><td class="n">${inr(T.ot)}</td><td class="n">${inr(T.pf)}</td><td class="n">${inr(T.esic)}</td><td class="n">${inr(T.pt)}</td><td class="n">${inr(T.tds)}</td><td class="n">${inr(T.adv)}</td><td class="n">${inr(T.other)}</td><td class="n">${inr(T.net)}</td><td></td></tr></tfoot></table></div>`;
    const bankRows = [['Employee code', 'Name', 'Bank', 'Account number', 'IFSC', 'Net pay'], ...slips.filter(s => s.net > 0).map(s => { const e = slipEmp(s); return [e.code, e.name, e.bankName, e.bankAcc, e.ifsc, s.net]; })];
    return `<div class="head"><h1>Payroll</h1>
        ${run ? badge('Locked ' + dtFmt(run.at) + ' by ' + run.by, 'ok') : badge('Draft — not locked', 'warn')}</div>
      <div class="filters"><label>Month<input type="month" value="${S.month}" max="${curMonth()}" data-change="set" data-s="pay" data-k="month"></label>
        <div class="row" style="align-self:end">${can('runPayroll') ? (run ? `<button class="btn ghost" data-act="payunlock">Unlock</button>` : `<button class="btn" data-act="paylock" ${slips.length ? '' : 'disabled'}>Lock payroll</button>`) : ''}</div></div>
      ${warn.map(w => `<div class="note warn mb">${esc(w)}</div>`).join('')}
      ${!can('runPayroll') ? '<p class="sub">Only Accounts can lock or unlock payroll.</p>' : ''}
      <div class="kpis">
        ${kpi('Net payout', inr(T.net), `${slips.length} employees`, true)}
        ${kpi('Gross + overtime', inr(T.total), `Overtime ${inr(T.ot)}`)}
        ${kpi('Employee deductions', inr(T.ded), `Advance recovery ${inr(T.adv)}`)}
        ${kpi('Cost to company', inr(T.ctc), `Employer PF ${inr(T.erPF)} · ESIC ${inr(T.erESIC)}`)}
      </div>
      <div class="grid g3 mb">
        <div class="card"><h3>Provident fund</h3><div class="small">Employee 12%: <b>${inr(T.pf)}</b><br>Employer (EPS + EPF): <b>${inr(T.erPF)}</b><br>Total to deposit: <b>${inr(T.pf + T.erPF)}</b></div></div>
        <div class="card"><h3>ESIC</h3><div class="small">Employee ${D().settings.esicEmp}%: <b>${inr(T.esic)}</b><br>Employer ${D().settings.esicEr}%: <b>${inr(T.erESIC)}</b><br>Total to deposit: <b>${inr(T.esic + T.erESIC)}</b></div></div>
        <div class="card"><h3>Taxes</h3><div class="small">Professional tax: <b>${inr(T.pt)}</b><br>TDS on salary: <b>${inr(T.tds)}</b></div></div>
      </div>
      ${slips.length ? table : '<div class="empty">No employees were on the rolls in this month.</div>'}
      <div class="row mt">${exportBtns('payreg', 'payroll-register-' + S.month + '.csv', payrollRows(slips))}<span class="muted small">Payroll register</span></div>
      <div class="row mt">${exportBtns('bank', 'bank-advice-' + S.month + '.csv', bankRows)}<span class="muted small">Bank transfer list</span></div>`;
  };

  /* ----- payslips ----- */
  function slipHTML(s, ym, draft) {
    const e = slipEmp(s), c = D().settings.company;
    const kv = rows => `<div class="kv">${rows.map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div>`;
    const earnRows = [['Basic', 'basic'], ['House rent allowance', 'hra'], ['Conveyance', 'conveyance'], ['Special allowance', 'special']];
    return `<div class="slip">
      <div class="sh"><div><h2>${esc(c.name)}</h2><div style="color:#566270">${esc(c.address)}</div></div><div style="text-align:end"><b>Payslip</b><div>${monthName(ym)}</div>${draft ? '<div style="color:#b42318;font-weight:800">DRAFT — not final</div>' : ''}</div></div>
      ${kv([['Employee', e.name], ['Code', e.code], ['Designation', e.designation], ['Department', e.dept], ['Date of joining', dateFmt(e.doj)], ['Project / location', projName(e.projectId) + ' · ' + siteName(e.siteId)],
        ['PAN', e.pan || '–'], ['UAN', e.uan || '–'], ['ESIC no.', e.esicNo || '–'], ['Bank account', mask(e.bankAcc)]])}
      ${kv([['Days in month', s.att.D], ['Paid days', num(s.att.paid)], ['Unpaid days', num(s.att.unpaid)], ['Present', num(s.att.present)], ['Paid leave', num(s.att.leave)], ['Overtime hours', num(s.otHours)]])}
      <div class="ed">
        <table><thead><tr><th>Earnings</th><th class="n">Monthly</th><th class="n">Earned</th></tr></thead><tbody>
          ${earnRows.map(([l, k]) => `<tr><td>${l}</td><td class="n">${inr(s.fixed[k])}</td><td class="n">${inr(s.earn[k])}</td></tr>`).join('')}
          ${s.otPay ? `<tr><td>Overtime (${num(s.otHours)} h × ₹${num(s.otRate)})</td><td class="n">–</td><td class="n">${inr(s.otPay)}</td></tr>` : ''}
        </tbody><tfoot><tr><td>Total earnings</td><td class="n">${inr(s.fixedGross)}</td><td class="n">${inr(s.total)}</td></tr></tfoot></table>
        <table><thead><tr><th>Deductions</th><th class="n">Amount</th></tr></thead><tbody>
          <tr><td>Provident fund</td><td class="n">${inr(s.ded.pf)}</td></tr>
          <tr><td>ESIC</td><td class="n">${inr(s.ded.esic)}</td></tr>
          <tr><td>Professional tax</td><td class="n">${inr(s.ded.pt)}</td></tr>
          <tr><td>Income tax (TDS)</td><td class="n">${inr(s.ded.tds)}</td></tr>
          ${s.ded.advance ? `<tr><td>Salary advance recovery</td><td class="n">${inr(s.ded.advance)}</td></tr>` : ''}
          ${s.ded.other ? `<tr><td>Other deductions</td><td class="n">${inr(s.ded.other)}</td></tr>` : ''}
        </tbody><tfoot><tr><td>Total deductions</td><td class="n">${inr(s.totalDed)}</td></tr></tfoot></table>
      </div>
      <div class="net"><span>Net pay</span><span>${inr(s.net)}</span></div>
      <div style="margin-top:6px">Rupees ${esc(P.words(s.net))} only</div>
      <div class="fine">Employer contributions (not deducted from salary): EPS ${inr(s.employer.eps)} · EPF ${inr(s.employer.epf)} · ESIC ${inr(s.employer.esic)}. Cost to company ${inr(s.ctc)}.<br>
        This is a computer-generated payslip and does not need a signature.</div></div>`;
  }
  function showSlip(ym, empId) {
    const run = D().payrollRuns[ym];
    let s = run && run.slips.find(x => x.empId === empId);
    const draft = !s;
    if (!s) { const e = empById(empId); s = P.computeSlip(DB.ctx(), e, ym, D().advances); }
    if (empId !== me.emp?.id && !can('viewPayroll')) return toast('Not allowed');
    const html = slipHTML(s, ym, draft);
    modal('Payslip · ' + monthName(ym), `${html}<div class="row end mt"><button class="btn" data-act="print">Print / save as PDF</button></div>`, true);
    $('#printArea').innerHTML = html;
  }
  VIEWS.payslips = () => {
    const months = Object.keys(D().payrollRuns).sort().reverse();
    let h = `<div class="head"><h1>Payslips</h1></div>`;
    if (me.emp) {
      const mine = months.map(m => [m, D().payrollRuns[m].slips.find(s => s.empId === me.emp.id)]).filter(x => x[1]);
      h += `<h2>My payslips</h2>${mine.length ? `<div class="tbl mb"><table class="stack"><thead><tr><th>Month</th><th class="n">Paid days</th><th class="n">Net pay</th><th></th></tr></thead><tbody>
        ${mine.map(([m, s]) => `<tr><td>${monthName(m)}</td><td class="n">${num(s.att.paid)}</td><td class="n"><b>${inr(s.net)}</b></td><td><button class="btn sm" data-act="slip" data-m="${m}" data-id="${me.emp.id}">View</button></td></tr>`).join('')}
        </tbody></table></div>` : '<div class="empty mb">Your payslips appear here once Accounts locks the month\'s payroll.</div>'}`;
    }
    if (can('viewPayroll')) {
      const S = ST.slip;
      if (!S.month || !months.includes(S.month)) S.month = months[0] || '';
      h += `<h2>All employees</h2>${months.length ? `<div class="filters"><label>Month<select data-change="set" data-s="slip" data-k="month">${months.map(m => opt(m, monthName(m), S.month)).join('')}</select></label>
        <label>Search<input type="search" placeholder="Name or code" data-input="slipq"></label></div>
        <div class="tbl"><table class="stack"><thead><tr><th>Employee</th><th>Designation</th><th class="n">Net pay</th><th></th></tr></thead><tbody>
        ${D().payrollRuns[S.month].slips.map(s => `<tr data-q="${esc((s.emp.name + ' ' + s.emp.code).toLowerCase())}"><td><b>${esc(s.emp.name)}</b> <span class="muted small">${esc(s.emp.code)}</span></td><td>${esc(s.emp.designation)}</td><td class="n">${inr(s.net)}</td><td><button class="btn ghost sm" data-act="slip" data-m="${S.month}" data-id="${s.empId}">View</button></td></tr>`).join('')}
        </tbody></table></div>` : '<div class="empty">No payroll has been locked yet.</div>'}`;
    }
    return h;
  };

  /* ----- reports ----- */
  VIEWS.reports = () => {
    const S = ST.rep;
    const t = [['att', 'Attendance register'], ['proj', 'Project & location'], ['man', 'Manpower']];
    if (can('viewPayroll')) t.splice(1, 0, ['pay', 'Payroll register']);
    if (!t.some(x => x[0] === S.tab)) S.tab = 'att';
    let h = `<div class="head"><h1>Reports</h1></div>${tabs('rep', S.tab, t)}`;
    const list = scope();
    if (S.tab === 'att') {
      const ctx = DB.ctx(), emps = list.filter(e => P.employedIn(e, S.month)), n = P.daysInMonth(S.month);
      const data = emps.map(e => ({ e, ...P.monthAttendance(ctx, e, S.month) }));
      const short = c => ({ WO: 'W', MP: 'M', IN: 'I', NJ: '', EX: '', '-': '' }[c] ?? c.replace('½', '/2'));
      const rows = [['Code', 'Name', ...Array.from({ length: n }, (_, i) => i + 1), 'Present', 'Paid leave', 'Unpaid', 'Paid days', 'Hours', 'OT hours (approved)'],
        ...data.map(({ e, days, summary: s }) => [e.code, e.name, ...days.map(x => short(x.code)), s.present, s.leave, s.unpaid, s.paid, s.hours, s.otApproved])];
      h += `<div class="filters"><label>Month<input type="month" value="${S.month}" max="${curMonth()}" data-change="set" data-s="rep" data-k="month"></label><div class="row" style="align-self:end">${exportBtns('attreg', 'attendance-register-' + S.month + '.csv', rows)}</div></div>
        <div class="tbl scroll"><table style="font-size:12px"><thead><tr><th>Employee</th>${Array.from({ length: n }, (_, i) => `<th class="n">${i + 1}</th>`).join('')}<th class="n">Present</th><th class="n">Leave</th><th class="n">Unpaid</th><th class="n">Paid</th><th class="n">OT h</th></tr></thead><tbody>
        ${data.map(({ e, days, summary: s }) => `<tr><td style="white-space:nowrap"><b>${esc(e.name)}</b></td>${days.map(x => `<td class="n" style="padding:6px 4px"><span class="${codeClass(x.code) ? 'b ' + codeClass(x.code) : 'muted'}" style="padding:0 4px">${esc(short(x.code))}</span></td>`).join('')}
          <td class="n">${num(s.present)}</td><td class="n">${num(s.leave)}</td><td class="n">${num(s.unpaid)}</td><td class="n"><b>${num(s.paid)}</b></td><td class="n">${num(s.otApproved)}</td></tr>`).join('')}
        </tbody></table></div><p class="small muted">P present · HD half day · A absent · M missed punch · W weekly off · H holiday · CL/SL/EL leave · LOP unpaid</p>`;
    } else if (S.tab === 'pay') {
      const run = D().payrollRuns[S.month], slips = run ? run.slips : DB.draftSlips(S.month), rows = payrollRows(slips);
      h += `<div class="filters"><label>Month<input type="month" value="${S.month}" max="${curMonth()}" data-change="set" data-s="rep" data-k="month"></label><div class="row" style="align-self:end">${exportBtns('payreg2', 'payroll-register-' + S.month + '.csv', rows)}</div></div>
        ${run ? '' : '<div class="note warn mb">This month is not locked — figures are a draft.</div>'}
        <div class="tbl scroll"><table style="font-size:13px"><thead><tr>${rows[0].map((c, i) => `<th${i > 3 ? ' class="n"' : ''}>${esc(c)}</th>`).join('')}</tr></thead><tbody>
        ${rows.slice(1).map(r => `<tr>${r.map((c, i) => `<td${i > 3 ? ' class="n"' : ''}>${esc(typeof c === 'number' && i > 6 && i !== 12 ? Math.round(c).toLocaleString('en-IN') : c)}</td>`).join('')}</tr>`).join('')}
        </tbody></table></div>`;
    } else if (S.tab === 'man') {
      const d = S.asOn, ym = d.slice(0, 7);
      const on = list.filter(e => e.doj <= d && (!e.dol || e.dol >= d));
      const group = key => Object.entries(on.reduce((a, e) => (a[key(e)] = (a[key(e)] || 0) + 1, a), {})).sort((a, b) => b[1] - a[1]);
      const joiners = list.filter(e => e.doj.slice(0, 7) === ym), leavers = list.filter(e => e.dol && e.dol.slice(0, 7) === ym);
      const rows = [['Code', 'Name', 'Department', 'Designation', 'Project', 'Location', 'Date of joining', 'Status'], ...on.map(e => [e.code, e.name, e.dept, e.designation, projName(e.projectId), siteName(e.siteId), e.doj, e.status])];
      h += `<div class="filters"><label>As on<input type="date" value="${d}" data-change="set" data-s="rep" data-k="asOn"></label><div class="row" style="align-self:end">${exportBtns('man', 'manpower-' + d + '.csv', rows)}</div></div>
        <div class="kpis">${kpi('Headcount', on.length, 'on ' + dateFmt(d), true)}${kpi('Joined in ' + monthName(ym), joiners.length, joiners.map(e => esc(e.name)).join(', '))}${kpi('Left in ' + monthName(ym), leavers.length, leavers.map(e => esc(e.name)).join(', '))}</div>
        <div class="grid g3"><div class="card"><h3>By project</h3>${bars(group(e => projName(e.projectId)))}</div><div class="card"><h3>By location</h3>${bars(group(e => siteName(e.siteId)))}</div><div class="card"><h3>By department</h3>${bars(group(e => e.dept))}</div></div>`;
    } else {
      const ctx = DB.ctx(), byP = {}, byS = {};
      const add = (m, k, x, e) => { const o = m[k] || (m[k] = { md: 0, hrs: 0, ot: 0, emps: new Set() }); o.md += x.att; o.hrs += x.hours; o.ot += x.ot; o.emps.add(e.id); };
      for (const e of list) for (let dd = P.parse(S.from); P.ymd(dd) <= S.to; dd.setDate(dd.getDate() + 1)) {
        const x = P.classifyDay(ctx, e, P.ymd(dd));
        if (!x.rec || !(x.att || x.ot)) continue;
        if (!x.att && x.ot) x.att = 0; // off-day work counts as overtime only
        add(byP, x.rec.projectId, x, e); add(byS, x.rec.siteId, x, e);
      }
      const tbl = (m, nameFn, label) => `<div class="tbl scroll"><table class="stack"><thead><tr><th>${label}</th><th class="n">Man-days</th><th class="n">Hours</th><th class="n">Overtime h</th><th class="n">People</th></tr></thead><tbody>
        ${Object.entries(m).map(([k, o]) => `<tr><td><b>${esc(nameFn(k))}</b></td><td class="n">${num(o.md)}</td><td class="n">${num(o.hrs)}</td><td class="n">${num(o.ot)}</td><td class="n">${o.emps.size}</td></tr>`).join('') || '<tr><td colspan="5">No attendance in this period.</td></tr>'}</tbody></table></div>`;
      const rows = [['Type', 'Name', 'Man-days', 'Hours', 'Overtime hours', 'People'],
        ...Object.entries(byP).map(([k, o]) => ['Project', projName(k), o.md, +o.hrs.toFixed(2), o.ot, o.emps.size]),
        ...Object.entries(byS).map(([k, o]) => ['Location', siteName(k), o.md, +o.hrs.toFixed(2), o.ot, o.emps.size])];
      h += `<div class="filters"><label>From<input type="date" value="${S.from}" max="${S.to}" data-change="set" data-s="rep" data-k="from"></label><label>To<input type="date" value="${S.to}" min="${S.from}" max="${todayS()}" data-change="set" data-s="rep" data-k="to"></label>
        <div class="row" style="align-self:end">${exportBtns('projloc', 'project-location-' + S.from + '-to-' + S.to + '.csv', rows)}</div></div>
        <p class="sub">Counted from where people actually punched in. A man-day is one full day; a half day counts 0.5.</p>
        <div class="grid g2 mb"><div class="card"><h3>Man-days by project</h3>${bars(Object.entries(byP).map(([k, o]) => [projName(k), o.md]))}</div><div class="card"><h3>Man-days by location</h3>${bars(Object.entries(byS).map(([k, o]) => [siteName(k), o.md]), 'y')}</div></div>
        <h2>By project</h2>${tbl(byP, projName, 'Project')}<h2 class="mt">By location</h2>${tbl(byS, siteName, 'Location')}`;
    }
    return h;
  };

  /* ----- settings ----- */
  VIEWS.settings = () => {
    const S = ST.set, st = D().settings, c = st.company;
    const t = [['company', 'Company & attendance'], ['stat', 'PF, ESIC, PT & TDS'], ['sites', 'Sites & projects'], ['leave', 'Leave policy']];
    if (can('users')) t.push(['users', 'Users & access']);
    if (!t.some(x => x[0] === S.tab)) S.tab = 'company';
    const n = (name, label, val, step = 'any') => `<label>${label}<input type="number" step="${step}" name="${name}" value="${esc(val)}" required></label>`;
    let h = `<div class="head"><h1>Settings</h1></div>${tabs('set', S.tab, t)}`;
    if (S.tab === 'company') {
      h += `<form class="form" data-form="setco" style="max-width:820px">
        <fieldset><legend>Company</legend><div class="two"><label>Company name<input name="cname" value="${esc(c.name)}" required></label><label>Address<input name="caddr" value="${esc(c.address)}"></label>
          <label>PF establishment code<input name="pfCode" value="${esc(c.pfCode)}"></label><label>ESIC code<input name="esicCode" value="${esc(c.esicCode)}"></label><label>TAN<input name="tan" value="${esc(c.tan)}"></label></div>
          <label>Departments (one per line)<textarea name="depts">${esc(st.departments.join('\n'))}</textarea></label></fieldset>
        <fieldset><legend>Attendance rules</legend><div class="two">${n('fullDayHours', 'Hours for a full day', st.fullDayHours)}${n('halfDayHours', 'Hours for a half day', st.halfDayHours)}${n('shiftHours', 'Overtime starts after (hours)', st.shiftHours)}${n('sessionMinutes', 'Sign out after inactivity (minutes)', st.sessionMinutes, 1)}
          <label>Outside geofence<select name="geofence">${opt('flag', 'Allow, but flag the punch', st.geofence)}${opt('block', 'Block the punch', st.geofence)}</select></label></div>
          <div><span class="small muted" style="font-weight:600">Weekly off</span><div class="row">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => `<label class="chk"><input type="checkbox" name="wo${i}" ${st.weeklyOff.includes(i) ? 'checked' : ''}> ${d}</label>`).join('')}</div></div>
          <label class="chk"><input type="checkbox" name="demoLocation" ${st.demoLocation ? 'checked' : ''}> Show “Use site location (demo)” on the punch screen — turn off before real use</label></fieldset>
        <div class="row end"><button class="btn">Save settings</button></div></form>`;
    } else if (S.tab === 'stat') {
      h += `<div class="note mb">Pre-filled with the rules as of December 2026: EPF wage ceiling ₹25,000 (from 17 Sep 2026), ESIC ceiling ₹21,000, and new-regime tax slabs for FY 2026-27. Please have your payroll consultant check these before each financial year.</div>
        <form class="form" data-form="setstat" style="max-width:820px">
        <fieldset><legend>Provident fund</legend><div class="two">${n('pfRate', 'Employee & employer rate %', st.pfRate)}${n('epsRate', 'EPS share of employer %', st.epsRate)}${n('pfCeiling', 'Wage ceiling ₹', st.pfCeiling, 1)}</div>
          <label class="chk"><input type="checkbox" name="pfOnActual" ${st.pfOnActual ? 'checked' : ''}> Deduct PF on full basic (above the ceiling)</label></fieldset>
        <fieldset><legend>ESIC</legend><div class="two">${n('esicCeiling', 'Gross wage ceiling ₹', st.esicCeiling, 1)}${n('esicEmp', 'Employee %', st.esicEmp)}${n('esicEr', 'Employer %', st.esicEr)}</div></fieldset>
        <fieldset><legend>Overtime</legend><div class="two">${n('otMultiplier', 'Rate multiplier', st.otMultiplier)}<label>Hourly rate based on<select name="otBase">${opt('gross', 'Gross salary', st.otBase)}${opt('basic', 'Basic salary', st.otBase)}</select></label></div></fieldset>
        <fieldset><legend>TDS (new regime)</legend><div class="two">${n('stdDed', 'Standard deduction ₹', st.tax.stdDed, 1)}${n('rebateLimit', 'Rebate up to taxable income ₹', st.tax.rebateLimit, 1)}${n('cess', 'Health & education cess %', st.tax.cess)}</div>
          <label>Slabs — [up to ₹, rate %], null = no limit<textarea name="slabs" style="font-family:monospace;font-size:14px">${esc(JSON.stringify(st.tax.slabs))}</textarea></label>
          <p class="small muted" style="margin:0">TDS is an even monthly estimate on fixed gross. Surcharge (income above ₹50 lakh) and old-regime deductions are not covered — use “Fixed amount” on the employee for those.</p></fieldset>
        <fieldset><legend>Professional tax slabs by state</legend>
          <label>[up to ₹ monthly gross, tax ₹]; M/F for gender-specific slabs; febExtra = extra in February<textarea name="pt" style="font-family:monospace;font-size:13px;min-height:160px">${esc(JSON.stringify(st.ptSlabs, null, 1))}</textarea></label></fieldset>
        <div class="row end"><button class="btn">Save statutory settings</button></div></form>`;
    } else if (S.tab === 'sites') {
      h += `<div class="head"><h2 style="margin:0;margin-inline-end:auto">Sites (punch locations)</h2><button class="btn sm" data-act="siteedit">Add site</button></div>
        <div class="tbl scroll mb"><table class="stack"><thead><tr><th>Site</th><th>Latitude, longitude</th><th class="n">Radius</th><th></th></tr></thead><tbody>
        ${D().sites.map(s => `<tr><td><b>${esc(s.name)}</b></td><td><a href="https://www.google.com/maps?q=${s.lat},${s.lng}" target="_blank" rel="noopener">${s.lat}, ${s.lng}</a></td><td class="n">${s.radius} m</td><td><button class="btn ghost sm" data-act="siteedit" data-id="${s.id}">Edit</button></td></tr>`).join('')}</tbody></table></div>
        <div class="head"><h2 style="margin:0;margin-inline-end:auto">Projects</h2><button class="btn sm" data-act="projedit">Add project</button></div>
        <div class="tbl scroll"><table class="stack"><thead><tr><th>Project</th><th>Client</th><th>Main site</th><th class="n">Staff</th><th></th></tr></thead><tbody>
        ${D().projects.map(p => `<tr><td><b>${esc(p.name)}</b></td><td>${esc(p.client)}</td><td>${esc(siteName(p.siteId))}</td><td class="n">${D().employees.filter(e => e.projectId === p.id && isActive(e)).length}</td><td><button class="btn ghost sm" data-act="projedit" data-id="${p.id}">Edit</button></td></tr>`).join('')}</tbody></table></div>`;
    } else if (S.tab === 'leave') {
      h += `<form class="form card" data-form="setleave" style="max-width:640px"><h2>Yearly leave quota</h2><div class="two">${n('CL', 'Casual leave', st.leaveQuota.CL, 0.5)}${n('SL', 'Sick leave', st.leaveQuota.SL, 0.5)}${n('EL', 'Earned leave', st.leaveQuota.EL, 0.5)}</div>
        <div class="row end"><button class="btn">Save quota</button></div></form>
        <div class="card mt" style="max-width:640px"><h2>New leave year</h2><p class="muted">Set every active employee's CL and SL to the quota, and add the EL quota to their current EL balance (carry forward).</p>
        <button class="btn sec" data-act="leavereset" ${can('editEmployees') ? '' : 'disabled'}>Credit new year's leave</button></div>`;
    } else {
      h += `<div class="head"><p class="muted" style="margin:0;margin-inline-end:auto">Who can sign in, and what they can see. Employees see only their own data; managers see their team; HR, Accounts and Management see everyone.</p><button class="btn sm" data-act="usernew">Add login</button></div>
        <div class="tbl scroll"><table class="stack"><thead><tr><th>Username</th><th>Employee</th><th>Access level</th><th>Status</th><th></th></tr></thead><tbody>
        ${D().users.map(u => `<tr><td><b>${esc(u.username)}</b></td><td>${esc(empById(u.empId)?.name || '–')}</td>
          <td><select data-change="urole" data-id="${u.id}" ${u.id === me.user.id ? 'disabled' : ''} style="min-height:36px;padding:4px 8px">${Object.entries(ROLE).map(([k, l]) => opt(k, l, u.role)).join('')}</select></td>
          <td>${u.active ? badge('Active', 'ok') : badge('Disabled', 'bad')}</td>
          <td><div class="row"><button class="btn ghost sm" data-act="userpw" data-id="${u.id}">Reset password</button>${u.id !== me.user.id ? `<button class="btn ghost sm" data-act="useractive" data-id="${u.id}">${u.active ? 'Disable' : 'Enable'}</button>` : ''}</div></td></tr>`).join('')}
        </tbody></table></div>
        <h2 class="mt">What each level can do</h2>
        <div class="tbl scroll"><table><thead><tr><th>Feature</th>${Object.values(ROLE).map(r => `<th>${r}</th>`).join('')}</tr></thead><tbody>
        ${[['Punch, own attendance, leave, advance, payslips', ALL], ['See team attendance; approve leave, overtime, corrections', PERM.approve], ['See all employees', PERM.allEmployees], ['Add and edit employees', PERM.editEmployees],
          ['Approve salary advances', PERM.approveAdvance], ['View payroll', PERM.viewPayroll], ['Lock / unlock payroll', PERM.runPayroll], ['Reports', PERM.reports], ['Settings', PERM.settings], ['Users & access', PERM.users], ['Audit log & backup', PERM.audit]]
          .map(([f, rs]) => `<tr><td>${f}</td>${Object.keys(ROLE).map(r => `<td>${rs.includes(r) ? badge('Yes', 'ok') : '<span class="muted">–</span>'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    }
    return h;
  };
  function siteForm(id) {
    const s = id ? D().sites.find(x => x.id === id) : null;
    modal(s ? 'Edit site' : 'Add site', `<form class="form" data-form="site"><input type="hidden" name="id" value="${esc(s?.id || '')}">
      <label>Site name<input name="name" required value="${esc(s?.name || '')}"></label>
      <div class="two"><label>Latitude<input name="lat" id="slat" type="number" step="any" required value="${s?.lat ?? ''}"></label><label>Longitude<input name="lng" id="slng" type="number" step="any" required value="${s?.lng ?? ''}"></label></div>
      <label>Geofence radius (metres)<input name="radius" type="number" min="50" step="10" required value="${s?.radius ?? 300}"></label>
      <p class="small muted" style="margin:0">Tip: stand at the site and tap the button below, or copy the coordinates from Google Maps (long-press on the spot).</p>
      <div class="row end"><button type="button" class="btn sec" data-act="sitehere">Use my current location</button><button class="btn">Save site</button></div></form>`);
  }
  function projForm(id) {
    const p = id ? D().projects.find(x => x.id === id) : null;
    modal(p ? 'Edit project' : 'Add project', `<form class="form" data-form="proj"><input type="hidden" name="id" value="${esc(p?.id || '')}">
      <label>Project name<input name="name" required value="${esc(p?.name || '')}"></label><label>Client<input name="client" value="${esc(p?.client || '')}"></label>
      <label>Main site<select name="siteId">${D().sites.map(s => opt(s.id, s.name, p?.siteId)).join('')}</select></label>
      <div class="row end"><button class="btn">Save project</button></div></form>`);
  }

  /* ----- security: audit & backup ----- */
  VIEWS.security = () => {
    const S = ST.sec;
    let h = `<div class="head"><h1>Audit & backup</h1></div>${tabs('sec', S.tab, [['audit', 'Audit history'], ['backup', 'Backup & restore']])}`;
    if (S.tab === 'audit') {
      const rows = D().audit.slice(-500).reverse();
      h += `<div class="filters"><label>Search<input type="search" placeholder="User, action or detail" data-input="auditq"></label><div class="row" style="align-self:end"><button class="btn sec" data-act="verify">Check log integrity</button>
        ${exportBtns('audit', 'audit-log.csv', [['Time', 'User', 'Role', 'Action', 'Record', 'Detail', 'Hash'], ...D().audit.map(a => [a.ts, a.user, a.role, a.action, a.entity, a.detail, a.hash])])}</div></div>
        <p class="sub">Every sign-in, punch, approval, correction, payroll lock and settings change is recorded. Each entry is chained to the one before it, so edits to past entries are detected.</p>
        <div class="tbl scroll"><table class="stack"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Record</th><th>Detail</th></tr></thead><tbody>
        ${rows.map(a => `<tr data-q="${esc((a.user + ' ' + a.action + ' ' + a.entity + ' ' + a.detail).toLowerCase())}"><td style="white-space:nowrap">${dtFmt(a.ts)}</td><td>${esc(a.user)} <span class="muted small">${esc(ROLE[a.role] || a.role)}</span></td><td><b>${esc(a.action)}</b></td><td>${esc(a.entity)}</td><td class="small">${esc(a.detail)}</td></tr>`).join('')}
        </tbody></table></div>`;
    } else {
      const snaps = DB.snapshots();
      h += `<div class="note warn mb"><b>Phase 1 storage:</b> data is saved in this browser on this device only. Download a backup regularly and keep it somewhere safe. Phase 2 moves the data to a shared online database so every phone sees the same records.</div>
        <div class="grid g2">
          <div class="card grid"><h2>Download a backup</h2><p class="muted" style="margin:0">One file with every employee, punch, leave, advance, payroll run, user and the full audit history.</p>
            <div class="row"><button class="btn" data-act="backup">Download backup</button><button class="btn ghost" data-act="backupcp">Copy backup text</button></div></div>
          <div class="card grid"><h2>Restore from a backup</h2><p class="muted" style="margin:0">Replaces everything in this browser with the file's contents. A snapshot of the current data is kept first.</p>
            ${can('restore') ? '<label>Backup file<input type="file" accept=".json,application/json" data-change="restore"></label>' : '<p class="small muted">Only HR can restore.</p>'}</div>
        </div>
        <h2 class="mt">Automatic snapshots</h2><p class="sub">A snapshot is taken once a day at first sign-in and before every restore. The last 5 are kept.</p>
        ${snaps.length ? `<div class="tbl"><table class="stack"><thead><tr><th>Taken</th><th>Type</th><th>Size</th><th></th></tr></thead><tbody>
          ${snaps.map((s, i) => `<tr><td>${dtFmt(s.at)}</td><td>${esc(s.label)}</td><td>${Math.round(s.data.length / 1024)} KB</td><td>${can('restore') ? `<button class="btn ghost sm" data-act="snaprestore" data-i="${i}">Restore</button>` : ''}</td></tr>`).join('')}
        </tbody></table></div>` : '<div class="empty">No snapshots yet.</div>'}
        ${can('restore') ? `<div class="card mt"><h2>Start fresh</h2><p class="muted">Remove all demo data and keep only your login, the settings, sites and projects. Do this before going live.</p><button class="btn bad" data-act="wipe">Remove demo data</button></div>` : ''}`;
    }
    return h;
  };

  /* ----- profile ----- */
  VIEWS.profile = () => {
    const e = me.emp;
    return `<div class="head"><h1>My profile</h1></div>
      ${me.user.mustChange ? '<div class="note warn mb">Please choose your own password before you continue.</div>' : ''}
      <div class="grid g2">
        <div class="card">${e ? `<div class="row mb">${avatar(e, 'xl')}<div class="grid" style="gap:8px"><div><b style="font-size:18px">${esc(e.name)}</b><div class="small muted">${esc(e.designation)} · ${esc(e.code)}</div></div>${photoControls(e)}</div></div>
          <p style="margin:0">${esc(projName(e.projectId))} · ${esc(siteName(e.siteId))}<br>Joined ${dateFmt(e.doj)}<br>${esc(e.phone)} · ${esc(e.email)}</p>
          <div class="row mt"><button class="btn" data-act="org" data-id="${e.id}">${icon('users')}My hierarchy</button><button class="btn sec" data-act="emp" data-id="${e.id}">See full record</button></div>` : '<p>This login is not linked to an employee record.</p>'}
          <p class="small muted mt">Signed in as <b>${esc(me.user.username)}</b> · ${ROLE[me.user.role]}. To correct your details, ask HR.</p></div>
        <form class="card form" data-form="pw"><h2>Change password</h2>
          <input type="text" name="username" value="${esc(me.user.username)}" autocomplete="username" hidden>
          <label>Current password<input type="password" name="cur" autocomplete="current-password" required></label>
          <label>New password<input type="password" name="n1" autocomplete="new-password" minlength="8" required></label>
          <label>Repeat new password<input type="password" name="n2" autocomplete="new-password" minlength="8" required></label>
          <p class="small muted" style="margin:0">At least 8 characters, with a letter and a number.</p>
          <button class="btn">Change password</button></form>
      </div>`;
  };

  /* =================== ACTIONS =================== */
  const setState = (s, k, v) => { ST[s][k] = v; render(); };
  const A = {
    close: () => closeModal(),
    logout: () => logout(),
    menu: () => toggleMenu(),
    org: el => { toggleMenu(false); orgChart(el.dataset.id); },
    photodel: async el => {
      const e = empById(el.dataset.id);
      if (!canEditPhoto(e) || !(await ask('Remove photo', `<p>Remove ${esc(e.name)}'s photo? Their initials will show instead.</p>`, { okText: 'Remove' }))) return;
      delete e.photo; DB.save(); log('Photo removed', e.code, ''); render(); toast('Photo removed');
    },
    more: () => $('#drawer').classList.add('open'),
    set: el => setState(el.dataset.s, el.dataset.k, el.dataset.val),
    dl: el => { const x = EXPORTS[el.dataset.key]; download(x.filename, x.text); },
    cp: el => copyText(EXPORTS[el.dataset.key].text),
    locate,
    demoloc: () => { const s = D().sites.find(x => x.id === PS.site); PS.pos = { lat: s.lat + 0.0003, lng: s.lng - 0.0002, acc: 15, at: Date.now(), demo: true }; PS.err = ''; render(); },
    punch: doPunch,
    reg: el => regModal(el.dataset.emp, el.dataset.date),
    regdel: async () => {
      const f = $('#modal form'), emp = f.elements.emp.value, date = f.elements.date.value, reason = f.elements.reason.value.trim();
      if (!reason) return toast('Please give a reason');
      const i = D().attendance.findIndex(a => a.empId === emp && a.date === date);
      if (i >= 0) D().attendance.splice(i, 1);
      DB.save(); log('Attendance removed', empById(emp).code + ' ' + date, reason); closeModal(); render(); toast('Marked absent');
    },
    lvok: el => {
      const l = D().leaves.find(x => x.id === el.dataset.id), e = empById(l.empId);
      if (locked(l.from.slice(0, 7)) || locked(l.to.slice(0, 7))) return toast('Payroll for that month is locked');
      if (l.type !== 'LOP') {
        if (e.leaveBal[l.type] < l.days) return toast(`${e.name} has only ${e.leaveBal[l.type]} ${l.type} left`);
        e.leaveBal[l.type] -= l.days;
      }
      Object.assign(l, { status: 'Approved', actionBy: me.user.username, actionOn: todayS() });
      DB.save(); log('Leave approved', e.code, `${l.type} ${l.from} to ${l.to} (${l.days} d)`); render(); toast('Leave approved');
    },
    lvno: async el => {
      const l = D().leaves.find(x => x.id === el.dataset.id), e = empById(l.empId);
      const r = await ask('Reject leave', `<p>Reject ${esc(e.name)}'s ${esc(l.type)} leave from ${dateFmt(l.from)}?</p>`, { input: 'Reason for the employee', okText: 'Reject', danger: true });
      if (!r) return;
      Object.assign(l, { status: 'Rejected', actionBy: me.user.username, actionOn: todayS(), remark: r });
      DB.save(); log('Leave rejected', e.code, r); render();
    },
    lvcancel: async el => {
      const l = D().leaves.find(x => x.id === el.dataset.id), e = empById(l.empId);
      if (!(await ask('Cancel leave', `<p>Cancel ${esc(l.type)} leave from ${dateFmt(l.from)} to ${dateFmt(l.to)}?</p>`, { okText: 'Cancel leave' }))) return;
      if (l.status === 'Approved' && l.type !== 'LOP') e.leaveBal[l.type] += l.days;
      l.status = 'Cancelled'; l.actionBy = me.user.username; l.actionOn = todayS();
      DB.save(); log('Leave cancelled', e.code, `${l.type} ${l.from} to ${l.to}`); render();
    },
    holdel: async el => {
      if (!(await ask('Remove holiday', `<p>Remove the holiday on ${dateFmt(el.dataset.date)}?</p>`, { okText: 'Remove', danger: true }))) return;
      D().holidays = D().holidays.filter(h => h.date !== el.dataset.date); DB.save(); log('Holiday removed', el.dataset.date, ''); render();
    },
    ot: el => {
      const r = D().attendance.find(a => a.id === el.dataset.id), v = el.dataset.v === '1';
      if (locked(r.date.slice(0, 7))) return toast('Payroll for that month is locked');
      r.otApproved = v; DB.save(); log(v ? 'Overtime approved' : 'Overtime rejected', empById(r.empId).code + ' ' + r.date, ''); render();
    },
    otall: async () => {
      const ctx = DB.ctx(), list = [];
      for (const e of scope().filter(canActOn)) for (const x of P.monthAttendance(ctx, e, ST.ot.month).days) if (x.ot > 0 && x.otApproved == null) list.push(x.rec);
      if (!(await ask('Approve overtime', `<p>Approve ${list.length} waiting overtime entr${list.length === 1 ? 'y' : 'ies'} in ${monthName(ST.ot.month)}?</p>`, { okText: 'Approve all' }))) return;
      list.forEach(r => r.otApproved = true); DB.save(); log('Overtime approved (bulk)', ST.ot.month, list.length + ' entries'); render();
    },
    advok: el => {
      const a = D().advances.find(x => x.id === el.dataset.id);
      let start = curMonth(); while (locked(start)) start = addMonth(start, 1);
      modal('Approve advance', `<form class="form" data-form="advok"><input type="hidden" name="id" value="${a.id}"><p style="margin:0"><b>${esc(empById(a.empId).name)}</b> · ${inr(a.amount)}</p>
        <div class="two"><label>Instalments<input type="number" name="inst" min="1" max="24" value="${a.installments}" required></label><label>Recover from<input type="month" name="start" value="${start}" min="${start}" required></label></div>
        <div class="row end"><button class="btn ok">Approve</button></div></form>`);
    },
    advno: async el => {
      const a = D().advances.find(x => x.id === el.dataset.id);
      const r = await ask('Reject advance', `<p>Reject the ${inr(a.amount)} advance for ${esc(empById(a.empId).name)}?</p>`, { input: 'Reason', okText: 'Reject', danger: true });
      if (!r) return;
      a.status = 'Rejected'; a.remark = r; a.approvedBy = me.user.username; DB.save(); log('Advance rejected', empById(a.empId).code, r); render();
    },
    emp: el => empDetail(el.dataset.id),
    empnew: () => empForm(),
    empedit: el => empForm(el.dataset.id),
    empexit: async el => {
      const e = empById(el.dataset.id);
      if (e.status === 'Active') {
        const d = await new Promise(res => {
          const m = modal('Record exit', `<form class="form" id="exf"><p style="margin:0">${esc(e.name)} will stop appearing in attendance and payroll after the last working day. Their records are kept.</p>
            <label>Last working day<input type="date" name="dol" required value="${todayS()}"></label><label>Reason<input name="why" required></label><div class="row end"><button class="btn bad">Record exit</button></div></form>`);
          m.querySelector('#exf').onsubmit = ev => { ev.preventDefault(); const f = ev.target; res({ dol: f.dol.value, why: f.why.value }); closeModal(); };
        });
        e.dol = d.dol; e.status = 'Exited';
        D().users.filter(u => u.empId === e.id).forEach(u => u.active = false);
        DB.save(); log('Employee exit', e.code, d.dol + ' · ' + d.why);
      } else {
        e.dol = ''; e.status = 'Active'; DB.save(); log('Employee reactivated', e.code, '');
      }
      closeModal(); render();
    },
    slip: el => showSlip(el.dataset.m, el.dataset.id),
    print: () => { try { window.print(); } catch (e) { toast('Printing is not available here'); } },
    paylock: async () => {
      const m = ST.pay.month;
      if (!(await ask('Lock payroll', `<p>Lock payroll for <b>${monthName(m)}</b>? Payslips are issued, advance instalments are recovered, and attendance, leave and overtime for the month can no longer be changed.</p>`, { okText: 'Lock payroll' }))) return;
      try { DB.finalizeRun(me.user, m); toast('Payroll locked · payslips issued'); } catch (e) { toast(e.message); }
      render();
    },
    payunlock: async () => {
      const r = await ask('Unlock payroll', `<p>Unlock ${monthName(ST.pay.month)}? Payslips are withdrawn and advance recoveries reversed until it is locked again.</p>`, { input: 'Reason (saved in the audit log)', okText: 'Unlock', danger: true });
      if (!r) return;
      DB.unlockRun(me.user, ST.pay.month, r); render();
    },
    siteedit: el => siteForm(el.dataset.id),
    projedit: el => projForm(el.dataset.id),
    sitehere: () => {
      try {
        navigator.geolocation.getCurrentPosition(p => { $('#slat').value = p.coords.latitude.toFixed(6); $('#slng').value = p.coords.longitude.toFixed(6); toast('Location filled in (± ' + Math.round(p.coords.accuracy) + ' m)'); },
          () => toast('Could not get your location'), { enableHighAccuracy: true, timeout: 15000 });
      } catch (e) { toast('Location is not available here'); }
    },
    leavereset: async () => {
      const q = D().settings.leaveQuota;
      if (!(await ask('Credit new leave year', `<p>Set CL to ${q.CL} and SL to ${q.SL}, and add ${q.EL} EL, for every active employee?</p>`, { okText: 'Credit leave' }))) return;
      for (const e of D().employees.filter(isActive)) { e.leaveBal.CL = q.CL; e.leaveBal.SL = q.SL; e.leaveBal.EL += q.EL; }
      DB.save(); log('Leave year credited', 'All employees', JSON.stringify(q)); toast('Leave credited'); render();
    },
    usernew: () => {
      modal('Add login', `<form class="form" data-form="user"><label>Username<input name="username" required autocapitalize="none" autocomplete="off"></label>
        <label>Employee<select name="empId">${opt('', '— none —')}${D().employees.filter(e => isActive(e) && !D().users.some(u => u.empId === e.id)).map(e => opt(e.id, e.name + ' · ' + e.code)).join('')}</select></label>
        <label>Access level<select name="role">${Object.entries(ROLE).map(([k, l]) => opt(k, l, 'employee')).join('')}</select></label>
        <label>First password<input type="password" name="pw" minlength="8" required autocomplete="new-password"></label>
        <p class="small muted" style="margin:0">They will be asked to choose a new password when they first sign in.</p><div class="row end"><button class="btn">Create login</button></div></form>`);
    },
    userpw: el => {
      const u = D().users.find(x => x.id === el.dataset.id);
      modal('Reset password · ' + u.username, `<form class="form" data-form="userpw"><input type="hidden" name="id" value="${u.id}"><input type="text" name="username" value="${esc(u.username)}" autocomplete="username" hidden>
        <label>New temporary password<input type="password" name="pw" minlength="8" required autocomplete="new-password"></label><div class="row end"><button class="btn">Reset</button></div></form>`);
    },
    useractive: el => {
      const u = D().users.find(x => x.id === el.dataset.id); u.active = !u.active;
      DB.save(); log(u.active ? 'Login enabled' : 'Login disabled', u.username, ''); render();
    },
    verify: () => {
      const r = DB.verifyAudit();
      if (r.ok) toast(`All ${r.count} audit entries are intact`);
      else ask('Audit log changed', `<p class="note bad">Entry ${r.at + 1} does not match the chain — the log was edited outside the app. Restore a backup or snapshot and investigate.</p>`, { okText: 'OK' });
    },
    backup: () => { log('Backup downloaded', 'All data', ''); download('ing-hrms-backup-' + todayS() + '.json', DB.exportJSON(), 'application/json'); },
    backupcp: () => { log('Backup copied', 'All data', ''); copyText(DB.exportJSON()); },
    snaprestore: async el => {
      const s = DB.snapshots()[+el.dataset.i];
      if (!(await ask('Restore snapshot', `<p>Replace all current data with the snapshot from ${dtFmt(s.at)}?</p>`, { okText: 'Restore', danger: true }))) return;
      const who = me.user;
      DB.importJSON(s.data); DB.audit(who, 'Snapshot restored', s.at, s.label); reloadUser();
    },
    wipe: async () => {
      if (!(await ask('Remove demo data', '<p>This deletes all employees except yours, all attendance, leave, advances and payroll runs, and every login except yours. A snapshot is taken first.</p>', { okText: 'Remove demo data', danger: true }))) return;
      DB.snapshot('Before removing demo data');
      const d = D();
      d.employees = d.employees.filter(e => e.id === me.emp?.id);
      d.users = d.users.filter(u => u.id === me.user.id);
      d.attendance = []; d.leaves = []; d.advances = []; d.payrollRuns = {}; d.meta.demo = false;
      d.settings.demoLocation = false;
      DB.save(); log('Demo data removed', 'All data', ''); toast('Demo data removed'); render();
    }
  };
  function reloadUser() {
    const u = D().users.find(x => x.id === me.user.id && x.active);
    if (!u) return logout('Data restored. Please sign in again.');
    me = { user: u, emp: empById(u.empId) || null }; toast('Data restored'); render();
  }

  const CHG = {
    photo: async el => {
      const e = empById(el.dataset.id), file = el.files[0];
      el.value = '';
      if (!canEditPhoto(e)) return toast('Not allowed');
      try {
        e.photo = await readPhoto(file);
        DB.save(); log('Photo updated', e.code, Math.round(e.photo.length / 1024) + ' KB');
        if (me.emp && me.emp.id === e.id) me.emp = e;
        const reopen = $('#modal') && !$('#modal').dataset.org ? e.id : null;
        render(); toast('Photo saved');
        if (reopen) empDetail(reopen);
      } catch (err) { toast(err.message); }
    },
    set: el => setState(el.dataset.s, el.dataset.k, el.value),
    psite: el => { PS.site = el.value; const p = D().projects.find(x => x.siteId === el.value); if (p) PS.proj = p.id; render(); },
    pproj: el => { PS.proj = el.value; },
    lvcalc: el => {
      const f = el.form, days = leaveDays(f.from.value, f.to.value, f.half.checked);
      $('#lvcalc').textContent = f.half.checked && f.from.value !== f.to.value ? 'Half day needs the same From and To date.' : `${num(days)} working day(s) — weekly offs and holidays are not counted.`;
    },
    urole: el => {
      const u = D().users.find(x => x.id === el.dataset.id), old = u.role; u.role = el.value;
      DB.save(); log('Access level changed', u.username, ROLE[old] + ' → ' + ROLE[u.role]); toast(u.username + ' is now ' + ROLE[u.role]);
    },
    restore: async el => {
      const file = el.files[0]; if (!file) return;
      const txt = await file.text();
      if (!(await ask('Restore backup', `<p>Replace all data in this browser with <b>${esc(file.name)}</b>? A snapshot of the current data is kept first.</p>`, { okText: 'Restore', danger: true }))) { el.value = ''; return; }
      const who = me.user;
      try { DB.importJSON(txt); DB.audit(who, 'Backup restored', file.name, ''); reloadUser(); }
      catch (e) { toast('Could not restore: ' + e.message); }
    }
  };
  const INP = {
    esearch: el => { const q = el.value.toLowerCase().trim(); $$('.person').forEach(p => p.hidden = !!q && !p.dataset.q.includes(q)); },
    slipq: el => { const q = el.value.toLowerCase().trim(); $$('tr[data-q]').forEach(p => p.hidden = !!q && !p.dataset.q.includes(q)); },
    auditq: el => { const q = el.value.toLowerCase().trim(); $$('tr[data-q]').forEach(p => p.hidden = !!q && !p.dataset.q.includes(q)); }
  };

  /* =================== FORMS =================== */
  const strongPw = p => p.length >= 8 && /[a-z]/i.test(p) && /\d/.test(p);
  const F = {
    reg: f => {
      const emp = f.elements.emp.value, date = f.elements.date.value, e = empById(emp);
      const inT = new Date(date + 'T' + f.elements.in.value), outT = new Date(date + 'T' + f.elements.out.value);
      if (outT <= inT) return toast('Out time must be after in time');
      let rec = D().attendance.find(a => a.empId === emp && a.date === date);
      if (!rec) { rec = { id: DB.uid('t'), empId: emp, date, in: null, out: null, otApproved: null }; D().attendance.push(rec); }
      if (!rec.orig && rec.in) rec.orig = { in: rec.in, out: rec.out };
      rec.in = { ...(rec.in || {}), t: inT.toISOString(), manual: true };
      rec.out = { ...(rec.out || {}), t: outT.toISOString(), manual: true };
      rec.siteId = f.elements.site.value; rec.projectId = f.elements.proj.value;
      rec.reg = { by: me.user.username, at: new Date().toISOString(), reason: f.elements.reason.value.trim() };
      DB.save(); log('Attendance corrected', e.code + ' ' + date, `${f.elements.in.value}–${f.elements.out.value} · ${rec.reg.reason}`);
      closeModal(); render(); toast('Attendance corrected');
    },
    leave: f => {
      const type = f.type.value, from = f.from.value, to = f.to.value, half = f.half.checked, e = me.emp;
      if (to < from) return toast('“To” date is before “From”');
      if (half && from !== to) return toast('Half day needs the same From and To date');
      const days = leaveDays(from, to, half);
      if (!days) return toast('Those dates are all weekly offs or holidays');
      if (type !== 'LOP' && e.leaveBal[type] < days) return toast(`You have only ${num(e.leaveBal[type])} ${type} left — choose another type or LOP`);
      if (D().leaves.some(l => l.empId === e.id && ['Pending', 'Approved'].includes(l.status) && l.from <= to && l.to >= from)) return toast('You already have leave on these dates');
      if (locked(from.slice(0, 7))) return toast('Payroll for that month is locked');
      D().leaves.push({ id: DB.uid('L'), empId: e.id, type, from, to, half, days, reason: f.reason.value.trim(), status: 'Pending', appliedOn: todayS(), actionBy: '', actionOn: '', remark: '' });
      DB.save(); log('Leave applied', e.code, `${type} ${from} to ${to} (${days} d)`); toast('Sent for approval'); render();
    },
    hol: f => {
      if (D().holidays.some(h => h.date === f.date.value)) return toast('There is already a holiday on that date');
      D().holidays.push({ date: f.date.value, name: f.name.value.trim() }); DB.save(); log('Holiday added', f.date.value, f.name.value); render();
    },
    adv: f => {
      const amount = Math.round(+f.amount.value), inst = +f.inst.value, e = me.emp;
      if (D().advances.some(a => a.empId === e.id && a.status === 'Pending')) return toast('You already have a request waiting');
      D().advances.push({ id: DB.uid('A'), empId: e.id, amount, installments: inst, emi: Math.ceil(amount / inst), reason: f.reason.value.trim(), status: 'Pending',
        startMonth: '', balance: amount, recoveries: [], requestedOn: todayS(), approvedBy: '' });
      DB.save(); log('Advance requested', e.code, inr(amount) + ' in ' + inst); toast('Advance request sent'); render();
    },
    advok: f => {
      const a = D().advances.find(x => x.id === f.elements.id.value), inst = +f.inst.value;
      if (locked(f.start.value)) return toast('Payroll for that month is already locked');
      Object.assign(a, { status: 'Approved', installments: inst, emi: Math.ceil(a.amount / inst), startMonth: f.start.value, approvedBy: me.user.username, approvedOn: todayS() });
      DB.save(); log('Advance approved', empById(a.empId).code, `${inr(a.amount)} · ${inst} × ${inr(a.emi)} from ${a.startMonth}`); closeModal(); render(); toast('Advance approved');
    },
    emp: async f => {
      const g = n => f.elements[n] ? (f.elements[n].type === 'checkbox' ? f.elements[n].checked : f.elements[n].value.trim()) : undefined;
      const id = g('id'), code = g('code').toUpperCase();
      if (D().employees.some(x => x.code === code && x.id !== id)) return toast('Employee code ' + code + ' is already used');
      const uname = (g('username') || '').toLowerCase();
      if (uname) {
        if (D().users.some(u => u.username === uname)) return toast('Username ' + uname + ' is taken');
        if (!strongPw(g('newpw') || '')) return toast('First password needs 8+ characters with a letter and a number');
      }
      let e = id ? empById(id) : null;
      const isNew = !e;
      if (!e) {
        e = { id: 'E' + Date.now().toString(36), status: 'Active', dol: '', leaveBal: {} };
        D().employees.push(e);
      }
      Object.assign(e, { code, name: g('name'), gender: g('gender'), dob: g('dob'), phone: g('phone'), email: g('email'), dept: g('dept'), designation: g('designation'),
        projectId: g('projectId'), siteId: g('siteId'), managerId: g('managerId'), doj: g('doj'), pan: g('pan').toUpperCase(), uan: g('uan'), esicNo: g('esicNo'),
        aadhaarLast4: g('aadhaarLast4'), bankName: g('bankName'), bankAcc: g('bankAcc'), ifsc: g('ifsc').toUpperCase(), state: g('state'),
        salary: { basic: +g('basic') || 0, hra: +g('hra') || 0, conveyance: +g('conveyance') || 0, special: +g('special') || 0 },
        otherDed: +g('otherDed') || 0, tdsMode: g('tdsMode'), tdsFixed: +g('tdsFixed') || 0,
        pfApplicable: g('pfApplicable'), esicApplicable: g('esicApplicable'), ptApplicable: g('ptApplicable') && g('state') !== 'NA',
        leaveBal: { CL: +g('CL') || 0, SL: +g('SL') || 0, EL: +g('EL') || 0 } });
      if (uname) {
        const salt = Math.random().toString(36).slice(2, 10);
        D().users.push({ id: DB.uid('U'), username: uname, role: g('role'), empId: e.id, salt, pw: await DB.hashPw(g('newpw'), salt), active: true, mustChange: true });
        log('Login created', uname, ROLE[g('role')]);
      }
      DB.save(); log(isNew ? 'Employee added' : 'Employee updated', e.code, e.name);
      if (me.emp && me.emp.id === e.id) me.emp = e;
      closeModal(); render(); toast(isNew ? 'Employee added' : 'Saved');
    },
    setco: f => {
      const st = D().settings, g = n => f.elements[n];
      st.company = { ...st.company, name: g('cname').value.trim(), address: g('caddr').value.trim(), pfCode: g('pfCode').value.trim(), esicCode: g('esicCode').value.trim(), tan: g('tan').value.trim() };
      st.departments = g('depts').value.split('\n').map(s => s.trim()).filter(Boolean);
      for (const k of ['fullDayHours', 'halfDayHours', 'shiftHours', 'sessionMinutes']) st[k] = +g(k).value;
      st.geofence = g('geofence').value; st.demoLocation = g('demoLocation').checked;
      st.weeklyOff = [0, 1, 2, 3, 4, 5, 6].filter(i => g('wo' + i).checked);
      DB.save(); log('Settings changed', 'Company & attendance', `full ${st.fullDayHours}h, half ${st.halfDayHours}h, OT after ${st.shiftHours}h, geofence ${st.geofence}`); toast('Settings saved'); render();
    },
    setstat: f => {
      const st = D().settings, g = n => f.elements[n];
      let slabs, pt;
      try { slabs = JSON.parse(g('slabs').value); pt = JSON.parse(g('pt').value); if (!Array.isArray(slabs)) throw new Error('Slabs must be a list'); }
      catch (e) { return toast('Check the slab text: ' + e.message); }
      for (const k of ['pfRate', 'epsRate', 'pfCeiling', 'esicCeiling', 'esicEmp', 'esicEr', 'otMultiplier']) st[k] = +g(k).value;
      st.pfOnActual = g('pfOnActual').checked; st.otBase = g('otBase').value;
      st.tax = { stdDed: +g('stdDed').value, rebateLimit: +g('rebateLimit').value, cess: +g('cess').value, slabs };
      st.ptSlabs = pt;
      DB.save(); log('Settings changed', 'Statutory', `PF ${st.pfRate}% ceiling ${st.pfCeiling}; ESIC ${st.esicEmp}/${st.esicEr}% ceiling ${st.esicCeiling}`); toast('Statutory settings saved'); render();
    },
    setleave: f => { const q = D().settings.leaveQuota; q.CL = +f.CL.value; q.SL = +f.SL.value; q.EL = +f.EL.value; DB.save(); log('Settings changed', 'Leave quota', JSON.stringify(q)); toast('Saved'); },
    site: f => {
      const id = f.elements.id.value, o = { name: f.elements.name.value.trim(), lat: +f.lat.value, lng: +f.lng.value, radius: +f.radius.value };
      if (Math.abs(o.lat) > 90 || Math.abs(o.lng) > 180) return toast('Those coordinates are not valid');
      if (id) Object.assign(D().sites.find(s => s.id === id), o); else D().sites.push({ id: DB.uid('S'), ...o });
      DB.save(); log(id ? 'Site updated' : 'Site added', o.name, `${o.lat}, ${o.lng} · ${o.radius} m`); closeModal(); render();
    },
    proj: f => {
      const id = f.elements.id.value, o = { name: f.elements.name.value.trim(), client: f.client.value.trim(), siteId: f.siteId.value };
      if (id) Object.assign(D().projects.find(p => p.id === id), o); else D().projects.push({ id: DB.uid('PR'), ...o });
      DB.save(); log(id ? 'Project updated' : 'Project added', o.name, o.client); closeModal(); render();
    },
    user: async f => {
      const username = f.username.value.trim().toLowerCase();
      if (D().users.some(u => u.username === username)) return toast('That username is taken');
      if (!strongPw(f.pw.value)) return toast('Password needs 8+ characters with a letter and a number');
      const salt = Math.random().toString(36).slice(2, 10);
      D().users.push({ id: DB.uid('U'), username, role: f.role.value, empId: f.empId.value, salt, pw: await DB.hashPw(f.pw.value, salt), active: true, mustChange: true });
      DB.save(); log('Login created', username, ROLE[f.role.value]); closeModal(); render();
    },
    userpw: async f => {
      const u = D().users.find(x => x.id === f.elements.id.value);
      if (!strongPw(f.pw.value)) return toast('Password needs 8+ characters with a letter and a number');
      u.salt = Math.random().toString(36).slice(2, 10); u.pw = await DB.hashPw(f.pw.value, u.salt); u.mustChange = u.id !== me.user.id;
      DB.save(); log('Password reset', u.username, 'by ' + me.user.username); closeModal(); toast('Password reset');
    },
    pw: async f => {
      const u = me.user;
      if ((await DB.hashPw(f.cur.value, u.salt)) !== u.pw) return toast('Current password is wrong');
      if (f.n1.value !== f.n2.value) return toast('The new passwords do not match');
      if (!strongPw(f.n1.value)) return toast('Use 8+ characters with a letter and a number');
      u.salt = Math.random().toString(36).slice(2, 10); u.pw = await DB.hashPw(f.n1.value, u.salt); u.mustChange = false;
      DB.save(); log('Password changed', u.username, ''); f.reset(); toast('Password changed');
      if (location.hash === '#profile') render();
    }
  };

  /* ---------- wiring ---------- */
  document.addEventListener('click', e => {
    if (e.target.id === 'drawer') { e.target.classList.remove('open'); return; }
    const um = $('#umenu');
    if (um && !um.hidden && !e.target.closest('#umenu') && !e.target.closest('.mebtn')) toggleMenu(false);
    const el = e.target.closest('[data-act]');
    if (!el || !me) return;
    const fn = A[el.dataset.act];
    if (fn) { e.preventDefault(); fn(el, e); }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { toggleMenu(false); closeModal(); $('#drawer')?.classList.remove('open'); }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.cal .c[data-act]')) { e.preventDefault(); e.target.click(); }
  });
  document.addEventListener('change', e => { const el = e.target.closest('[data-change]'); if (el && me && CHG[el.dataset.change]) CHG[el.dataset.change](el); });
  document.addEventListener('input', e => { const el = e.target.closest('[data-input]'); if (el && me && INP[el.dataset.input]) INP[el.dataset.input](el); });
  document.addEventListener('submit', e => { const f = e.target.closest('form[data-form]'); if (!f || !me) return; e.preventDefault(); F[f.dataset.form] && F[f.dataset.form](f); });
  addEventListener('hashchange', () => { if (!me) return; closeModal(); render(); window.scrollTo(0, 0); });
  addEventListener('storage', e => {
    if (e.key !== DB.KEY || !me) return;
    DB.load();
    const u = D().users.find(x => x.id === me.user.id && x.active);
    if (!u) return logout('Your access has changed. Please sign in again.');
    me = { user: u, emp: empById(u.empId) || null }; render();
  });

  // label table cells so stacked tables on phones show their column names
  new MutationObserver(() => {
    for (const c of document.querySelectorAll('.stack td:not([data-l])')) {
      let i = 0, p = c; while ((p = p.previousElementSibling)) i += p.colSpan;
      const head = c.closest('table').tHead;
      c.dataset.l = head ? head.rows[0].cells[i]?.textContent || '' : '';
    }
  }).observe(document.body, { childList: true, subtree: true });

  /* ---------- boot ---------- */
  (async function boot() {
    if (!DB.load()) {
      const pm = await DB.seed();
      DB.finalizeRun(null, pm); // demo: last month's payroll already locked
      DB.save();
    }
    const s = DB.session.get();
    const user = s && D().users.find(u => u.id === s.uid && u.active);
    if (user && Date.now() - s.last < D().settings.sessionMinutes * 60000) start(user);
    else { DB.session.clear(); renderLogin(); }
  })();
})();
