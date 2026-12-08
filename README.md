# FRMFNDR

Search forms, not feeds. FRMFNDR is an installable web app for industrial and product designers. It searches a **curated library** of design blogs, grouped into Product & ID, CMF, Automotive, Interiors & Architecture, Biomimicry & Computational and Branding & Identity. You describe a form, add aesthetics like Parametric, Glossy, Mid-Century or Branding & Logo, and slide between **soft / organic**, **primitive** and **angular**.

Live: https://blastpheem.github.io/frmfndr/

## How it works

```
data/sources.json ──► "Build and deploy" workflow (daily + on every push) ──► GitHub Pages
 blogs, tags,          1. restore the library from the live site (data/build/)
 museums, Commons,     2. pull new posts, museum objects, feed items   (scripts/build-index.mjs)
 feeds, IG             3. fingerprint new images with CLIP            (scripts/embed.mjs)
                       4. build the compact map + detail chunks       (scripts/build-map.mjs)
                       5. publish app + data together
```

- **Curated, predictable:** results come from the sources in `data/sources.json`: Tumblr blogs and tags, design publication feeds (Dezeen and its topic feeds such as product design, materials, 3D printing, cars, lighting and seating; designboom, Yanko Design, Design Milk, Core77, Leibal, Sight Unseen, Gessato, DesignWanted, Minimalissimo, Yatzer, Yellowtrace, Formtrends, Parametric Architecture; for branding: Identity Designed, BP&O, The Dieline, Abduzeedo, Mindsparkle Mag, Yanko's packaging feed and Dezeen's branding, logos, packaging, graphics and typography feeds), and the collections of Cooper Hewitt, the V&A, the Art Institute of Chicago, The Met and Wikimedia Commons, limited to objects made from 1920 on (`catalogs.minYear`). None needs a key except Tumblr. WordPress feeds are read back through their archives (`?paged=N`, `feedPagesPerRun` pages a day up to `feedDepth`), feeds without pictures use each article's share image, and Tumblr tags backfill up to `tagDepth`. `scripts/feed-probe.mjs` (workflow "Feed probe") checks whether a candidate feed works before you add it.
- **The map:** the browser downloads one compact summary of the whole library once (compressed visual fingerprints, exact chip/slider scores, a word index), cached until the library changes. Every search ranks all items in one pass, however many subjects it mixes.
- **Exact re-check:** the top 150 matches are re-scored with full-precision fingerprints, so the compression doesn't change what you see first.
- **Details per page:** titles, image links and credits load for the results you're about to see, from small chunk files grouped by visual similarity.
- **Live long tail:** when you type a search, Wikimedia Commons, The Met and the Art Institute of Chicago are also asked live, and their results are added *below* the library results. Nothing already on screen is ever reshuffled.
- **No data in git:** the library is published with the site and restored from it on the next run, so the repo stays small.
- **Visual ranking (default)** compares your description, the aesthetic chips and the form slider with every image; **Keyword** ranks by tags and captions. Memes, screenshots and selfies are pushed down.
- **Aesthetic chips are tags, not hints.** Each build trains a small classifier per chip on the image fingerprints, using posts whose own tags or captions name the aesthetic as examples (no single blog may supply more than 15% of them) plus written descriptions of what the chip looks like and what it's commonly confused with. Each chip tags at most ~3% of the library (Glossy ~1%, Emotive and Juxtaposed less), no source may fill more than 20% of a chip, and near-identical catalog records count at most twice. Picking chips shows only images carrying **every** selected chip, ranked by how strongly they match. `scripts/chip-audit.mjs` (workflow "Chip audit") prints sample results per chip for review.

## Keeping it work-appropriate

Every build screens the whole library; anything removed never reaches the app.

