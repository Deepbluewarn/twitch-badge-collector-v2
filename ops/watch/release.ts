/** 확장 릴리스 zip 받기와 캐시(CACHE_DIR/ext, 최근 KEEP_VERSIONS개), 스토어에 나가 있는 버전. live, main, store-features, update 작업이 쓴다 */
import { execFileSync } from 'child_process';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { CACHE_DIR, REPO, fetchJson, readJson } from './state.ts';

const KEEP_VERSIONS = 5;

export interface Release {
    tag_name: string;
    assets: { name: string; browser_download_url: string }[];
}
export interface Extension {
    version: string;
    dir: string;
}

const EXT_CACHE = join(CACHE_DIR, 'ext');
export const versionDir = (version: string) => join(EXT_CACHE, version);
const isCached = (version: string) => existsSync(join(versionDir(version), 'manifest.json'));
const semver = (v: string) => v.split('.').map(Number);
const newestFirst = (a: string, b: string) => {
    const [x, y] = [semver(a), semver(b)];
    return y[0] - x[0] || y[1] - x[1] || y[2] - x[2];
};

/** 캐시에 있는 버전, 높은 순 */
export function cachedVersions(): string[] {
    if (!existsSync(EXT_CACHE)) return [];
    return readdirSync(EXT_CACHE).filter((v) => /^\d+\.\d+\.\d+$/.test(v) && isCached(v)).sort(newestFirst);
}

/** 실패하면 기다렸다가 다시. 마지막 실패는 던진다 */
export async function retry<T>(fn: () => Promise<T>, waits = [5_000, 20_000]): Promise<T> {
    for (const wait of waits) {
        try {
            return await fn();
        } catch {
            await new Promise((r) => setTimeout(r, wait));
        }
    }
    return fn();
}

/** 릴리스의 chrome zip을 받아 버전 폴더에 푼다. 반쯤 푼 폴더가 남지 않게 임시 폴더에 풀고 이름을 바꾼다 */
export async function download(rel: Release): Promise<Extension> {
    const version = rel.tag_name.replace(/^v/, '');
    if (isCached(version)) return { version, dir: versionDir(version) };
    const asset = rel.assets.find((a) => a.name.endsWith('-chrome.zip'));
    if (!asset) throw new Error(`${rel.tag_name}에 chrome zip 없음`);
    const data = await retry(async () => {
        const res = await fetch(asset.browser_download_url);
        if (!res.ok) throw new Error(`zip ${res.status}`);
        return Buffer.from(await res.arrayBuffer());
    });
    const dir = versionDir(version);
    const tmp = `${dir}.tmp`;
    rmSync(tmp, { recursive: true, force: true });
    mkdirSync(tmp, { recursive: true });
    const zip = join(tmp, 'ext.zip');
    writeFileSync(zip, data);
    // ovm엔 unzip이 없다
    execFileSync('python3', ['-m', 'zipfile', '-e', zip, tmp]);
    rmSync(zip);
    rmSync(dir, { recursive: true, force: true });
    renameSync(tmp, dir);
    for (const old of cachedVersions().slice(KEEP_VERSIONS)) rmSync(versionDir(old), { recursive: true, force: true });
    return { version, dir };
}

/** 이 버전의 릴리스. 캐시에 있으면 받지 않는다 */
export async function releaseExtension(version: string): Promise<Extension> {
    if (isCached(version)) return { version, dir: versionDir(version) };
    return download(await retry(() => fetchJson<Release>(`https://api.github.com/repos/${REPO}/releases/tags/v${version}`)));
}

/** info 작업이 모은 Chrome 웹 스토어 버전 */
export function storeVersion(): string | undefined {
    const info = readJson<{ stores?: { chrome?: { version?: string | null } } }>('info');
    const v = info?.stores?.chrome?.version ?? undefined;
    return v && /^\d+\.\d+\.\d+$/.test(v) ? v : undefined;
}
