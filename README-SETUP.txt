WAIFU HUB — ARTWORK FIX

This keeps the existing 187-character cast and all four games. It fixes image loading by downloading Danbooru thumbnails during the GitHub Actions build and serving them from the GitHub Pages site itself. The browser no longer hotlinks Danbooru's CDN.

INSTALL
1. Extract this ZIP.
2. Replace the repository's index.html with the included index.html.
3. Add the included scripts folder and .github/workflows/deploy.yml.
4. In GitHub, open repository Settings → Pages.
5. Set Build and deployment → Source to GitHub Actions.
6. Push the files to the main branch. The workflow should run automatically. You can also start it from the Actions tab using Run workflow.

The deployed address remains https://feralki.github.io/waifu-hub/.

ARTWORK
- Searches Danbooru using the existing character tags.
- Downloads the top-scored general-rated (rating:g) thumbnail for each character when available.
- Serves the downloaded thumbnails locally from GitHub Pages.
- Clicking an image opens its original Danbooru post.
- If a character has no usable general-rated image, that character remains playable with an initials placeholder.

The Sex / Marry / Kill game uses an adult-character subset; the full cast remains available in the other games.
