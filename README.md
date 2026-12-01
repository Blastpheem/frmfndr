# FRMFNDR

Search forms, not feeds. FRMFNDR is a small installable web app for designers. You describe a form, pick aesthetics like Solarpunk, Mid-Century, Parametric or Glossy, and slide between **soft / organic**, **primitive** and **angular**. References come back in a Pinterest-style masonry board.

## Features

- **Describe your form**: free-text search, plus aesthetic chips (Solarpunk, Mid-Century, Parametric, Generative, Glossy, Techy, Soft, Angular, Emotive, Juxtaposed, Brutalist, Bauhaus, Biomorphic, Translucent, Chrome, Minimal).
- **Context**: Product, Furniture, Architecture, Sculpture, Lighting or Vehicle.
- **Form slider**: a live outline morphs from a soft blob through a primitive circle to an angular shard. Its position adds a shape term (organic → curved → geometric → faceted → angular) to the search.
- **Smart broadening**: keyword engines match every word, so when results are thin FRMFNDR drops the weakest modifiers and tells you what it dropped. Turn this off with *Strict match* in settings.
- **Masonry board** with infinite scroll, a lightbox showing credit and licence, "More like this", and a **Saved** board that stays in your browser.
- **Installable** (PWA): install it from Chrome's address bar or the *Install app* button. The app shell works offline.
- Searches can be shared: the URL holds the query, chips, context and slider position.

## Image sources

| Source | Key needed | Notes |
| --- | --- | --- |
| [Openverse](https://openverse.org) | No | Openly licensed images (Flickr, Wikimedia, museums…). Anonymous use is rate-limited. |
| [Unsplash](https://unsplash.com/developers) | Free access key | High-quality photography. Paste the key in ⚙ Settings. |
| [Pexels](https://www.pexels.com/api/) | Free API key | Paste the key in ⚙ Settings. |

Keys are stored in `localStorage` and are sent only to their own service.

## Run locally

There is no build step. Serve the folder over HTTP:

```bash
python3 -m http.server 8080
# open http://localhost:8080
```

## Deploy (GitHub Pages)

Settings → Pages → *Deploy from a branch* → `main` / `(root)`. The app is then live at `https://<user>.github.io/frmfndr/`. Chrome offers to install it from the address bar.

## Structure

```
index.html            app shell
css/style.css         theme: white, hairline outlines, cool greys, cobalt accent
js/app.js             UI, search flow, lightbox, saved board, install prompt
js/vocab.js           aesthetic / context / form-slider vocabulary and query building
js/sources.js         Openverse, Unsplash and Pexels adapters
js/shape.js           morphing outline for the slider
js/masonry.js         shortest-column masonry layout
js/store.js           localStorage helpers
sw.js                 service worker (offline shell, image cache)
manifest.webmanifest  PWA manifest
icons/                app icons
```

To tune results, edit the `q` (keyword) and `long` (natural-language) terms in `js/vocab.js`.
