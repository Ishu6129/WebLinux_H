# browser-linux

A browser-based shell simulator with its own parser and virtual filesystem. Built with AI help.

    npm install
    npm start          # http://localhost:3000
    npm test
    npm run guide      # rebuilds public/help.html

Command guide: the "Command guide" button, or /help.html.

## Hosting
The app is static: only the `public/` folder is needed.

- GitHub Pages: push to `main`, then set Settings > Pages > Source to "GitHub Actions". Pages ignores `_headers`.
- Netlify or Cloudflare Pages: publish directory `public`, no build command.
- Node host: build `npm install`, start `npm start`.

Each visitor's files stay in their own browser and are not transferable between browsers or site domains.
