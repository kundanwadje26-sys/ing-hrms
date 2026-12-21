/* ING Multitech HRMS — data layer.
   Phase 1 keeps all data in this browser (localStorage). Every read/write goes through DB,
   so moving to a server database later (Supabase, Firebase, own API) only changes this file. */
(function () {
  'use strict';
  const KEY = 'ing_hrms_v1', SNAP = 'ing_hrms_snapshots', SESS = 'ing_hrms_session', FAIL = 'ing_hrms_fail';
  const mem = {};
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return mem[k] ?? null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { mem[k] = v; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { delete mem[k]; } }
  };
  const P = window.Payroll;

  const DEFAULT_SETTINGS = {
    company: { name: 'ING Multitech Group', address: 'Pune, Maharashtra', pfCode: '', esicCode: '', tan: '' },
    fullDayHours: 8, halfDayHours: 4, shiftHours: 9, weeklyOff: [0],
    geofence: 'flag', demoLocation: true, sessionMinutes: 30,
    otMultiplier: 2, otBase: 'gross',
    pfRate: 12, epsRate: 8.33, pfCeiling: 25000, pfOnActual: false,
    esicCeiling: 21000, esicEmp: 0.75, esicEr: 3.25,
    tax: { stdDed: 75000, rebateLimit: 1200000, cess: 4,
      slabs: [[400000, 0], [800000, 5], [1200000, 10], [1600000, 15], [2000000, 20], [2400000, 25], [null, 30]] },
    ptSlabs: {
      MH: { M: [[7500, 0], [10000, 175], [null, 200]], F: [[25000, 0], [null, 200]], febExtra: 100 },
      KA: { all: [[24999, 0], [null, 200]], febExtra: 100 },
      TG: { all: [[15000, 0], [20000, 150], [null, 200]] },
      GJ: { all: [[11999, 0], [null, 200]] }
    },
    leaveQuota: { CL: 8, SL: 8, EL: 15 },
    departments: ['Management', 'Human Resources', 'Accounts', 'Projects', 'Site Operations']
  };

  const DB = { data: null, KEY };

  DB.uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  // small synchronous hash for the audit chain (tamper evidence, not secrecy)
  DB.cyrb53 = (str, seed = 0) => {
    let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
  };

  DB.hashPw = async (pw, salt) => {
    const txt = salt + ':' + pw;
    try {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt));
      return 's256$' + Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
    } catch (e) { return 'c53$' + DB.cyrb53(txt) + DB.cyrb53(txt, 7); }
  };

  DB.load = () => {
    try { DB.data = JSON.parse(store.get(KEY)); } catch (e) { DB.data = null; }
    if (DB.data) DB.data.settings = { ...structuredClone(DEFAULT_SETTINGS), ...DB.data.settings };
    return !!DB.data;
  };
  DB.save = () => {
    const s = JSON.stringify(DB.data);
    store.set(KEY, s);
    return s.length;
  };

  DB.audit = (user, action, entity, detail) => {
    const log = DB.data.audit;
    const prev = log.length ? log[log.length - 1].hash : 'genesis';
    const e = { id: DB.uid('a'), ts: new Date().toISOString(), user: user ? user.username : 'system',
                role: user ? user.role : 'system', action, entity: entity || '', detail: detail || '', prev };
    e.hash = DB.cyrb53(JSON.stringify(e));
    log.push(e);
    DB.save();
  };
  DB.verifyAudit = () => {
    let prev = 'genesis';
    for (let i = 0; i < DB.data.audit.length; i++) {
      const { hash, ...rest } = DB.data.audit[i];
      if (rest.prev !== prev || DB.cyrb53(JSON.stringify(rest)) !== hash) return { ok: false, at: i };
      prev = hash;
    }
    return { ok: true, count: DB.data.audit.length };
  };

  DB.attIndex = () => {
    const ix = {};
    for (const r of DB.data.attendance) ix[r.empId + '|' + r.date] = r;
    return ix;
  };
  DB.ctx = () => ({ settings: DB.data.settings, holidays: DB.data.holidays, leaves: DB.data.leaves,
                    attIndex: DB.attIndex(), today: P.ymd(new Date()) });

  // session
  DB.session = {
    get() { try { return JSON.parse(store.get(SESS)); } catch (e) { return null; } },
    set(v) { store.set(SESS, JSON.stringify(v)); },
    clear() { store.del(SESS); }
  };
  DB.failures = {
    get() { try { return JSON.parse(store.get(FAIL)) || {}; } catch (e) { return {}; } },
    set(v) { store.set(FAIL, JSON.stringify(v)); }
  };

  // backups
  DB.snapshots = () => { try { return JSON.parse(store.get(SNAP)) || []; } catch (e) { return []; } };
  DB.snapshot = (label) => {
    const list = DB.snapshots();
    list.unshift({ at: new Date().toISOString(), label: label || 'Auto', data: JSON.stringify(DB.data) });
    try { store.set(SNAP, JSON.stringify(list.slice(0, 5))); }
    catch (e) { store.set(SNAP, JSON.stringify(list.slice(0, 2))); }
  };
  DB.dailySnapshot = () => {
    const last = DB.snapshots()[0];
    if (!last || last.at.slice(0, 10) !== new Date().toISOString().slice(0, 10)) DB.snapshot('Daily auto-backup');
  };
  DB.exportJSON = () => JSON.stringify({ app: 'ing-hrms', version: 1, exportedAt: new Date().toISOString(), data: DB.data }, null, 1);
  DB.importJSON = (txt) => {
    const o = JSON.parse(txt);
    const d = o && o.app === 'ing-hrms' ? o.data : o;
    for (const k of ['employees', 'users', 'attendance', 'leaves', 'advances', 'audit', 'settings']) {
      if (!d || !(k in d)) throw new Error('Not an ING HRMS backup (missing "' + k + '")');
    }
    DB.snapshot('Before restore');
    DB.data = d;
    DB.save();
  };

  /* ---------- payroll runs ---------- */
  DB.draftSlips = (ym) => {
    const ctx = DB.ctx();
    return DB.data.employees.filter(e => P.employedIn(e, ym))
      .map(e => P.computeSlip(ctx, e, ym, DB.data.advances));
  };
  DB.finalizeRun = (user, ym) => {
    if (DB.data.payrollRuns[ym]) throw new Error('Payroll for ' + ym + ' is already locked');
    const slips = DB.draftSlips(ym);
    const byId = Object.fromEntries(DB.data.employees.map(e => [e.id, e]));
    for (const s of slips) {
      const e = byId[s.empId];
      s.emp = { code: e.code, name: e.name, designation: e.designation, dept: e.dept, doj: e.doj, pan: e.pan, uan: e.uan,
                esicNo: e.esicNo, bankName: e.bankName, bankAcc: e.bankAcc, ifsc: e.ifsc, projectId: e.projectId, siteId: e.siteId };
      for (const it of s.advItems) {
        const a = DB.data.advances.find(x => x.id === it.id);
        a.recoveries.push({ month: ym, amt: it.amt });
        a.balance -= it.amt;
        if (a.balance <= 0) { a.balance = 0; a.status = 'Closed'; }
      }
    }
    DB.data.payrollRuns[ym] = { month: ym, at: new Date().toISOString(), by: user ? user.username : 'system', slips };
    DB.audit(user, 'Payroll locked', ym, slips.length + ' payslips, net ' + slips.reduce((t, s) => t + s.net, 0));
    return DB.data.payrollRuns[ym];
  };
  DB.unlockRun = (user, ym, reason) => {
    const run = DB.data.payrollRuns[ym];
    if (!run) return;
    for (const a of DB.data.advances) {
      const i = (a.recoveries || []).findIndex(r => r.month === ym);
      if (i >= 0) { a.balance += a.recoveries[i].amt; a.recoveries.splice(i, 1); if (a.status === 'Closed') a.status = 'Approved'; }
    }
    delete DB.data.payrollRuns[ym];
    DB.audit(user, 'Payroll unlocked', ym, reason);
  };

  /* ---------- demo data ---------- */
  function rng(seed) {
    return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }

  DB.seed = async () => {
    const r = rng(20261221);
    const S = structuredClone(DEFAULT_SETTINGS);
    const sites = [
      { id: 'S1', name: 'Pune head office', lat: 18.5204, lng: 73.8567, radius: 300 },
      { id: 'S2', name: 'Mumbai – Andheri site', lat: 19.1136, lng: 72.8697, radius: 500 },
      { id: 'S3', name: 'Nagpur – MIHAN project', lat: 21.0757, lng: 79.0466, radius: 800 }
    ];
    const projects = [
      { id: 'PR1', name: 'Head office', client: 'Internal', siteId: 'S1' },
      { id: 'PR2', name: 'Metro electrical works', client: 'Metro Rail Corp.', siteId: 'S2' },
      { id: 'PR3', name: 'Warehouse automation', client: 'Logistics park', siteId: 'S3' }
    ];
    const mk = (n, code, name, gender, dept, desig, proj, site, mgr, doj, basic, hra, conv, special, extra = {}) => ({
      id: 'E' + String(n).padStart(2, '0'), code, name, gender, dept, designation: desig, projectId: proj, siteId: site,
      managerId: mgr, doj, dol: '', status: 'Active', dob: '', phone: '98' + String(20000000 + n * 1234567).slice(0, 8),
      email: name.split(' ')[0].toLowerCase() + '@ingmultitech.example', state: 'MH', pan: '', uan: '', esicNo: '',
      aadhaarLast4: '', bankName: 'State Bank of India', bankAcc: '0000' + String(3000000000 + n * 7777).slice(0, 8),
      ifsc: 'SBIN0000' + String(100 + n), salary: { basic, hra, conveyance: conv, special },
      pfApplicable: true, esicApplicable: basic + hra + conv + special <= 21000, ptApplicable: true,
      tdsMode: 'auto', tdsFixed: 0, otherDed: 0, leaveBal: { CL: 8, SL: 8, EL: 15 }, ...extra
    });
    const employees = [
      mk(1, 'ING001', 'Rajesh Kulkarni', 'M', 'Management', 'Director', 'PR1', 'S1', '', '2015-04-01', 90000, 36000, 1600, 42400),
      mk(2, 'ING002', 'Priya Deshmukh', 'F', 'Human Resources', 'HR Manager', 'PR1', 'S1', 'E01', '2018-06-11', 38000, 15200, 1600, 15200),
      mk(3, 'ING003', 'Amit Joshi', 'M', 'Accounts', 'Accounts Manager', 'PR1', 'S1', 'E01', '2019-01-07', 36000, 14400, 1600, 13000),
      mk(4, 'ING004', 'Sanjay Patil', 'M', 'Projects', 'Project Manager', 'PR2', 'S2', 'E01', '2017-09-18', 42000, 16800, 1600, 14600),
      mk(5, 'ING005', 'Neha Shinde', 'F', 'Site Operations', 'Site Engineer', 'PR2', 'S2', 'E04', '2022-03-01', 18000, 7200, 1600, 5200),
      mk(6, 'ING006', 'Vikram Rao', 'M', 'Site Operations', 'Technician', 'PR2', 'S2', 'E04', '2023-07-10', 9500, 3800, 1600, 2600),
      mk(7, 'ING007', 'Sunita Pawar', 'F', 'Site Operations', 'Electrician', 'PR2', 'S2', 'E04', '2024-02-05', 8800, 3500, 1600, 2100),
      mk(8, 'ING008', 'Rahul Gaikwad', 'M', 'Projects', 'Project Manager', 'PR3', 'S3', 'E01', '2020-11-02', 40000, 16000, 1600, 12400),
      mk(9, 'ING009', 'Kiran Bhosale', 'M', 'Site Operations', 'Technician', 'PR3', 'S3', 'E08', '2023-05-15', 9800, 3900, 1600, 2700),
      mk(10, 'ING010', 'Anil Yadav', 'M', 'Site Operations', 'Helper', 'PR3', 'S3', 'E08', '2025-08-01', 7600, 3000, 1600, 1400),
      mk(11, 'ING011', 'Meera Iyer', 'F', 'Human Resources', 'HR Executive', 'PR1', 'S1', 'E02', '2024-10-21', 16000, 6400, 1600, 4000),
      mk(12, 'ING012', 'Arjun Nair', 'M', 'Accounts', 'Accountant', 'PR1', 'S1', 'E03', '2026-11-16', 17000, 6800, 1600, 4600)
    ];
    const holidays = [
      ['2026-01-26', 'Republic Day'], ['2026-03-04', 'Holi'], ['2026-05-01', 'Maharashtra Day'],
      ['2026-08-15', 'Independence Day'], ['2026-09-14', 'Ganesh Chaturthi'], ['2026-10-02', 'Gandhi Jayanti'],
      ['2026-10-20', 'Dussehra'], ['2026-11-09', 'Diwali'], ['2026-12-25', 'Christmas'], ['2027-01-26', 'Republic Day']
    ].map(([date, name]) => ({ date, name }));

    const today = new Date();
    const todayS = P.ymd(today);
    const start = new Date(today.getFullYear(), today.getMonth() - 2, 1);
    const attendance = [];
    const leaves = [];
    const weekAgo = P.ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 7));
    const iso = (dateS, h, m) => { const d = P.parse(dateS); d.setHours(h, m, 0, 0); return d.toISOString(); };
    const jitter = (s, far) => ({ lat: s.lat + (r() - 0.5) * (far ? 0.03 : 0.002), lng: s.lng + (r() - 0.5) * (far ? 0.03 : 0.002) });

    // a few approved leaves in the past, one pending
    const prevMonth = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const pm = P.ymd(prevMonth).slice(0, 7);
    leaves.push({ id: 'L1', empId: 'E05', type: 'CL', from: pm + '-12', to: pm + '-13', half: false, days: 2, reason: 'Family function',
      status: 'Approved', appliedOn: pm + '-05', actionBy: 'sanjay', actionOn: pm + '-06', remark: '' });
    leaves.push({ id: 'L2', empId: 'E09', type: 'SL', from: pm + '-20', to: pm + '-20', half: false, days: 1, reason: 'Fever',
      status: 'Approved', appliedOn: pm + '-20', actionBy: 'priya', actionOn: pm + '-21', remark: '' });
    leaves.push({ id: 'L3', empId: 'E07', type: 'LOP', from: pm + '-25', to: pm + '-26', half: false, days: 2, reason: 'Village visit',
      status: 'Approved', appliedOn: pm + '-18', actionBy: 'sanjay', actionOn: pm + '-19', remark: '' });

    for (const e of employees) {
      const site = sites.find(s => s.id === e.siteId);
      for (let d = new Date(start); P.ymd(d) < todayS; d.setDate(d.getDate() + 1)) {
        const ds = P.ymd(d);
        if (ds < e.doj) continue;
        if (P.isOffDay(S, holidays, ds)) {
          if (e.dept === 'Site Operations' && r() < 0.12) { // some site staff work Sundays → overtime
            const ip = jitter(site);
            attendance.push({ id: DB.uid('t'), empId: e.id, date: ds, projectId: e.projectId, siteId: e.siteId,
              in: { t: iso(ds, 9, 30), ...ip, acc: 12, inFence: true }, out: { t: iso(ds, 14, 0), ...ip, acc: 15, inFence: true },
              otApproved: ds < weekAgo ? true : null });
          }
          continue;
        }
        if (P.leaveOn(leaves, e.id, ds)) continue;
        const x = r();
        if (x < 0.04) continue; // absent
        const far = r() < 0.04;
        const ip = jitter(site, far);
        const inH = 9, inM = Math.floor(r() * 45);
        const rec = { id: DB.uid('t'), empId: e.id, date: ds, projectId: e.projectId, siteId: e.siteId,
          in: { t: iso(ds, inH, inM), ...ip, acc: Math.round(8 + r() * 25), inFence: !far }, out: null, otApproved: null };
        if (x > 0.97) { attendance.push(rec); continue; } // missed punch-out
        let len = x < 0.09 ? 4.5 + r() : 8.4 + r() * (e.dept === 'Site Operations' ? 2.2 : 1.0);
        const outD = new Date(rec.in.t); outD.setMinutes(outD.getMinutes() + Math.round(len * 60));
        rec.out = { t: outD.toISOString(), ...jitter(site), acc: Math.round(8 + r() * 25), inFence: true };
        if (len - S.shiftHours >= 0.5 && ds < weekAgo) rec.otApproved = r() < 0.9;
        attendance.push(rec);
      }
    }
    // Neha has punched in today (if today is a working day)
    if (!P.isOffDay(S, holidays, todayS)) {
      const s2 = sites[1], d0 = new Date(); d0.setHours(9, 12, 0, 0);
      if (d0 < today) attendance.push({ id: DB.uid('t'), empId: 'E05', date: todayS, projectId: 'PR2', siteId: 'S2',
        in: { t: d0.toISOString(), lat: s2.lat + 0.0004, lng: s2.lng - 0.0003, acc: 11, inFence: true }, out: null, otApproved: null });
    }
    const nextWorking = () => { const d = new Date(today); do d.setDate(d.getDate() + 1); while (P.isOffDay(S, holidays, P.ymd(d))); return P.ymd(d); };
    const nw = nextWorking();
    leaves.push({ id: 'L4', empId: 'E05', type: 'EL', from: nw, to: nw, half: false, days: 1, reason: 'Personal work',
      status: 'Pending', appliedOn: todayS, actionBy: '', actionOn: '', remark: '' });
    leaves.push({ id: 'L5', empId: 'E06', type: 'CL', from: nw, to: nw, half: true, days: 0.5, reason: 'Bank work',
      status: 'Pending', appliedOn: todayS, actionBy: '', actionOn: '', remark: '' });
    employees.find(e => e.id === 'E05').leaveBal.CL -= 2;
    employees.find(e => e.id === 'E09').leaveBal.SL -= 1;

    const advances = [
      { id: 'A1', empId: 'E06', amount: 10000, installments: 5, emi: 2000, reason: 'Medical expenses', status: 'Approved',
        startMonth: pm, balance: 10000, recoveries: [], requestedOn: pm + '-02', approvedBy: 'amit' },
      { id: 'A2', empId: 'E10', amount: 5000, installments: 2, emi: 2500, reason: 'School fees', status: 'Pending',
        startMonth: '', balance: 5000, recoveries: [], requestedOn: todayS, approvedBy: '' }
    ];

    const salt = () => Math.random().toString(36).slice(2, 10);
    const demoPw = 'Ing@2026';
    const users = [];
    for (const [username, role, empId] of [['rajesh', 'management', 'E01'], ['priya', 'hr', 'E02'], ['amit', 'accounts', 'E03'],
      ['sanjay', 'manager', 'E04'], ['rahul', 'manager', 'E08'], ['neha', 'employee', 'E05'], ['vikram', 'employee', 'E06']]) {
      const s = salt();
      users.push({ id: 'U' + username, username, role, empId, salt: s, pw: await DB.hashPw(demoPw, s), active: true, mustChange: false });
    }

    DB.data = { meta: { createdAt: new Date().toISOString(), demo: true }, settings: S, sites, projects, employees, holidays,
      attendance, leaves, advances, users, payrollRuns: {}, audit: [] };
    DB.audit(null, 'Seed', 'System', 'Demo data created');
    return pm;
  };

  window.DB = DB;
})();
