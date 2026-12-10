import { defineConfig } from '@playwright/test';

/**
 * 시각 회귀 시험 — 수집 창 채팅 샘플(src/render/template-samples.ts)을 렌더러로 그려 기준 그림과 견준다.
 * 렌더러, 기본 템플릿, src/render/chzzk-chat.css를 고친 뒤와 릴리스 전에 돌린다.
 *
 *   npm run test:visual                      비교
 *   npm run test:visual -- --update-snapshots 의도한 변경이면 기준 그림을 바꾼다 (바뀐 그림을 확인한 뒤)
 *
 * 글꼴이 기계마다 달라 기준 그림은 이 개발 기계에서만 맞다.
 */
export default defineConfig({
    testDir: '.',
    snapshotPathTemplate: '{testDir}/__screenshots__/{arg}{ext}',
    reporter: [['list'], ['html', { open: 'never', outputFolder: '../../.output/visual-report' }]],
    outputDir: '../../.output/visual-results',
    use: { viewport: { width: 420, height: 800 }, deviceScaleFactor: 2 },
    expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.002 } },
});
