# Chalkline CBT

A computer-based test (CBT) practice platform for JAMB UTME, built for schools. Students write school exams on a screen that works like the real JAMB CBT software, practise past questions by topic and year, and track their progress. Teachers add questions and follow their classes. The administrator runs everything: accounts, subjects, exams and result release.

There is **no self-registration**. The school creates every account.

- **Students:** dashboard with the next exam first, set exams, results with class position and answer review, practice by topic or year with instant feedback, timed mock exams, a progress page, bookmarks, history, a leaderboard and a subscription page.
- **Teachers (staff):** add questions (rich text, images, maths with KaTeX), bulk upload from a spreadsheet, see class results once released, and post announcements to their classes.
- **Administrator:** students and staff (one at a time or from a spreadsheet), classes, subjects and topics, subject combinations, the question bank and approvals, exam creation and live monitoring, result release, activation codes and optional Paystack payments, the audit log and school settings.

The default school name in the demo data is *JAMB CBT Practice*. Change the name, motto, address and logo in **Settings**.

---

## Contents

1. [Quick start with Docker](#quick-start-with-docker)
2. [Running without Docker (development)](#running-without-docker-development)
3. [Demo accounts](#demo-accounts)
4. [Configuration](#configuration)
5. [Tests](#tests)
6. [How it works](#how-it-works)
7. [Security notes](#security-notes)
8. [Project layout](#project-layout)
9. [Common tasks](#common-tasks)

---

## Quick start with Docker

You need Docker with Compose v2.

```bash
cp .env.example .env
```

Open `.env` and set the two JWT secrets. In production the server **refuses to start** with the placeholder values or with anything shorter than 32 characters. To generate a secret:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

To load the demo school (classes, teachers, 24 students, questions and three exams), set `SEED_DEMO_DATA=true`. Leave it `false` for a real school.

Then start everything:

```bash
docker compose up -d --build
```

Open <http://localhost:8080> and log in as the administrator (`ADMIN` / `Admin@12345` unless you changed `SEED_ADMIN_*`). **Change this password straight away** from *My profile*.

Compose starts four services:

| Service  | What it does |
|----------|--------------|
| `mongo`  | MongoDB 7, data kept in the `mongo-data` volume |
| `seed`   | Runs once on each start: creates the first admin (and demo data if asked), then exits. Existing data is never changed. |
| `server` | The Node.js API on port 5000 (internal only). Runs the background jobs. Uploaded files are kept in the `uploads` volume. |
| `client` | nginx serving the React app on `APP_PORT` (default 8080) and passing `/api` and `/uploads` to the server |

When you serve the site over HTTPS (recommended, e.g. behind Caddy, Traefik or a cloud load balancer), set `COOKIE_SECURE=true` and `CLIENT_URL=https://your-domain`.

---

## Running without Docker (development)

You need Node.js 20+ and MongoDB 6+ running locally.

```bash
# API
cd server
cp .env.example .env          # development defaults are fine
npm install
npm run seed                  # first admin + demo data
npm run dev                   # http://localhost:5000

# Web app (second terminal)
cd client
npm install
npm run dev                   # http://localhost:5173 (proxies /api to :5000)
```

To wipe the database and load the demo data again: `npm run seed -- --reset` (refused when `NODE_ENV=production`).

---

## Demo accounts

Created when `SEED_DEMO_DATA=true`.

| Role | Login | Password | Notes |
|------|-------|----------|-------|
| Administrator | `ADMIN` | `Admin@12345` | From `SEED_ADMIN_USERNAME` / `SEED_ADMIN_PASSWORD` |
| Teacher | `STF001`, `STF002`, `STF003` | `Staff@12345` | Each has classes and subjects assigned |
| Student | `CBT/2026/001` to `CBT/2026/023` | `Student@123` | Four classes, each student with four subjects |
| Student | `CBT/2026/024` | `Student@123` | Must change the password at first login |

The demo data also has:

- **8 subjects** with at least 20 approved questions each: Use of English (compulsory), Mathematics, Physics, Chemistry, Biology, Economics, Government and Commerce.
- **3 exams:** one ended with released results, one **live now** (30 minutes, 10 questions per subject, results released automatically), and one upcoming (2 hours, released by hand).
- Practice history, announcements, 5 unused activation codes and 2 teacher questions waiting for approval.

---

## Configuration

The server reads its settings from environment variables (`server/.env` in development, `.env` through Compose in Docker). Empty values are treated as not set.

| Variable | Default | Meaning |
|----------|---------|---------|
| `NODE_ENV` | `development` | `production` turns on secure defaults and the secret check |
| `PORT` | `5000` | API port |
| `MONGO_URI` | `mongodb://127.0.0.1:27017/chalkline_cbt` | Database |
| `CLIENT_URL` | `http://localhost:5173` | Allowed browser origin(s), comma-separated. Also used in email links. |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | – | Required. 32+ random characters each, different from each other. |
| `ACCESS_TOKEN_TTL_MINUTES` | `15` | Access cookie lifetime |
| `REFRESH_TOKEN_TTL_DAYS` | `7` | Refresh cookie lifetime |
| `COOKIE_SECURE` | `false` | `true` when served over HTTPS |
| `BCRYPT_ROUNDS` | `10` | Password hashing cost (4 to 14) |
| `ENABLE_JOBS` | `true` | Background jobs (see below). Run them on one server only. |
| `SEED_ADMIN_USERNAME`, `SEED_ADMIN_PASSWORD`, `SEED_ADMIN_NAME` | `ADMIN`, `Admin@12345`, `School Administrator` | First admin account |
| `SEED_DEMO_DATA` | `true` (dev) / `false` (Compose) | Load the demo school |
| `CLOUDINARY_*` | – | Optional. Without it, images are saved in `server/uploads`. |
| `SMTP_*`, `MAIL_FROM` | – | Optional. Without it, emails (password reset links) are written to the server log. |
| `PAYSTACK_SECRET_KEY` | – | Optional. Turns on online payment for practice subscriptions. |

School name, logo, exam defaults, subscription plans and email notices are changed in the app under **Settings**.

### Paystack

Set `PAYSTACK_SECRET_KEY`, then in the Paystack dashboard set the webhook URL to `https://your-domain/api/subscriptions/paystack/webhook`. Students pay from the *Subscription* page and come back to it to confirm. The webhook confirms payments even if the student closes the browser. Subscriptions only matter when **Students need a subscription** is ticked in Settings; school exams are always free.

---

## Tests

### Server (Jest + Supertest, in-memory MongoDB)

```bash
cd server
npm test
```

The tests start a temporary MongoDB with `mongodb-memory-server`. The first run downloads a MongoDB binary (several hundred MB). On a slow connection, use a version you already have cached, for example:

```bash
MONGOMS_VERSION=5.0.19 npm test
```

They cover login and sessions (one active session per student, forced password change, suspension), user management and bulk import, subject combinations, exam creation and publishing, starting, autosaving, resuming and submitting exams, grading on the server, auto-submit and result release, and practice and mock exams.

### Web app (Vitest + React Testing Library)

```bash
cd client
npm test
```

They cover the calculator, the CBT exam screen (keyboard shortcuts A–D, N, P, F, S, subject tabs, the question grid, the submit confirmation and time running out), route guards, the login form, the subject picker and the helpers.

---

## How it works

### Exams

1. The administrator creates an exam in four steps: subjects and questions, time and candidates, rules and results, then check and publish.
2. Questions are **picked at random** from the approved bank or **chosen by hand**. The set is fixed when the exam is published. Each student sees it in their own order, with options shuffled if chosen.
3. A student only gets the subjects in **their own combination** (Use of English plus three). This is enforced on the server.
4. A student can start once, while the exam is open. Their time is the exam length, cut short if the exam closes first. **The server clock is the only clock that counts.**
5. Answers are saved every few seconds and when the tab is hidden, with a copy kept in the browser. After a refresh or a power cut the student continues where they stopped, with the time still running.
6. When time runs out the browser submits. If the browser is gone, a background job submits the saved answers within a minute.
7. Correct answers never reach the browser during an exam. Grading happens on the server: each subject is scored out of 100, so four subjects make 400.

### Anti-cheating

- Leaving the tab, switching windows or leaving full screen is logged. The student sees a warning and the administrator sees the count on the monitor page.
- A student can be logged in on one device at a time. Logging in elsewhere ends the first session.
- Students cannot see correct answers until results are released, and only if answer review is allowed.

### Results

- **Automatic release** at a set time after the exam closes (default 1 hour), or **manual release** for the whole exam or one class at a time.
- Before release, students see "Submitted" and when results will be available.
- After release, students see each subject score, the total out of 400, their position in their class (ties share a position) and, if allowed, a full answer review with explanations.
- Results can be hidden again ("un-released"). Automatic release will not undo that.
- Staff and admins can export results to Excel or PDF and print a result slip for each student.

### Background jobs (every minute, when `ENABLE_JOBS=true`)

- Submit exam attempts whose time has run out.
- Finish mock exams whose time has run out.
- Release results whose release time has arrived.

---

## Security notes

- Passwords are hashed with bcrypt. Access and refresh tokens are kept in `httpOnly`, `SameSite=Lax` cookies, never in JavaScript. A password change, reset or suspension ends all sessions.
- Every API route checks the user's role on the server. The menu only hides what users cannot use; it is not the protection.
- Every request body and query is validated with Zod. Question HTML is cleaned on the server (sanitize-html) and again in the browser (DOMPurify).
- helmet, CORS limited to `CLIENT_URL`, rate limiting (stricter on login and password reset), protection against NoSQL injection and HTTP parameter pollution, upload type and size limits.
- Important actions (accounts, combinations, exams, result release, questions, settings, exports) are written to the audit log.
- Before going live: set strong JWT secrets, change the admin password, set `COOKIE_SECURE=true` behind HTTPS, and back up the `mongo-data` volume regularly (`mongodump`).

---

## Project layout

```
.
├── docker-compose.yml        MongoDB + seed + API + web
├── .env.example              Settings for Docker Compose
├── server/                   Express REST API (MVC)
│   ├── src/
│   │   ├── app.js            Middleware and routes
│   │   ├── server.js         Starts the API and the jobs
│   │   ├── config/           Environment (validated) and database
│   │   ├── models/           Mongoose models
│   │   ├── controllers/      Request handlers
│   │   ├── services/         Exam logic, grading, results, imports, exports, mail, storage, Paystack
│   │   ├── middleware/       Auth, validation, uploads, rate limits, errors
│   │   ├── validators/       Zod schemas
│   │   ├── routes/           One route table with role checks
│   │   ├── jobs/             Auto-submit and result release (node-cron)
│   │   └── seed/             First admin, demo school and question bank
│   └── tests/                Jest + Supertest
└── client/                   React (Vite) app
    ├── nginx.conf            Production web server config
    └── src/
        ├── components/ui/    Design system: buttons, forms, tables, modals, feedback, layout
        ├── components/       CBT screen, calculator, maths text, rich text editor, charts
        ├── layouts/          Sidebar + bottom navigation, login layout
        ├── pages/            student/, staff/, admin/, shared/, auth/
        ├── routes/           Route guards
        ├── store/            Signed-in user, theme, toasts (Zustand)
        ├── hooks/ lib/       Data helpers, API client, formatting
        └── test/             Vitest tests
```

### Design

The interface is meant to feel like a calm school tool, not a marketing site: one brand colour (deep green), neutral greys, status colours only for meaning (green correct, red wrong, amber flagged), thin borders, small corner radius, real tables and plain English. Text is at least 16px, buttons are at least 44px tall, focus outlines are always visible, and everything works with the keyboard. Dark mode is built from the same design tokens. Pages are loaded on demand and lists are paginated, so the app stays usable on low-end phones and slow connections.

---

## Common tasks

| Task | Where |
|------|-------|
| Add one student | Students → **Add student** |
| Add a whole class | Students → **Upload a list** (download the template first) |
| Give a class its subjects | Subject combinations → **Set subjects for a class** |
| Create an exam | Exams and results → **Create exam** |
| Watch an exam live | Open the exam; the candidate list refreshes every 15 seconds |
| Let a student write again | Exam page → candidate → **Allow retake** |
| Release results | Exam → **Results and release** → **Release results** (or choose a class first) |
| Approve teachers' questions | Question bank → **Waiting for approval** |
| Reset a forgotten password | Students or Staff → **Reset password** (they choose a new one at login) |
| Sell practice access | Activation codes → **Generate codes**, and switch on subscriptions in Settings |
#   C B T - P R A C T I C E  
 