# FRMFNDR

Search forms, not feeds. FRMFNDR is an installable web app for industrial and product designers. It searches a **curated library** of design blogs, grouped into Product & ID, CMF, Automotive, Interiors & Architecture and Biomimicry & Computational. You describe a form, add aesthetics like Parametric, Glossy or Mid-Century, and slide between **soft / organic**, **primitive** and **angular**.

Live: https://blastpheem.github.io/frmfndr/

## How it works

```
data/sources.json  ──►  GitHub Action (daily)  ──►  data/index.json  ──►  app searches it in the browser
 curated blogs,          scripts/build-index.mjs      the library
 tags, IG accounts       Tumblr API (+ Instagram)
```

- **Museum catalogs:** Cooper Hewitt (Smithsonian Design Museum), the V&A and the Art Institute of Chicago are searched once a month with each category's `catalogTerms` (e.g. chair, lamp, radio). Only three-dimensional objects are kept, and each result shows its museum licence.
- **Curated, predictable:** results come only from the sources you list in `data/sources.json`. You get no random web images.
- **Fast:** the whole library loads once and is searched locally. Searching never calls an API, and no keys are exposed in the browser.
- **Visual ranking (default):** the daily job runs every image through CLIP (an image-and-text model) and stores a visual fingerprint per image. Searches rank by how images *look*: your typed description, the aesthetic chips and the form slider are each compared with every image, and memes, screenshots and selfies are pushed down. *More like this* finds visually similar images. Free-text queries load CLIP's text half in the browser (~65 MB, once, cached).
- **Keyword ranking:** the *Keyword* switch above the results ranks by tags and captions instead, which is useful for comparing the two.
- **Optional open web:** Settings → *Also search the open web* adds Openverse results after the library.

## One-time setup

### 1. Turn on GitHub Pages
Repo **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)` → Save.**

### 2. Get a Tumblr API key (free, about 2 minutes)
1. Sign in to Tumblr and open https://www.tumblr.com/oauth/apps → **Register application**.
2. Fill in any name (e.g. FRMFNDR), a description, website `https://blastpheem.github.io/frmfndr/`, a default callback URL (same URL), and your email.
3. Copy the **OAuth Consumer Key**. That is your API key. You don't need the secret.

### 3. Add the key to the repo
Repo **Settings → Secrets and variables → Actions → New repository secret**
- Name: `TUMBLR_API_KEY`
- Value: the consumer key

### 4. Build the library
Repo **Actions → Refresh library → Run workflow**. The first run takes a few minutes. After that it runs daily and only fetches new posts.

### Optional: Instagram
Meta has no public feed API. The official route is the **Business Discovery API**, which lets *your* Instagram professional account read other professional accounts' recent posts. You need:
1. An Instagram **Business or Creator** account linked to a **Facebook Page**.
2. A Meta developer app (https://developers.facebook.com/apps) with the *Instagram API with Facebook Login* product and the `instagram_basic` and `pages_show_list` permissions.
3. A **long-lived user access token** and your **Instagram user ID** (Graph API Explorer: `me/accounts` → page → `instagram_business_account`).

Add them as repo secrets `IG_ACCESS_TOKEN` and `IG_USER_ID`. The next refresh then pulls the Instagram accounts listed in `data/sources.json`. Instagram image links expire, so Instagram posts are fully refreshed on every run. Long-lived tokens last about 60 days, so renew yours before it expires.

## Editing sources

Open `data/sources.json`. Each group has:
- `tumblr`: blog names (the part after `tumblr.com/`)
- `tags`: Tumblr-wide tag feeds (e.g. `"car design"`). These are broader, so keep them specific.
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
index.html                       app shell
css/style.css                    theme: white, hairline outlines, cool greys, cobalt accent
js/app.js                        UI, search flow, lightbox, saved board, install prompt
js/library.js                    loads data/index.json and ranks results
js/vocab.js                      aesthetic chips + form-slider vocabulary
js/sources.js                    optional Openverse (open web) search
js/shape.js · js/masonry.js      slider outline morph · masonry layout
js/store.js                      localStorage helpers
data/sources.json                curated sources (edit me)
data/index.json                  the library (generated)
data/vectors.bin · vectors.json  CLIP image fingerprints (generated)
data/anchors.json                CLIP text fingerprints for chips, slider, quality filter (generated)
scripts/embed.mjs                fingerprint builder (runs after build-index)
js/visual.js                     visual ranking + in-browser CLIP text model
scripts/build-index.mjs          library builder
.github/workflows/refresh-library.yml   daily refresh
sw.js · manifest.webmanifest · icons/   installable app (PWA)
```

Images belong to their creators. FRMFNDR links every result back to its original post.
