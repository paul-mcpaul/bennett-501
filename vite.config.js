import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { appendFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// Phones have no console to look at, so `npm run phone` collects what the
// microphone did in voice.log on this computer. Never part of the built site.
const voiceLog = () => ({
  name: 'darts-voice-log',
  configureServer(server) {
    server.middlewares.use('/__voice-log', (req, res) => {
      let body = '';
      req.on('data', (chunk) => { if (body.length < 4000) body += chunk; });
      req.on('end', async () => {
        if (req.method === 'POST') await appendFile(fileURLToPath(new URL('./voice.log', import.meta.url)), `${body.slice(0, 4000).replace(/[^\x20-\x7e]/g, '?')}\n`).catch(() => {});
        res.statusCode = 204;
        res.end();
      });
    });
  },
});

// `npm run phone` serves over https on the local network: phones only allow
// the microphone on a secure page, so plain http would lose voice entry.
export default defineConfig(({ mode }) => ({
  base: './', // works at any address, including GitHub Pages' /frankies-501/
  plugins: mode === 'phone' ? [basicSsl(), voiceLog()] : [],
  server: { port: mode === 'phone' ? 3101 : 3100, strictPort: true },
}));