1. **Words:** titles, captions and tags are checked against `js/safety.js`. Unambiguous words remove an item; ambiguous ones ("nude" is also a colour, "naked" can mean unfinished wood) only send it for a visual check.
2. **CLIP check:** every image is compared with "unsafe" and "safe" descriptions. Images that look suspicious go to the classifier; strongly graphic ones (gore, violence, drugs) are removed.
3. **NSFW classifier:** [AdamCodd/vit-base-nsfw-detector](https://huggingface.co/AdamCodd/vit-base-nsfw-detector) checks the suspicious images. If a source has many flagged images, *all* its images are checked with a lower cutoff. Verdicts are remembered, so each image is checked once.
4. **Manual lists:** `data/moderation.json` — add an item's ID (shown in the image details) to `block` to remove it, or to `allow` to restore something removed by mistake. `blockSources` drops a whole blog, museum or tag feed. Saving the file republishes the site.
5. **At search time:** live results (Commons, museums, open web) are screened by words and Commons categories, explicit searches skip live results, and anyone can **Hide this image** from its details (kept in their browser; undo in Settings).

The build log (Actions → Build and deploy → "Build library map") lists what was left out and the closest calls that were kept.

## One-time setup

### 1. Turn on GitHub Pages
Repo **Settings → Pages → Build and deployment → Source: GitHub Actions.**

### 2. Get a Tumblr API key (free, about 2 minutes)
1. Sign in to Tumblr and open https://www.tumblr.com/oauth/apps → **Register application**.
2. Fill in any name (e.g. FRMFNDR), a description, website `https://blastpheem.github.io/frmfndr/`, a default callback URL (same URL), and your email.
3. Copy the **OAuth Consumer Key**. That is your API key. You don't need the secret.

### 3. Add the key to the repo
Repo **Settings → Secrets and variables → Actions → New repository secret**
- Name: `TUMBLR_API_KEY`
- Value: the consumer key

### 4. Build the library
Repo **Actions → Build and deploy → Run workflow**. The first run takes a while (every image is fingerprinted). After that it runs daily, fetches only new items, and keeps going deeper into each blog's archive within Tumblr's limits.

### Optional: Instagram
Meta has no public feed API. The official route is the **Business Discovery API**, which lets *your* Instagram professional account read other professional accounts' recent posts. You need:
1. An Instagram **Business or Creator** account linked to a **Facebook Page**.
2. A Meta developer app (https://developers.facebook.com/apps) with the *Instagram API with Facebook Login* product and the `instagram_basic` and `pages_show_list` permissions.
3. A **long-lived user access token** and your **Instagram user ID** (Graph API Explorer: `me/accounts` → page → `instagram_business_account`).

Add them as repo secrets `IG_ACCESS_TOKEN` and `IG_USER_ID`. The next refresh then pulls the Instagram accounts listed in `data/sources.json`. Instagram image links expire, so Instagram posts are fully refreshed on every run. Long-lived tokens last about 60 days, so renew yours before it expires.

## Editing sources

Open `data/sources.json`. Each group has:
- `tumblr`: blog names (the part after `tumblr.com/`)
- `tags`: Tumblr-wide tag feeds (e.g. `"car design"`). These are broader, so keep them specific. Tags also teach the aesthetic chips what each aesthetic looks like.
- `feeds`: `{id, name, url, home}`; add `"paged": false` for feeds that can't page back.
- `instagram`: usernames, used only when Instagram is connected
- `catalogTerms`: words searched in the museum catalogs (`catalogs` at the bottom switches museums on/off and sets how many objects per term)

Saving the file on `main` triggers a refresh. `depth` is how many recent posts are kept per blog.

Blogs checked in Dec 2026: of the originally proposed list, `design-is-fine`, `industrialdesign`, `colorcollective`, `carsthatnevermadeitetc` and `carbodydesign` no longer exist or are empty, so active replacements were used.

## Run locally

```bash
python3 -m http.server 8080            # app at http://localhost:8080
TUMBLR_API_KEY=xxx node scripts/build-index.mjs   # rebuild the library locally (Node 18+)
npm ci --onnxruntime-node-install-cuda=skip && node scripts/embed.mjs   # add visual fingerprints
```

## Structure

```
index.html · css/style.css           app shell and theme
js/app.js                            UI, search flow, lightbox, saved board, install prompt
js/map.js                            loads the library map, ranks, re-checks, fetches details per page
js/live.js                           live long-tail search (Commons, The Met, Art Institute, optional Openverse)
js/visual.js                         in-browser CLIP text model
js/vocab.js · js/library.js          chip/slider vocabulary, word normalising
js/organic.js · js/masonry.js        organic result order, masonry layout
js/shape.js · js/store.js            slider outline, local storage
data/sources.json                    curated sources (edit me)
scripts/build-index.mjs              collects posts, objects and feed items
scripts/catalogs.mjs · feeds.mjs     museum/Commons connectors, feed reader
scripts/embed.mjs                    CLIP fingerprints for new images
scripts/build-map.mjs                compact map + detail chunks for the app
scripts/restore-state.mjs            restores the library from the live site before a build
.github/workflows/build-deploy.yml   daily refresh + publish
sw.js · manifest.webmanifest · icons/   installable app (PWA)
```

Images belong to their creators. FRMFNDR links every result back to its original post.
