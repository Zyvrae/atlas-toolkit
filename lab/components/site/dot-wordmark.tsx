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
const PAD = CELL * 2; // 22 (2 cells padding on every side)
const BOX_W = TOTAL_COLS * CELL; // 517
const BOX_H = TOTAL_ROWS * CELL; // 121
const BOX_X = PAD;
const BOX_Y = PAD;
const VIEW_W = BOX_W + PAD * 2; // 561
const VIEW_H = BOX_H + PAD * 2; // 165
const CENTER_X = VIEW_W / 2;
const CENTER_Y = VIEW_H / 2;

const R = CELL * 0.46; // 5.06
const SWELL_R = R * 1.15;
const GOO_REST_STD = Number((R * 0.28).toFixed(2)); // 1.42
const GOO_BOOST_STD = Number((R * 0.45).toFixed(2)); // 2.28
const MAX_DOTS = 319;

type Phase =
  | "rest-latin"
  | "vortex"
  | "bloom"
  | "settle-kanji"
  | "hold-kanji"
  | "unzip"
  | "land"
  | "settle-latin";

interface Point {
  x: number;
  y: number;
}

interface Pair {
  from: Point;
  to: Point;
  hasFrom: boolean;
  hasTo: boolean;
  clusterX: number;
  clusterY: number;
  vortexMidX: number;
  vortexMidY: number;
  bloomMidX: number;
  bloomMidY: number;
  distNorm: number;
  angleNorm: number;
  laneX: number;
  laneY: number;
  laneWaveY: number;
  landNormX: number;
  moveDuration: number;
}

const SETTLE_TRANSITION: Transition = {
  type: "spring",
  stiffness: 420,
  damping: 26,
};

const SMOOTH_EASE = [0.45, 0, 0.15, 1] as const;

function clamp(v: number, min: number, max: number) {
  return v < min ? min : v > max ? max : v;
}

function buildLatinDots(): Point[] {
  const pts: Point[] = [];

  WORD.forEach((letter, letterIdx) => {
    const grid = LETTERS[letter];
    const colOffset = letterIdx * (LETTER_COLS + GAP_COLS);

    if (letter === "O") {
      // 4-dot macron bar 1 row above O
      for (const c of [1.5, 2.5, 3.5, 4.5]) {
        pts.push({
          x: BOX_X + (colOffset + c) * CELL + CELL / 2,
          y: BOX_Y + CELL / 2,
        });
      }
    }

    grid.forEach((rowStr, rowIdx) => {
      for (let colIdx = 0; colIdx < rowStr.length; colIdx++) {
        if (rowStr[colIdx] === "1") {
          pts.push({
            x: BOX_X + (colOffset + colIdx) * CELL + CELL / 2,
            y: BOX_Y + (rowIdx + MACRON_ROWS) * CELL + CELL / 2,
          });
        }
      }
    });
  });

  return pts.sort((a, b) => a.x - b.x || a.y - b.y);
}

function sampleKanjiInBox(font: string): Point[] {
  const srcW = 700;
  const srcH = 220;
  const src = document.createElement("canvas");
  src.width = srcW;
  src.height = srcH;
  const sctx = src.getContext("2d");
  if (!sctx) return [];

  sctx.fillStyle = "#000000";
  sctx.textAlign = "center";
  sctx.textBaseline = "middle";
  sctx.font = `900 132px ${font}, "Noto Sans JP", sans-serif`;
  sctx.fillText("抗", srcW / 2 - 120, srcH / 2 + 4);
  sctx.fillText("体", srcW / 2 + 120, srcH / 2 + 4);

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

  const norm = document.createElement("canvas");
  norm.width = BOX_W;
  norm.height = BOX_H;
  const nctx = norm.getContext("2d");
  if (!nctx) return [];

  nctx.drawImage(
    src,
    minX,
    minY,
    maxX - minX + 1,
    maxY - minY + 1,
    0,
    0,
    BOX_W,
    BOX_H
  );

  const img = nctx.getImageData(0, 0, BOX_W, BOX_H).data;
  const pts: Point[] = [];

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
        pts.push({ x: BOX_X + cx, y: BOX_Y + cy });
      }
    }
  }

  return pts.slice(0, MAX_DOTS).sort((a, b) => a.x - b.x || a.y - b.y);
}

function nearestPoint(target: Point, candidates: Point[]): Point {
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

function rotateClamped(x: number, y: number, rad: number, scale: number) {
  const dx = (x - CENTER_X) * scale;
  const dy = (y - CENTER_Y) * scale;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: clamp(CENTER_X + dx * cos - dy * sin, PAD, VIEW_W - PAD),
    y: clamp(CENTER_Y + dx * sin + dy * cos, PAD, VIEW_H - PAD),
  };
}

