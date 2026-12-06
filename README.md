# DebugArena — College Debugging Event Platform

A full-stack competitive debugging web application built with **Next.js (App Router)**, **Tailwind CSS**, and **Supabase (Postgres)**, designed for zero-configuration deployment on **Vercel (free Hobby plan)**.

---

## Key Features

- **Participant Portal (`/`)**
  - Login with Name, Roll Number, and optional Team Name.
  - Enforces **one active session per roll number** (rejects duplicate logins from other browsers/devices until reset by an admin).
  - Waiting lobby with **5-second short polling** (no WebSockets required).
  - Server-authoritative countdown timer (`round_ends_at` stored in Postgres) — refreshing cannot reset the clock.
  - Dark code-editor UI with read-only buggy code, line numbers, problem description, expected output, and paste-disabled answer input.
  - Server-side answer verification (normalizes whitespace and case, supports multiple accepted answers, never executes student code, never leaks accepted answers to the browser).
  - Speed bonus points awarded proportionally to remaining round time.
  - Live leaderboard (toggleable by the organizer).

- **Anti-Cheat & Disqualification System**
  - Mandatory rules acceptance and fullscreen entry before starting.
  - **Immediate disqualification** (when the event is running) for:
    - Switching tabs (`visibilitychange`)
    - Switching windows / losing focus (`window.blur`)
    - Exiting fullscreen (`fullscreenchange`)
    - Closing or navigating away from the tab (`navigator.sendBeacon` on `pagehide`)
    - Disconnecting or closing the browser for **20+ seconds** (enforced **lazily** on every API call via `last_heartbeat`, since Vercel Hobby has no background cron jobs)
  - **Two-strike rule** (warned on 1st attempt, disqualified on 2nd attempt) for:
    - Paste, copy, cut, right-click context menu, and DevTools shortcuts (`F12`, `Ctrl+Shift+I/J/C`, `Ctrl+U`).
  - All disqualifications and violation logs are persisted in Postgres and verified on every API call.

- **Organizer Admin Panel (`/admin`)**
  - Password-protected login (`ADMIN_PASSWORD`).
  - Add, edit, and delete debugging questions across rounds.
  - Start, pause, resume, advance to next round, end, or reset the event.
  - Toggle live leaderboard visibility.
  - Monitor participants (status, score, total time, warnings, last heartbeat) and **Disqualify**, **Reinstate** (for Wi-Fi drops or accidental refreshes), or **Reset Session**.
  - View the real-time anti-cheat violation audit log.
  - Export final standings as CSV (`/api/admin/export`).

---

## 1. Create the Supabase Project & Database

1. Sign in at [supabase.com](https://supabase.com) and click **New Project**.
2. Choose a project name, database password, and region closest to your college, then wait ~1–2 minutes for provisioning.
3. In the left sidebar, open **SQL Editor** → **New query**.
4. Copy the entire contents of [`supabase/schema.sql`](supabase/schema.sql) and click **Run**.
   - This creates the 5 tables: `event_state`, `students`, `questions`, `answers`, and `violations`, plus Row Level Security (RLS) so direct browser access is blocked.
5. Open another **New query**, copy the contents of [`supabase/seed.sql`](supabase/seed.sql), and click **Run**.
   - This seeds 5 sample Python debugging questions (3 in Round 1, 2 in Round 2).
6. Go to **Project Settings** → **API** and copy:
   - **Project URL** → `SUPABASE_URL`
   - **`service_role` secret key** → `SUPABASE_SERVICE_ROLE_KEY` (keep this secret; never prefix it with `NEXT_PUBLIC_`).

---

## 2. Environment Variables

Create a `.env.local` file for local development (copied from `.env.example`):

```env
SUPABASE_URL=https://your-project-id.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key
ADMIN_PASSWORD=your-strong-organizer-password
SESSION_SECRET=a-long-random-string-for-signing-admin-cookies
```

> **Security Note:** All Supabase calls live exclusively in `src/app/api/**` via `src/lib/supabase.ts`. Never expose `SUPABASE_SERVICE_ROLE_KEY` or `accepted_answers` to the browser.

---

## 3. Local Development & Testing

```bash
npm install
npm run dev
```

- Participant portal: `http://localhost:3000`
- Admin panel: `http://localhost:3000/admin`

---

## 4. Deploy to Vercel (Free Hobby Plan) Step by Step

1. Push this repository to **GitHub**, **GitLab**, or **Bitbucket**.
2. Sign in to [vercel.com](https://vercel.com) and click **Add New…** → **Project**.
3. Import your repository. Leave **Framework Preset** as **Next.js** (no extra build configuration is needed).
4. Expand **Environment Variables** and add:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `ADMIN_PASSWORD`
   - `SESSION_SECRET`
5. Click **Deploy**. Vercel builds and gives you a live URL (e.g., `https://your-event.vercel.app`) to share with students.

---

## 5. Pre-Event Testing Checklist

Run through this checklist 30 minutes before participants arrive:

1. **Admin Login & Question Check**
   - Visit `/admin` and log in with `ADMIN_PASSWORD`.
   - Open the **Questions** tab and verify the 5 seeded Python questions (or add your own).
   - Set your desired **Round Duration (sec)** and **Event Title**, then click **Save Settings**.
2. **Student Login & Single-Session Lock**
   - Open `/` in a regular browser window and log in as a test student (e.g., `TEST001`).
   - Open an incognito window and try logging in with `TEST001` again — confirm it is **rejected** with an active-session error.
3. **Waiting Lobby & Start Round**
   - Accept the rules and enter fullscreen in the student window.
   - Click **Start Event (Round 1)** in `/admin`. Within 5 seconds, the student view should transition to Round 1 with the live countdown timer.
4. **Answer Checking & Speed Bonus**
   - Submit an incorrect answer → verify retry works and attempts increment.
   - Submit `for i in range(1, n + 1):` (or `range(1,n+1)`) for Question 1 → verify points + speed bonus are awarded and leaderboard updates within 5 seconds.
   - Verify pasting (`Ctrl+V`) into the answer box is blocked and logged.
5. **Anti-Cheat & Reinstate Flow**
   - Switch tabs or exit fullscreen on the test student → verify immediate disqualification screen (`You were disqualified: ...`) and check the **Violations Log** tab in `/admin`.
   - Try logging back in with `TEST001` → verify login is blocked.
   - Click **Reinstate** on `TEST001` in `/admin` → verify the student screen automatically recovers within 5 seconds and prompts to re-enter fullscreen.
6. **Cleanup Before Real Event**
   - Delete your `TEST001` participant row in `/admin` and click **Reset Lobby** so the event starts clean in Round 1 (`waiting`).
   - After the real event ends, click **Export CSV** in `/admin` to download the final ranked results.
