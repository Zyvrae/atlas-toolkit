"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useInView, useReducedMotion } from "motion/react";

const VIEW_W = 644;
const VIEW_H = 204;
const BOX_W = 462;
const BOX_H = 132;
const BOX_X = (VIEW_W - BOX_W) / 2; // 91
const BOX_Y = (VIEW_H - BOX_H) / 2; // 36
const CENTER_X = VIEW_W / 2;
const CENTER_Y = VIEW_H / 2;

const CELL = 11;
const R = CELL * 0.46; // 5.06
const GOO_REST_STD = R * 0.28;
const GOO_MOVE_STD = R * 0.6;
const MAX_DOTS = 319;

const SPRING_STIFFNESS = 0.09;
const SPRING_DAMPING = 0.82;

type Mode = "rest-latin" | "to-kanji" | "hold-kanji" | "to-latin";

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
  bloomMidX: number;
  bloomMidY: number;
  distNorm: number;
  angleNorm: number;
  laneX: number;
  laneY: number;
  laneWaveAmp: number;
  landNormX: number;
}

interface DotState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  idleAmp: number;
  idlePeriod: number;
  idlePhase: number;
}

function clamp01(v: number) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function cubicBezier(p1x: number, p1y: number, p2x: number, p2y: number, t: number) {
  const u = 1 - t;
  // Approximate t -> y via Newton-Raphson for x(s)=t
  let s = t;
  for (let i = 0; i < 4; i++) {
    const us = 1 - s;
    const x = 3 * us * us * s * p1x + 3 * us * s * s * p2x + s * s * s;
    const dx =
      3 * us * us * p1x +
      6 * us * s * (p2x - p1x) +
      3 * s * s * (1 - p2x);
    if (Math.abs(dx) < 1e-5) break;
    s = clamp01(s - (x - t) / dx);
  }
  const us = 1 - s;
  return 3 * us * us * s * p1y + 3 * us * s * s * p2y + s * s * s + 0 * u;
}

