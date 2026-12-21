# ING Multitech HRMS

Employee management, attendance and payroll for **ING Multitech Group**. It works in any phone or desktop browser, and staff can add it to their home screen like an app.

> **Phase 1 (this version):** a complete working app that runs on GitHub Pages with no server. Data is saved **in each browser** (localStorage), so it is right for a pilot, demos and testing the rules. **Phase 2** connects it to a shared online database so every phone and computer sees the same records (see *Roadmap*). Phase 3 is the Android / iOS app.

---

## What it does

| # | Feature | Where |
|---|---------|-------|
| 1 | Employee registration and profiles (personal, work, salary, PF/ESIC/PAN, bank, leave balance), profile photo (initials until one is added) | **Employees**, **My profile** |
| 1a | Organisation chart like Microsoft Teams — manager chain, direct reports and colleagues; tap anyone to move around | Tap your photo/initials top-right → **Hierarchy** |
| 2 | Punch in / out from the phone with GPS position, accuracy, distance from site and geofence check | **Punch** |
| 3 | Daily attendance and working hours; full day / half day / absent / missed punch worked out automatically; corrections with reason | **Attendance** |
| 4 | Leave application (CL, SL, EL, unpaid) with manager / HR approval, balances, holiday list | **Leave** |
| 5 | Monthly salary from attendance (paid days ÷ days in month) | **Payroll** |
| 6 | PF (with ₹25,000 wage ceiling), ESIC, professional tax by state, TDS (new regime), other deductions | **Payroll**, **Settings → PF, ESIC, PT & TDS** |
| 7 | Overtime (approval required) and salary advances recovered in instalments | **Overtime**, **Advances** |
| 8 | Project-wise and location-wise attendance (man-days, hours, overtime) | **Reports → Project & location**, **Attendance** filters |
| 9 | Dashboards for employees, managers, HR, accounts and management | **Home** |
| 10 | Monthly attendance register, payroll register, manpower report, bank transfer list — all downloadable as CSV (opens in Excel) | **Reports**, **Payroll** |
| 11 | Payslips, printable / save as PDF | **Payslips** |
| 12 | Five access levels: Employee, Manager, HR, Accounts, Management | **Settings → Users & access** |
| 13 | Hashed passwords, auto sign-out, lockout after 5 wrong tries, tamper-evident audit history, backups and daily snapshots | **Audit & backup** |

## Demo logins

All demo accounts use the password **`Ing@2026`**. Tap a name on the sign-in screen to enter.

| Username | Access level | Sees |
|----------|--------------|------|
| `neha`, `vikram` | Employee | Own punch, attendance, leave, advances, payslips |
| `sanjay`, `rahul` | Manager | Own data + team; approves team leave, overtime, corrections |
| `priya` | HR | Everyone; employees, approvals, holidays, settings, users, audit, restore |
| `amit` | Accounts | Everyone; payroll lock/unlock, advances, statutory settings |
| `rajesh` | Management | Everyone; dashboards, reports, payroll view, advances, audit |

Before going live: **Audit & backup → Remove demo data**, then **Settings → Company & attendance** and untick *Use site location (demo)*.

---

## Put it on GitHub Pages — automatic

Use **Publish-ING-HRMS.bat** (Windows), kept outside this zip.

1. Put the .bat file anywhere, e.g. on your Desktop.
2. **Drag the ING-HRMS zip onto the .bat file.**
3. First time only, it will:
   - install **Git** and **GitHub CLI** if they are missing (then ask you to run it again once),
   - open the browser so you can **sign in to GitHub**,
   - create the repository **`ing-hrms`** in your account.
4. It pushes the files and sets GitHub Pages to publish from branch `main`. The site is live in about 1–2 minutes at
   `https://<your-github-username>.github.io/ing-hrms/`

**Every later update:** get the new zip, drag it onto the same .bat file. That's all — the live site updates by itself
(GitHub Pages republishes the `main` branch on every push). Run `node tests/payroll.test.js` before sending a new zip.

The repository is created as **public** (free GitHub Pages needs that). Only the program code is public — employee data stays in each user's browser in Phase 1.