function buildPairs(latin: Point[], kanji: Point[]): Pair[] {
  const minLen = Math.min(latin.length, kanji.length);
  const raw: { from: Point; to: Point; hasFrom: boolean; hasTo: boolean }[] = [];

  for (let i = 0; i < minLen; i++) {
    raw.push({ from: latin[i], to: kanji[i], hasFrom: true, hasTo: true });
  }
  if (latin.length > minLen) {
    for (let i = minLen; i < latin.length; i++) {
      raw.push({
        from: latin[i],
        to: nearestPoint(latin[i], kanji),
        hasFrom: true,
        hasTo: false,
      });
    }
  } else if (kanji.length > minLen) {
    for (let i = minLen; i < kanji.length; i++) {
      raw.push({
        from: nearestPoint(kanji[i], latin),
        to: kanji[i],
        hasFrom: false,
        hasTo: true,
      });
    }
  }

  const maxDist = Math.hypot(BOX_W / 2, BOX_H / 2) || 1;
  const laneH = BOX_H / 5;

  return raw.map((item, idx) => {
    const dist = Math.hypot(item.from.x - CENTER_X, item.from.y - CENTER_Y);
    const distNorm = Math.min(1, dist / maxDist);

    const vortexMid = rotateClamped(item.from.x, item.from.y, Math.PI / 3, 0.65);
    const cluster = rotateClamped(item.from.x, item.from.y, (2 * Math.PI) / 3, 0.32);

    const targetAngle = Math.atan2(item.to.y - CENTER_Y, item.to.x - CENTER_X);
    const angleNorm = (targetAngle + Math.PI) / (2 * Math.PI);
    const bloomMid = rotateClamped(item.to.x, item.to.y, -Math.PI / 4, 0.72);

    const laneIdx = clamp(
      Math.floor(((item.from.y - BOX_Y) / BOX_H) * 5),
      0,
      4
    );
    const laneY = clamp(BOX_Y + (laneIdx + 0.5) * laneH, PAD, VIEW_H - PAD);
    const laneX = clamp(
      item.to.x + (idx % 3 === 0 ? 44 : 22),
      PAD,
      VIEW_W - PAD
    );
    const waveSign = idx % 2 === 0 ? 1 : -1;

    return {
      ...item,
      clusterX: cluster.x,
      clusterY: cluster.y,
      vortexMidX: vortexMid.x,
      vortexMidY: vortexMid.y,
      bloomMidX: bloomMid.x,
      bloomMidY: bloomMid.y,
      distNorm,
      angleNorm,
      laneX,
      laneY,
      laneWaveY: clamp(laneY + waveSign * 6, PAD, VIEW_H - PAD),
      landNormX: clamp((item.from.x - BOX_X) / BOX_W, 0, 1),
      moveDuration: 0.7 + ((idx * 37) % 200) / 1000, // 700-900ms per dot
    };
  });
}

