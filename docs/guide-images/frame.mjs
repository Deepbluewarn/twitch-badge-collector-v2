// capture.mjs로 찍은 사진을 설명서의 이미지 칸(560x350, 2배로 저장)에 맞춘다. 필터 추가 창(dialog-*.png)은 맞추지 않고 그대로 쓴다.
// 실행: node docs/guide-images/frame.mjs <찍은 사진 폴더> <출력 폴더>
import { chromium } from "../../node_modules/playwright/index.mjs";
import { mkdirSync, readFileSync } from "fs";
import { join, resolve } from "path";

const [RAW, OUT] = process.argv.slice(2).map(a => resolve(a));
if (!OUT) throw new Error("찍은 사진 폴더와 출력 폴더가 필요하다");
mkdirSync(OUT, { recursive: true });
const W = 560, H = 350;
const TINT = "#f5f4ef", WHITE = "#ffffff";
// 칸마다 놓을 조각. crop은 원본에서 자를 자리 [x, y, 너비, 높이](CSS px), s는 배율. label은 조각 위에 붙이는 이름.
// spots는 설명이 가리키는 자리들. 완성된 칸의 좌표 [x, y, 너비, 높이]이고, 나머지를 어둡게 한다. 화면 전체가 설명 대상이면 넣지 않는다
const chat = (src, y, h, extra = {}) => ({ src, crop: [0, y, 353, h], s: 1, round: true, ...extra });
const FRAMES = {
  pane: { spots: [[104.5, 11, 351, 198]], bg: TINT, parts: [chat("pane", 261, 330)] },
  tabs: { spots: [[10, 42, 540, 37]], bg: WHITE, parts: [{ src: "tabs-main", crop: [2, 4, 692, 338], s: 0.8, round: 14 }] },
  "tab-select": { spots: [[51.5, 75.5, 185.6, 111.8], [339.4, 144, 170, 84]], bg: TINT, parts: [{ src: "popup-tabs", crop: [0, 0, 320, 504], s: 0.6, round: true, label: "팝업 창" }, chat("tab-pane", 345, 408, { s: 0.735, label: "수집 창 (설정 필요)" })] },
  marker: { spots: [[58, 178, 398, 62]], bg: TINT, parts: [{ src: "tab-color", crop: [5, 5, 434, 275], s: 1.08, round: true }] },
  exclude: { spots: [[474, 163, 74, 158]], bg: WHITE, parts: [{ src: "exclude", crop: [2, 4, 592, 338], s: 0.94, round: 14 }] },
// 한 가지 모양만 되는 것처럼 보이지 않게 서로 다른 모양 셋과 HTML 편집 화면을 함께 둔다
  look: { bg: TINT, wrap: true, parts: [
    ...["look-bubble", "look-big", "look-overlay"].map(src => ({ src, crop: [1.5, 1.5, 337, 201], s: 0.79, round: true })),
    { src: "look-html", crop: [304, 192, 280, 167], s: 0.951, round: true },
  ] },
  popover: { spots: [[13.5, 42, 260, 28], [287, 42, 259.5, 295]], bg: TINT, parts: [chat("popover-closed", 0, 440, { s: 0.74 }), chat("popover", 0, 440, { s: 0.74 })] },
  archive: { bg: "#f3f3f3", parts: [{ src: "archive", crop: [0, 0, 612, 382], s: 0.915 }] },
  capture: { spots: [[107, 93, 347, 34], [107, 154, 347, 68], [350, 299, 103, 32]], bg: TINT, parts: [chat("capture", 0, 326)] },
};
const b = await chromium.launch();
await Promise.all(Object.entries(FRAMES).map(async ([name, f]) => {
  const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
  const parts = f.parts.map(({ src, crop: [x, y, w, h], s, round, label }) => {
    const png = readFileSync(join(RAW, `${src}.png`));
    const iw = png.readUInt32BE(16) / 2, ih = png.readUInt32BE(20) / 2;
    h ||= ih;
    const cap = label ? `<div style="position:relative;z-index:1;font:600 14px/22px 'Pretendard Variable',Pretendard,'Noto Sans KR','Noto Sans CJK KR',sans-serif;color:${f.spots ? "#fff" : "#1c1a17"};text-align:center;margin-bottom:4px">${label}</div>` : "";
    return `<div style="flex:none;position:relative">${cap}<div style="position:relative;flex:none;overflow:hidden;width:${w * s}px;height:${h * s}px;${round ? `border-radius:${round === true ? 10 : round}px;` : ""}"><img src="data:image/png;base64,${png.toString("base64")}" style="position:absolute;left:${-x * s}px;top:${-y * s}px;width:${iw * s}px;height:${ih * s}px"></div></div>`;
  });
  const rect = ([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="9"/>`;
  const shade = f.spots ? `<svg width="${W}" height="${H}" style="position:absolute;left:0;top:0"><mask id="m"><rect width="100%" height="100%" fill="#fff"/>${f.spots.map(rect).join("")}</mask><rect width="100%" height="100%" fill="#141517" fill-opacity=".55" mask="url(#m)"/></svg>` : "";
  await p.setContent(`<body style="margin:0;width:${W}px;height:${H}px;background:${f.bg};display:flex;flex-wrap:${f.wrap ? "wrap" : "nowrap"};align-content:center;align-items:center;justify-content:center;gap:12px;overflow:hidden">${parts.join("")}${shade}</body>`);
  await p.evaluate(() => Promise.all([...document.images].map(i => i.decode())));
  await p.screenshot({ path: join(OUT, `${name}.png`) });
  await p.close();
}));
await b.close();
console.log("saved", Object.keys(FRAMES).join(", "));
