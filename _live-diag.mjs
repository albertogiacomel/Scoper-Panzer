// One-shot live diagnostic (deleted after use).
import { chromium } from 'playwright';
import { findEdge } from './scripts/edge.js';

const browser = await chromium.launch({ executablePath: findEdge(), headless: true });
try {
  const page = await browser.newPage();
  page.on('console', message => console.log('console', message.type(), message.text()));
  page.on('pageerror', error => console.log('pageerror', String(error)));
  page.on('response', response => {
    if (response.status() >= 400) console.log('http', response.status(), response.url());
  });
  await page.goto('https://panzer.giacomel.info/', { waitUntil: 'load' });
  await page.waitForTimeout(4000);
  console.log('ready =', await page.evaluate(() => window.__scoperReady));
  console.log('title =', await page.title());
} finally {
  await browser.close();
}
