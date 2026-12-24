# Peak Xender redesign plan

Peak Xender becomes a **SaaS website and app**: many people sign up, each with
their own private account (solo accounts: one person per account, no teams). Phone first, then desktop. Built from the ground up:
multi-user backend and data first, then the design system, then the app shell, then
each page. Every current function stays.

Written 22 Dec 2026 after a full review of the running app (every page on a 375 px
phone and a 1280 px desktop), the backend (9 route files, 15 tables, the worker) and
the frontend code (20 pages and components, about 17,800 lines).

---

## 1. Goals

1. **Phone first.** Every page is designed for a 375 px phone, then widened for
   tablet and desktop. Today the pages are desktop layouts squeezed onto a phone.
2. **Modern and calm.** Less shouting (188 all-caps labels, 39 extra-black
   headings today), thinner borders, more space, one accent colour.
3. **Less on each screen.** Crowded pages are split into steps or their own pages.
   Rarely used controls move behind a "More" menu or an "Advanced" section.
4. **You choose what you see.** A new Customize screen turns Dashboard sections and
   menu items on or off and sets their order.
5. **Nothing lost.** Every feature, setting and API call that exists today has a
   place in the new layout (see section 12, the function checklist).
6. **Honest numbers.** No made-up figures anywhere.
7. **Many users, kept apart.** Each person sees only their own
   mailboxes, contacts, campaigns, replies and settings.

---

## 2. What exists today

### 2.1 Backend

| Area | Routes | What it does |
|---|---|---|
| Sign-in (`/api/auth`) | google-url, callback, me, profile, settings (get/save), logout | Google sign-in locked to `ADMIN_EMAIL`; profile; system settings |
| Senders (`/api/accounts`) | list, Gmail connect (auth-url, callback), SMTP connect, delete, pause, resume, reset, pacing, display name, **test**, **send-direct** | Mailboxes, daily limits, ramp-up, gaps |
| Campaigns (`/api/campaigns`) | list, get, create, update, delete, create-from-csv, launch, pause, resume, retry-processing, retry-all, preview, recipients, **recipient status** | Campaigns, follow-up steps, recipients |
| Contacts (`/api/contacts`) | lists, list contents, history per email, import-bulk, upload, add, verify, verify list, remove many, delete list, delete one, device state (save/get) | Lists and verification |
| Queue (`/api/queue`) | recent logs, diagnostics, **items per campaign**, **stats per campaign** | Send log and queue |
| Templates | list, **get one**, create, update, delete | Saved emails |
| AI (`/api/ai`) | config (get/save), test, rules (get/save), generate, rewrite, spintax, subjects, reply-draft | AI writing and SOP rules |
| Inbox | list, sync, mark read, reply | Gmail replies, sentiment |
| Tracking (public) | unsubscribe (page + one-click), open pixel, click redirect | Opt-out and tracking |

Routes in **bold** have no screen today: the frontend never calls them
(`testAccount`, `sendDirectEmail`, `getQueueItems`, `getQueueStats`, `getTemplate`,
`updateCampaignRecipientStatus`, `getLoginUrl`, `logout`).

**Data:** users, settings, accounts, contacts, campaigns, campaign_steps,
campaign_recipients, queue, logs, templates, inbox_messages, unsubscribes, ai_config,
ai_rules, device_states.

**Background work** (`runTick`): every 30 s locally, every minute on Netlify. It
resets daily counts on a new day, sends what's due (first emails and follow-ups,
with pacing and the double-send lock), and checks Gmail for replies every 5 minutes.

### 2.2 Frontend

| Page | Lines | Parts |
|---|---|---|
| Direct Send (`/send`, Index.tsx) | 1,724 + 866 + 1,044 + 526 | Composer (FastMailSend), AI toolbar, CSV preview and column mapper, Goal & Alarm, generated emails (mailto / BCC batches), milestone pop-up, large-list import, segment picker |
| Campaigns | 1,515 | Create form (inline), list, preview pop-up, details pop-up, edit pop-up (a second copy of the form) |
| Contacts | 854 | CSV upload, add one, paste & clean, list tabs, contact explorer, verify, history pop-up |
| Sender Accounts | 663 | Totals, info banner, sender cards, display name, Pace pop-up, SMTP pop-up |
| Top bar | 626 | Search, notification bell + pop-up, profile menu, **Admin Profile Settings** and **System Control Panel** pop-ups |
| Landing (home page) | 592 | Hero, demo console, About, Features, Interactive Sandbox, Security, FAQ |
| Dashboard | 551 | 6 stat cards, 7-day chart, campaign table, Dispatch Monitor, Senders |
| AI & SOP Rules | 512 | 7 provider presets, key/URL/model form, test, 5 SOP rule boxes |
| Templates | 374 | Composer with code + live preview, plain text, list with expand preview |
| Send Tracker | 368 | Stats, filters, list of mailto/BCC sends (stored only in this browser) |
| Inbox | 346 | Sync, search, list, message pop-up with prospect details, AI reply draft, reply |
| Send Logs | 233 | Filter tabs, 6-column table |
| Help, Blog, About, Contact, Privacy, Terms, Login, Not Found | | Public pages |

