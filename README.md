# Deep Waters Grappling – Practice Videos

A simple app for practice videos, listed by date with the newest first.

- **Anyone with the link** can watch.
- **Only the admin** can add or delete videos.
- Videos are stored on **YouTube as unlisted videos**. This app only keeps the links, so there's no video hosting to pay for.
- It works on iPhone as a **home-screen app**. You don't need the App Store.

You can preview it right away: open `index.html` through any web server and it runs in **demo mode** with sample videos.

---

## One-time setup (about 15 minutes)

### 1. Create the free database (Supabase)
1. Go to **supabase.com**, sign up and click **New project**. Any name and password will do, and the free plan is fine.
2. When it's ready, open **SQL Editor → New query**.
3. Open `supabase-setup.sql` and replace both copies of `admin@example.com` with the admin's real email. Paste the whole file into the editor and click **Run**.

### 2. Create the admin login
1. In Supabase, go to **Authentication → Users → Add user → Create new user**.
2. Enter the **same email** you put in the SQL file, choose a password and tick **Auto Confirm User**.
3. Go to **Authentication → Sign In / Providers** (called "Providers" or "Settings" in some versions) and **turn off "Allow new users to sign up"**. Now nobody else can make an account.

### 3. Connect the app to the database
1. In Supabase, go to **Project Settings → API** (or **Data API / API Keys**).
2. Copy the **Project URL** and the **anon public** key. The anon key is meant to be public, so it's safe in a website.
3. Paste both into `config.js`.

### 4. Put the app online (free)
- **Easiest option:** go to **app.netlify.com/drop** and drag the whole `deep-waters-videos` folder onto the page. You'll get a link like `https://something.netlify.app`. Create a free Netlify account so the site doesn't expire, and you can rename it in Site settings.
- Any static host also works: GitHub Pages, Cloudflare Pages or Vercel.

### 5. Install it on your iPhone
1. Open the link in **Safari**.
2. Tap the **Share** button (the square with an arrow), then tap **Add to Home Screen**, then **Add**.
3. It now has its own "Deep Waters" icon and opens full screen like an app.

Send the same link to teammates so they can do the same.

---

## Adding a practice video (admin)

1. **Upload to YouTube.** In the YouTube app, tap **+** → **Video** and pick the clip. Before publishing, set **Visibility** to **Unlisted**.
2. **Copy the link.** Open the video, tap **Share** → **Copy link**.
3. **Add it to the app.**
   1. In the app, scroll to the bottom and tap **Admin**, then log in. You stay logged in on that phone.
   2. Paste the link into **YouTube link**. A thumbnail preview confirms it's valid.
   3. Fill in a title, the practice date (it defaults to today) and any notes, then tap **Add video**.

To remove a video from the app, tap **Delete** on it while logged in. This doesn't delete it from YouTube.

---

## Files
| File | What it is |
|---|---|
| `index.html` | The page and its iPhone home-screen settings |
| `app.js` | All the app logic |
| `styles.css` | Look and feel |
| `config.js` | **Your Supabase URL and key. The only file you need to edit** |
| `supabase-setup.sql` | Creates the database table and the "only admin can edit" rules |
| `manifest.webmanifest`, `*.png` | App name and icons |

## How security works
The "only admin can add or delete" rule is enforced by the database itself (Supabase Row Level Security), not just by hiding buttons. Even someone who reads the page's code can only *view* the list. Note that unlisted YouTube videos can be watched by anyone who has their link, which matches "anyone can watch".

---

## Google Drive practices
`drive-practices.json` lists practices imported from the gym's shared Google Drive folder (currently **May through November 2026**). Each Drive practice folder appears as one entry, using the folder's name. All its videos (including any in a `Media` subfolder) can be played as Clip 1, Clip 2, and so on. Photos are skipped. The files must stay shared as "Anyone with the link can view."

These entries are read-only in the app. To add more months, ask Claude to import them, or add entries to `drive-practices.json` in the same format.

## Adding videos with YouTube links
In the app, tap **Admin**, log in, and fill in the form. Pick the **Type** (Practice, Open Mat, Event or Seminar); Fridays default to Open Mat. Videos with the same date and type are grouped into one practice card, and each video becomes a clip named after the "Clip name" you enter (for example "Advanced" or "All Levels"). For events and seminars, the first clip's name becomes the card title (for example "11/28/26 NAGA Orlando"). In the player, the admin can change a practice's type, **edit** a clip (link, name, date, type, notes) or delete a single clip.

If your database was created before December 2026, run the "Session type" section at the bottom of `supabase-setup.sql` once in the Supabase SQL Editor.
