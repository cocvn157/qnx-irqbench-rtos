import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = process.cwd();
const DIST_DIR = resolve(ROOT, 'dist');
const DEMO_DIR = resolve(ROOT, 'demo');
const RAW_VIDEO_DIR = resolve(DEMO_DIR, 'raw_video');
const SCREENSHOT_PATH = resolve(DEMO_DIR, 'screenshot.png');
const OUTPUT_MP4 = resolve(DEMO_DIR, 'qnx-irqbench-demo.mp4');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json; charset=utf-8'
};

function startStaticServer(rootDir) {
  return new Promise((resolveServer) => {
    const server = createServer((req, res) => {
      const cleanUrl = (req.url || '/').split('?')[0];
      let filePath = join(rootDir, cleanUrl === '/' ? 'index.html' : cleanUrl);
      if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
        filePath = join(rootDir, 'index.html');
      }
      const ext = extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      res.end(readFileSync(filePath));
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolveServer({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function assertNoOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth
  }));
  if (metrics.scrollWidth > metrics.innerWidth) {
    throw new Error(
      `Horizontal overflow on ${label}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`
    );
  }
  return metrics;
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  if (!existsSync(DIST_DIR)) {
    throw new Error('dist/ not found. Run npm.cmd run build first.');
  }
  mkdirSync(DEMO_DIR, { recursive: true });
  rmSync(RAW_VIDEO_DIR, { recursive: true, force: true });
  mkdirSync(RAW_VIDEO_DIR, { recursive: true });

  const { server, url } = await startStaticServer(DIST_DIR);
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu-sandbox']
  });

  const consoleErrors = [];
  const pageErrors = [];

  try {
    // 1. Desktop 1280x720 QA + Crisp Screenshot
    console.log('[QA] Checking Desktop 1280x720 across #workbench, #codelab, #target...');
    const deskCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
    const deskPage = await deskCtx.newPage();
    deskPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`desktop: ${msg.text()}`);
    });
    deskPage.on('pageerror', (err) => pageErrors.push(`desktop: ${err.message}`));

    await deskPage.goto(`${url}/#workbench`, { waitUntil: 'networkidle' });
    await deskPage.evaluate(() => document.fonts.ready);
    await sleep(300);
    await assertNoOverflow(deskPage, 'desktop #workbench');
    await deskPage.screenshot({ path: SCREENSHOT_PATH, fullPage: false });
    console.log(`[QA] Captured ${SCREENSHOT_PATH}`);

    await deskPage.goto(`${url}/#codelab`, { waitUntil: 'networkidle' });
    await sleep(250);
    await assertNoOverflow(deskPage, 'desktop #codelab');

    await deskPage.goto(`${url}/#target`, { waitUntil: 'networkidle' });
    await sleep(250);
    await assertNoOverflow(deskPage, 'desktop #target');
    await deskCtx.close();

    // 2. Mobile 390x844 QA
    console.log('[QA] Checking Mobile 390x844 across #workbench, #codelab, #target...');
    const mobCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const mobPage = await mobCtx.newPage();
    mobPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`mobile: ${msg.text()}`);
    });
    mobPage.on('pageerror', (err) => pageErrors.push(`mobile: ${err.message}`));

    for (const hash of ['#workbench', '#codelab', '#target']) {
      await mobPage.goto(`${url}/${hash}`, { waitUntil: 'networkidle' });
      await mobPage.evaluate(() => document.fonts.ready);
      await sleep(250);
      await assertNoOverflow(mobPage, `mobile ${hash}`);
    }
    await mobCtx.close();

    if (consoleErrors.length > 0 || pageErrors.length > 0) {
      throw new Error(
        `Browser errors detected!\nConsole: ${consoleErrors.join('; ')}\nPage: ${pageErrors.join('; ')}`
      );
    }
    console.log('[QA] Desktop 1280x720 & Mobile 390x844 PASSED (0 console errors, 0 page errors, 0 overflow).');

    // 3. Record 24-second HD 1280x720 Demo Walkthrough Video
    console.log('[REC] Recording ~24s 1280x720 walkthrough...');
    const recCtx = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      recordVideo: { dir: RAW_VIDEO_DIR, size: { width: 1280, height: 720 } }
    });
    const page = await recCtx.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`rec: ${msg.text()}`);
    });
    page.on('pageerror', (err) => pageErrors.push(`rec: ${err.message}`));

    // Scene 1 (0-5s): Workbench — Runaway Flood APS vs FIFO Isolation
    await page.goto(`${url}/#workbench`, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    await sleep(2200);

    // Smooth scroll to reveal APS 100ms Gantt + Audit Table
    await page.evaluate(() => window.scrollTo({ top: 340, behavior: 'smooth' }));
    await sleep(2200);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
    await sleep(1100);

    // Scene 2 (5.5-8.5s): Switch to Nominal 10 kHz + toggle SIGEV_INTR
    await page.getByRole('button', { name: /Nominal 10 kHz/i }).click();
    await sleep(1400);
    await page.getByRole('button', { name: 'SIGEV_INTR' }).click();
    await sleep(1400);

    // Scene 3 (8.5-14s): DMA Bankruptcy + Switch CANCEL_BUDGET -> REBOOT Watchdog Arrest
    await page.getByRole('button', { name: /DMA bankruptcy/i }).click();
    await sleep(1500);
    await page.evaluate(() => window.scrollTo({ top: 320, behavior: 'smooth' }));
    await sleep(1400);
    await page.getByRole('button', { name: 'Reboot' }).click();
    await sleep(2300);

    // Scene 4 (14-19s): Interactive 5-Module #codelab
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.getByRole('button', { name: /Codelab/i }).click();
    await sleep(1400);
    await page.getByRole('button', { name: /Adaptive Partitioning Scheduler/i }).click();
    await sleep(1300);
    await page.evaluate(() => window.scrollTo({ top: 460, behavior: 'smooth' }));
    await sleep(1100);
    // Select the correct quiz option in Module 3
    await page.getByRole('button', { name: /work-conserving/i }).click();
    await sleep(1600);

    // Scene 5 (19-24s): Authentic QNX 8.0 C11 Target Source (#target)
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.getByRole('button', { name: /Target C11/i }).click();
    await sleep(1300);
    await page.getByRole('button', { name: 'SchedCtl(SCHED_APS_*)' }).click();
    await sleep(1400);
    await page.getByRole('button', { name: 'InterruptAttachEvent' }).click();
    await sleep(1300);
    await page.getByRole('tab', { name: 'qnx_irqbench.h' }).click();
    await sleep(1300);

    // Finale: return to Workbench Runaway Flood for clean closing frame
    await page.getByRole('button', { name: /Workbench/i }).click();
    await page.locator('.scenario-btn', { hasText: 'Runaway flood' }).click();
    await sleep(1500);

    const videoPath = await page.video().path();
    await recCtx.close();

    if (consoleErrors.length > 0 || pageErrors.length > 0) {
      throw new Error(`Recording errors: ${consoleErrors.join('; ')} ${pageErrors.join('; ')}`);
    }

    console.log(`[REC] Transcoding ${videoPath} -> ${OUTPUT_MP4} (1280x720 30fps H.264 +faststart)...`);
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-i',
        videoPath,
        '-vf',
        'scale=1280:720:flags=lanczos,fps=30',
        '-c:v',
        'libx264',
        '-preset',
        'medium',
        '-crf',
        '20',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        '-an',
        OUTPUT_MP4
      ],
      { stdio: 'inherit' }
    );

    rmSync(RAW_VIDEO_DIR, { recursive: true, force: true });

    const probeOut = execFileSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=width,height,r_frame_rate,codec_name:format=duration,size',
        '-of',
        'default=noprint_wrappers=1',
        OUTPUT_MP4
      ],
      { encoding: 'utf8' }
    );
    console.log('[REC] Verified MP4 metadata:\n' + probeOut.trim());
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