GitHub Pages is served over **HTTPS**, which phones require before they share GPS location.

### Install on a phone

- **Android (Chrome):** open the link → ⋮ menu → **Add to Home screen** / **Install app**.
- **iPhone (Safari):** open the link → Share → **Add to Home Screen**.

When someone taps **Get my location** the first time, the phone asks for permission — they must tap **Allow**.

---

## How the numbers are worked out

**Attendance (per day)**
- Full day: worked ≥ 8 h · Half day: ≥ 4 h · otherwise Absent. A punch-in with no punch-out is a *missed punch* (unpaid until corrected).
- Weekly off (Sunday by default) and holidays are paid.
- Overtime: hours beyond 9 h on a working day, and all hours on a weekly off or holiday, in half-hour blocks. Paid only after approval.
- All of these hours are editable in **Settings**.

**Salary (per month)**
- Paid days = present + paid leave + weekly offs + holidays (half days count 0.5).
- Each salary component × paid days ÷ days in month.
- Overtime pay = (gross ÷ days in month ÷ 8) × 2 × approved OT hours.

**Deductions** (all editable in **Settings → PF, ESIC, PT & TDS**)
- **PF:** 12% of earned basic, capped at the wage ceiling (₹25,000 from 17 Sep 2026). Employer share split into EPS 8.33% and EPF.
- **ESIC:** 0.75% employee / 3.25% employer on total wages, when fixed gross ≤ ₹21,000.
- **Professional tax:** Maharashtra (with ₹300 in February and the women's exemption up to ₹25,000), Karnataka, Telangana and Gujarat slabs pre-loaded; add more states in the settings text.
- **TDS:** new tax regime FY 2026-27 — ₹75,000 standard deduction, slabs 0/5/10/15/20/25/30%, rebate up to ₹12 lakh taxable with marginal relief, 4% cess — spread evenly over 12 months. Use *Fixed amount* on an employee for old-regime or special cases.
- **Advance recovery** and any **other fixed deduction**.

**Locking payroll** (Accounts) issues payslips, recovers advance instalments, and freezes that month's attendance, leave and overtime. Unlocking needs a reason and is recorded in the audit history.

> Statutory rates change. Please have your payroll consultant check the settings before each financial year and whenever a notification is issued. Labour welfare fund, gratuity, bonus and surcharge are not yet included.

---

## Security in Phase 1 — and its limits

- Passwords are stored as salted SHA-256 hashes, never as text. New logins must change their first password.
- Sign-out after 30 minutes of inactivity; 5 wrong passwords lock that username for 5 minutes.
- Bank account and PAN are masked for anyone other than HR, Accounts and the employee.
- Every sign-in, punch, approval, correction, payroll lock and settings change is written to an audit history in which each entry is chained to the previous one (*Check log integrity* detects edits).
- Backups: download a full backup file at any time; a snapshot is kept automatically each day (last 5).

Because Phase 1 has no server, anyone with access to a device's browser could, with technical skill, read or change the data stored on that device. **Do not run real payroll for the whole company on Phase 1 alone** — use it for the pilot, then move to Phase 2.

## Roadmap

- **Phase 2 – shared database and real security:** move storage to a hosted database with sign-in (e.g. Supabase or Firebase; both have free tiers and work with GitHub Pages). All data access is in `js/data.js`, so the screens don't change. Adds: one set of data for everyone, server-side access rules per role, automatic cloud backups, photo (selfie) on punch, email/SMS notifications for approvals.
- **Phase 3 – mobile app:** wrap the same app for Android and iOS (e.g. Capacitor) for background location, push notifications and Play Store / App Store distribution.
- Later: Form 16 / Form 130, ECR (PF) and ESIC return files, gratuity and bonus, shift rosters, biometric device import.

## Files

```
index.html            app shell
css/app.css           styles (mobile-first, light and dark)
js/payroll.js         attendance and payroll rules (no screen code — easy to test)
js/data.js            data storage, demo data, audit log, backups
js/app.js             screens and access control
manifest.webmanifest  “Add to home screen” settings
icon.svg              app icon
tests/payroll.test.js run with: node tests/payroll.test.js
```
