/**
 * PROTOTYPE (버릴 코드): 새 필터가 들어갈 탭을 추가 창에서 보이고 바꾸는 시안 3개. 설정 페이지 ?variant=a|b|c, 아래 띠로 바꾼다.
 *  a: 제목 옆 탭 칩, 누르면 탭 목록
 *  b: 폼 안 "수집 창 탭" 칸 (탭 줄과 같은 모양의 고르기)
 *  c: 추가 버튼에 탭 이름 ("후원 탭에 추가"), 옆 ▾로 바꾸기
 * 탭이 하나면 셋 다 숨는다.
 */
import { createContext, useContext, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { CollectTab } from '@/filter/tabs';
import { TabDot, TabPickerList, tabName } from '../collect-tabs/CollectTabParts';

export type AddTabVariant = 'a' | 'b' | 'c';
export const readVariant = (): AddTabVariant => {
    const v = new URLSearchParams(location.search).get('variant');
    return v === 'b' || v === 'c' ? v : 'a';
};

interface Ctx { variant: AddTabVariant; tabs: CollectTab[]; tab: string; setTab: (id: string) => void }
export const AddTabContext = createContext<Ctx | null>(null);
const useAddTab = () => {
    const c = useContext(AddTabContext);
    return c && c.tabs.length > 1 ? c : null;
};

function Picker({ c, children, up }: { c: Ctx; children: (open: () => void) => React.ReactNode; up?: boolean }) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    return (
        <span style={{ position: 'relative', display: 'inline-flex' }}>
            {children(() => setOpen(o => !o))}
            {open && (
                <div style={{ position: 'absolute', left: 0, [up ? 'bottom' : 'top']: 'calc(100% + 6px)', width: 220, padding: 6, borderRadius: 8, zIndex: 30,
                    background: 'var(--ui-paper)', color: 'var(--ui-ink)', boxShadow: '0 6px 20px rgba(0,0,0,.25)', border: '1px solid var(--ui-line)' }}>
                    <TabPickerList tabs={c.tabs} value={c.tab} maxHeight={260} onClose={() => setOpen(false)}
                        text={{ defaultName: t('collect_tab.default_name'), search: t('collect_tab.search'), noMatch: t('collect_tab.no_match') }}
                        onPick={id => { c.setTab(id); setOpen(false); }} />
                </div>
            )}
        </span>
    );
}

const chip: React.CSSProperties = {
    display: 'inline-flex', alignItems: 'center', gap: 6, height: 28, padding: '0 10px', borderRadius: 999, border: '2px solid var(--ui-line)',
    background: 'transparent', color: 'var(--ui-ink)', font: 'inherit', fontSize: 13, fontWeight: 700, cursor: 'pointer',
};

/** a: 제목 + 탭 칩 */
export function AddTabTitle({ title }: { title: string }) {
    const { t } = useTranslation();
    const c = useAddTab();
    if (!c || c.variant !== 'a') return <>{title}</>;
    const cur = c.tabs.find(x => x.id === c.tab) ?? c.tabs[0];
    return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
            {title}
            <Picker c={c}>{open => (
                <button type="button" style={chip} onClick={open}><TabDot tab={cur} />{tabName(cur, t('collect_tab.default_name'))} <span style={{ fontSize: 9 }}>▼</span></button>
            )}</Picker>
        </span>
    );
}

/** b: 폼 안 탭 칸 */
export function AddTabField() {
    const { t } = useTranslation();
    const c = useAddTab();
    if (!c || c.variant !== 'b') return null;
    return (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', border: '1px solid var(--ui-line)', borderRadius: 12 }}>
            <span style={{ fontSize: 13, fontWeight: 800, minWidth: 72 }}>수집 창 탭</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {c.tabs.map(tab => (
                    <button key={tab.id} type="button" onClick={() => c.setTab(tab.id)} aria-pressed={tab.id === c.tab}
                        style={{ ...chip, ...(tab.id === c.tab ? { background: 'var(--ui-ink)', color: 'var(--ui-paper)', borderColor: 'var(--ui-ink)' } : {}) }}>
                        <TabDot tab={tab} />{tabName(tab, t('collect_tab.default_name'))}
                    </button>
                ))}
            </div>
        </div>
    );
}

/** c: 추가 버튼 글자와 옆 ▾ */
export function AddTabButton({ label, children }: { label: string; children: (label: string) => React.ReactNode }) {
    const { t } = useTranslation();
    const c = useAddTab();
    if (!c || c.variant !== 'c') return <>{children(label)}</>;
    const cur = c.tabs.find(x => x.id === c.tab) ?? c.tabs[0];
    return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            {children(`${tabName(cur, t('collect_tab.default_name'))} 탭에 추가`)}
            <Picker c={c} up>{open => <button type="button" style={{ ...chip, height: 36, padding: '0 10px' }} onClick={open} aria-label="탭 바꾸기">▼</button>}</Picker>
        </span>
    );
}

/** 아래 띠: 시안 바꾸기 */
export function VariantBar({ variant, onChange }: { variant: AddTabVariant; onChange: (v: AddTabVariant) => void }) {
    const names: Record<AddTabVariant, string> = { a: 'A 제목 옆 칩', b: 'B 폼 안 칸', c: 'C 추가 버튼' };
    return (
        <div style={{ position: 'fixed', bottom: 16, left: '50%', transform: 'translateX(-50%)', zIndex: 2000, display: 'flex', gap: 6, padding: 6,
            borderRadius: 999, background: '#111', boxShadow: '0 6px 20px rgba(0,0,0,.35)' }}>
            {(['a', 'b', 'c'] as const).map(v => (
                <button key={v} type="button" onClick={() => onChange(v)}
                    style={{ border: 0, borderRadius: 999, padding: '6px 12px', font: 'inherit', fontSize: 13, fontWeight: 700, cursor: 'pointer',
                        background: v === variant ? '#ffd400' : 'transparent', color: v === variant ? '#111' : '#eee' }}>{names[v]}</button>
            ))}
        </div>
    );
}
