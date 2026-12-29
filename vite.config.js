import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// `npm run phone` serves over https on the local network: phones only allow
// the microphone on a secure page, so plain http would lose voice entry.
export default defineConfig(({ mode }) => ({
  plugins: mode === 'phone' ? [basicSsl()] : [],
  server: { port: mode === 'phone' ? 3101 : 3100, strictPort: true },
}));
