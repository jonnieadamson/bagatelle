# Bagatelle Leaderboard

The family bagatelle leaderboard for the Lindsay, Milne and Adamson families.

- **Family link:** https://jonnieadamson.github.io/bagatelle/
- **Code:** https://github.com/jonnieadamson/bagatelle

This guide is for the person setting it up (Jonnie). Players only need the family link, and **PLAYERS-GUIDE.md** explains how to play.

The app runs from **GitHub Pages**. Scores are kept in **Firebase**, Google's free database, so everyone sees the same scorebook. Players need no account and no email address, so it works for children too.

Allow about 20 minutes, ideally on a computer. Both services are free, with no card needed.

---

## Starting again (if Firebase got in a tangle)

You can safely start Firebase from scratch, as no family scores are lost until the app is in use.

1. **Remove the old project (optional).** In https://console.firebase.google.com, open the old project, click ⚙️ **Project settings → General**, scroll to the bottom and choose **Delete project**. You can also simply leave it; it costs nothing.
2. **Make a fresh project** by following Part A below, naming it `bagatelle`.
   - Firebase may add a code to the end (e.g. `bagatelle-4f2a1`) because project names are shared worldwide. That's fine: the code travels inside the details you paste into `firebase-config.js`.
3. **Replace the contents of `firebase-config.js`** with the new project's details. Don't mix values from the old and new projects.
4. **If you'd already made the GitHub repository as `corinthian-21s`,** open it, go to **Settings → General**, change the repository name to `bagatelle` and click **Rename**. The family link becomes https://jonnieadamson.github.io/bagatelle/.

## Part A: the scorebook (Firebase)

**1. Create the project**
1. Go to https://console.firebase.google.com and sign in with your personal Google account.
2. Click **Create a project** and name it `bagatelle`.
3. Turn **off** Google Analytics, then click **Create project**.

**2. Switch on silent sign-in**
1. Open **Build → Authentication → Get started**.
2. Under **Sign-in method**, choose **Anonymous**, switch it on and click **Save**.

**3. Create the database and lock it down**
1. Open **Build → Firestore Database → Create database**.
2. Choose the location **europe-west2 (London)**.
3. Choose **Start in production mode**, then **Create**.
4. On the **Rules** tab, replace everything with the contents of `firestore.rules`, then click **Publish**.

**4. Connect the app**
1. Click ⚙️ **Project settings**. Under *Your apps*, click **</>** (Web).
2. Name it `Bagatelle`, leave *Firebase Hosting* unticked, and click **Register app**.
3. Copy each value from the `firebaseConfig` block into `firebase-config.js`, replacing `PASTE-YOUR-API-KEY` and filling the empty quotes. Save the file.

These values are meant to be public. The security rules from step 3 are what protect the scorebook.

---

## Part B: the website (GitHub Pages, user jonnieadamson)

**5. Upload the app**
1. Sign in at https://github.com as **jonnieadamson**.
2. Click **+ → New repository**. Name it exactly `bagatelle`, set it to **Public**, and click **Create repository**.
3. Click **uploading an existing file**. Drag in *everything* in this folder, including the `icons` folder and your edited `firebase-config.js`, then click **Commit changes**.

**6. Switch the website on**
1. Go to **Settings → Pages**.
2. Set Source to **Deploy from a branch**, Branch to **main**, folder to **/ (root)**, then click **Save**.
3. After a minute or two, https://jonnieadamson.github.io/bagatelle/ is live.

**7. Let Firebase trust the website**
1. In Firebase, open **Authentication → Settings → Authorized domains → Add domain**.
2. Add `jonnieadamson.github.io`.

---

## Part C: first night

1. Open the family link on your phone. The "not connected" banner should be gone.
2. **Club → Board keeper → Set keeper PIN.** This is the family PIN for deleting verified scores, resetting forgotten PINs, removing seasons and changing the ball count.
3. **Club → Add a season.** Use the *Christmas & New Year* button, or set your own dates.
4. **Club → Invite on WhatsApp** sends the link to the family group. WhatsApp shows a preview card with the Bagatelle icon.
5. Everyone adds themselves under **Players**, ticking *Junior player* for the youngsters, then puts the app on their home screen:
   - **iPhone:** in Safari, tap Share, then Add to Home Screen.
   - **Android:** in Chrome, tap ⋮, then Add to Home screen or Install app.

The first player of each season is asked how many balls are on the board (16 is suggested). That count stays fixed for the season unless the keeper changes it.

---

## Good to know

- **No signal?** Scores are kept on the phone and sync when the signal returns.
- **Sound effects** are made by the app, so they work offline. On iPhone, the silent switch mutes them. On Android there's also a light buzz. Both switch off in Club.
- **Full screen:** play goes full screen as soon as the first ball is recorded. On iPhone it's truly full screen when opened from the home-screen icon.
- **End of season:** the app announces the champion with a ready-made WhatsApp message and reminds you to download the scores (Club → *Download scores (CSV)*). Keep that file for the family archive.
- **Updating the app:** upload the changed files to the same repository. Phones pick up the new version the next time they open the app with a signal.
- **Board layout:** `board-layout.json` records the pin positions traced from the family board.
- **Privacy:** the link isn't listed on search engines, but anyone who has it can open the app. Share it only in the family WhatsApp group. First names or nicknames are plenty, and no ages or contact details are stored.

## If something's wrong

- **"Not connected" banner:** `firebase-config.js` still says `PASTE-YOUR-API-KEY`.
- **"Turned this phone away" banner:** the rules from step 3 weren't published, or the domain from step 7 is missing.
- **Old version still showing:** close the app fully and reopen it with a signal.