function quadBezier(p0: number, p1: number, p2: number, t: number) {
  const u = 1 - t;
  return u * u * p0 + 2 * u * t * p1 + t * t * p2;
}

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
    const cluster = rotateAroundCenter(item.from.x, item.from.y, (2 * Math.PI) / 3, 0.28);

    const targetAngle = Math.atan2(item.to.y - CENTER_Y, item.to.x - CENTER_X);
    const angleNorm = (targetAngle + Math.PI) / (2 * Math.PI);
    const bloomMid = rotateAroundCenter(item.to.x, item.to.y, -Math.PI / 4, 0.68);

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
      bloomMidX: bloomMid.x,
      bloomMidY: bloomMid.y,
      distNorm,
      angleNorm,
      laneX,
      laneY,
      laneWaveAmp: waveSign * 6,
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

  const circleRefs = useRef<(SVGCircleElement | null)[]>([]);
  const blurRef = useRef<SVGFEGaussianBlurElement | null>(null);
  const matrixRef = useRef<SVGFEColorMatrixElement | null>(null);

  const pairs = useMemo(() => {
    if (latinDots.length === 0 || kanjiDots.length === 0) return [];
    return buildPairs(latinDots, kanjiDots);
  }, [latinDots, kanjiDots]);

  const modeRef = useRef<Mode>("rest-latin");
  const phaseStartRef = useRef<number>(0);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cooldownUntilRef = useRef<number>(0);
  const smoothLiqRef = useRef<number>(0);
  const dotStatesRef = useRef<DotState[]>([]);
  const rafRef = useRef<number | null>(null);
  const hasAutoPlayedRef = useRef(false);

  // Sample both words once fonts are ready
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

  // Initialize physics states whenever pairs are ready
  useEffect(() => {
    dotStatesRef.current = pairs.map((p, idx) => ({
      x: p.from.x,
      y: p.from.y,
      vx: 0,
      vy: 0,
      r: p.hasFrom ? R : 0,
      idleAmp: 0.45 + (idx % 3) * 0.07,
      idlePeriod: 3 + (idx % 5) * 0.5,
      idlePhase: (idx * 1.37) % (Math.PI * 2),
    }));
  }, [pairs]);

  const startToKanji = useCallback(() => {
    if (
      prefersReducedMotion ||
      pairs.length === 0 ||
      modeRef.current !== "rest-latin" ||
      performance.now() < cooldownUntilRef.current
    ) {
      return;
    }
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    modeRef.current = "to-kanji";
    phaseStartRef.current = performance.now();
  }, [pairs.length, prefersReducedMotion]);

  const startToLatin = useCallback(() => {
    if (prefersReducedMotion || pairs.length === 0) return;
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (modeRef.current === "hold-kanji" || modeRef.current === "to-kanji") {
      modeRef.current = "to-latin";
      phaseStartRef.current = performance.now();
    }
  }, [pairs.length, prefersReducedMotion]);

  // Physics + choreography rAF loop
  useEffect(() => {
    if (prefersReducedMotion || pairs.length === 0) return;

    let lastNow = performance.now();
    let frameCount = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;
      const frames = dt * 60;
      frameCount++;

      const mode = modeRef.current;
      const elapsed = now - phaseStartRef.current;
      const states = dotStatesRef.current;

      // Mode transitions
      if (mode === "to-kanji" && elapsed >= 1500) {
        modeRef.current = "hold-kanji";
        if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
        holdTimerRef.current = setTimeout(() => {
          if (modeRef.current === "hold-kanji") {
            modeRef.current = "to-latin";
            phaseStartRef.current = performance.now();
          }
        }, 2000);
      } else if (mode === "to-latin" && elapsed >= 1550) {
        modeRef.current = "rest-latin";
        cooldownUntilRef.current = performance.now() + 300;
      }

      const isResting = mode === "rest-latin" || mode === "hold-kanji";
      // At rest, throttle idle breathing updates to ~15fps to keep CPU calm
      if (isResting && smoothLiqRef.current < 0.01 && frameCount % 4 !== 0) {
        rafRef.current = requestAnimationFrame(tick);
        return;
      }

      let speedSum = 0;
      let activeCount = 0;
      const k = SPRING_STIFFNESS * frames;
      const damp = Math.pow(SPRING_DAMPING, frames);

      for (let i = 0; i < pairs.length; i++) {
        const pair = pairs[i];
        const st = states[i];
        const el = circleRefs.current[i];
        if (!st || !el) continue;

        let tx = pair.from.x;
        let ty = pair.from.y;
        let tr = pair.hasFrom ? R : 0;

        if (mode === "rest-latin") {
          if (pair.hasFrom) {
            const wave = Math.sin(
              (now / 1000) * ((Math.PI * 2) / st.idlePeriod) + st.idlePhase
            );
            tx = pair.from.x + wave * st.idleAmp;
            ty = pair.from.y + Math.cos((now / 1000) * 1.4 + st.idlePhase) * st.idleAmp;
            tr = R;
          } else {
            tr = 0;
          }
        } else if (mode === "hold-kanji") {
          if (pair.hasTo) {
            const wave = Math.sin(
              (now / 1000) * ((Math.PI * 2) / st.idlePeriod) + st.idlePhase
            );
            tx = pair.to.x + wave * st.idleAmp;
            ty = pair.to.y + Math.cos((now / 1000) * 1.4 + st.idlePhase) * st.idleAmp;
            tr = R;
          } else {
            tr = 0;
          }
        } else if (mode === "to-kanji") {
          if (elapsed < 120) {
            // 0-120ms: pulse breathe in
            const p = Math.sin((elapsed / 120) * Math.PI);
            tx = pair.from.x;
            ty = pair.from.y;
            tr = pair.hasFrom ? R * (1 + 0.25 * p) : 0;
          } else if (elapsed < 600) {
            // 120-600ms: vortex spiral inward clockwise, outer dots first
            const stagger = (1 - pair.distNorm) * 140;
            const u = clamp01((elapsed - 120 - stagger) / 340);
            const e = cubicBezier(0.65, 0, 0.35, 1, u);
            const angle = e * ((2 * Math.PI) / 3);
            const scale = 1 - e * (1 - 0.28);
            const pos = rotateAroundCenter(pair.from.x, pair.from.y, angle, scale);
            tx = pos.x;
            ty = pos.y;
            tr = pair.hasFrom ? R : 0;
          } else {
            // 600-1350ms+: bloom out along curved clockwise paths, staggered by target angle
            const stagger = pair.angleNorm * 250;
            const u = clamp01((elapsed - 600 - stagger) / 500);
            const e = cubicBezier(0.16, 1, 0.3, 1, u);
            tx = quadBezier(pair.clusterX, pair.bloomMidX, pair.to.x, e);
            ty = quadBezier(pair.clusterY, pair.bloomMidY, pair.to.y, e);
            tr = pair.hasTo ? R : 0;
          }
        } else if (mode === "to-latin") {
          if (elapsed < 150) {
            // 0-150ms: kanji strokes shimmer
            const s = Math.sin((elapsed / 150) * Math.PI * 4 + i);
            tx = pair.to.x + s * 1.5;
            ty = pair.to.y + Math.cos(elapsed * 0.1 + i) * 1.5;
            tr = pair.hasTo ? R : 0;
          } else if (elapsed < 800) {
            // 150-800ms: unzip into 5 flowing horizontal lanes with sine wave
            const u = clamp01((elapsed - 150) / 650);
            const e = cubicBezier(0.65, 0, 0.35, 1, u);
            tx = pair.to.x + (pair.laneX - pair.to.x) * e;
            ty =
              pair.to.y +
              (pair.laneY - pair.to.y) * e +
              Math.sin(e * Math.PI * 2) * pair.laneWaveAmp;
            tr = pair.hasTo || pair.hasFrom ? R : 0;
          } else {
            // 800-1400ms+: peel off stream left-to-right into KŌTAI
            const stagger = pair.landNormX * 250;
            const u = clamp01((elapsed - 800 - stagger) / 350);
            const e = cubicBezier(0.22, 1, 0.36, 1, u);
            tx = pair.laneX + (pair.from.x - pair.laneX) * e;
            ty = pair.laneY + (pair.from.y - pair.laneY) * e;
            tr = pair.hasFrom ? R : 0;
          }
        }

        // Spring physics
        st.vx = (st.vx + (tx - st.x) * k) * damp;
        st.vy = (st.vy + (ty - st.y) * k) * damp;
        st.x += st.vx * frames;
        st.y += st.vy * frames;

        const speed = Math.hypot(st.vx, st.vy);
        if (tr > 0) {
          speedSum += speed;
          activeCount++;
        }

        // Stretch and swell based on speed
        const desiredR = tr * (1 + Math.min(speed / 18, 0.35));
        st.r += (desiredR - st.r) * Math.min(1, 0.25 * frames);

        if (st.r < 0.35) {
          el.style.display = "none";
        } else {
          el.style.display = "";
          el.setAttribute("cx", st.x.toFixed(2));
          el.setAttribute("cy", st.y.toFixed(2));
          el.setAttribute("r", st.r.toFixed(2));
        }
      }

      // Liquid goo filter modulation smoothed over ~200ms
      const avgSpeed = activeCount > 0 ? speedSum / activeCount : 0;
      const targetLiq = clamp01(avgSpeed / 5.5);
      smoothLiqRef.current +=
        (targetLiq - smoothLiqRef.current) * (1 - Math.exp(-dt / 0.08));
      const liq = smoothLiqRef.current;

      if (blurRef.current && matrixRef.current) {
        const std = GOO_REST_STD + liq * (GOO_MOVE_STD - GOO_REST_STD);
        const slope = 18 + liq * 6;
        const intercept = -7 - liq * 3;
        blurRef.current.setAttribute("stdDeviation", std.toFixed(2));
        matrixRef.current.setAttribute(
          "values",
          `1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 ${slope.toFixed(1)} ${intercept.toFixed(1)}`
        );
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    };
  }, [pairs, prefersReducedMotion]);

  // Auto-play once on first scroll into view
  useEffect(() => {
    if (
      inView &&
      pairs.length > 0 &&
      !hasAutoPlayedRef.current &&
      !prefersReducedMotion
    ) {
      hasAutoPlayedRef.current = true;
      startToKanji();
    }
  }, [inView, pairs.length, prefersReducedMotion, startToKanji]);

  return (
    <svg
      ref={svgRef}
      role="img"
      aria-label="Kōtai, 抗体, antibody"
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      onPointerEnter={startToKanji}
      onPointerLeave={startToLatin}
      className="mx-auto block h-auto w-[88%] cursor-pointer select-none max-md:w-full"
    >
      <defs>
        <filter id="goo" colorInterpolationFilters="sRGB">
          <feGaussianBlur
            ref={blurRef}
            in="SourceGraphic"
            stdDeviation={GOO_REST_STD.toFixed(2)}
            result="blur"
          />
          <feColorMatrix
            ref={matrixRef}
            in="blur"
            type="matrix"
            values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 18 -7"
            result="goo"
          />
          <feComposite in="SourceGraphic" in2="goo" operator="atop" />
        </filter>
      </defs>

      <g filter="url(#goo)" aria-hidden="true">
        {prefersReducedMotion || pairs.length === 0
          ? latinDots.map((dot, idx) => (
              <circle
                key={`static-${idx}`}
                cx={dot.x}
                cy={dot.y}
                r={R}
                fill="var(--ink)"
              />
            ))
          : pairs.map((pair, idx) => (
              <circle
                key={`dot-${idx}`}
                ref={(el) => {
                  circleRefs.current[idx] = el;
                }}
                cx={pair.from.x}
                cy={pair.from.y}
                r={R}
                fill="var(--ink)"
                style={pair.hasFrom ? undefined : { display: "none" }}
              />
            ))}
      </g>
    </svg>
  );
}
