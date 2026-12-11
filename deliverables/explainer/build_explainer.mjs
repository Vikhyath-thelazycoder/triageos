// Renders explainer.html to deliverables/TriageOS_Explainer.pdf with the project's Playwright.
// Run: node deliverables/explainer/build_explainer.mjs   (needs web/ dependencies installed)
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, '../../web/package.json'));
const { chromium } = require('playwright');

const out = path.join(here, '../TriageOS_Explainer.pdf');
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(pathToFileURL(path.join(here, 'explainer.html')).href, { waitUntil: 'load' });
await page.pdf({
  path: out, format: 'A4', printBackground: true, preferCSSPageSize: true,
  displayHeaderFooter: true, headerTemplate: '<span></span>',
  footerTemplate: '<div style="font-size:8px;width:100%;text-align:center;color:#888">TriageOS explainer · <span class="pageNumber"></span> / <span class="totalPages"></span></div>',
});
await browser.close();
console.log('wrote', path.relative(process.cwd(), out));
