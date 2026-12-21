// Run: node tests/payroll.test.js
const P = require('../js/payroll.js');
const assert = require('assert');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok -', name); };

const tax = { stdDed: 75000, rebateLimit: 1200000, cess: 4,
  slabs: [[400000, 0], [800000, 5], [1200000, 10], [1600000, 15], [2000000, 20], [2400000, 25], [null, 30]] };
t('no tax up to 12.75 lakh gross (rebate)', () => assert.strictEqual(P.annualTax(tax, 1275000), 0));
t('marginal relief just above 12 lakh taxable', () => assert.strictEqual(P.annualTax(tax, 1285000), Math.round(10000 * 1.04)));
t('16 lakh gross: slab tax + cess', () => {
  // taxable 15,25,000 → 20k + 40k + 48,750 = 1,08,750 → +4% = 1,13,100
  assert.strictEqual(P.annualTax(tax, 1600000), 113100);
});
t('30 lakh gross', () => {
  // taxable 29,25,000 → 20k+40k+60k+80k+100k+(5,25,000*30%=157,500)=457,500 → 475,800
  assert.strictEqual(P.annualTax(tax, 3000000), 475800);
});
const pt = { MH: { M: [[7500, 0], [10000, 175], [null, 200]], F: [[25000, 0], [null, 200]], febExtra: 100 } };
t('MH PT men', () => { assert.strictEqual(P.profTax(pt, 'MH', 'M', 7000, 5), 0); assert.strictEqual(P.profTax(pt, 'MH', 'M', 9000, 5), 175); assert.strictEqual(P.profTax(pt, 'MH', 'M', 30000, 5), 200); assert.strictEqual(P.profTax(pt, 'MH', 'M', 30000, 2), 300); });
t('MH PT women exempt up to 25,000', () => { assert.strictEqual(P.profTax(pt, 'MH', 'F', 24000, 5), 0); assert.strictEqual(P.profTax(pt, 'MH', 'F', 26000, 2), 300); });
t('amount in words', () => { assert.strictEqual(P.words(125450), 'One Lakh Twenty Five Thousand Four Hundred Fifty'); assert.strictEqual(P.words(10000000), 'One Crore'); });

// full month slip
const settings = { fullDayHours: 8, halfDayHours: 4, shiftHours: 9, weeklyOff: [0], otMultiplier: 2, otBase: 'gross',
  pfRate: 12, epsRate: 8.33, pfCeiling: 25000, pfOnActual: false, esicCeiling: 21000, esicEmp: 0.75, esicEr: 3.25, tax, ptSlabs: pt };
const emp = { id: 'E1', doj: '2020-01-01', dol: '', gender: 'M', state: 'MH', salary: { basic: 10000, hra: 4000, conveyance: 1600, special: 2400 },
  pfApplicable: true, esicApplicable: true, ptApplicable: true, tdsMode: 'auto', otherDed: 0 };
const ym = '2026-11'; // Nov 2026: 30 days, Sundays 1,8,15,22,29
const att = [];
for (const d of P.monthDates(ym)) {
  if (P.parse(d).getDay() === 0) continue;
  const inT = new Date(d + 'T09:00:00'), outT = new Date(d + 'T' + (d === ym + '-10' ? '19:30' : '17:30') + ':00');
  if (d === ym + '-05') continue; // absent
  if (d === ym + '-06') { att.push({ empId: 'E1', date: d, in: { t: inT.toISOString() }, out: { t: new Date(d + 'T14:00:00').toISOString() } }); continue; } // 5h half day
  att.push({ empId: 'E1', date: d, in: { t: inT.toISOString() }, out: { t: outT.toISOString() }, otApproved: d === ym + '-10' ? true : null });
}
const ix = {}; att.forEach(r => ix[r.empId + '|' + r.date] = r);
const leaves = [{ empId: 'E1', type: 'CL', from: ym + '-12', to: ym + '-12', half: false, status: 'Approved' }];
delete ix['E1|' + ym + '-12'];
const ctx = { settings, holidays: [{ date: ym + '-09', name: 'Diwali' }], leaves, attIndex: ix, today: '2026-12-21' };
const slip = P.computeSlip(ctx, emp, ym, [{ id: 'A1', empId: 'E1', status: 'Approved', startMonth: '2026-11', balance: 3000, emi: 2000, recoveries: [] }]);
t('paid days: 30 − 1 absent − 0.5 half day = 28.5', () => assert.strictEqual(slip.att.paid, 28.5));
t('holiday on 9th counted as paid, not worked', () => assert.strictEqual(slip.att.hol, 1));
t('overtime: 10.5 h day → 1.5 h approved', () => assert.strictEqual(slip.otHours, 1.5));
t('earnings prorated', () => { assert.strictEqual(slip.earn.basic, Math.round(10000 * 28.5 / 30)); assert.strictEqual(slip.gross, 9500 + 3800 + 1520 + 2280); });
t('OT pay = gross/30/8 × 2 × 1.5', () => assert.strictEqual(slip.otPay, Math.round(18000 / 30 / 8 * 2 * 1.5)));
t('PF 12% of earned basic', () => assert.strictEqual(slip.ded.pf, 1140));
t('ESIC 0.75% of total wages, rounded up', () => assert.strictEqual(slip.ded.esic, Math.ceil((17100 + 225) * 0.0075)));
t('PT 200, no TDS, advance EMI 2000', () => { assert.strictEqual(slip.ded.pt, 200); assert.strictEqual(slip.ded.tds, 0); assert.strictEqual(slip.ded.advance, 2000); });
t('net = total − deductions', () => assert.strictEqual(slip.net, slip.total - slip.totalDed));
t('PF ceiling caps high basic at ₹25,000', () => {
  const rich = { ...emp, id: 'E2', esicApplicable: true, salary: { basic: 60000, hra: 24000, conveyance: 0, special: 66000 } };
  const ix2 = {}; Object.values(ix).forEach(r => ix2['E2|' + r.date] = { ...r, empId: 'E2' });
  const s = P.computeSlip({ ...ctx, attIndex: ix2, leaves: [] }, rich, ym, []);
  assert.strictEqual(s.ded.pf, 3000); assert.strictEqual(s.ded.esic, 0); assert.strictEqual(s.ded.tds, Math.round(P.annualTax(tax, 1800000) / 12)); assert.ok(s.ded.tds > 0);
});
t('mid-month joiner paid from joining date', () => {
  const j = { ...emp, id: 'E3', doj: '2026-11-16' };
  const s = P.computeSlip({ ...ctx, attIndex: {}, leaves: [] }, j, ym, []);
  assert.strictEqual(s.att.employed, 15); // 16–30 Nov
  assert.strictEqual(s.att.paid, 2); // Sundays 22 and 29 only — no punches
});
console.log(n + ' checks passed');