**Unused code:** `LiveDashboard.tsx` (1,089 lines) and `Header.tsx` (376 lines) are
never loaded.

**Browser-only storage:** Goal & Alarm settings, daily/monthly targets, chart type,
CSV column mappings, the last uploaded CSV, the Send Tracker history. These are lost
on another device or browser.

**An Android/iOS app wrapper (Capacitor) exists** (`com.peakx.sender`), so phone
layout matters twice: in the browser and in the app.

---

## 3. Every flow today, and what's wrong with it

### 3.1 Sign in
Home page → Login → Google → Dashboard. Works and is locked to the admin email.
- The login page is styled differently from the app.

### 3.2 Connect a sender
Sender Accounts → Connect Gmail (Google consent) **or** Connect SMTP (pop-up form) →
card appears → Pace / Pause / Reset limit / Rename / Disconnect.
- On a phone each card has 5 buttons plus a name box; addresses run into badges.
- No way to **send a test email from a mailbox**, although the backend supports it.
- SMTP mailboxes can't receive replies in the Inbox (Gmail only). The database
  already has IMAP columns, but nothing uses them yet.
- "Reset Limit" and "Disconnect" sit next to everyday buttons. Disconnect needs
  more separation.

### 3.3 Build a contact list
Contacts → upload CSV **or** paste & clean **or** add one → pick list → Verify →
remove bad addresses.
- On a phone the three forms come first; the lists you came for are 2 screens down.
- **Verification results aren't saved.** Reload the page and you can't tell which
  contacts were checked.
- Launching a campaign **doesn't skip invalid addresses**, only unsubscribed ones.
- No screen shows the **unsubscribe list** (people who opted out).
- Direct Send has its own CSV import with column mapping; Contacts has another.

### 3.4 Create and launch a campaign
Campaigns → New Campaign → one long form: name, list, template, tokens help, mode
(single / rotating variations), subject, HTML body, plain body, spam check,
follow-ups, speed, time window → "Save draft" or "Launch".
- One very long form, about 4 phone screens, with no steps.
- Editing opens **a second copy** of the form in a pop-up, so the two drift apart.
- No AI help in the campaign composer (it only exists in Direct Send).
- No "send me a test first" before launching.
- After launch the only view is a pop-up ("Details") with counts and a recent list.
  No per-step numbers (how many got follow-up 2), no replies, no opens per campaign.
- Buttons wrap onto 2 rows on a phone; Delete sits alone.

### 3.5 Direct Send
Paste or upload recipients → write (AI tools, direct text or template) → spam and
CC/BCC settings → **two different ways to send**:
1. "Compile & Generate Emails" makes one mailto link per person (or BCC batches)
   that open your own email app; tracked only in this browser (Send Tracker).
2. "Send via Backend" quietly creates a campaign named "Fast Send – date" and
   launches it.
- The page is about 2.6 phone screens long, the title squashes into a tall column,
  and the AI buttons wrap into a pile.
- The two send ways aren't explained, and the second ignores the CC/BCC and spam
  settings on the same screen and uses a fixed 08:00–22:00 window.
- Goal & Alarm (targets, chime sounds, cooldown) sits in the middle of the composer.
- "TEST SOUND" sits next to the send buttons.

### 3.6 Replies
Inbox → Sync (or wait 5 minutes) → open message → prospect details, AI reply draft
→ reply in the same Gmail thread. A reply also stops that person's follow-ups.
- The pop-up is cramped on a phone. A reply should open full screen.
- No filters (unread, positive, by campaign).

### 3.7 Templates
Templates → New → name, subject, HTML code + live preview, plain text → save → use
in Campaigns or Direct Send.
- The code editor and preview sit side by side, too narrow on a phone.

### 3.8 Watch what happened
Dashboard (stats, chart, campaigns, Dispatch Monitor, senders), Send Logs (table),
Send Tracker (mailto/BCC history), notification bell.
- The Dashboard is 2+ phone screens; tables are cut off.
- Send Logs breaks addresses into fragments on a phone.
- Logs and Tracker are two pages for one job ("what was sent").

