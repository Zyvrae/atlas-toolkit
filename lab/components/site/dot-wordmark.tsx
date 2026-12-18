"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, useInView, useReducedMotion, type Transition } from "motion/react";

const VIEW_W = 644;
const VIEW_H = 204;
const BOX_W = 462; // 42 * 11
const BOX_H = 132; // 12 * 11
const BOX_X = (VIEW_W - BOX_W) / 2; // 91
const BOX_Y = (VIEW_H - BOX_H) / 2; // 36
const CENTER_X = VIEW_W / 2;
const CENTER_Y = VIEW_H / 2;

const CELL = 11;
const R = CELL * 0.46; // 5.06
const PULSE_R = R * 1.25;
const GOO_STD_DEV = Number((R * 0.28).toFixed(2)); // 1.42
const MAX_DOTS = 319;

type Phase =
  | "rest-latin"
  | "pulse"
  | "vortex"
  | "bloom"
  | "settle-kanji"
  | "hold-kanji"
  | "shimmer"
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
}

const PULSE_TRANSITION: Transition = {
  duration: 0.12,
  ease: [0.65, 0, 0.35, 1],
};

const SHIMMER_TRANSITION: Transition = {
  duration: 0.15,
  ease: [0.65, 0, 0.35, 1],
};

const SETTLE_TRANSITION: Transition = {
  type: "spring",
  stiffness: 500,
  damping: 24,
};

function sampleTextInBox(
  drawFn: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
): Point[] {
  const srcW = 700;
  const srcH = 220;
  const src = document.createElement("canvas");
  src.width = srcW;
  src.height = srcH;
  const sctx = src.getContext("2d");
  if (!sctx) return [];

  drawFn(sctx, srcW, srcH);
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
  const cols = Math.floor(BOX_W / CELL);
  const rows = Math.floor(BOX_H / CELL);
  const pts: Point[] = [];

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const cx = col * CELL + CELL / 2;
      const cy = row * CELL + CELL / 2;

      let filledCount = 0;
      for (const oy of [-0.28, 0, 0.28]) {
        for (const ox of [-0.28, 0, 0.28]) {
          const sx = Math.min(BOX_W - 1, Math.max(0, Math.round(cx + ox * CELL)));
          const sy = Math.min(BOX_H - 1, Math.max(0, Math.round(cy + oy * CELL)));
          if (img[(sy * BOX_W + sx) * 4 + 3] > 75) {
            filledCount++;
          }
        }
      }

      if (filledCount >= 5) {
        pts.push({
          x: BOX_X + cx,
          y: BOX_Y + cy,
        });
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

function rotateAroundCenter(x: number, y: number, rad: number, scale: number) {
  const dx = (x - CENTER_X) * scale;
  const dy = (y - CENTER_Y) * scale;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: CENTER_X + dx * cos - dy * sin,
    y: CENTER_Y + dx * sin + dy * cos,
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

    const vortexMid = rotateAroundCenter(item.from.x, item.from.y, Math.PI / 3, 0.62);
    const cluster = rotateAroundCenter(item.from.x, item.from.y, (2 * Math.PI) / 3, 0.28);

    // Continue clockwise sweep into target
    const targetAngle = Math.atan2(item.to.y - CENTER_Y, item.to.x - CENTER_X);
    const angleNorm = (targetAngle + Math.PI) / (2 * Math.PI);
    const bloomMid = rotateAroundCenter(item.to.x, item.to.y, -Math.PI / 4, 0.68);

    // 5 horizontal lanes for stream return
    const laneIdx = Math.min(
      4,
      Math.max(0, Math.floor(((item.from.y - BOX_Y) / BOX_H) * 5))
    );
    const laneY = BOX_Y + (laneIdx + 0.5) * laneH;
    const laneX =
      BOX_X +
      Math.min(
        BOX_W,
        Math.max(0, item.to.x - BOX_X + (idx % 3 === 0 ? 48 : 24))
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
      laneWaveY: laneY + waveSign * 6,
      landNormX: Math.min(1, Math.max(0, (item.from.x - BOX_X) / BOX_W)),
    };
  });
}

