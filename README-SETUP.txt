WAIFU HUB — DANBOORU ARTWORK FIX

This package keeps the existing 187-character cast and the four games. It replaces the previous artwork downloader, which selected Danbooru's 180x180 preview first and did not verify the returned character tag.

INSTALL
1. Extract this ZIP.
2. Replace the repository's index.html with the included index.html.
3. Replace scripts/build-art.mjs with the included scripts/build-art.mjs.
4. Replace .github/workflows/deploy.yml with the included .github/workflows/deploy.yml.
5. Commit the changes to main. GitHub Actions will rebuild and deploy the site.

ARTWORK SELECTION
- Searches the exact Danbooru character tag with rating:g and order:score.
- Sorts returned posts by score, highest first.
- Verifies that each post actually contains the exact character tag.
- Keeps Danbooru score order, trying the highest-scoring matching post first.
- Downloads Danbooru's larger sample (large_file_url), falling back to the original (file_url).
- Never downloads preview_file_url (the 180x180 thumbnail).
- Saves each file under a unique character-specific filename and maps it by exact tag in the manifest.
- Retries temporary API/CDN failures and records a report of any characters for which no usable matching image could be downloaded.

The site remains at https://feralki.github.io/waifu-hub/.
