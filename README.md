# Stamp'em

Coming-soon page for Stamp'em, the Vienna tourist stamp passport. Served by GitHub Pages at https://stampem.acreative.at (a GoDaddy CNAME to kozzam.github.io).

Static files only: `index.html` (EN), `de/index.html` (DE), `impressum.html` (Impressum and privacy policy), with shared `site.css` and `site.js`. A copy change has to be made in both language pages. The "notify me" form posts to the URL in its `data-endpoint` attribute; while that is empty it opens an email to stampem@acreative.at.

Guides (English only) live in `guides/<slug>/index.html`. Prices, market hours and dates in them need a yearly check; add each new guide to `sitemap.xml` and to the guides list on both homepages.
