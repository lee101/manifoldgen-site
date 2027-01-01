const { defineConfig, devices } = require('@playwright/test');
const { existsSync } = require('node:fs');

const port = process.env.PLAYWRIGHT_PORT || '3218';
const baseURL = process.env.PLAYWRIGHT_BASE_URL || `http://127.0.0.1:${port}`;
const skipWebServer = process.env.PLAYWRIGHT_SKIP_WEBSERVER === '1';
const systemChrome = '/usr/bin/google-chrome-stable';
const chromiumExecutable = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
  (existsSync(systemChrome) ? systemChrome : undefined);
const gpuRun = process.env.PLAYWRIGHT_GPU === '1';

module.exports = defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  // Video encoding and WebGL fidelity checks need exclusive access to the
  // software renderer on most developer machines.
  fullyParallel: false,
  // Next dev can compile several newly visited routes concurrently, but its
  // dev server occasionally serves a transient 404/partial tree under the
  // default worker count. Keep browser journeys deterministic; opt into more
  // workers explicitly for suites that use a production server.
  workers: process.env.PLAYWRIGHT_WORKERS ? Number(process.env.PLAYWRIGHT_WORKERS) : 1,
  reporter: [['list']],
  use: {
    baseURL,
    ignoreHTTPSErrors: baseURL.startsWith('https://'),
    trace: 'retain-on-failure',
    headless: !gpuRun,
    launchOptions: {
      ...(chromiumExecutable ? { executablePath: chromiumExecutable } : {}),
      args: [
        '--disable-features=MediaRouter,DialMediaRouteProvider', '--disable-dev-shm-usage',
        '--disable-extensions', '--disable-background-networking', '--no-first-run',
        ...(gpuRun
          ? ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=gl', '--enable-features=VaapiVideoDecoder,VaapiVideoEncoder']
          : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']),
      ],
    },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: skipWebServer
    ? undefined
    : {
        command: `bunx next dev --hostname 127.0.0.1 --port ${port}`,
        url: baseURL,
        // Own the test server lifecycle; sharing another run's server can lose
        // it during teardown. Local reuse must be explicitly requested.
        reuseExistingServer: process.env.PLAYWRIGHT_REUSE_SERVER === '1',
        timeout: 120_000,
        env: {
          ...process.env,
          NEXT_DIST_DIR: process.env.NEXT_DIST_DIR || '.next-playwright',
          MANIFOLDGEN_API_ORIGIN: process.env.MANIFOLDGEN_API_ORIGIN || 'http://127.0.0.1:8116',
        },
      },
});