### 3.9 Settings
AI & SOP Rules page, plus the **System Control Panel** and **Admin Profile
Settings**, which are hidden as pop-ups in the profile menu (admin email, tracking
URL, batch size, default daily limit).
- Important settings are hard to find. They need a real Settings page.

### 3.10 Home page and public pages
- The phone's first screen is all headline; the buttons are below the fold.
- The demo console shows **made-up numbers** ("4,821 Outbox Sends", "99.4% Spam
  Bypass Rate"). "Spam bypass" also reads badly for a sending tool.
- Help, Blog and About are long text pages with no phone layout.

### 3.11 Small things everywhere
- Browser tab titles repeat "| Peak Xender | Peak Xender"; Direct Send's tab says
  "Dashboard".
- Different pages use different card styles, title sizes and button styles.

---

## 4. Ground floor, part A: many users (Phase 0)

### 4.1 What the review found
Today the app is built for **one owner**. No table records who owns a row: there's
no owner column on accounts, contacts, campaigns, templates, inbox,
logs, settings or AI config. Anyone who signs in sees and controls everything.

| Area | Problem with more than one user |
|---|---|
| Sign-in | Only addresses in `ADMIN_EMAIL` can sign in; there's no sign-up |
| Mailboxes | Every user would see and **send from every mailbox** |
| Gmail connect | The Google callback doesn't record who connected the mailbox |
| Contacts, campaigns, templates | Shared by everyone, including delete |
| Inbox | One shared inbox; anyone can read and reply to anyone's prospects |
| Settings | One global set (tracking URL, limits, admin email) |
| AI | One API key and one set of SOP rules for everyone, so one user's key pays for all |
| Unsubscribes | One global list (it should be per account, while staying respected) |
| Activity and Dashboard | Totals across everyone |
| Worker | Fine as one worker, but its limits and the reply check must run per mailbox and per account |
| Saved browser state | Goal targets, Tracker history and CSV mappings are kept per browser, not per user |
| Session | The login token sits in browser storage with no way to sign out other devices |
| Roles | A `role` column exists but nothing checks it (needed only for the platform admin) |

### 4.2 The design: solo accounts
- **One account = one person.** Every row of data belongs to exactly one user
  (`user_id`). No teams, members, invites or shared workspaces.
- **Two kinds of user:**
  - **Customer:** everything inside their own account.
  - **Platform admin** (you, from `ADMIN_EMAIL`): an extra admin area to see all
    accounts, sending health and limits, and to suspend or restore an account. It
    doesn't read customers' messages by default.
- **Room to grow:** ownership goes through one helper, so adding teams later means
  changing that helper, not every route.

### 4.3 Backend changes
| # | Change |
|---|---|
| M1 | Add `user_id` (the owner) to accounts, contacts, campaigns (steps, recipients and queue follow their campaign), templates, inbox_messages, logs, unsubscribes, ai_config, ai_rules, and the new tables from part B; a new `user_settings` table replaces the global settings for per-account values |
| M2 | **Every query filters by the signed-in user.** One helper applies it, so a route can't forget; tests try to read or change another account's data and must fail |
| M3 | **Sign-up:** anyone can sign in with Google and gets a new, empty account. `ADMIN_EMAIL` becomes the platform-admin list instead of the only allowed login |
| M4 | **Gmail connect** carries a signed `state` naming the user, so a mailbox lands in the right account; the same Gmail address can't be connected to two accounts |
| M5 | **Platform admin checks:** only users with the admin role reach the admin area |
| M6 | **Public links stay safe:** unsubscribe, open and click links keep working without sign-in but reveal nothing about other accounts |
| M7 | **Sessions:** short-lived token plus a refresh cookie, a "Sign out of all devices" button, and a list of active sessions |
| M8 | **Per-account AI key and rules** (each customer brings their own key, or later a platform key with usage limits) |
| M9 | **Limits per account:** mailboxes, sends per day and contacts, ready for plans and billing later |
| M10 | **Abuse protection:** sending limits, a bounce/complaint watch per account, automatic pause when it spikes, and the platform admin can suspend |
| M11 | **Existing data moves** into the account of shopifylicensemonitor@gmail.com (also the first platform admin), so nothing is lost |
| M12 | **Activity history** per account: when a mailbox was connected or removed, a campaign launched or deleted, settings changed, and sign-ins |
| M13 | **Account deletion and data export** (privacy rules for a SaaS) |
| M14 | **Postgres required in production** (SQLite stays for local development only) |

### 4.4 Screens this adds
- **Sign-up and onboarding:** Google sign-in → welcome → connect a mailbox →
  import contacts → first campaign (the checklist in section 9).
- **Settings → Plan & usage:** today's sends, mailboxes used, contacts used
  (billing comes later).
- **Platform admin** area (only for you): accounts, sending health,
  suspend/restore, usage.

---

## 4B. Ground floor, part B: other backend changes (Phase 1)

These come first, so the new screens have what they need.

| # | Change | Why |
|---|---|---|
| B1 | **Save verification results** on each contact (`verify_status`, `verify_reason`, `verified_at`) | Show "valid / risky / invalid / not checked" on each contact; filter by it |
| B2 | **Launch skips invalid and unsubscribed** contacts and reports how many it skipped | Protects sender reputation |
| B3 | **Unsubscribe list API**: list, add, remove | New "Do not contact" screen |
| B4 | **Campaign summary API**: counts per step (sent, waiting, replied, failed), opens, clicks, replies | New campaign detail page |
| B5 | **One campaign form API shape** for create and edit (steps included) | One composer for both |
| B6 | **Send a test** of a campaign or template to yourself, through a chosen mailbox | "Send me a test" before launch |
| B7 | **Quick Send uses the normal campaign path** with your time window and pacing, and is named by its subject | Direct Send's "backend" option becomes honest and consistent |
| B8 | **User preferences** stored on the server (`settings` key per user: Dashboard sections, order, hidden menu items, density, Goal & Alarm, targets, chart type, CSV mappings) | Customize works on every device and in the app |
| B9 | **Tracker history on the server** (new `manual_sends` table) with a one-time import from this browser | Mailto/BCC history isn't lost between devices |
| B10 | **Mailbox test** screen uses the existing `/accounts/:id/test` | "Test connection" button |
| B11 | **Dashboard API** returns per-campaign progress and senders in one call | Faster phone Dashboard |
| B12 | **Inbox filters** (unread, sentiment, campaign, mailbox) in the list API | Inbox filter chips |
| B13 | *(Later, optional)* **IMAP replies for SMTP mailboxes** using the existing IMAP columns | Replies from non-Gmail senders |

Each change gets backend tests. No change touches the credentials in `.env.example`.

---

## 5. Design system (Phase 2)

### 5.1 Look
- **Colour:** keep the dark navy base and the indigo accent. Use green only for
  success and amber for warnings, nowhere else. Fewer gradients: one, on the main
  button only.
- **Type:** Inter. Sizes 12 / 14 / 16 / 20 / 24 / 32. Labels in normal case at
  12–13 px medium (no more tiny uppercase mono labels). Headings semibold, not
  black.
- **Space:** 4 px grid; 16 px page padding on phones, 24–32 px on desktop.
- **Shape:** 12 px corners on cards, 10 px on inputs and buttons, 1 px soft borders.
- **Light and dark:** both themes exist in the CSS. Keep dark as the default and
  check both.

### 5.2 Shared building blocks
Built once in `src/components/ui`, then used on every page:

| Block | Phone | Desktop |
|---|---|---|
| **Page header** | Title + one action; description folds to one line | Title, description, actions on the right |
| **List row** | Main text, small second line, status dot, a "⋯" menu | Same row, extra columns shown |
| **Data list** | Cards | Table with sortable columns |
| **Sheet** | Slides up from the bottom, full width | Side panel or centred pop-up |
| **Stepper** | One step per screen, Back / Next pinned at the bottom | Steps on the left, form on the right |
| **Sticky action bar** | Main action pinned above the tabs | Right-aligned under the form |
| **Stat tile** | Small, 2 per row | 4–6 per row |
| **Status pill** | Draft, Sending, Paused, Completed, Failed, Replied, Unsubscribed, Valid, Risky, Invalid | Same |
| **Empty state** | Icon, one sentence, one button | Same |
| **Loading skeleton** | Grey shapes where content will be | Same |
| **Filter chips** | Scroll sideways | Wrap |
| **Confirm sheet** | For Delete, Disconnect, Clear | Same |

### 5.3 App shell
- **Phone:** slim top bar (page title, bell, avatar). Bottom tabs: Home,
  Campaigns, Inbox, Contacts, More. A floating **+** opens "New campaign / Quick
  send / Import contacts". Room for the iPhone home bar and the Android status bar.
- **Tablet:** the same, with a two-column layout where it helps.
- **Desktop:** the current grouped sidebar (it works), a collapsible icon-only
  mode, content capped at about 1,200 px wide so lines don't stretch, and a search
  box that finds campaigns, contacts and pages.

---

## 6. New page map

Old addresses keep working and redirect to their new home.

| Group | Page | Address | Replaces |
|---|---|---|---|
| Overview | Home (Dashboard) | `/dashboard` | same |
| Outreach | Campaigns list | `/campaigns` | same |
| | New / edit campaign (steps) | `/campaigns/new`, `/campaigns/:id/edit` | inline form + edit pop-up |
| | Campaign detail | `/campaigns/:id` | Details and Preview pop-ups |
| | Quick Send | `/send` | Direct Send |
| | Inbox | `/inbox`, `/inbox/:id` | same + pop-up |
| Audience | Contact lists | `/contacts` | same |
| | One list | `/contacts/:list` | list explorer |
| | Do not contact | `/contacts/unsubscribed` | *(new)* |
| | Templates | `/templates`, `/templates/new`, `/templates/:id` | same + inline composer |
| Senders | Mailboxes | `/accounts` | same |
| | One mailbox | `/accounts/:id` | card buttons + Pace pop-up |
| Insights | Activity: "Sent by Peak Xender" and "Sent from my email app" tabs | `/activity` | Send Logs + Send Tracker |
| Settings | Settings: General, Sending, AI & rules, Layout (Customize), Profile | `/settings/...` | System Control Panel, Admin Profile pop-ups, AI & SOP Rules page |

---

## 7. Page-by-page design

Each page lists what you see on a **phone**, what changes on **desktop**, its
empty, loading and error states, and where each current function goes.

### 7.1 Home page (public landing): phone first
- **First screen:** logo, a one-line headline ("Cold email from your own Gmail,
  with follow-ups that stop on reply"), one sentence, **Get started** button, and a
  small "Sign in" link. Nothing else above the fold.
- **Then:** 3 feature cards (Senders and pacing, Follow-ups, Inbox and replies),
  one screenshot of the real app, a short "How it works" in 3 steps, security notes,
  FAQ that folds open, and the footer.
- **Interactive Sandbox:** kept, moved below "How it works", shown as a compact card.
- **Fake numbers removed;** "Spam bypass" wording replaced with "Inbox placement".
- **Desktop:** hero in two columns (text left, app screenshot right), features in 3
  columns.

### 7.2 Login
- One centred card in the app's style: logo, "Sign in with Google", the clear lock
  messages. Same on phone and desktop.

### 7.3 Dashboard (Home)
- **Phone, top to bottom** (each part can be hidden or moved in Customize):
  1. Greeting and date on one line.
  2. **Today:** 4 small tiles (Sent today, Replies, Waiting in queue, Failed).
  3. **Needs attention:** only when something's wrong (a mailbox paused or
     disconnected, failures, a campaign stuck). Each item has a fix button.
  4. **Active campaigns:** rows with progress bar and a pause/resume button.
  5. **Senders:** a row per mailbox with today's sent out of the limit and ramp day.
  6. **Last 7 days** chart (tap to switch bars or line).
  7. **Latest sends:** 5 rows; "See all" goes to Activity.
  8. Opens and clicks tiles (off by default, since they're only estimates).
- **Desktop:** tiles in one row; campaigns and senders side by side; chart full
  width; latest sends on the right.

### 7.4 Campaigns list
- **Phone:** filter chips (All, Sending, Drafts, Paused, Completed), then one card
  per campaign: name, status pill, list, "12 of 40 sent · 3 replies", progress bar,
  and one main button (Launch, Pause or Resume). Everything else (Edit, Duplicate,
  Preview, Retry, Delete) goes in the "⋯" menu.
- **Desktop:** a table with columns for name, status, list, sent, replies, failed,
  next send, and actions.
- **Empty:** "No campaigns yet", with **New campaign**.

### 7.5 New / edit campaign (one composer, 5 steps)
1. **Basics:** name, contact list (shows count and how many are verified), sending
   mailboxes (all active, or choose).
2. **First email:** start from a template or blank; subject, body (rich editor with
   an HTML tab), plain text; personalisation tokens as tap-to-insert chips; AI tools
   in one "✨ AI" menu (write, improve, spintax, subject ideas); single or rotating
   variations; spam check shown live under the editor.
3. **Follow-ups:** the existing editor, as a vertical timeline ("Day 3 → Re:
   subject"). Each follow-up can come from a template.
4. **Schedule:** time window, days of the week, gap between emails, order
   (series/random), shown as a plain sentence: "Sends 8:00–18:00 on weekdays, about
   1–3 minutes apart, using 2 mailboxes."
5. **Review:** summary, warnings (unverified contacts, no unsubscribe link, spam
   score), **Send me a test**, then **Save draft** or **Launch**.
- **Phone:** one step per screen with Back/Next pinned at the bottom.
- **Desktop:** steps listed on the left, the form in the middle, and a live email
  preview on the right.
- Edit uses the same screens, so the separate edit pop-up goes away.

### 7.6 Campaign detail
- **Header:** name, status, main action (Launch, Pause or Resume), and a "⋯" menu
  (Edit, Duplicate, Retry failed, Retry all, Delete).
- **Tabs:**
  - **Overview:** progress, per-step funnel (sent → follow-up 1 → follow-up 2),
    replies, failures, next send time.
  - **Recipients:** searchable list with status (waiting, sent step 2, replied,
    unsubscribed, failed); tap one for its history; mark as replied or unsubscribed
    (the existing recipient-status API).
  - **Emails:** a preview of each step.
  - **Activity:** this campaign's log.

### 7.7 Quick Send (was Direct Send)
Three steps, the same pattern as the campaign composer:
1. **Who:** paste, upload CSV (with the column mapper), or pick a saved list.
   Shows the valid/invalid count, the segment picker, and the large-list import.
2. **Message:** subject and body, template or direct text, the ✨ AI menu, spam
   check.
3. **How to send:** two clear choices with a sentence each:
   - **Send from Peak Xender:** uses your mailboxes, pacing and time window;
     tracked in Activity.
   - **Open in my email app:** makes mailto links or BCC batches; CC/BCC,
     randomisation and batch size live here, since they only apply to this choice.
   Then **Send test**, then **Send**.
- **Goal & Alarm** (targets, chime, cooldown, sound test) moves to Settings →
  Sending → Goals and alarms. A small "Today: 12 / 50" goal chip stays on the page
  when goals are turned on.
- The milestone celebration stays, as a small toast instead of a big pop-up.
- **Desktop:** the three steps sit side by side as columns or on the left, with a
  live preview on the right.

### 7.8 Inbox
- **Phone:** filter chips (All, Unread, Interested, Not interested, Out of office),
  then rows (name, subject, first line, time, sentiment dot). Tapping a row opens the
  message **full screen**: prospect details fold away at the top, then the message,
  then **Reply** with the AI draft button. Sending stays in the same Gmail thread.
- **Desktop:** two panes, the list on the left and the open message on the right.
- **Empty:** "No replies yet. New replies are checked every 5 minutes," with a
  Sync button.

### 7.9 Contact lists
- **Phone:** list cards (name, count, "38 valid · 2 invalid · 0 not checked",
  last updated) and one **Import** button that opens a sheet: Upload CSV / Paste
  addresses / Add one.
- **One list page:** search, filter by verification, rows with a status pill, select
  several for Remove or Verify, a "Verify list" button, and tap a contact for its
  history (sent emails and replies).
- **Do not contact:** the unsubscribe list, with search and add/remove.
- **Desktop:** lists on the left and the selected list's contacts in a table on the
  right.

### 7.10 Templates
- **Phone:** list rows (name, subject, last edited). Tapping one opens a full
  screen with tabs **Write**, **HTML** and **Preview**.
- **Desktop:** the editor and the preview side by side, as now.
- Actions: Use in campaign, Use in Quick Send, Duplicate, Delete.

### 7.11 Mailboxes (Sender Accounts)
- **Phone:** totals as 3 tiles, then a row per mailbox: avatar, address, type
  (Gmail/SMTP), status, "8 of 20 today · ramp day 3 of 21". The **Connect** button
  opens a sheet with Gmail or SMTP.
- **One mailbox page:** today's limit and ramp progress, the pace settings (the
  current Pace pop-up moved here), display name, **Send test email**, **Test
  connection**, Pause/Resume, Reset today's count, and a separated **Disconnect**
  area at the bottom.
- **Desktop:** a table of mailboxes; tapping one opens a side panel.

### 7.12 Activity (Send Logs + Send Tracker)
- **Tabs:** "Sent by Peak Xender" (the server log) and "Sent from my email app"
  (mailto/BCC history).
- **Phone:** rows (recipient, campaign, mailbox, time, status), with filter chips
  All / Sent / Failed / Bounced and a search box. Tap a row for the full error and
  message.
- **Desktop:** a table with column sorting; Export CSV and Clear live in the "⋯"
  menu.

### 7.13a Profile
Opened from the avatar in the top bar (phone and desktop).
- **Profile menu** (a sheet on phone, a drop-down on desktop): photo, name, email,
  then Profile, Settings, Help, Theme toggle and **Sign out** (plus **Admin** for
  you).
- **Profile page** (`/profile`):
  - **Photo:** your Google photo by default, or upload one (a photo-URL box today).
  - **Name**, **email** (from Google, read-only), **time zone**, **language**.
  - **Signature** for your emails (used in Quick Send and Inbox replies).
  - **Notifications:** email me about replies, failures, a disconnected mailbox;
    daily summary on/off.
  - **Security:** signed-in devices with "Sign out" for each, "Sign out
    everywhere", last sign-in time.
  - **Danger zone:** download my data, delete my account.
- **Phone:** one column of grouped sections, each opening its own screen.
  **Desktop:** a left list of sections with the form on the right.
- Replaces today's "Admin Profile Settings" pop-up (name, email, photo URL).

### 7.13 Settings (new page)
- **General:** company name and logo (shown on the unsubscribe page),
  tracking/unsubscribe address, time zone.
- **Plan & usage:** sends, mailboxes and contacts used.
- **Sending:** default daily limit, batch size, default time window, Goals and
  alarms.
- **AI & rules:** the current AI page (provider presets, key, model, test, and the 5
  SOP rule boxes), presets shown as a picker instead of 7 big cards.
- **Layout (Customize):** see section 8.
- **Phone:** a list of sections, each opening its own screen. **Desktop:** the
  sections as tabs on the left.

### 7.14 Help, Blog, About, Contact, Privacy, Terms, 404
- One shared reading layout: a comfortable line length, a contents list that folds
  on phones, the same header and footer as the home page.

---

## 8. Customize ("you decide what you see")

Under **Settings → Layout**, saved on the server (B8), so the phone app and the
browser match.

- **Dashboard:** a switch for each section (Today, Needs attention, Active
  campaigns, Senders, Chart, Latest sends, Opens & clicks), with drag handles to
  reorder. "Reset to default" button.
- **Menu:** hide pages you don't use (for example Quick Send, Templates or
  Activity's email-app tab). Hidden pages stay reachable from Settings and search.
- **Phone tabs:** pick which 4 pages sit in the bottom tabs; the rest go under More.
- **Density:** Comfortable or Compact (smaller rows, more per screen).
- **Theme:** Dark, Light or Match my device.
- **Start page:** which page opens after sign-in (default: Home).
- On the Dashboard itself there's also a quick "Edit layout" button.

---

## 9. Flows after the redesign

1. **First run:** sign in → Home shows a 3-step checklist (connect a mailbox,
   import contacts, create a campaign) until each is done.
2. **Campaign:** + → New campaign → 5 steps → Send me a test → Launch → campaign
   detail shows progress and replies live.
3. **A reply comes in:** the bell and the Inbox badge show it; that person's
   follow-ups stop; open → AI draft → Reply.
4. **Quick send:** + → Quick send → Who → Message → How to send → Send.
5. **Contacts:** + → Import contacts → CSV → map columns → list created → Verify →
   remove invalid ones.
6. **Mailbox problem:** Home → Needs attention → "Mailbox disconnected" →
   Reconnect.

---

## 10. Build order

Each phase ends with tests, a build, a check on phone and desktop in the browser,
and a commit. Nothing is pushed without asking.

| Phase | Work | Check |
|---|---|---|
| **0. Many users** | M1–M14: owner on every row, every query scoped, sign-up, Gmail state, platform admin, sessions, per-account AI and limits, move existing data into your account | Tests that try to read or change another account's data and must fail; two real Google accounts kept apart in the browser |
| **1. Ground floor** | Backend B1–B12; tab title fix; remove the unused LiveDashboard and Header files | Backend tests for each change; existing 31 tests still pass |
| **2. Design system** | Tokens, type, the shared building blocks in section 5.2 | A hidden `/ui` preview page showing every block, on phone and desktop |
| **3. App shell** | Phone top bar, bottom tabs and + button, desktop sidebar collapse, search, old-address redirects | Every page reachable on phone and desktop |
| **4. Settings + Customize** | Settings page; moves System Control Panel, Admin Profile and AI pages there; Layout screen | Settings save and survive a reload and another device |
| **5. Home + Dashboard** | Public home page and login, new Dashboard with Customize | Phone first screen, the sections switch on and off |
| **6. Campaigns** | List, 5-step composer (create + edit), detail page | A full campaign: create → test → launch → follow-up → reply stops it |
| **7. Quick Send** | 3 steps, both ways of sending, Goals moved | Send one test each way |
| **8. Contacts + Templates** | Lists, list page, import sheet, Do not contact, template editor | Import → verify → remove; template used in a campaign |
| **9. Mailboxes + Inbox** | Mailbox list and page (test send, test connection), Inbox full screen and filters | Test email arrives; a reply opens and sends |
| **10. Activity + public pages** | Logs + Tracker merged, Help/Blog/legal layout | Old /logs and /tracker addresses redirect |
| **11. Final pass** | Accessibility review (contrast, tap sizes, keyboard), light theme, the Android app build | Every function in section 12 checked |

---

## 11. How it's checked

- **Every phase:** backend tests, frontend tests, TypeScript, lint, build.
- **In the browser:** screenshots of each changed page at 375 px (phone), 768 px
  (tablet) and 1280 px (desktop), comparing before and after.
- **Real sends:** only to your own addresses (plus-addresses), as before.
- **Database safety:** never run scripts against the live database while the
  server is running.

---

## 12. Function checklist (nothing gets lost)

| Today | New home |
|---|---|
| Google sign-in, admin lock | Login + sign-up; admin list becomes platform admin |
| Profile name and photo | Profile page |
| System Control Panel (admin email, tracking URL, batch size, daily limit) | Settings → General / Sending |
| Notifications bell and details | Top bar (unchanged), item opens its campaign or message |
| Connect Gmail / SMTP | Mailboxes → Connect sheet |
| Pace, ramp-up, gaps | One mailbox page |
| Pause, resume, reset limit, rename, disconnect | One mailbox page |
| *(unused)* Test mailbox, send direct | One mailbox page: Test connection, Send test email |
| Campaign create, edit, delete | Composer; detail "⋯" menu |
| Single / rotating variations | Composer step 2 |
| Tokens and spintax help | Composer step 2 chips |
| Spam check | Composer step 2 and Review |
| Follow-ups | Composer step 3 |
| Speed, time window, order | Composer step 4 |
| Launch, pause, resume, retry, retry all | Campaign list and detail |
| Preview, details, recipients | Campaign detail tabs |
| *(unused)* Recipient status, queue items, queue stats | Campaign detail → Recipients and Overview |
| CSV upload, paste & clean, add one, bulk import, column mapper | Import sheet (Contacts and Quick Send) |
| Lists, delete list, delete contact, remove many | Contact lists and list page |
| Verify one / list | List page (results now saved) |
| Contact history | Tap a contact |
| Device state (saved Direct Send work) | Quick Send keeps your draft between visits |
| Direct Send compose, AI tools, template / direct text | Quick Send step 2 |
| CC, BCC, my-inbox copy, CC routing, randomise, BCC batches | Quick Send step 3, "Open in my email app" |
| Compile & generate mailto emails | Quick Send step 3 |
| Send via backend | Quick Send step 3, "Send from Peak Xender" |
| Test draft | Quick Send "Send test" |
| Goal & Alarm, targets, chime, cooldown, test sound | Settings → Sending → Goals and alarms; goal chip on Quick Send |
| Milestone celebration | Toast |
| Segment selector, large list import | Quick Send step 1 |
| Templates create, edit, delete, preview | Templates |
| AI provider, key, model, test, SOP rules | Settings → AI & rules |
| AI reply draft | Inbox message |
| Inbox sync, read, reply, prospect details | Inbox |
| Send Logs, filters, refresh | Activity → Sent by Peak Xender |
| Send Tracker, filters, export CSV, clear | Activity → Sent from my email app |
| Dashboard stats, chart and chart type, campaigns, Dispatch Monitor, senders | Dashboard sections (Customize) |
| Unsubscribe page, open/click tracking | Unchanged (public); new Do not contact screen |
| Help, Blog, About, Contact, Privacy, Terms | Shared reading layout |

---

## 13. Decisions for you

*Decided: solo accounts, one person per account (22 Dec 2026).*

1. **Who can sign up?** Anyone with Google (proposed), or only addresses you
   approve while you test? Email + password or magic links as well as Google?
2. **AI key:** each customer brings their own (proposed to start), or you provide
   one and charge for it?
3. **Bottom tabs on phones:** Home, Campaigns, Inbox, Contacts + More (proposed),
   or keep Senders as a tab instead of Contacts?
4. **Theme:** dark by default with a light option (proposed), or dark only?
5. **Opens and clicks:** hide by default on the Dashboard (proposed, since Gmail and
   Apple Mail make them unreliable), or keep them visible?
6. **Rename Direct Send to Quick Send?** (proposed)
7. **Start now with Phase 0** (accounts kept apart), then go phase by phase with a
   check-in after each?

## 14. Not in this plan
- The live site's `DATABASE_URL` and `ADMIN_EMAIL` on Netlify (you set those).
- The real credentials in `.env.example`, which stay untouched as you asked.
- **Billing** (Stripe plans and payments): left out, but limits per account (M9)
  are built so plans can plug in later.
- **Google verification:** for strangers to connect Gmail, Google must review and
  verify the app's Gmail access (a security assessment for these permissions). Plan
  for this early; until then only test users you add in Google Cloud can connect.
- Maildort-style features (inbox placement check, warm-up network): a separate
  plan after this one; the new design leaves room for them under Mailboxes.
