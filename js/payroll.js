/* ING Multitech HRMS — attendance & payroll rules.
   Pure functions, no DOM, so they can be tested in Node:  node tests/payroll.test.js
   All statutory figures come from settings (editable in Settings → Statutory). */
(function (root) {
  'use strict';
  const P = {};
  const pad = n => String(n).padStart(2, '0');

  P.ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  P.parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  P.daysInMonth = ym => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); };
  P.monthDates = ym => Array.from({ length: P.daysInMonth(ym) }, (_, i) => ym + '-' + pad(i + 1));
  P.hoursBetween = (a, b) => Math.max(0, (new Date(b) - new Date(a)) / 3600000);
  P.otRound = h => Math.floor(h * 2) / 2; // overtime counted in half-hour blocks
  P.fixedGross = emp => Object.values(emp.salary || {}).reduce((a, b) => a + (+b || 0), 0);
  P.leaveOn = (leaves, empId, date) =>
    leaves.find(l => l.empId === empId && l.status === 'Approved' && date >= l.from && date <= l.to);
  P.isOffDay = (settings, holidays, date) =>
    settings.weeklyOff.includes(P.parse(date).getDay()) || holidays.some(h => h.date === date);

  /* One employee, one day.
     code: P present, HD half day, A absent, MP missed punch, WO weekly off, H holiday,
           CL/SL/EL/LOP leave (½ suffix = half-day leave), NJ before joining, EX after exit, - future */
  P.classifyDay = (ctx, emp, date) => {
    const { settings: st, holidays, leaves, attIndex, today } = ctx;
    const rec = attIndex[emp.id + '|' + date];
    const hours = rec && rec.in && rec.out ? P.hoursBetween(rec.in.t, rec.out.t) : 0;
    const o = { date, code: 'A', att: 0, credit: 0, leave: 0, lop: 0, hours: +hours.toFixed(2), ot: 0,
                otApproved: rec ? rec.otApproved : null, rec };
    if (emp.doj && date < emp.doj) { o.code = 'NJ'; return o; }
    if (emp.dol && date > emp.dol) { o.code = 'EX'; return o; }
    if (date > today) { o.code = '-'; return o; }
    const hol = holidays.find(h => h.date === date);
    if (hol || st.weeklyOff.includes(P.parse(date).getDay())) {
      o.code = hol ? 'H' : 'WO'; o.credit = 1;
      o.ot = P.otRound(hours); // every hour worked on an off day is overtime
      return o;
    }
    if (rec && rec.in && !rec.out) o.code = date === today ? 'IN' : 'MP';
    else if (hours >= st.fullDayHours) { o.att = 1; o.code = 'P'; }
    else if (hours >= st.halfDayHours) { o.att = 0.5; o.code = 'HD'; }
    const lv = P.leaveOn(leaves, emp.id, date);
    if (lv) {
      const part = Math.min(1, o.att + (lv.half ? 0.5 : 1)) - o.att;
      if (lv.type === 'LOP') o.lop = part; else o.leave = part;
      o.code = lv.type + (lv.half ? '½' : '');
    }
    o.credit = o.att + o.leave;
    o.ot = o.att ? P.otRound(Math.max(0, hours - st.shiftHours)) : 0;
    return o;
  };

  P.monthAttendance = (ctx, emp, ym) => {
    const days = P.monthDates(ym).map(d => P.classifyDay(ctx, emp, d));
    const s = { D: days.length, employed: 0, future: 0, present: 0, absent: 0, missed: 0, wo: 0, hol: 0,
                leave: 0, lop: 0, paid: 0, hours: 0, ot: 0, otApproved: 0, otPending: 0 };
    for (const x of days) {
      if (x.code === 'NJ' || x.code === 'EX') continue;
      if (x.code === '-') { s.future++; continue; }
      s.employed++;
      s.present += x.att; s.leave += x.leave; s.lop += x.lop; s.paid += x.credit; s.hours += x.hours;
      if (x.code === 'A') s.absent++;
      if (x.code === 'MP') s.missed++;
      if (x.code === 'WO') s.wo++;
      if (x.code === 'H') s.hol++;
      if (x.ot) {
        s.ot += x.ot;
        if (x.otApproved === true) s.otApproved += x.ot;
        else if (x.otApproved !== false) s.otPending += x.ot;
      }
    }
    s.unpaid = s.employed - s.paid;
    s.hours = +s.hours.toFixed(2);
    return { days, summary: s };
  };

  /* Professional tax. Slab rows are [upToAmount, tax]; null = no upper limit.
     febExtra is added in February (e.g. Maharashtra ₹300 in Feb). */
  P.profTax = (slabs, state, gender, gross, month) => {
    const cfg = slabs && slabs[state];
    if (!cfg) return 0;
    const table = cfg[gender] || cfg.all;
    if (!table) return 0;
    let amt = 0;
    for (const [upto, v] of table) if (upto == null || gross <= upto) { amt = v; break; }
    if (amt > 0 && month === 2 && cfg.febExtra) amt += cfg.febExtra;
    return amt;
  };

  /* Annual income tax, new regime: slabs, standard deduction, rebate with marginal relief, cess. */
  P.annualTax = (t, income) => {
    const taxable = Math.max(0, income - t.stdDed);
    let tax = 0, prev = 0;
    for (const [upto, rate] of t.slabs) {
      const cap = upto == null ? Infinity : upto;
      if (taxable > prev) tax += (Math.min(taxable, cap) - prev) * rate / 100;
      prev = cap;
      if (taxable <= cap) break;
    }
    tax = taxable <= t.rebateLimit ? 0 : Math.min(tax, taxable - t.rebateLimit);
    return Math.round(tax * (1 + t.cess / 100));
  };
  P.monthlyTDS = (t, fixedGross) => Math.round(P.annualTax(t, fixedGross * 12) / 12);

  P.advanceDue = (advances, empId, ym) => {
    const items = [];
    for (const a of advances) {
      if (a.empId !== empId || a.status !== 'Approved' || a.startMonth > ym || a.balance <= 0) continue;
      if ((a.recoveries || []).some(r => r.month === ym)) continue;
      items.push({ id: a.id, amt: Math.min(a.emi, a.balance) });
    }
    return { amt: items.reduce((s, i) => s + i.amt, 0), items };
  };

  P.employedIn = (emp, ym) => {
    const first = ym + '-01', last = ym + '-' + pad(P.daysInMonth(ym));
    return (!emp.doj || emp.doj <= last) && (!emp.dol || emp.dol >= first);
  };

  P.computeSlip = (ctx, emp, ym, advances) => {
    const st = ctx.settings;
    const { summary: a } = P.monthAttendance(ctx, emp, ym);
    const D = a.D, sal = emp.salary || {}, fg = P.fixedGross(emp), worked = a.paid > 0;
    const earn = {};
    for (const k of Object.keys(sal)) earn[k] = Math.round((+sal[k] || 0) * a.paid / D);
    const gross = Object.values(earn).reduce((x, y) => x + y, 0);

    const otBase = st.otBase === 'basic' ? (+sal.basic || 0) : fg;
    const otRate = otBase / D / st.fullDayHours * st.otMultiplier;
    const otPay = Math.round(otRate * a.otApproved);
    const total = gross + otPay;

    let pfWage = 0, pfEmp = 0, eps = 0, epfEr = 0;
    if (emp.pfApplicable && worked) {
      pfWage = st.pfOnActual ? (earn.basic || 0) : Math.min(earn.basic || 0, st.pfCeiling);
      pfEmp = Math.round(pfWage * st.pfRate / 100);
      eps = Math.round(Math.min(pfWage, st.pfCeiling) * st.epsRate / 100);
      epfEr = Math.round(pfWage * st.pfRate / 100) - eps;
    }
    const esicEligible = !!emp.esicApplicable && fg <= st.esicCeiling;
    const esicEmp = esicEligible && total > 0 ? Math.ceil(total * st.esicEmp / 100) : 0;
    const esicEr = esicEligible && total > 0 ? Math.ceil(total * st.esicEr / 100) : 0;
    const pt = emp.ptApplicable && total > 0 ? P.profTax(st.ptSlabs, emp.state, emp.gender, total, +ym.slice(5)) : 0;
    const tds = worked ? (emp.tdsMode === 'fixed' ? (+emp.tdsFixed || 0) : P.monthlyTDS(st.tax, fg)) : 0;
    const adv = worked ? P.advanceDue(advances, emp.id, ym) : { amt: 0, items: [] };
    const other = worked ? (+emp.otherDed || 0) : 0;

    const ded = { pf: pfEmp, esic: esicEmp, pt, tds, advance: adv.amt, other };
    const totalDed = Object.values(ded).reduce((x, y) => x + y, 0);
    return {
      empId: emp.id, month: ym, att: a, fixed: { ...sal }, fixedGross: fg, earn, gross,
      otHours: a.otApproved, otRate: +otRate.toFixed(2), otPay, total, ded, totalDed,
      net: total - totalDed, pfWage, esicEligible,
      employer: { eps, epf: epfEr, esic: esicEr },
      ctc: total + eps + epfEr + esicEr, advItems: adv.items
    };
  };

  /* Indian-system amount in words: 125000 → "One Lakh Twenty Five Thousand" */
  P.words = n => {
    n = Math.round(n);
    if (n === 0) return 'Zero';
    const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
      'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    const two = x => x < 20 ? a[x] : b[Math.floor(x / 10)] + (x % 10 ? ' ' + a[x % 10] : '');
    const three = x => (x >= 100 ? a[Math.floor(x / 100)] + ' Hundred' + (x % 100 ? ' ' : '') : '') + (x % 100 ? two(x % 100) : '');
    const parts = [];
    const cr = Math.floor(n / 1e7); n %= 1e7;
    const lk = Math.floor(n / 1e5); n %= 1e5;
    const th = Math.floor(n / 1e3); n %= 1e3;
    if (cr) parts.push(P.words(cr) + ' Crore');
    if (lk) parts.push(two(lk) + ' Lakh');
    if (th) parts.push(two(th) + ' Thousand');
    if (n) parts.push(three(n));
    return parts.join(' ');
  };

  root.Payroll = P;
  if (typeof module !== 'undefined' && module.exports) module.exports = P;
})(typeof window !== 'undefined' ? window : globalThis);
