export const ornamentTypes = [
  { id: "snowflake", label: "크리스털 눈꽃" },
  { id: "diamond", label: "다이아몬드" },
  { id: "drop", label: "물방울" },
  { id: "star", label: "크리스털 별" },
  { id: "heart", label: "크리스털 하트" },
  { id: "bow", label: "크리스털 리본" },
  { id: "angel", label: "크리스털 천사" },
  { id: "ball", label: "크리스털 볼" },
  { id: "icicle", label: "크리스털 고드름" },
  { id: "moon", label: "크리스털 초승달" },
] as const;

export const ornamentColors = [
  { id: "clear", label: "클리어 크리스털", hex: "#f5f5f2" },
  { id: "silver", label: "실버", hex: "#b9c1cd" },
  { id: "champagne", label: "샴페인 골드", hex: "#eac984" },
  { id: "rose", label: "로즈 핑크", hex: "#edb1bb" },
  { id: "ice", label: "아이스 블루", hex: "#b7dbef" },
  { id: "sapphire", label: "사파이어 블루", hex: "#5579d8" },
  { id: "emerald", label: "에메랄드 그린", hex: "#53bb97" },
  { id: "ruby", label: "루비 레드", hex: "#cf4d63" },
  { id: "lavender", label: "라벤더", hex: "#b8a0db" },
  { id: "aurora", label: "오로라", hex: "#cbd3ed" },
] as const;

export const threadColors = [
  { id: "vintage", label: "빈티지 믹스", hex: "linear-gradient(#d68361,#c7809c,#dfaa58,#b55a50)" },
  { id: "#f2dfbc", label: "아이보리", hex: "#f2dfbc" },
  { id: "#fffaf2", label: "스노우 화이트", hex: "#fffaf2" },
  { id: "#f1d780", label: "버터 옐로우", hex: "#f1d780" },
  { id: "#f6baca", label: "베이비 핑크", hex: "#f6baca" },
  { id: "#cb8694", label: "더스티 로즈", hex: "#cb8694" },
  { id: "#c0a2e2", label: "라벤더", hex: "#c0a2e2" },
  { id: "#a7d6ef", label: "스카이 블루", hex: "#a7d6ef" },
  { id: "#a9c6a1", label: "세이지 그린", hex: "#a9c6a1" },
  { id: "#df6672", label: "크리스마스 레드", hex: "#df6672" },
  { id: "multi", label: "멀티컬러", hex: "linear-gradient(135deg,#dc6e79,#eccc81,#a3c89e,#94badf,#bb9fd9)" },
  { id: "pastel", label: "파스텔 그라데이션", hex: "linear-gradient(135deg,#f6baca,#fbdfb1,#addee5,#c0a2e2)" },
] as const;

export type OrnamentType = (typeof ornamentTypes)[number]["id"];
export type OrnamentColor = (typeof ornamentColors)[number]["id"];
export type Placement = { x: number; y: number };
export type PublicMessage = Placement & {
  id: string;
  name: string;
  message: string;
  type: OrnamentType;
  color: OrnamentColor;
  threadColor: string;
  createdAt: string;
};

export const MAX_MESSAGE_LENGTH = 25;
export const MAX_NAME_LENGTH = 24;
export const MIN_PASSWORD_LENGTH = 4;
export const MAX_PASSWORD_LENGTH = 72;

const segmenter = typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter("ko", { granularity: "grapheme" })
  : undefined;

export function segmentCharacters(text: string) {
  const normalized = text.normalize("NFC");
  return segmenter
    ? Array.from(segmenter.segment(normalized), ({ segment }) => segment)
    : Array.from(normalized);
}

export function countCharacters(text: string) {
  return segmentCharacters(text).length;
}

// Branch tips in winter-room.webp, relative to the .tree rectangle.
const treeOutline = [
  { y: 0.05, left: 0.51, right: 0.53 },
  { y: 0.10, left: 0.45, right: 0.57 },
  { y: 0.16, left: 0.38, right: 0.65 },
  { y: 0.21, left: 0.34, right: 0.73 },
  { y: 0.27, left: 0.28, right: 0.74 },
  { y: 0.32, left: 0.23, right: 0.76 },
  { y: 0.36, left: 0.24, right: 0.81 },
  { y: 0.43, left: 0.18, right: 0.82 },
  { y: 0.52, left: 0.15, right: 0.87 },
  { y: 0.61, left: 0.11, right: 0.90 },
  { y: 0.71, left: 0.05, right: 0.94 },
  { y: 0.82, left: 0.01, right: 0.97 },
  { y: 0.92, left: 0.02, right: 0.99 },
  { y: 0.96, left: 0.04, right: 0.98 },
  { y: 0.98, left: 0.11, right: 0.91 },
  { y: 0.993, left: 0.22, right: 0.85 },
];

export function isTreePoint({ x, y }: Placement) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || y < treeOutline[0].y) return false;
  const upperIndex = treeOutline.findIndex((row) => row.y >= y);
  if (upperIndex === -1) return false;
  const above = treeOutline[Math.max(0, upperIndex - 1)];
  const below = treeOutline[upperIndex];
  const position = upperIndex === 0 ? 0 : (y - above.y) / (below.y - above.y);
  const left = above.left + position * (below.left - above.left);
  const right = above.right + position * (below.right - above.right);
  return x >= left && x <= right;
}

export const ornamentSpacing = { x: 0.10, y: 0.064 };

export function overlapsOrnament(point: Placement, existing: ReadonlyArray<Placement>) {
  return existing.some(({ x, y }) => {
    const horizontal = (point.x - x) / ornamentSpacing.x;
    const vertical = (point.y - y) / ornamentSpacing.y;
    return horizontal * horizontal + vertical * vertical < 1;
  });
}
