/**
 * E2E용 빌드. 스토어에 올라가는 것과 같은 production 빌드를 .output/e2e에 따로 만든다.
 * .output/chrome-mv3(직접 불러온 확장)와 돌고 있는 `wxt dev`를 건드리지 않는다.
 * 스토어 빌드에는 .env가 없으므로 여기서도 읽지 않는다. WXT가 작업 폴더의 .env를 읽어, 리포 밖 빈 폴더에서 돌린다.
 */
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT_DIR = process.env.E2E_OUT ?? join(ROOT, '.output/e2e');

/** 빌드한 확장 폴더 */
export async function buildExtension(): Promise<string> {
    const { build } = await import('wxt');
    const empty = mkdtempSync(join(tmpdir(), 'tbc-e2e-build-'));
    const cwd = process.cwd();
    process.chdir(empty);
    try {
        await build({ root: ROOT, configFile: join(ROOT, 'wxt.config.ts'), outDir: OUT_DIR, browser: 'chrome', logger: quiet, vite: () => ({ envDir: empty }) } as never);
    } finally {
        process.chdir(cwd);
        rmSync(empty, { recursive: true, force: true });
    }
    return join(OUT_DIR, 'chrome-mv3');
}

const quiet = { debug() {}, log() {}, info() {}, warn: console.warn, error: console.error, fatal: console.error, success() {}, level: 0 };

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(await buildExtension());
