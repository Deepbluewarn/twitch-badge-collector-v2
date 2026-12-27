/** 방송 화면 확인의 파일. 화면 목록은 모으는 작업만, 답은 현황판 서비스만 쓴다(서로 덮지 않게) */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import type { Frame, Labels } from './screens-judge.ts';

// 시험할 때만 다른 폴더로
export const SCREENS_DIR = process.env.SCREENS_DIR ?? join(homedir(), '.local/state/badge-collector/screens');

function read<T>(name: string, empty: T): T {
    const file = join(SCREENS_DIR, name);
    return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : empty;
}
function write(name: string, data: unknown): void {
    const file = join(SCREENS_DIR, name);
    writeFileSync(`${file}.tmp`, JSON.stringify(data));
    renameSync(`${file}.tmp`, file);
}
export const readFrames = () => read<Frame[]>('frames.json', []);
export const readLabels = () => read<Labels>('labels.json', {});
export const writeFrames = (frames: Frame[]) => write('frames.json', frames);
export const writeLabels = (labels: Labels) => write('labels.json', labels);
