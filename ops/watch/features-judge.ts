/** 기능 전수 시험의 Playwright 보고서를 기능별 결과로 바꾼다. 파일, 네트워크를 건드리지 않는다 */
import { FEATURES } from '../../tests/e2e/features.ts';
import type { CheckReport, Finding } from './incidents.ts';

interface Test {
    status: 'expected' | 'unexpected' | 'flaky' | 'skipped';
    expectedStatus: string;
    annotations: { type: string; description?: string }[];
    results: { status: string; error?: { message?: string }; annotations?: { type: string; description?: string }[] }[];
}
interface Suite { title: string; file?: string; suites?: Suite[]; specs?: { title: string; file: string; line: number; tests: Test[] }[] }
export interface PlaywrightReport { suites: Suite[]; errors?: { message?: string }[] }

/** store: 스토어에 나가 있는 버전을 그 버전의 시험으로 (store-features.ts) */
export type FeatureRun = 'live' | 'full' | 'store';

export interface FeatureResult {
    run: FeatureRun;
    /** 시험 수 */
    passed: number;
    failed: number;
    unknown: number;
    flaky: string[];
    /** 이미 알고 있는 결함 (test.fail, test.fixme) */
    known: string[];
    findings: Finding[];
    unknownParts: NonNullable<CheckReport['unknownParts']>;
}

const nameOf = (id: string) => (FEATURES as Record<string, { name: string } | undefined>)[id]?.name ?? id;
const RUN_NAME = { live: '실제 방송', full: '가짜 페이지', store: '스토어 버전' };
// eslint-disable-next-line no-control-regex
const plain = (s: string) => s.replace(/\u001b\[[0-9;]*m/g, '');

export function judgeFeatures(report: PlaywrightReport, run: FeatureRun): FeatureResult {
    const tests: { title: string; where: string; test: Test }[] = [];
    const walk = (s: Suite, path: string[]) => {
        for (const x of s.suites ?? []) walk(x, [...path, x.title]);
        for (const x of s.specs ?? []) for (const test of x.tests) tests.push({ title: [...path, x.title].join(' > '), where: `${x.file}:${x.line}`, test });
    };
    for (const s of report.suites) walk(s, []);
    // 시험이 하나도 없으면 '이상 없음'이 아니라 시험을 못 한 것이다
    if (!tests.length) throw new Error(`시험이 하나도 돌지 않음: ${plain(report.errors?.[0]?.message ?? '까닭 모름').split('\n')[0]}`);

    const out: FeatureResult = { run, passed: 0, failed: 0, unknown: 0, flaky: [], known: [], findings: [], unknownParts: [] };
    const broken = new Map<string, string[]>();
    const unknown = new Map<string, string>();
    for (const { title, where, test } of tests) {
        const ids = test.annotations.filter((a) => a.type === 'covers').map((a) => a.description ?? '');
        const features = ids.length ? ids : [title];
        if (test.status === 'skipped') {
            if (test.annotations.some((a) => a.type === 'fixme')) { out.known.push(title); continue; }
            out.unknown++;
            for (const f of features) unknown.set(f, test.annotations.find((a) => a.type === 'skip')?.description ?? '건너뜀');
            continue;
        }
        if (test.status !== 'unexpected') {
            out.passed++;
            if (test.status === 'flaky') out.flaky.push(title);
            if (test.expectedStatus === 'failed') out.known.push(title);
            continue;
        }
        out.failed++;
        const last = test.results.at(-1);
        const urls = [...new Set(test.results.flatMap((r) => r.annotations ?? []).concat(test.annotations).filter((a) => a.type === 'url').map((a) => a.description ?? ''))];
        const why = test.expectedStatus === 'failed' ? '알려진 결함이 고쳐졌다. 시험의 test.fail을 뗀다' : plain(last?.error?.message ?? last?.status ?? '').split('\n').filter((l) => l.trim()).slice(0, 3).join(' ').slice(0, 300);
        for (const f of features) broken.set(f, [...(broken.get(f) ?? []), `${title} (${where})`, why, ...urls]);
    }
    const part = (f: string) => `${run}:${f}`;
    out.findings = [...broken].map(([f, lines]) => ({
        key: `features:${run}:${f}`,
        level: 'risk',
        title: `기능 시험 실패 (${RUN_NAME[run]}): ${nameOf(f)}`,
        lines: lines.slice(0, 12),
        part: part(f),
    }));
    out.unknownParts = [...unknown].filter(([f]) => !broken.has(f)).map(([f, note]) => ({ part: part(f), note }));
    return out;
}