export function DotWordmark() {
  const prefersReducedMotion = useReducedMotion();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const inView = useInView(svgRef, { once: true, amount: 0.3 });

  const [latinDots, setLatinDots] = useState<Point[]>([]);
  const [kanjiDots, setKanjiDots] = useState<Point[]>([]);
  const [phase, setPhase] = useState<Phase>("rest-latin");

  const isRunningRef = useRef(false);
  const cooldownUntilRef = useRef(0);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const pairs = useMemo(() => {
    if (latinDots.length === 0 || kanjiDots.length === 0) return [];
    return buildPairs(latinDots, kanjiDots);
  }, [latinDots, kanjiDots]);

  useEffect(() => {
    let cancelled = false;

    async function sampleBoth() {
      if (typeof document === "undefined") return;
      await document.fonts.ready;
      if (cancelled) return;

      const computed = getComputedStyle(document.documentElement)
        .getPropertyValue("--font-noto-sans-jp")
        .trim();
      const font = computed || '"Noto Sans JP"';

      const latin = sampleTextInBox((ctx, w, h) => {
        ctx.fillStyle = "#000000";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = `900 120px ${font}, "Noto Sans JP", sans-serif`;
        ctx.fillText("KŌTAI", w / 2, h / 2 + 4);
      });

      const kanji = sampleTextInBox((ctx, w, h) => {
        ctx.fillStyle = "#000000";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = `900 132px ${font}, "Noto Sans JP", sans-serif`;
        ctx.fillText("抗", w / 2 - 115, h / 2 + 4);
        ctx.fillText("体", w / 2 + 115, h / 2 + 4);
      });

      if (!cancelled) {
        setLatinDots(latin);
        setKanjiDots(kanji);
      }
    }

    sampleBoth();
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

  const startReturnToLatin = useCallback(() => {
    clearAllTimers();
    setPhase("shimmer");
    schedule(() => setPhase("unzip"), 150);
    schedule(() => setPhase("land"), 800);
    schedule(() => setPhase("settle-latin"), 1400);
    schedule(() => {
      setPhase("rest-latin");
      isRunningRef.current = false;
      cooldownUntilRef.current = Date.now() + 300;
    }, 1650);
  }, [clearAllTimers, schedule]);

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

    // KŌTAI -> 抗体 ("absorb", ~1.6s)
    setPhase("pulse");
    schedule(() => setPhase("vortex"), 120);
    schedule(() => setPhase("bloom"), 600);
    schedule(() => setPhase("settle-kanji"), 1350);
    schedule(() => setPhase("hold-kanji"), 1600);

    // Hold 抗体 2.0s, then automatically return to KŌTAI
    schedule(() => {
      startReturnToLatin();
    }, 3600);
  }, [
    clearAllTimers,
    pairs.length,
    prefersReducedMotion,
    schedule,
    startReturnToLatin,
  ]);

  function handlePointerLeave() {
    if (phase === "hold-kanji") {
      startReturnToLatin();
    }
  }

  // Auto-play once on first scroll into view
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

  return (
    <svg
      ref={svgRef}
      role="img"
      aria-label="Kōtai, 抗体, antibody"
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      onPointerEnter={runSequence}
      onPointerLeave={handlePointerLeave}
      className="mx-auto block h-auto w-[88%] cursor-pointer select-none max-md:w-full"
    >
      <defs>
        <filter id="goo" colorInterpolationFilters="sRGB">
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
                if (phase === "pulse") {
                  if (!pair.hasFrom) return null;
                  return (
                    <motion.circle
                      key={`pair-${idx}`}
                      cx={pair.from.x}
                      cy={pair.from.y}
                      r={R}
                      fill="var(--ink)"
                      animate={{ r: [R, PULSE_R, R] }}
                      transition={PULSE_TRANSITION}
                    />
                  );
                }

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
                        r: R,
                      }}
                      transition={{
                        duration: 0.33,
                        delay: (1 - pair.distNorm) * 0.15,
                        times: [0, 0.5, 1],
                        ease: [0.65, 0, 0.35, 1],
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
                      r={pair.hasFrom ? R : 0.25}
                      fill="var(--ink)"
                      animate={{
                        cx: [pair.clusterX, pair.bloomMidX, pair.to.x],
                        cy: [pair.clusterY, pair.bloomMidY, pair.to.y],
                        r: R,
                      }}
                      transition={{
                        duration: 0.5,
                        delay: pair.angleNorm * 0.25,
                        times: [0, 0.5, 1],
                        ease: [0.16, 1, 0.3, 1],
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

                if (phase === "shimmer") {
                  if (!pair.hasTo) return null;
                  const jx = (idx % 2 === 0 ? 1 : -1) * 1.5;
                  const jy = (idx % 3 === 0 ? 1 : -1) * 1.5;
                  return (
                    <motion.circle
                      key={`pair-${idx}`}
                      cx={pair.to.x}
                      cy={pair.to.y}
                      r={R}
                      fill="var(--ink)"
                      animate={{
                        cx: [pair.to.x, pair.to.x + jx, pair.to.x - jx, pair.to.x],
                        cy: [pair.to.y, pair.to.y - jy, pair.to.y + jy, pair.to.y],
                      }}
                      transition={SHIMMER_TRANSITION}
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
                      r={pair.hasTo ? R : 0.25}
                      fill="var(--ink)"
                      animate={{
                        cx: [pair.to.x, (pair.to.x + pair.laneX) / 2, pair.laneX],
                        cy: [pair.to.y, pair.laneWaveY, pair.laneY],
                        r: pair.hasFrom ? R : 0.25,
                      }}
                      transition={{
                        duration: 0.65,
                        times: [0, 0.5, 1],
                        ease: [0.65, 0, 0.35, 1],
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
                      r={R}
                      fill="var(--ink)"
                      animate={{
                        cx: pair.from.x,
                        cy: pair.from.y,
                        r: R,
                      }}
                      transition={{
                        duration: 0.35,
                        delay: pair.landNormX * 0.25,
                        ease: [0.22, 1, 0.36, 1],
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
