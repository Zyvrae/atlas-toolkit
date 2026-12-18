"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, useInView, useReducedMotion, type Transition } from "motion/react";

const LETTERS: Record<string, string[]> = {
  K: [
    "1000010",
    "1000100",
    "1001000",
    "1010000",
    "1100000",
    "1010000",
    "1001000",
    "1000100",
    "1000010",
  ],
  O: [
    "0111110",
    "1000001",
    "1000001",
    "1000001",
    "1000001",
    "1000001",
    "1000001",
    "1000001",
    "0111110",
  ],
  T: [
    "1111111",
    "0001000",
    "0001000",
    "0001000",
    "0001000",
    "0001000",
    "0001000",
    "0001000",
    "0001000",
  ],
  A: [
    "0111110",
    "1000001",
    "1000001",
    "1000001",
    "1111111",
    "1000001",
    "1000001",
    "1000001",
    "1000001",
  ],
  I: [
    "1111111",
    "0001000",
    "0001000",
    "0001000",
    "0001000",
    "0001000",
    "0001000",
    "0001000",
    "1111111",
  ],
};

const WORD = ["K", "O", "T", "A", "I"] as const;
const LETTER_COLS = 7;
const LETTER_ROWS = 9;
const MACRON_ROWS = 2; // row 0 = macron, row 1 = 1-row gap, rows 2..10 = 7x9 letters
const GAP_COLS = 3;
const TOTAL_COLS = WORD.length * LETTER_COLS + (WORD.length - 1) * GAP_COLS; // 47
const TOTAL_ROWS = LETTER_ROWS + MACRON_ROWS; // 11

const CELL = 11;
const PAD = CELL * 2; // 22
const BOX_W = TOTAL_COLS * CELL; // 517
const BOX_H = TOTAL_ROWS * CELL; // 121
const BOX_X = PAD;
const BOX_Y = PAD;
const VIEW_W = BOX_W + PAD * 2; // 561
const VIEW_H = BOX_H + PAD * 2; // 165

const LATIN_R = CELL * 0.54; // 5.94
const KANJI_R = CELL * 0.46; // 5.06
const GOO_STD_DEV = Number((KANJI_R * 0.28).toFixed(2)); // 1.42
const MAX_DOTS = 319;

type Phase = "rest-latin" | "animating" | "hold-kanji";
type CharPhase = "rest" | "melt" | "scramble" | "settle";

interface DotPoint {
  x: number;
  y: number;
  charIdx: number;
  boxX: number;
  boxY: number;
  boxW: number;
  boxH: number;
  centerX: number;
  centerY: number;
}

interface Pair {
  from: DotPoint;
  to: DotPoint;
  hasFrom: boolean;
  hasTo: boolean;
}

interface DotTarget {
  cx: number;
  cy: number;
  r: number;
  visible: boolean;
  charIdx: number;
}

const MELT_TRANSITION: Transition = {
  duration: 0.3,
  ease: [0.65, 0, 0.35, 1],
};

const SCRAMBLE_TRANSITION: Transition = {
  duration: 0.14,
  ease: [0.22, 1, 0.36, 1],
};

const SETTLE_TRANSITION: Transition = {
  type: "spring",
  stiffness: 300,
  damping: 20,
};

function clamp(v: number, min: number, max: number) {
  return v < min ? min : v > max ? max : v;
}

