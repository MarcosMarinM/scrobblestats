# ScrobbleStats

A web app that turns a Last.fm scrobble CSV into Spotify Wrapped style listening stats.
The CSV is processed in your browser and never uploaded. Track durations can be looked up from
Deezer when you ask for them.

## What makes it different

1. **Features are shared between artists.** A scrobble of "Title (feat. Pepito)" by Mariita
   counts for **both Mariita and Pepito**. The overall total is **not** duplicated: each play
   counts once as a total and once for each credited artist in the rankings. You can **switch the
   automatic attribution off** and **correct it by hand** (see below).
2. **Minutes listened**, from track durations looked up on demand. Only the top tracks you choose
   are looked up; the rest is estimated from the artist average or the overall average.

## Usage

Just open `index.html` in your browser. **No server is needed**, because the app uses plain
scripts, so it works over `file://` too.

You can also serve it over HTTP if you prefer:

```bash
python3 -m http.server 8000
```

Then drop your CSV onto the upload area, or click to choose a file.

## Controls

After a CSV is loaded these controls appear, and the results are recalculated whenever you change
them:

- **Attribute features automatically**: turns the feature detection on or off. When it is off,
  only the main artist counts.
- **Consolidate singles into albums**: when a track is out both as a single and on an album, all
  of its plays are counted under the album, so the single does not appear separately in the album
  ranking. Plays with an empty album and plays tagged with the placeholder "Album" are recovered
  the same way when the track has a real album, including plays on multi-artist compilations.
  Editions of the same album (for example "X" and "X (Deluxe)") are counted together and marked
  with the number of versions. Releases with a single track are hidden from the album ranking
  altogether, and releases with no real name, the placeholder "Album" or multi-artist compilations
  are never used as the destination.
- **Time range**: a single picker with *All time*, every *calendar year*, every *Spotify year*
  (December to November), a *specific month* (a native month picker) and a *custom range* with two
  dates.
- **Feature plays in rankings**: *Combined with main plays* (features are included in the totals but
  are not marked), *Shown separately* (the bars are split into a main artist part and a feature
  part) or *Hidden* (only main artist plays count in the ranking, and the features card is hidden).
- **Credit an artist by hand**: pick a track from your data (type and pick from the list) and the
  artist that should count for it too (choose from the list or type a new one). These
  relationships are always applied, and are saved in `localStorage` along with the feature toggle.
- **Unify two artists**: when the same act is scrobbled under two different names (for example
  "Lara" and "Lara Ivanova"), pick both and their plays are counted together under the second
  name. The list of merges is saved with the rest of your settings and is included in the config
  file.
- **Config file**: *Export config* downloads the manual relationships as
  `scrobblestats-feats.json`, and *Load config* reads one back and merges it with what you already
  have. Use it to keep the same manual feats across browsers or machines without re-entering them.

The feature markers recognised are `feat`, `featuring`, `ft`, `with` and `f/` wherever they appear
in a bracket, plus `con` and `y` when the bracket starts with them. `prod. by` and other credits
are not treated as features. After the marker, several featured names can be split with `,` `;`
`&` `y` `vs` or `|`.

## Results

The results are split into tabs (Overview, Artists, Tracks, Albums, Features, Time) instead of one
long page. The rankings show 25 rows per page and you can page through the whole list.

Each track row shows every artist the track is credited to, not just the artist written in the CSV:
main artists, features detected in the title or the artist field, relationships you added by hand
and artists you unified. "Diss Gacha feat. Low-Red" and "A & B" read as "Diss Gacha, Low-Red" and
"A, B".

The Overview tab also has a **Minutes listened** card. Choose how many top tracks to look up,
press the button, and the card shows the total time with how much of it comes from real durations.
The rest is estimated, as described under *Minutes listened* below.

**Rank artists, tracks and albums by** either scrobbles or minutes listened. The time rankings use
the same lists and the same lookups: each row shows the metric you chose as its bar and the other
one underneath, so "3 h 12 min / 84 plays" is visible at once. Rows for artists, tracks and albums
follow the switch, and the share image does too, with its title saying "by time" and its footer
carrying both totals.

**Create share image** turns the current view into a story sized poster (1080 by 1920) that you can
save as a PNG and post. You choose what it shows (Overview, Top artists, Top tracks, Top albums,
Artists and tracks, or Albums and artists), how many items (5, 10, 15, 20 or 25), the range (this
range or all time) and the style. Paper, Ink and Red use the editorial layouts described below.
Wrapped and Wrapped light use a different composition modelled on the year end cards: a cover with
your top artist, your top track or your top album, a ranking of ten rows in large type, and a
compact strip of figures with scrobbles, minutes listened, artists, tracks and days with music. The
Artist, Track and Album cards each get a single full width column; "Artists and tracks" and
"Albums and artists" keep two columns of ten. Every row shows both figures, plays and minutes, and
a track row puts its artist underneath in grey. Artwork appears only on the cover at the top, never
next to the first row. There are no genres to use, so the cover leads with whichever list the card
is about. Track entries carry their artists there too: the credit sits under the title when the row
has room for it, and joins the title as "Title by Artist" when it does not. The image is drawn on a
canvas in your browser, so it works the same offline and nothing is uploaded.

