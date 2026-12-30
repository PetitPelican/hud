// Loader de HUD, à la couleur du moteur de l'agent : morphing organique entre les 3 arches du logo (H → U → D).
// Léger (zéro dépendance), respecte `prefers-reduced-motion`, s'adapte au thème clair/sombre.
import { useEffect, useRef } from "react";
import type { ProviderId } from "../../../../packages/protocol/src/index.ts";
import { TEINTE } from "./Marque.tsx";

type Shape = {
  pts: readonly number[];
  dot: readonly [number, number, number, number];
};

const SHAPE_H: Shape = {
  pts: [30, 82, 30, 70, 30, 62, 30, 52, 30, 38, 39, 31, 50, 31, 61, 31, 70, 38, 70, 52, 70, 62, 70, 70, 70, 82],
  dot: [30, 17, 6.2, 1.0],
};

const SHAPE_U: Shape = {
  pts: [30, 22, 30, 34, 30, 42, 30, 52, 30, 66, 39, 73, 50, 73, 61, 73, 70, 66, 70, 52, 70, 42, 70, 34, 70, 22],
  dot: [50, 22, 4.6, 0.45],
};

const SHAPE_D: Shape = {
  pts: [24, 30, 36, 30, 44, 30, 54, 30, 68, 30, 75, 39, 75, 50, 75, 61, 68, 70, 54, 70, 44, 70, 36, 70, 24, 70],
  dot: [24, 50, 4.6, 0.45],
};

const SEQ: readonly Shape[] = [SHAPE_H, SHAPE_U, SHAPE_D];

function easeOrganic(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t < 0.5 ? Math.pow(2, 10 * (2 * t - 1)) / 2 : (2 - Math.pow(2, -10 * (2 * t - 1))) / 2;
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

function toPathD(pts: readonly number[]): string {
  const f = (n: number) => n.toFixed(1);
  return (
    `M ${f(pts[0]!)} ${f(pts[1]!)}` +
    ` C ${f(pts[2]!)} ${f(pts[3]!)}, ${f(pts[4]!)} ${f(pts[5]!)}, ${f(pts[6]!)} ${f(pts[7]!)}` +
    ` C ${f(pts[8]!)} ${f(pts[9]!)}, ${f(pts[10]!)} ${f(pts[11]!)}, ${f(pts[12]!)} ${f(pts[13]!)}` +
    ` C ${f(pts[14]!)} ${f(pts[15]!)}, ${f(pts[16]!)} ${f(pts[17]!)}, ${f(pts[18]!)} ${f(pts[19]!)}` +
    ` C ${f(pts[20]!)} ${f(pts[21]!)}, ${f(pts[22]!)} ${f(pts[23]!)}, ${f(pts[24]!)} ${f(pts[25]!)}`
  );
}

const INIT_D = toPathD(SHAPE_H.pts);

/** `fixe` : la même arche, sans mouvement. */
export function HudLoader({ moteur, size = 20, className = "", fixe = false }: { moteur: ProviderId; size?: number; className?: string; fixe?: boolean }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const outerRef = useRef<SVGPathElement>(null);
  const hollowRef = useRef<SVGPathElement>(null);
  const dotRef = useRef<SVGCircleElement>(null);

  useEffect(() => {
    const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced || fixe) return;

    let raf = 0;
    let clock = 0;
    let lastTs: number | null = null;
    const small = size <= 28;
    const holdDur = 0.34;
    const moveDur = 0.86;
    const stepDur = holdDur + moveDur;
    const total = SEQ.length * stepDur;
    const curPts = new Array<number>(26);

    const frame = (now: number) => {
      if (lastTs === null) lastTs = now;
      const dt = Math.max(0, Math.min(0.05, (now - lastTs) / 1000));
      lastTs = now;
      clock += dt;

      const tCycle = ((clock % total) + total) % total;
      const stepIdx = Math.floor(tCycle / stepDur);
      const local = tCycle - stepIdx * stepDur;
      const from = SEQ[stepIdx]!;
      const to = SEQ[(stepIdx + 1) % SEQ.length]!;
      const raw = local < holdDur ? 0 : (local - holdDur) / moveDur;
      const k = easeOrganic(raw);

      for (let i = 0; i < 26; i++) curPts[i] = lerp(from.pts[i]!, to.pts[i]!, k);
      const d = toPathD(curPts);
      const breath = 0.5 + 0.5 * Math.sin(clock * 2.8);
      const arc = Math.sin(k * Math.PI) * 6.5;
      const dx = lerp(from.dot[0], to.dot[0], k);
      const dy = lerp(from.dot[1], to.dot[1], k) - arc;
      const dr = lerp(from.dot[2], to.dot[2], k) * (0.94 + 0.08 * breath) * (small ? 1.08 : 1);
      const dop = lerp(from.dot[3], to.dot[3], k);

      outerRef.current?.setAttribute("d", d);
      hollowRef.current?.setAttribute("d", d);
      if (dotRef.current) {
        dotRef.current.setAttribute("cx", dx.toFixed(1));
        dotRef.current.setAttribute("cy", dy.toFixed(1));
        dotRef.current.setAttribute("r", dr.toFixed(1));
        dotRef.current.style.opacity = dop.toFixed(2);
      }
      if (svgRef.current) {
        const g1 = (small ? 2.6 : 7.5) * (0.82 + 0.32 * breath);
        const g2 = (small ? 6.0 : 16.5) * (0.82 + 0.32 * breath);
        svgRef.current.style.filter = `drop-shadow(0 0 ${g1.toFixed(1)}px color-mix(in srgb, currentColor 72%, transparent)) drop-shadow(0 0 ${g2.toFixed(1)}px color-mix(in srgb, currentColor 30%, transparent))`;
      }

      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [size, fixe]);

  // L'animation reste en contour quel que soit le logo choisi : le logo fixe, lui, suit le réglage (demandé le 30/12).
  const small = size <= 28;
  const encre = "currentColor";
  const outerW = small ? 15 : 13.5;
  const hollowW = small ? 5.8 : 6.2;

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 100 100"
      width={size}
      height={size}
      aria-hidden
      className={`shrink-0 overflow-visible ${TEINTE[moteur]} ${className}`}
    >
      <path ref={outerRef} d={INIT_D} fill="none" stroke={encre} strokeWidth={outerW} strokeLinecap="round" strokeLinejoin="round" />
      <path ref={hollowRef} d={INIT_D} fill="none" stroke="var(--bg)" strokeWidth={hollowW} strokeLinecap="round" strokeLinejoin="round" />
      <circle ref={dotRef} cx={30} cy={17} r={small ? 6.6 : 6.2} fill={encre} />
    </svg>
  );
}