function buildLatinDots(): DotPoint[] {
  const pts: DotPoint[] = [];

  WORD.forEach((letter, letterIdx) => {
    const grid = LETTERS[letter];
    const colOffset = letterIdx * (LETTER_COLS + GAP_COLS);
    const boxX = BOX_X + colOffset * CELL;
    const boxY = BOX_Y + MACRON_ROWS * CELL;
    const boxW = LETTER_COLS * CELL;
    const boxH = LETTER_ROWS * CELL;
    const centerX = boxX + boxW / 2;
    const centerY = boxY + boxH / 2;

    if (letter === "O") {
      for (const c of [1.5, 2.5, 3.5, 4.5]) {
        pts.push({
          x: BOX_X + (colOffset + c) * CELL + CELL / 2,
          y: BOX_Y + CELL / 2,
          charIdx: letterIdx,
          boxX,
          boxY: BOX_Y,
          boxW,
          boxH: BOX_H,
          centerX,
          centerY,
        });
      }
    }

    grid.forEach((rowStr, rowIdx) => {
      for (let colIdx = 0; colIdx < rowStr.length; colIdx++) {
        if (rowStr[colIdx] === "1") {
          pts.push({
            x: BOX_X + (colOffset + colIdx) * CELL + CELL / 2,
            y: BOX_Y + (rowIdx + MACRON_ROWS) * CELL + CELL / 2,
            charIdx: letterIdx,
            boxX,
            boxY,
            boxW,
            boxH,
            centerX,
            centerY,
          });
        }
      }
    });
  });

  return pts.sort((a, b) => a.x - b.x || a.y - b.y);
}