export function DotWordmark() {
  const prefersReducedMotion = useReducedMotion();
  const latinDots = useMemo(() => buildLatinDots(), []);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const inView = useInView(svgRef, { once: true, amount: 0.3 });

  const [kanjiDots, setKanjiDots] = useState<Point[]>([]);
  const [phase, setPhase] = useState<Phase>("rest-latin");

  const isRunningRef = useRef(false);
  const cooldownUntilRef = useRef(0);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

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

    // KŌTAI -> 抗体 (overlapping smooth moves)
    setPhase("vortex");
    schedule(() => setPhase("bloom"), 420);
    schedule(() => setPhase("settle-kanji"), 1350);
    schedule(() => setPhase("hold-kanji"), 1600);

    // Hold 抗体 3 seconds (1600 -> 4600ms), then return to KŌTAI
    schedule(() => setPhase("unzip"), 4600);
    schedule(() => setPhase("land"), 5150);
    schedule(() => setPhase("settle-latin"), 6050);
    schedule(() => {
      setPhase("rest-latin");
      isRunningRef.current = false;
      cooldownUntilRef.current = Date.now() + 1500;
    }, 6300);
  }, [clearAllTimers, pairs.length, prefersReducedMotion, schedule]);

  // Play once on first scroll into view
  const hasAutoPlayedRef = useRef(false);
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

  const isMoving =
    phase === "vortex" ||
    phase === "bloom" ||
    phase === "unzip" ||
    phase === "land";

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
          <motion.feGaussianBlur
            in="SourceGraphic"
            initial={{ stdDeviation: GOO_REST_STD }}
            animate={{ stdDeviation: isMoving ? GOO_BOOST_STD : GOO_REST_STD }}
            transition={{ duration: 0.3, ease: "easeInOut" }}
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
                r={R}
                fill="var(--ink)"
              />
            ))
          : phase === "hold-kanji"
            ? kanjiDots.map((dot, idx) => (
                <circle
                  key={`kanji-${idx}`}
                  cx={dot.x}
                  cy={dot.y}
                  r={R}
                  fill="var(--ink)"
                />
              ))
            : pairs.map((pair, idx) => {
                if (phase === "vortex") {
                  if (!pair.hasFrom) return null;
                  return (
                    <motion.circle
                      key={`pair-${idx}`}
                      cx={pair.from.x}
                      cy={pair.from.y}
                      r={R}
                      fill="var(--ink)"
                      animate={{
                        cx: [pair.from.x, pair.vortexMidX, pair.clusterX],
                        cy: [pair.from.y, pair.vortexMidY, pair.clusterY],
                        r: [R, SWELL_R, SWELL_R],
                      }}
                      transition={{
                        duration: pair.moveDuration,
                        delay: (1 - pair.distNorm) * 0.14,
                        times: [0, 0.5, 1],
                        ease: SMOOTH_EASE,
                      }}
                    />
                  );
                }

                if (phase === "bloom") {
                  if (!pair.hasTo) return null;
                  return (
                    <motion.circle
                      key={`pair-${idx}`}
                      cx={pair.clusterX}
                      cy={pair.clusterY}
                      r={pair.hasFrom ? SWELL_R : 0.35}
                      fill="var(--ink)"
                      animate={{
                        cx: [pair.clusterX, pair.bloomMidX, pair.to.x],
                        cy: [pair.clusterY, pair.bloomMidY, pair.to.y],
                        r: [pair.hasFrom ? SWELL_R : 0.35, SWELL_R, R],
                      }}
                      transition={{
                        duration: pair.moveDuration,
                        delay: pair.angleNorm * 0.18,
                        times: [0, 0.5, 1],
                        ease: SMOOTH_EASE,
                      }}
                    />
                  );
                }

                if (phase === "settle-kanji") {
                  if (!pair.hasTo) return null;
                  return (
                    <motion.circle
                      key={`pair-${idx}`}
                      cx={pair.to.x}
                      cy={pair.to.y}
                      r={R}
                      fill="var(--ink)"
                      animate={{ cx: pair.to.x, cy: pair.to.y, r: R }}
                      transition={SETTLE_TRANSITION}
                    />
                  );
                }

                if (phase === "unzip") {
                  if (!pair.hasFrom && !pair.hasTo) return null;
                  return (
                    <motion.circle
                      key={`pair-${idx}`}
                      cx={pair.to.x}
                      cy={pair.to.y}
                      r={pair.hasTo ? R : 0.35}
                      fill="var(--ink)"
                      animate={{
                        cx: [pair.to.x, (pair.to.x + pair.laneX) / 2, pair.laneX],
                        cy: [pair.to.y, pair.laneWaveY, pair.laneY],
                        r: [pair.hasTo ? R : 0.35, SWELL_R, pair.hasFrom ? SWELL_R : 0.35],
                      }}
                      transition={{
                        duration: pair.moveDuration,
                        times: [0, 0.5, 1],
                        ease: SMOOTH_EASE,
                      }}
                    />
                  );
                }

                if (phase === "land") {
                  if (!pair.hasFrom) return null;
                  return (
                    <motion.circle
                      key={`pair-${idx}`}
                      cx={pair.laneX}
                      cy={pair.laneY}
                      r={SWELL_R}
                      fill="var(--ink)"
                      animate={{
                        cx: pair.from.x,
                        cy: pair.from.y,
                        r: R,
                      }}
                      transition={{
                        duration: pair.moveDuration,
                        delay: pair.landNormX * 0.18,
                        ease: SMOOTH_EASE,
                      }}
                    />
                  );
                }

                // settle-latin
                if (!pair.hasFrom) return null;
                return (
                  <motion.circle
                    key={`pair-${idx}`}
                    cx={pair.from.x}
                    cy={pair.from.y}
                    r={R}
                    fill="var(--ink)"
                    animate={{ cx: pair.from.x, cy: pair.from.y, r: R }}
                    transition={SETTLE_TRANSITION}
                  />
                );
              })}
      </g>
    </svg>
  );
}
