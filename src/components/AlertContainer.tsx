import { useAlertContext } from "../context/Alert";
import { Button, Notice } from "@/ui";

/** 설정 내용 열의 오른쪽 위, 검색 막대 바로 아래에 쌓이는 알림.
 *  화면 끝에 붙이면 넓은 모니터에서 내용과 멀어 보이지 않는다. 내용 열 오른쪽 끝(여백 24 + 메뉴 240 + 간격 24 + 내용 1040 = 1328px)에 맞춘다. 안쪽 padding 8을 빼서 1336, 좁은 화면은 오른쪽 여백 24에 맞춰 16 */
export default function AlertContainer() {
    const { alerts, setAlerts } = useAlertContext();
    return (
        <div style={{ position: 'fixed', right: 'max(16px, calc(100vw - 1336px))', top: 60, zIndex: 1444, display: 'flex', flexDirection: 'column', gap: 8, padding: 8 }}>
            {alerts.map((a, i) => (
                <Notice key={a.action ? `action-${i}-${a.message}` : `${a.serverity}-${a.message}`} tone={a.serverity}
                    action={a.action && (
                        <Button size="sm" variant="text" onClick={() => { a.action!.onClick(); setAlerts(prev => prev.filter(x => x !== a)); }}>
                            {a.action.label}
                        </Button>
                    )}>
                    {a.message}
                </Notice>
            ))}
        </div>
    );
}