function sampleKanjiInBox(font: string): DotPoint[] {
  const srcW = 700;
  const srcH = 220;
  const src = document.createElement("canvas");
  src.width = srcW;
  src.height = srcH;
  const sctx = src.getContext("2d");
  if (!sctx) return [];

  // Tight ~1.5-cell gap between 抗 and 体
  sctx.fillStyle = "#000000";
  sctx.textAlign = "center";
  sctx.textBaseline = "middle";
  sctx.font = `900 132px ${font}, "Noto Sans JP", sans-serif`;
  sctx.fillText("抗", srcW / 2 - 74, srcH / 2 + 4);
  sctx.fillText("体", srcW / 2 + 74, srcH / 2 + 4);

  const srcData = sctx.getImageData(0, 0, srcW, srcH).data;
  let minX = srcW;
  let maxX = 0;
  let minY = srcH;
  let maxY = 0;
  for (let y = 0; y < srcH; y++) {
    for (let x = 0; x < srcW; x++) {
      if (srcData[(y * srcW + x) * 4 + 3] > 40) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX || maxY <= minY) return [];

  const srcBoxW = maxX - minX + 1;
  const srcBoxH = maxY - minY + 1;
  const scale = BOX_H / srcBoxH;
  const drawW = Math.min(BOX_W, srcBoxW * scale);
  const drawX = (BOX_W - drawW) / 2;

  const norm = document.createElement("canvas");
  norm.width = BOX_W;
  norm.height = BOX_H;
  const nctx = norm.getContext("2d");
  if (!nctx) return [];

  nctx.drawImage(src, minX, minY, srcBoxW, srcBoxH, drawX, 0, drawW, BOX_H);

  const img = nctx.getImageData(0, 0, BOX_W, BOX_H).data;
  const pts: DotPoint[] = [];

  const leftBoxX = BOX_X + drawX;
  const halfW = drawW / 2;
  const rightBoxX = leftBoxX + halfW;

  for (let row = 0; row < TOTAL_ROWS; row++) {
    for (let col = 0; col < TOTAL_COLS; col++) {
      const cx = col * CELL + CELL / 2;
      const cy = row * CELL + CELL / 2;

      let filledCount = 0;
      for (const oy of [-0.28, 0, 0.28]) {
        for (const ox of [-0.28, 0, 0.28]) {
          const sx = clamp(Math.round(cx + ox * CELL), 0, BOX_W - 1);
          const sy = clamp(Math.round(cy + oy * CELL), 0, BOX_H - 1);
          if (img[(sy * BOX_W + sx) * 4 + 3] > 75) {
            filledCount++;
          }
        }
      }

      if (filledCount >= 5) {
        const isLeft = cx < BOX_W / 2;
        const charIdx = isLeft ? 0 : 1;
        const bX = isLeft ? leftBoxX : rightBoxX;
        pts.push({
          x: BOX_X + cx,
          y: BOX_Y + cy,
          charIdx,
          boxX: bX,
          boxY: BOX_Y,
          boxW: halfW,
          boxH: BOX_H,
          centerX: bX + halfW / 2,
          centerY: BOX_Y + BOX_H / 2,
        });
      }
    }
  }

  return pts.slice(0, MAX_DOTS).sort((a, b) => a.x - b.x || a.y - b.y);
}

function nearestPoint(target: DotPoint, candidates: DotPoint[]): DotPoint {
  let best = candidates[0];
  let bestDist = Infinity;
  for (const c of candidates) {
    const d = (c.x - target.x) ** 2 + (c.y - target.y) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return best;
}

function buildPairs(latin: DotPoint[], kanji: DotPoint[]): Pair[] {
  const minLen = Math.min(latin.length, kanji.length);
  const pairs: Pair[] = [];

  for (let i = 0; i < minLen; i++) {
    pairs.push({
      from: latin[i],
      to: kanji[i],
      hasFrom: true,
      hasTo: true,
    });
  }

  if (latin.length > minLen) {
    for (let i = minLen; i < latin.length; i++) {
      pairs.push({
        from: latin[i],
        to: nearestPoint(latin[i], kanji),
        hasFrom: true,
        hasTo: false,
      });
    }
  } else if (kanji.length > minLen) {
    for (let i = minLen; i < kanji.length; i++) {
      pairs.push({
        from: nearestPoint(kanji[i], latin),
        to: kanji[i],
        hasFrom: false,
        hasTo: true,
      });
    }
  }

  return pairs;
}

export function DotWordmark() {
  const prefersReducedMotion = useReducedMotion();
  const latinDots = useMemo(() => buildLatinDots(), []);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const inView = useInView(svgRef, { once: true, amount: 0.3 });

  const [kanjiDots, setKanjiDots] = useState<DotPoint[]>([]);
  const [phase, setPhase] = useState<Phase>("rest-latin");
  const [charPhases, setCharPhases] = useState<CharPhase[]>(() =>
    WORD.map(() => "rest")
  );
  const [targets, setTargets] = useState<DotTarget[]>([]);

  const isRunningRef = useRef(false);
  const cooldownUntilRef = useRef(0);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const hasAutoPlayedRef = useRef(false);

  const pairs = useMemo(() => {
    if (kanjiDots.length === 0) return [];
    return buildPairs(latinDots, kanjiDots);
  }, [latinDots, kanjiDots]);

  useEffect(() => {
    let cancelled = false;

    async function loadKanji() {
      if (typeof document === "undefined") return;
      await document.fonts.ready;
      if (cancelled) return;

      const computed = getComputedStyle(document.documentElement)
        .getPropertyValue("--font-noto-sans-jp")
        .trim();
      const font = computed || '"Noto Sans JP"';
      const sampled = sampleKanjiInBox(font);
      if (!cancelled && sampled.length > 0) {
        setKanjiDots(sampled);
      }
    }

    loadKanji();
    return () => {
      cancelled = true;
    };
  }, []);

  const clearAllTimers = useCallback(() => {
    timersRef.current.forEach((t) => clearTimeout(t));
    timersRef.current = [];
  }, []);

  useEffect(() => {
    return () => clearAllTimers();
  }, [clearAllTimers]);

  const schedule = useCallback((fn: () => void, ms: number) => {
    const t = setTimeout(fn, ms);
    timersRef.current.push(t);
    return t;
  }, []);

  const runMeltScrambleSettle = useCallback(
    (
      direction: "to-kanji" | "to-latin",
      offsetMs: number,
      onSettled: () => void
    ) => {
      const charCount = direction === "to-kanji" ? 5 : 2;
      const startR = direction === "to-kanji" ? LATIN_R : KANJI_R;
      const endR = direction === "to-kanji" ? KANJI_R : LATIN_R;

      const getSource = (p: Pair) => (direction === "to-kanji" ? p.from : p.to);
      const getDest = (p: Pair) => (direction === "to-kanji" ? p.to : p.from);
      const hasSource = (p: Pair) =>
        direction === "to-kanji" ? p.hasFrom : p.hasTo;
      const hasDest = (p: Pair) =>
        direction === "to-kanji" ? p.hasTo : p.hasFrom;

      // Group pair indices by source character
      const charBuckets: number[][] = Array.from({ length: charCount }, () => []);
      pairs.forEach((p, idx) => {
        const src = getSource(p);
        charBuckets[clamp(src.charIdx, 0, charCount - 1)].push(idx);
      });

      const maxCharDelay = (charCount - 1) * 60;

      for (let cIdx = 0; cIdx < charCount; cIdx++) {
        const charStart = offsetMs + cIdx * 60;
        const indices = charBuckets[cIdx];

        // Melt 0-300ms
        schedule(() => {
          setCharPhases((prev) => {
            const next = [...prev];
            next[cIdx] = "melt";
            return next;
          });
          setTargets((prev) => {
            const next = [...prev];
            indices.forEach((pIdx) => {
              const src = getSource(pairs[pIdx]);
              const vis = hasSource(pairs[pIdx]);
              next[pIdx] = {
                cx: src.centerX + (Math.random() * 2 - 1) * CELL * 0.75,
                cy: src.centerY + (Math.random() * 2 - 1) * CELL * 0.75,
                r: vis ? startR * 1.3 : 0.35,
                visible: vis,
                charIdx: cIdx,
              };
            });
            return next;
          });
        }, charStart);

        // Scramble 300-1800ms (random 150-250ms per character)
        const scrambleStart = charStart + 300;
        const scrambleEnd = charStart + 1800;

        const scheduleScramble = (t: number) => {
          if (t >= scrambleEnd) return;
          schedule(() => {
            setCharPhases((prev) => {
              const next = [...prev];
              next[cIdx] = "scramble";
              return next;
            });
            setTargets((prev) => {
              const next = [...prev];
              indices.forEach((pIdx) => {
                const src = getSource(pairs[pIdx]);
                const vis = hasSource(pairs[pIdx]) || hasDest(pairs[pIdx]);
                next[pIdx] = {
                  cx: clamp(
                    src.boxX + Math.random() * src.boxW,
                    PAD,
                    VIEW_W - PAD
                  ),
                  cy: clamp(
                    src.boxY + Math.random() * src.boxH,
                    PAD,
                    VIEW_H - PAD
                  ),
                  r: vis ? startR : 0.35,
                  visible: vis,
                  charIdx: cIdx,
                };
              });
              return next;
            });
          }, t);

          const step = 150 + Math.floor(Math.random() * 101);
          scheduleScramble(t + step);
        };

        scheduleScramble(scrambleStart);

        // Settle 1800-2300ms into the OTHER word's shape
        schedule(() => {
          setCharPhases((prev) => {
            const next = [...prev];
            next[cIdx] = "settle";
            return next;
          });
          setTargets((prev) => {
            const next = [...prev];
            indices.forEach((pIdx) => {
              const dest = getDest(pairs[pIdx]);
              const vis = hasDest(pairs[pIdx]);
              next[pIdx] = {
                cx: dest.x,
                cy: dest.y,
                r: vis ? endR : 0.35,
                visible: vis,
                charIdx: cIdx,
              };
            });
            return next;
          });
        }, scrambleEnd);
      }

      schedule(onSettled, offsetMs + maxCharDelay + 2300);
    },
    [pairs, schedule]
  );

  const runSequence = useCallback(() => {
    if (
      prefersReducedMotion ||
      isRunningRef.current ||
      pairs.length === 0 ||
      Date.now() < cooldownUntilRef.current
    ) {
      return;
    }

    isRunningRef.current = true;
    clearAllTimers();

    setTargets(
      pairs.map((p) => ({
        cx: p.from.x,
        cy: p.from.y,
        r: p.hasFrom ? LATIN_R : 0.35,
        visible: p.hasFrom,
        charIdx: p.from.charIdx,
      }))
    );
    setCharPhases(WORD.map(() => "rest"));
    setPhase("animating");

    // 1) KŌTAI -> 抗体
    runMeltScrambleSettle("to-kanji", 0, () => {
      setPhase("hold-kanji");

      // 2) Hold 抗体 3 seconds, then 抗体 -> KŌTAI
      schedule(() => {
        setTargets(
          pairs.map((p) => ({
            cx: p.to.x,
            cy: p.to.y,
            r: p.hasTo ? KANJI_R : 0.35,
            visible: p.hasTo,
            charIdx: p.to.charIdx,
          }))
        );
        setCharPhases(WORD.map(() => "rest"));
        setPhase("animating");

        runMeltScrambleSettle("to-latin", 0, () => {
          setPhase("rest-latin");
          setCharPhases(WORD.map(() => "rest"));
          isRunningRef.current = false;
          cooldownUntilRef.current = Date.now() + 1500;
        });
      }, 3000);
    });
  }, [
    clearAllTimers,
    pairs,
    prefersReducedMotion,
    runMeltScrambleSettle,
    schedule,
  ]);

  // Play once on first scroll into view
  useEffect(() => {
    if (
      inView &&
      pairs.length > 0 &&
      !hasAutoPlayedRef.current &&
      !prefersReducedMotion
    ) {
      hasAutoPlayedRef.current = true;
      runSequence();
    }
  }, [inView, pairs.length, prefersReducedMotion, runSequence]);

  return (
    <svg
      ref={svgRef}
      role="img"
      aria-label="Kōtai, 抗体, antibody"
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      onPointerEnter={runSequence}
      style={{ overflow: "visible" }}
      className="mx-auto block h-auto w-[90%] cursor-pointer select-none max-md:w-full"
    >
      <defs>
        <filter
          id="goo"
          filterUnits="userSpaceOnUse"
          x={-VIEW_W * 0.2}
          y={-VIEW_H * 0.2}
          width={VIEW_W * 1.4}
          height={VIEW_H * 1.4}
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur
            in="SourceGraphic"
            stdDeviation={GOO_STD_DEV}
            result="blur"
          />
          <feColorMatrix
            in="blur"
            type="matrix"
            values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 18 -7"
            result="goo"
          />
          <feComposite in="SourceGraphic" in2="goo" operator="atop" />
        </filter>
      </defs>

      <g filter="url(#goo)" aria-hidden="true">
        {prefersReducedMotion || phase === "rest-latin" || pairs.length === 0
          ? latinDots.map((dot, idx) => (
              <circle
                key={`latin-${idx}`}
                cx={dot.x}
                cy={dot.y}
                r={LATIN_R}
                fill="var(--ink)"
              />
            ))
          : phase === "hold-kanji"
            ? kanjiDots.map((dot, idx) => (
                <circle
                  key={`kanji-${idx}`}
                  cx={dot.x}
                  cy={dot.y}
                  r={KANJI_R}
                  fill="var(--ink)"
                />
              ))
            : targets.map((t, idx) => {
                if (!t.visible) return null;
                const cp = charPhases[t.charIdx] ?? "rest";
                const transition =
                  cp === "melt"
                    ? MELT_TRANSITION
                    : cp === "scramble"
                      ? SCRAMBLE_TRANSITION
                      : SETTLE_TRANSITION;
                return (
                  <motion.circle
                    key={`anim-${idx}`}
                    cx={t.cx}
                    cy={t.cy}
                    r={t.r}
                    fill="var(--ink)"
                    animate={{ cx: t.cx, cy: t.cy, r: t.r }}
                    transition={transition}
                  />
                );
              })}
      </g>
    </svg>
  );
}
