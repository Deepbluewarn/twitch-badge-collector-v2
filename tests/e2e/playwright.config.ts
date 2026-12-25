import { defineConfig } from '@playwright/test';

const live = !!process.env.E2E_LIVE;

/** 확장의 모든 기능을 실제 브라우저에서 하나씩 조작해 확인한다. 목록과 실행 때: docs/e2e.md */
export default defineConfig({
    testDir: '.',
    testMatch: '*.spec.ts',
    outputDir: '../../.output/e2e-results',
    globalSetup: './global-setup.ts',
    fullyParallel: true,
    workers: Number(process.env.E2E_WORKERS) || (live ? 2 : 6),
    timeout: live ? 120_000 : 30_000,
    expect: { timeout: live ? 45_000 : 5_000 },
    // 한 번 실패하고 다시 되면 flaky로 따로 표시된다
    retries: 1,
    forbidOnly: !!process.env.CI,
    grep: live ? /@live/ : undefined,
    reporter: [['list'], ['json', { outputFile: process.env.E2E_REPORT ?? '../../.output/e2e-report.json' }]],
});
