# Gacha timeline

One table of current and upcoming events for Genshin Impact, Blue Archive (Global) and Arknights: Endfield.
GitHub refreshes the data four times a day and hosts the page for free.

## Put it online (about 5 minutes)

1. On GitHub, create a new **public** repository. Leave it empty.
2. Open **Settings > Pages** and set **Source** to **GitHub Actions**.
3. Upload the contents of this folder to the `main` branch. The `.github` folder must go too. It is hidden
   on Mac: press Cmd+Shift+. in Finder to show it.
4. Open the **Actions** tab. When "Update timeline" turns green, your site is at
   `https://YOUR-NAME.github.io/YOUR-REPO/`.

If the first run failed because Pages was not switched on yet, do step 2 and press **Re-run jobs**.
To refresh by hand, open **Actions > Update timeline > Run workflow**.

## Where the data comes from

| Game | Source | How |
|---|---|---|
| Genshin Impact | [Paimon.moe](https://paimon.moe/timeline) | its open-source data file on GitHub |
| Blue Archive | [ba.joexyz.online](https://ba.joexyz.online/global/roadmap) | its public API |
| Endfield | [Endfield Tools](https://endfieldtools.dev/events/) | labels on the events page |

If a source fails, the page keeps its last good data and says so. Endfield is the likeliest to break,
because it has no API. To fix it, edit `parseEndfield` in `scripts/update.mjs`.

The page splits events into "Banners", "Game events" and "Outside the game". The last group is picked by the `OUTSIDE` word list
in `scripts/update.mjs`. Add words there if something lands in the wrong group.

## Run it on your computer

    node scripts/update.mjs
    npx serve docs
