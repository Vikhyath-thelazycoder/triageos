// TriageOS gateway: REST + SSE over the C engine and shell classifier (P4).
// env: PORT, PUBLIC_DIR, DATA_DIR, ADMIN_PIN, TRUST_PROXY=1 (behind Render), SCENARIO_SCALE
import { fileURLToPath } from 'node:url';
import { createApp } from './lib/app.js';

const PORT = Number(process.env.PORT) || 10000;
const app = createApp({ publicDir: process.env.PUBLIC_DIR || undefined });
export const server = app.server;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  app.start();
  server.listen(PORT, () => console.log(`gateway: listening on :${PORT}${process.env.ADMIN_PIN ? '' : ' (ADMIN_PIN not set: live-room director controls disabled)'}`));
  for (const sig of ['SIGTERM', 'SIGINT']) {
    process.on(sig, () => {
      app.stop();
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 2000).unref();   // open SSE streams must not hold us up
    });
  }
}
