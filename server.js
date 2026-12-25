import express from 'express';
import { fileURLToPath } from 'node:url';

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': `frame-ancestors '${req.path === '/help.html' ? 'self' : 'none'}'; base-uri 'none'`,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  next();
});
app.use(express.static(fileURLToPath(new URL('./public', import.meta.url))));

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`http://localhost:${port}`));