## CSV format

It accepts the usual export from [lastfmstats.com](https://lastfmstats.com) and similar files:

```
uts,utc_time,artist,artist_mbid,album,album_mbid,track,track_mbid
"1788273431","01 Sep 2026, 14:37","Angelina Mango","","Voglia di Vivere","","Vita morte e miracoli",""
```

- The date is read from `uts` (epoch) or from an ISO date. The delimiter (`;` `,` `\t` `|`) and the
  columns are detected automatically, with header aliases in several languages.
- At minimum it needs **artist**, **track** and, optionally, **date**.

## Structure

```
index.html             Page structure (upload area, controls and results)
styles.css             Styles
js/text.js             Text normalisation (comparison keys, feature stripping, title parts)
js/csv.js              CSV parsing, column and date detection
js/artists.js          Artist attribution (main artists, features and manual extras)
js/durations.js        Track durations: Deezer lookup over JSONP and the local cache
js/stats.js            Wrapped style aggregations
js/share.js            Share image: 1080 by 1920 canvas card and options dialog
js/app.js              UI: file loading, controls and rendering
test/fixtures/mini.csv Small CSV with feature cases for manual testing
```

It is vanilla JS with no dependencies and no build step. The modules are **plain scripts** that
share the `window.SS` namespace, loaded in order from `index.html`. The logic is inspired by the
**Last.fm Lens** cleanup engine (`engine.js`), which is kept out of the repository.

## Deploying to GitHub Pages

1. Push the project to the `main` branch.
2. On GitHub: **Settings, Pages, Build and deployment, Deploy from a branch**, then choose the
   `main` branch and the `/ (root)` folder.
3. The app will be available at `https://<user>.github.io/scrobblestats/`.

## Minutes listened

Durations are looked up on demand from the Overview tab. The number of top tracks is configurable,
30 by default, and applies to the period selected at that moment.

- Only the tracks ranked up to that number are looked up, one request at a time with a short pause.
  A lookup sends only the track title and artist to Deezer, and only when you press the button.
- Durations are cached in `localStorage`, so changing the period or reloading the page does not
  query them again.
- Every other play is estimated. A track uses the average duration of its artist when that artist
  has more than three tracks among the looked up set; otherwise it uses the average of every
  looked up track.
- The card shows how much of the total comes from real durations and how much is estimated.
- Minutes are kept per artist, track and album, so the rankings can switch to time without a new
  lookup. A play credited to several artists counts its minutes for each of them, the same way it
  counts for each of them in the play rankings.

Deezer does not send CORS headers, so requests use JSONP: a script tag with a callback, which also
works over `file://` and needs no key.

## Cover art

The Wrapped styles can show real artwork on the cover: the top artist, the top track's release or
the top album, depending on the card. Press **Look up covers** in the Minutes card.

- The cover leads with your top artist, your top track or your top album, whichever the image is
  about. Track and album cards use the release cover, artist cards use the artist photo.
- Artist photos and album covers both come from Deezer.
- A track's cover is looked up on its own, whether or not its duration was measured already, so
  a cached duration never blocks the artwork. The single's cover is used when Deezer has a release
  named after the track, so a song heard from a compilation still carries its own artwork. The
  track search alone is not enough: a song released as a single is often only listed inside its
  album there, so the album search is used to find the release and its record type. Remixes, live
  takes and covers are skipped, since their artwork is not the one being listened to.
- Album rows show the artist under the album name, and track rows do the same.
- Some names are pinned to one exact record, because Deezer files several artists under the same
  name. `Angie` resolves to the Italian artist (`272463892`), and her picture is pinned to one
  image URL rather than Deezer's. The list is `ARTIST_OVERRIDES` in `js/durations.js`; a `photo`
  field on an entry wins over anything looked up.
- Only the image URL is cached in `localStorage`, never the bytes.
- Images are loaded with `crossOrigin`, and both sources allow it: Deezer's CDN and Spotify's send
  `access-control-allow-origin: *`, so the canvas is not tainted and the PNG can still be exported.
- When an image cannot be found or loaded, the cover falls back to the flat colour block with the
  decorative shapes, so the card always renders.
