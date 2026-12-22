// Renders the app icons in public/icons from the logo mark (run: node scripts/make-icons.mjs).
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const mark = (pad, radius) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <rect width="100" height="100" rx="${radius}" fill="#18181b"/>
  <g transform="translate(${pad} ${pad}) scale(${(100 - 2 * pad) / 24})" fill="none" stroke="#ffffff" stroke-width="2" stroke-linejoin="round">
    <rect x="4" y="4" width="8" height="8" rx="2"/>
    <rect x="10" y="10" width="10" height="10" rx="2.5"/>
  </g>
</svg>`;

const out = new URL("../public/icons/", import.meta.url);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
// "any" icons: rounded tile like the header mark. Maskable: full bleed, art inside the 80% safe zone.
const jobs = [
  { file: "icon-192.png", size: 192, svg: mark(18, 22) },
  { file: "icon-512.png", size: 512, svg: mark(18, 22) },
  { file: "icon-maskable-512.png", size: 512, svg: mark(26, 0) },
  { file: "apple-touch-icon.png", size: 180, svg: mark(20, 0) },
];
for (const j of jobs) {
  await page.setViewportSize({ width: j.size, height: j.size });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:100vw;height:100vh}</style>${j.svg}`);
  await page.screenshot({ path: new URL(j.file, out).pathname, omitBackground: true });
}
await browser.close();
