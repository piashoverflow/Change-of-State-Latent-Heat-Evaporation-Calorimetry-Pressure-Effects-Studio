import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { Play, Pause, Flame, Thermometer, Clock, Sparkles } from 'lucide-react';
import { COPY, Lang } from '../i18n';
import { computeHeatingState, formatTimeMMSS } from '../physics';
import { ProgressiveSlider } from './ProgressiveSlider';

interface Module1Props {
  lang: Lang;
  resetSignal: number;
}

interface Molecule {
  baseX: number;
  baseY: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: number;
}

interface Bubble {
  x: number;
  y: number;
  r: number;
  vy: number;
  alpha: number;
}

interface SteamPuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
}

export const Module1LatentHeat: React.FC<Module1Props> = ({ lang, resetSignal }) => {
  const t = COPY[lang].m1;

  const [massKg, setMassKg] = useState<number>(0.5);
  const [powerW, setPowerW] = useState<number>(1000);
  // Track progress ratio 0..1 so changing mass keeps stage position smooth
  const [heatFraction, setHeatFraction] = useState<number>(0.08);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [speedMult, setSpeedMult] = useState<number>(1);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const graphBoundsRef = useRef<{ x: number; y: number; w: number; h: number }>({
    x: 0,
    y: 0,
    w: 1,
    h: 1,
  });
  const isDraggingGraphRef = useRef<boolean>(false);

  // Reset handler
  useEffect(() => {
    if (resetSignal > 0) {
      setMassKg(0.5);
      setPowerW(1000);
      setHeatFraction(0.0);
      setIsPlaying(true);
      setSpeedMult(1);
    }
  }, [resetSignal]);

  const maxHeatJ = useMemo(() => {
    return computeHeatingState(massKg, powerW, Number.MAX_SAFE_INTEGER).qTotalMax;
  }, [massKg, powerW]);

  const heatJ = heatFraction * maxHeatJ;

  const state = useMemo(
    () => computeHeatingState(massKg, powerW, heatJ),
    [massKg, powerW, heatJ]
  );

  // Keep refs synced for 60 FPS animation loop without re-registering RAF
  const simRef = useRef({
    state,
    massKg,
    powerW,
    isPlaying,
    speedMult,
    lang,
    heatFraction,
  });
  simRef.current = { state, massKg, powerW, isPlaying, speedMult, lang, heatFraction };

  // Particle pools persisted across frames
  const moleculesRef = useRef<Molecule[]>([]);
  const bubblesRef = useRef<Bubble[]>([]);
  const steamRef = useRef<SteamPuff[]>([]);

  // Initialize particle pools once
  useEffect(() => {
    const mols: Molecule[] = [];
    const cols = 6;
    const rows = 4;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const bx = (c + 0.5 + (r % 2 === 0 ? 0 : 0.25)) / (cols + 0.4);
        const by = (r + 0.5) / rows;
        const angle = Math.random() * Math.PI * 2;
        mols.push({
          baseX: bx,
          baseY: by,
          x: bx,
          y: by,
          vx: Math.cos(angle) * 0.25,
          vy: Math.sin(angle) * 0.25,
          phase: Math.random() * Math.PI * 2,
        });
      }
    }
    moleculesRef.current = mols;

    const bubs: Bubble[] = [];
    for (let i = 0; i < 36; i++) {
      bubs.push({
        x: Math.random(),
        y: Math.random(),
        r: 2 + Math.random() * 4.5,
        vy: 0.25 + Math.random() * 0.45,
        alpha: 0.4 + Math.random() * 0.5,
      });
    }
    bubblesRef.current = bubs;

    const puffs: SteamPuff[] = [];
    for (let i = 0; i < 28; i++) {
      puffs.push({
        x: 0.15 + Math.random() * 0.7,
        y: Math.random(),
        vx: (Math.random() - 0.5) * 0.12,
        vy: 0.22 + Math.random() * 0.35,
        r: 7 + Math.random() * 14,
        alpha: 0.15 + Math.random() * 0.28,
      });
    }
    steamRef.current = puffs;
  }, []);

  // Playback heat advancement timer via RAF synced cleanly
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const cur = simRef.current;
      if (cur.isPlaying && !isDraggingGraphRef.current) {
        // Real physical time scale: 1x = 90 simulated seconds/real sec -> ~17s full cycle for 0.5kg @ 1000W
        const simDeltaSeconds = dt * 90 * cur.speedMult;
        const deltaHeatJ = cur.powerW * simDeltaSeconds;
        const deltaFrac = cur.state.qTotalMax > 0 ? deltaHeatJ / cur.state.qTotalMax : 0;

        setHeatFraction((prev) => {
          const next = prev + deltaFrac;
          if (next >= 1) {
            setIsPlaying(false);
            return 1;
          }
          return next;
        });
      }

      drawFrame(now / 1000, dt);
      rafId = requestAnimationFrame(step);
    };

    const drawFrame = (timeSec: number, dt: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;

      const targetW = Math.round(rect.width * dpr);
      const targetH = Math.round(rect.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      const W = rect.width;
      const H = rect.height;

      const { state: st, powerW: pW, isPlaying: playing, lang: currentLang } = simRef.current;
      const copy = COPY[currentLang].m1;

      // Clear background with crisp scientific studio surface
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);

      // Determine split layout (side-by-side on >= 640px, stacked otherwise)
      const isHorizontal = W >= 620;
      const leftW = isHorizontal ? Math.round(W * 0.43) : W;
      const leftH = isHorizontal ? H : Math.round(H * 0.52);
      const rightX = isHorizontal ? leftW : 0;
      const rightY = isHorizontal ? 0 : leftH;
      const rightW = isHorizontal ? W - leftW : W;
      const rightH = isHorizontal ? H : H - leftH;

      // Subtle vertical divider between Beaker Lab & T-Q Graph
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      if (isHorizontal) {
        ctx.moveTo(leftW, 16);
        ctx.lineTo(leftW, H - 16);
      } else {
        ctx.moveTo(16, leftH);
        ctx.lineTo(W - 16, leftH);
      }
      ctx.stroke();

      // ============================================================
      // LEFT HALF: GRADUATED BEAKER + THERMOMETER + BURNER + MOLECULES
      // ============================================================
      ctx.fillStyle = '#0f172a';
      ctx.font = '600 13px "Hind Siliguri", "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(copy.canvasLeftTitle, 18, 28);

      // Beaker geometry
      const beakerW = Math.min(168, leftW * 0.48);
      const beakerH = Math.min(188, leftH * 0.42);
      const beakerX = Math.max(22, leftW * 0.34 - beakerW * 0.5);
      const beakerY = Math.max(54, leftH * 0.16);
      const beakerBottom = beakerY + beakerH;

      // Thermal burner & ceramic tripod stand underneath
      const standY = beakerBottom + 10;
      const burnerBaseY = standY + 58;

      // Tripod legs
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(beakerX - 10, standY);
      ctx.lineTo(beakerX + beakerW + 10, standY);
      ctx.moveTo(beakerX + 4, standY);
      ctx.lineTo(beakerX - 8, burnerBaseY);
      ctx.moveTo(beakerX + beakerW - 4, standY);
      ctx.lineTo(beakerX + beakerW + 8, burnerBaseY);
      ctx.stroke();

      // Wire gauze mesh dots
      ctx.fillStyle = '#94a3b8';
      for (let gx = beakerX; gx <= beakerX + beakerW; gx += 9) {
        ctx.fillRect(gx, standY - 3, 5, 2.5);
      }

      // Bunsen Burner Body
      const burnerCx = beakerX + beakerW * 0.5;
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.roundRect(burnerCx - 24, burnerBaseY - 8, 48, 10, 4);
      ctx.fill();
      ctx.fillStyle = '#64748b';
      ctx.fillRect(burnerCx - 8, burnerBaseY - 30, 16, 22);

      // Dynamic Flame (responds to powerW and playing state)
      const flameIntensity = playing ? 0.55 + (pW / 2000) * 0.65 : 0.28 + (pW / 2000) * 0.3;
      const flicker = Math.sin(timeSec * 22) * 2.5 + Math.cos(timeSec * 31) * 1.5;
      const flameH = 26 * flameIntensity + flicker;
      const flameW = 16 * flameIntensity;

      const outerFlameGrad = ctx.createRadialGradient(
        burnerCx,
        burnerBaseY - 32 - flameH * 0.3,
        2,
        burnerCx,
        burnerBaseY - 32 - flameH * 0.35,
        flameH
      );
      outerFlameGrad.addColorStop(0, 'rgba(254, 240, 138, 0.95)');
      outerFlameGrad.addColorStop(0.5, 'rgba(249, 115, 22, 0.85)');
      outerFlameGrad.addColorStop(1, 'rgba(239, 68, 68, 0)');

      ctx.fillStyle = outerFlameGrad;
      ctx.beginPath();
      ctx.moveTo(burnerCx - flameW, burnerBaseY - 30);
      ctx.quadraticCurveTo(
        burnerCx - flameW * 0.85,
        burnerBaseY - 30 - flameH * 0.6,
        burnerCx + flicker * 0.4,
        burnerBaseY - 30 - flameH
      );
      ctx.quadraticCurveTo(
        burnerCx + flameW * 0.85,
        burnerBaseY - 30 - flameH * 0.6,
        burnerCx + flameW,
        burnerBaseY - 30
      );
      ctx.closePath();
      ctx.fill();

      // Blue hot inner core
      ctx.fillStyle = 'rgba(14, 165, 233, 0.85)';
      ctx.beginPath();
      ctx.moveTo(burnerCx - flameW * 0.45, burnerBaseY - 30);
      ctx.quadraticCurveTo(
        burnerCx,
        burnerBaseY - 30 - flameH * 0.65,
        burnerCx + flameW * 0.45,
        burnerBaseY - 30
      );
      ctx.closePath();
      ctx.fill();

      // Subtle heat shimmer glow at bottom of beaker
      const bottomHeatAlpha = 0.12 + 0.16 * (pW / 2000);
      const heatGlow = ctx.createLinearGradient(0, beakerBottom - 26, 0, beakerBottom);
      heatGlow.addColorStop(0, 'rgba(249, 115, 22, 0)');
      heatGlow.addColorStop(1, `rgba(249, 115, 22, ${bottomHeatAlpha})`);
      ctx.fillStyle = heatGlow;
      ctx.fillRect(beakerX + 3, beakerBottom - 26, beakerW - 6, 24);

      // Inside Beaker Contents
      const maxFillH = beakerH * 0.64;
      const liquidH = maxFillH * st.liquidFraction;
      const liquidTop = beakerBottom - 4 - liquidH;

      // Liquid Water body (stages 2, 3, 4)
      if (st.liquidFraction > 0.005) {
        const tempNorm = Math.max(0, Math.min(1, st.temperature / 100));
        const waterGrad = ctx.createLinearGradient(0, liquidTop, 0, beakerBottom - 4);
        // Cool sky blue at 0°C -> deeper rich azure-teal at 100°C
        waterGrad.addColorStop(
          0,
          `rgba(${Math.round(56 + tempNorm * 14)}, ${Math.round(189 - tempNorm * 22)}, ${Math.round(248 - tempNorm * 18)}, 0.72)`
        );
        waterGrad.addColorStop(
          1,
          `rgba(${Math.round(2 + tempNorm * 12)}, ${Math.round(132 - tempNorm * 12)}, ${Math.round(199 - tempNorm * 10)}, 0.88)`
        );

        ctx.fillStyle = waterGrad;
        ctx.beginPath();
        const waveAmp = st.stage === 4 ? 3.2 : st.stage === 3 ? 1.2 + tempNorm * 1.4 : 0.7;
        ctx.moveTo(beakerX + 3, beakerBottom - 4);
        ctx.lineTo(beakerX + 3, liquidTop);
        for (let wx = beakerX + 3; wx <= beakerX + beakerW - 3; wx += 8) {
          const wy = liquidTop + Math.sin(wx * 0.08 + timeSec * (st.stage === 4 ? 10 : 4)) * waveAmp;
          ctx.lineTo(wx, wy);
        }
        ctx.lineTo(beakerX + beakerW - 3, beakerBottom - 4);
        ctx.closePath();
        ctx.fill();

        // Boiling / warming bubbles
        const bubbleActivity =
          st.stage === 4 ? 1.0 : st.stage === 3 && st.temperature > 65 ? (st.temperature - 65) / 35 * 0.45 : 0;
        if (bubbleActivity > 0.02) {
          const activeCount = Math.floor(bubblesRef.current.length * bubbleActivity);
          for (let i = 0; i < activeCount; i++) {
            const b = bubblesRef.current[i];
            b.y -= b.vy * dt * (st.stage === 4 ? 1.8 : 0.9);
            if (b.y < 0) {
              b.y = 0.98;
              b.x = 0.08 + Math.random() * 0.84;
            }
            const bx = beakerX + 6 + b.x * (beakerW - 12);
            const by = liquidTop + b.y * Math.max(8, liquidH - 4);
            ctx.beginPath();
            ctx.arc(bx, by, b.r * (st.stage === 4 ? 1.0 : 0.65), 0, Math.PI * 2);
            ctx.fillStyle = `rgba(255, 255, 255, ${b.alpha * 0.75})`;
            ctx.fill();
            ctx.strokeStyle = 'rgba(186, 230, 253, 0.9)';
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        }
      }

      // Solid Ice Blocks (stages 1 & 2)
      if (st.iceFraction > 0.005) {
        const iceScale = Math.pow(st.iceFraction, 0.55);
        const cubeCount = 4;
        for (let i = 0; i < cubeCount; i++) {
          const cw = (beakerW * 0.32) * iceScale;
          const ch = (beakerH * 0.17) * iceScale;
          const col = i % 2;
          const row = Math.floor(i / 2);
          const bob =
            st.liquidFraction > 0.1
              ? Math.sin(timeSec * 2.5 + i * 1.4) * 2.5
              : 0;
          const baseBottom =
            st.liquidFraction > 0.15
              ? Math.min(beakerBottom - 8, liquidTop + ch * 0.75 + row * ch * 0.55)
              : beakerBottom - 7 - row * (ch + 4);
          const cx =
            beakerX +
            14 +
            col * (beakerW * 0.42) +
            (1 - iceScale) * 14 +
            (row === 1 ? 6 : 0);
          const cy = baseBottom - ch + bob;

          // Ice cube fill
          const iceGrad = ctx.createLinearGradient(cx, cy, cx + cw, cy + ch);
          iceGrad.addColorStop(0, 'rgba(240, 249, 255, 0.95)');
          iceGrad.addColorStop(0.55, 'rgba(186, 230, 253, 0.92)');
          iceGrad.addColorStop(1, 'rgba(125, 211, 252, 0.85)');

          ctx.save();
          ctx.fillStyle = iceGrad;
          ctx.strokeStyle = '#0284c7';
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.roundRect(cx, cy, Math.max(4, cw), Math.max(4, ch), 5);
          ctx.fill();
          ctx.stroke();

          // Crystalline sheen diagonal
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(cx + 4, cy + ch * 0.45);
          ctx.lineTo(cx + cw * 0.48, cy + 4);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Steam Plumes (stages 4 & 5)
      const steamIntensity = st.stage === 5 ? 1.0 : st.stage === 4 ? 0.35 + st.steamFraction * 0.65 : 0;
      if (steamIntensity > 0.05) {
        const activePuffs = Math.floor(steamRef.current.length * steamIntensity);
        for (let i = 0; i < activePuffs; i++) {
          const p = steamRef.current[i];
          p.y -= p.vy * dt * (st.stage === 5 ? 1.3 : 0.95);
          p.x += p.vx * dt;
          if (p.y < -0.25) {
            p.y = 0.95;
            p.x = 0.14 + Math.random() * 0.72;
          }
          const px = beakerX + p.x * beakerW;
          const py = beakerY - 22 + p.y * (beakerH * 0.75);
          const fade = Math.max(0, Math.min(1, (p.y + 0.25) * 1.1));
          const rad = p.r * (1.25 - p.y * 0.35);

          const steamGrad = ctx.createRadialGradient(px, py, 1, px, py, rad);
          if (st.stage === 5) {
            steamGrad.addColorStop(0, `rgba(254, 243, 199, ${p.alpha * fade * 0.95})`);
            steamGrad.addColorStop(0.6, `rgba(186, 230, 253, ${p.alpha * fade * 0.7})`);
            steamGrad.addColorStop(1, 'rgba(186, 230, 253, 0)');
          } else {
            steamGrad.addColorStop(0, `rgba(224, 242, 254, ${p.alpha * fade * 1.15})`);
            steamGrad.addColorStop(1, 'rgba(224, 242, 254, 0)');
          }
          ctx.fillStyle = steamGrad;
          ctx.beginPath();
          ctx.arc(px, py, rad, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Borosilicate Beaker Walls & Graduations
      ctx.strokeStyle = '#0369a1';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(beakerX - 5, beakerY);
      ctx.lineTo(beakerX, beakerY + 6);
      ctx.lineTo(beakerX, beakerBottom - 8);
      ctx.quadraticCurveTo(beakerX, beakerBottom, beakerX + 8, beakerBottom);
      ctx.lineTo(beakerX + beakerW - 8, beakerBottom);
      ctx.quadraticCurveTo(beakerX + beakerW, beakerBottom, beakerX + beakerW, beakerBottom - 8);
      ctx.lineTo(beakerX + beakerW, beakerY + 6);
      ctx.lineTo(beakerX + beakerW + 5, beakerY);
      ctx.stroke();

      // Glass specular highlight
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(beakerX + 9, beakerY + 14);
      ctx.lineTo(beakerX + 9, beakerBottom - 16);
      ctx.stroke();

      // Graduation ticks
      ctx.strokeStyle = 'rgba(3, 105, 161, 0.45)';
      ctx.lineWidth = 1.2;
      for (let g = 1; g <= 4; g++) {
        const gy = beakerBottom - (beakerH * 0.18) * g;
        ctx.beginPath();
        ctx.moveTo(beakerX + beakerW - 14, gy);
        ctx.lineTo(beakerX + beakerW - 4, gy);
        ctx.stroke();
      }

      // Precision Thermometer beside & dipping into beaker
      const thermX = beakerX + beakerW + 28;
      const thermTop = beakerY - 8;
      const thermH = beakerH + 6;
      const bulbY = thermTop + thermH - 12;

      // Glass tube
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(thermX - 6, thermTop, 12, thermH - 14, 6);
      ctx.fill();
      ctx.stroke();

      // Mercury/Red fluid column (-20 to 120°C)
      const tempRatio = Math.max(0, Math.min(1, (st.temperature - -20) / 140));
      const colMaxH = thermH - 34;
      const colH = 8 + tempRatio * colMaxH;
      const mercuryColor = st.stage === 1 ? '#0284c7' : st.stage === 2 ? '#0ea5e9' : st.stage >= 4 ? '#dc2626' : '#ea580c';

      ctx.fillStyle = mercuryColor;
      ctx.beginPath();
      ctx.roundRect(thermX - 3, bulbY - colH, 6, colH, 3);
      ctx.fill();

      // Thermometer bulb
      ctx.beginPath();
      ctx.arc(thermX, bulbY, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Key tick marks on thermometer: -20, 0, 100, 120
      const marks = [
        { val: -20, label: '-20°' },
        { val: 0, label: '0°' },
        { val: 100, label: '100°' },
        { val: 120, label: '120°' },
      ];
      ctx.font = '600 10px "IBM Plex Mono", monospace';
      ctx.textAlign = 'left';
      marks.forEach((m) => {
        const mr = (m.val - -20) / 140;
        const my = bulbY - 8 - mr * colMaxH;
        ctx.strokeStyle = m.val === 0 || m.val === 100 ? '#059669' : '#94a3b8';
        ctx.lineWidth = m.val === 0 || m.val === 100 ? 1.8 : 1;
        ctx.beginPath();
        ctx.moveTo(thermX + 6, my);
        ctx.lineTo(thermX + 12, my);
        ctx.stroke();
        ctx.fillStyle = m.val === 0 || m.val === 100 ? '#047857' : '#475569';
        ctx.fillText(m.label, thermX + 15, my + 3);
      });

      // Digital Temp readout box above thermometer
      const tempText = `${st.temperature.toFixed(1)}°C`;
      ctx.fillStyle = st.isPlateau ? '#ecfdf5' : '#f0f9ff';
      ctx.strokeStyle = st.isPlateau ? '#059669' : '#0284c7';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(thermX - 28, thermTop - 28, 66, 22, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = st.isPlateau ? '#047857' : '#0369a1';
      ctx.font = '700 11.5px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(tempText, thermX + 5, thermTop - 13);

      // Molecular State Visualizer Box at bottom of Left Half
      const molBoxX = 18;
      const molBoxY = Math.min(leftH - 122, burnerBaseY + 18);
      const molBoxW = leftW - 36;
      const molBoxH = Math.max(88, leftH - molBoxY - 14);

      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#bae6fd';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(molBoxX, molBoxY, molBoxW, molBoxH, 12);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#334155';
      ctx.font = '600 11px "Hind Siliguri", "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(copy.molecularBox, molBoxX + 10, molBoxY + 17);

      // Animate molecules inside box
      const innerX = molBoxX + 12;
      const innerY = molBoxY + 24;
      const innerW = molBoxW - 24;
      const innerH = molBoxH - 32;

      const tempKelvinFactor = (st.temperature + 45) / 165;
      const mols = moleculesRef.current;

      // Draw crystal lattice bonds in solid / melting phases
      if (st.iceFraction > 0.05) {
        const solidCount = Math.round(mols.length * st.iceFraction);
        ctx.strokeStyle = `rgba(56, 189, 248, ${0.35 * st.iceFraction})`;
        ctx.lineWidth = 1.2;
        for (let i = 0; i < solidCount; i++) {
          for (let j = i + 1; j < solidCount; j++) {
            const dx = (mols[i].x - mols[j].x) * innerW;
            const dy = (mols[i].y - mols[j].y) * innerH;
            if (dx * dx + dy * dy < 1600) {
              ctx.beginPath();
              ctx.moveTo(innerX + mols[i].x * innerW, innerY + mols[i].y * innerH);
              ctx.lineTo(innerX + mols[j].x * innerW, innerY + mols[j].y * innerH);
              ctx.stroke();
            }
          }
        }
      }

      const solidCutoff = Math.round(mols.length * st.iceFraction);
      const gasCutoff = mols.length - Math.round(mols.length * st.steamFraction);

      for (let i = 0; i < mols.length; i++) {
        const m = mols[i];
        let mx: number;
        let my: number;
        let color = '#0284c7';

        if (i < solidCutoff) {
          // Solid vibrating in lattice
          const vib = 0.012 + tempKelvinFactor * 0.014;
          mx = m.baseX + Math.sin(timeSec * 14 + m.phase) * vib;
          my = m.baseY + Math.cos(timeSec * 16 + m.phase * 1.3) * vib;
          m.x = mx;
          m.y = my;
          color = '#0369a1';
        } else if (i >= gasCutoff) {
          // Fast free gas molecule
          const speed = 1.35 + tempKelvinFactor * 1.1;
          m.x += m.vx * dt * speed;
          m.y += m.vy * dt * speed;
          if (m.x < 0.04) { m.x = 0.04; m.vx = Math.abs(m.vx); }
          if (m.x > 0.96) { m.x = 0.96; m.vx = -Math.abs(m.vx); }
          if (m.y < 0.08) { m.y = 0.08; m.vy = Math.abs(m.vy); }
          if (m.y > 0.92) { m.y = 0.92; m.vy = -Math.abs(m.vy); }
          mx = m.x;
          my = m.y;
          color = '#ea580c';
        } else {
          // Sliding liquid molecule kept in lower 72% of box
          const speed = 0.45 + tempKelvinFactor * 0.7;
          m.x += m.vx * dt * speed;
          m.y += m.vy * dt * speed;
          if (m.x < 0.05) { m.x = 0.05; m.vx = Math.abs(m.vx); }
          if (m.x > 0.95) { m.x = 0.95; m.vx = -Math.abs(m.vx); }
          if (m.y < 0.34) { m.y = 0.34; m.vy = Math.abs(m.vy); }
          if (m.y > 0.92) { m.y = 0.92; m.vy = -Math.abs(m.vy); }
          mx = m.x;
          my = m.y;
          color = '#0ea5e9';
        }

        ctx.beginPath();
        ctx.arc(innerX + mx * innerW, innerY + my * innerH, 4.3, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // ============================================================
      // RIGHT HALF: LIVE TEMPERATURE (T) vs HEAT SUPPLIED (Q) CURVE
      // ============================================================
      ctx.fillStyle = '#0f172a';
      ctx.font = '600 13px "Hind Siliguri", "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(copy.canvasRightTitle, rightX + 18, rightY + 28);

      ctx.fillStyle = '#64748b';
      ctx.font = '500 11px "Hind Siliguri", "Plus Jakarta Sans", sans-serif';
      ctx.fillText(copy.canvasHint, rightX + 18, rightY + 46);

      const padL = 56;
      const padR = 24;
      const padT = 66;
      const padB = 52;
      const gX = rightX + padL;
      const gY = rightY + padT;
      const gW = Math.max(120, rightW - padL - padR);
      const gH = Math.max(120, rightH - padT - padB);

      graphBoundsRef.current = { x: gX, y: gY, w: gW, h: gH };

      const qMaxKj = st.qTotalMax / 1000;
      const mapX = (qJVal: number) => gX + (qJVal / st.qTotalMax) * gW;
      const mapY = (tempC: number) => gY + gH - ((tempC - -20) / 140) * gH;

      const c1 = st.q1;
      const c2 = st.q1 + st.q2;
      const c3 = st.q1 + st.q2 + st.q3;
      const c4 = st.q1 + st.q2 + st.q3 + st.q4;
      const c5 = st.qTotalMax;

      // Shaded Plateau Bands (Sky Blue for Melting Lf, Emerald Green for Boiling Lv)
      const x1 = mapX(c1);
      const x2 = mapX(c2);
      const x3 = mapX(c3);
      const x4 = mapX(c4);

      // Melting Plateau band
      ctx.fillStyle = 'rgba(14, 165, 233, 0.13)';
      ctx.fillRect(x1, gY, x2 - x1, gH);
      ctx.strokeStyle = 'rgba(14, 165, 233, 0.35)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(x1, gY); ctx.lineTo(x1, gY + gH);
      ctx.moveTo(x2, gY); ctx.lineTo(x2, gY + gH);
      ctx.stroke();

      // Boiling Plateau band
      ctx.fillStyle = 'rgba(16, 185, 129, 0.13)';
      ctx.fillRect(x3, gY, x4 - x3, gH);
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.4)';
      ctx.beginPath();
      ctx.moveTo(x3, gY); ctx.lineTo(x3, gY + gH);
      ctx.moveTo(x4, gY); ctx.lineTo(x4, gY + gH);
      ctx.stroke();
      ctx.setLineDash([]);

      // Horizontal Grid & Temperature Axis Ticks (-20, 0, 20, 40, 60, 80, 100, 120)
      const yTicks = [-20, 0, 20, 40, 60, 80, 100, 120];
      ctx.font = '500 10.5px "IBM Plex Mono", monospace';
      yTicks.forEach((tv) => {
        const py = mapY(tv);
        const isPhaseLine = tv === 0 || tv === 100;
        ctx.strokeStyle = isPhaseLine ? '#94a3b8' : '#f1f5f9';
        ctx.lineWidth = isPhaseLine ? 1.2 : 1;
        if (isPhaseLine) ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(gX, py);
        ctx.lineTo(gX + gW, py);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = isPhaseLine ? '#0f172a' : '#64748b';
        ctx.textAlign = 'right';
        ctx.fillText(`${tv}°`, gX - 8, py + 3.5);
      });

      // X-Axis Heat Ticks (5 evenly spaced)
      for (let i = 0; i <= 5; i++) {
        const qValKj = (qMaxKj * i) / 5;
        const px = gX + (gW * i) / 5;
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px, gY + gH);
        ctx.lineTo(px, gY + gH + 5);
        ctx.stroke();
        ctx.fillStyle = '#475569';
        ctx.textAlign = 'center';
        ctx.fillText(`${Math.round(qValKj)}`, px, gY + gH + 18);
      }

      // Main Axes
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(gX, gY);
      ctx.lineTo(gX, gY + gH);
      ctx.lineTo(gX + gW, gY + gH);
      ctx.stroke();

      // Axis Labels
      ctx.fillStyle = '#0f172a';
      ctx.font = '600 11.5px "Hind Siliguri", "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(copy.axisHeat, gX + gW * 0.5, gY + gH + 38);

      ctx.save();
      ctx.translate(rightX + 16, gY + gH * 0.5);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(copy.axisTemp, 0, 0);
      ctx.restore();

      // Plateau Labels directly on graph
      ctx.font = '600 10.5px "Hind Siliguri", "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0369a1';
      ctx.fillText('Lf (0°C)', (x1 + x2) * 0.5, mapY(0) - 10);

      ctx.fillStyle = '#047857';
      ctx.fillText(copy.boilingPlateauTag, (x3 + x4) * 0.5, mapY(100) - 10);

      // Reference full staircase guide (dashed slate)
      const curvePts = [
        { q: 0, temp: -20 },
        { q: c1, temp: 0 },
        { q: c2, temp: 0 },
        { q: c3, temp: 100 },
        { q: c4, temp: 100 },
        { q: c5, temp: 120 },
      ];

      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      curvePts.forEach((pt, idx) => {
        const px = mapX(pt.q);
        const py = mapY(pt.temp);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.setLineDash([]);

      // Active traced staircase curve up to st.qCurrent
      const drawActiveSegment = (qa: number, ta: number, qb: number, tb: number, color: string) => {
        if (st.qCurrent <= qa) return;
        const qEnd = Math.min(st.qCurrent, qb);
        const frac = qb > qa ? (qEnd - qa) / (qb - qa) : 0;
        const tEnd = ta + frac * (tb - ta);
        ctx.strokeStyle = color;
        ctx.lineWidth = 3.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(mapX(qa), mapY(ta));
        ctx.lineTo(mapX(qEnd), mapY(tEnd));
        ctx.stroke();
      };

      drawActiveSegment(0, -20, c1, 0, '#0284c7'); // Ice warming
      drawActiveSegment(c1, 0, c2, 0, '#0ea5e9'); // Melting plateau
      drawActiveSegment(c2, 0, c3, 100, '#f97316'); // Water warming
      drawActiveSegment(c3, 100, c4, 100, '#059669'); // Boiling plateau
      drawActiveSegment(c4, 100, c5, 120, '#dc2626'); // Steam warming

      // Glowing Tracking Cursor
      const curX = mapX(st.qCurrent);
      const curY = mapY(st.temperature);

      // Vertical & horizontal drop lines
      ctx.strokeStyle = 'rgba(5, 150, 105, 0.35)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(curX, curY);
      ctx.lineTo(curX, gY + gH);
      ctx.moveTo(gX, curY);
      ctx.lineTo(curX, curY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Soft outer halo
      const haloGrad = ctx.createRadialGradient(curX, curY, 2, curX, curY, 16);
      haloGrad.addColorStop(0, st.isPlateau ? 'rgba(5, 150, 105, 0.45)' : 'rgba(2, 132, 199, 0.45)');
      haloGrad.addColorStop(1, 'rgba(5, 150, 105, 0)');
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(curX, curY, 16, 0, Math.PI * 2);
      ctx.fill();

      // Cursor core dot
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = st.isPlateau ? '#059669' : '#0284c7';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(curX, curY, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Callout tooltip near cursor
      const tipText = `${(st.qCurrent / 1000).toFixed(0)} kJ, ${st.temperature.toFixed(1)}°C`;
      ctx.font = '600 11px "IBM Plex Mono", monospace';
      const tipW = ctx.measureText(tipText).width + 16;
      const tipX = Math.min(gX + gW - tipW - 4, Math.max(gX + 4, curX - tipW * 0.5));
      const tipY = curY > gY + 38 ? curY - 34 : curY + 14;

      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.roundRect(tipX, tipY, tipW, 22, 6);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(tipText, tipX + tipW * 0.5, tipY + 14.5);

      ctx.restore();
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Interactive pointer scrubbing on the T-Q Curve
  const handleCanvasPointer = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const gb = graphBoundsRef.current;
    if (x >= gb.x - 14 && x <= gb.x + gb.w + 14 && y >= gb.y - 14 && y <= gb.y + gb.h + 14) {
      const frac = Math.max(0, Math.min(1, (x - gb.x) / gb.w));
      setHeatFraction(frac);
    }
  }, []);

  const jumpToStage = (stageNum: 1 | 2 | 3 | 4 | 5) => {
    const { q1, q2, q3, q4, qTotalMax } = state;
    const targets: Record<1 | 2 | 3 | 4 | 5, number> = {
      1: (q1 * 0.45) / qTotalMax,
      2: (q1 + q2 * 0.5) / qTotalMax,
      3: (q1 + q2 + q3 * 0.5) / qTotalMax,
      4: (q1 + q2 + q3 + q4 * 0.42) / qTotalMax,
      5: (q1 + q2 + q3 + q4 + state.q5 * 0.55) / qTotalMax,
    };
    setHeatFraction(targets[stageNum]);
  };

  const activeStageInfo = t.stages[state.stage];
  const sensiblePct = state.qCurrent > 0 ? (state.sensibleHeat / state.qCurrent) * 100 : 0;
  const latentPct = state.qCurrent > 0 ? (state.latentHeat / state.qCurrent) * 100 : 0;

  return (
    <div className="flex flex-col lg:flex-row gap-4 items-stretch min-h-[calc(100vh-88px)]">
      {/* LEFT VERTICAL SIDEBAR (Fixed 340px on desktop) */}
      <aside className="w-full lg:w-[340px] shrink-0 bg-white/95 backdrop-blur border border-sky-200 shadow-sm rounded-2xl p-5 flex flex-col gap-5 lab-scroll lg:overflow-y-auto">
        <div className="flex items-center justify-between border-b border-sky-100 pb-3">
          <h2 className="text-[15px] font-bold text-slate-950">{t.controlsTitle}</h2>
          <Flame className="w-4 h-4 text-orange-500 shrink-0" />
        </div>

        {/* Playback Controls */}
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (heatFraction >= 0.999) setHeatFraction(0);
                setIsPlaying((p) => !p);
              }}
              className={`flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-semibold text-sm transition-colors whitespace-nowrap cursor-pointer ${
                isPlaying
                  ? 'bg-slate-900 text-white hover:bg-slate-800'
                  : 'bg-emerald-600 text-white hover:bg-emerald-700'
              }`}
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              <span>{isPlaying ? t.pause : t.play}</span>
            </button>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600">{t.speedLabel}</span>
            <div className="flex items-center gap-1 p-1 bg-sky-50 border border-sky-200 rounded-lg">
              {[0.5, 1, 2, 4].map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => setSpeedMult(spd)}
                  className={`px-2.5 py-1 text-xs font-mono-num font-semibold rounded-md transition-colors cursor-pointer ${
                    speedMult === spd
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-sky-100'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Progressive Deep-Green Sliders */}
        <div className="space-y-4 pt-1 border-t border-sky-100">
          <ProgressiveSlider
            label={t.massLabel}
            value={massKg}
            min={0.1}
            max={2.0}
            step={0.1}
            valueDisplay={`${massKg.toFixed(1)} kg`}
            minLabel="0.1 kg"
            maxLabel="2.0 kg"
            onChange={setMassKg}
          />

          <ProgressiveSlider
            label={t.powerLabel}
            value={powerW}
            min={200}
            max={2000}
            step={50}
            valueDisplay={`${powerW} W`}
            minLabel="200 W"
            maxLabel="2000 W"
            onChange={setPowerW}
          />

          <ProgressiveSlider
            label={t.heatScrubLabel}
            value={Math.round(heatJ / 1000)}
            min={0}
            max={Math.round(maxHeatJ / 1000)}
            step={1}
            valueDisplay={`${(heatJ / 1000).toFixed(1)} kJ`}
            minLabel="0 kJ"
            maxLabel={`${Math.round(maxHeatJ / 1000)} kJ`}
            onChange={(valKj) => {
              setIsPlaying(false);
              setHeatFraction(maxHeatJ > 0 ? (valKj * 1000) / maxHeatJ : 0);
            }}
          />
        </div>

        {/* Quick Stage Jump Buttons */}
        <div className="space-y-2 pt-2 border-t border-sky-100">
          <div className="text-xs font-semibold text-slate-600">{t.jumpStage}</div>
          <div className="grid grid-cols-2 gap-1.5">
            {([1, 2, 3, 4, 5] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => jumpToStage(s)}
                className={`px-2.5 py-2 rounded-xl text-xs font-semibold text-left border transition-colors cursor-pointer truncate ${
                  state.stage === s
                    ? s === 2 || s === 4
                      ? 'bg-emerald-50 border-emerald-500 text-emerald-900'
                      : 'bg-sky-100 border-sky-500 text-slate-950'
                    : 'bg-slate-50 border-sky-100 text-slate-700 hover:bg-sky-50'
                } ${s === 5 ? 'col-span-2' : ''}`}
              >
                {t.stages[s].short}
              </button>
            ))}
          </div>
        </div>

        {/* Contextual Concept Note */}
        <div
          className={`mt-auto p-3.5 rounded-xl border text-xs leading-relaxed ${
            state.isPlateau
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : 'bg-sky-50 border-sky-200 text-slate-800'
          }`}
        >
          <div className="font-bold mb-1">
            {state.isPlateau ? t.plateauBanner : t.sensibleBanner}
          </div>
          <p className="text-slate-700">{activeStageInfo.note}</p>
        </div>
      </aside>

      {/* CENTER CANVAS STAGE (Flexible Width, 60 FPS Retina Canvas) */}
      <section
        ref={containerRef}
        className="flex-1 min-w-0 bg-white border border-sky-200 shadow-sm rounded-2xl overflow-hidden flex flex-col min-h-[520px] lg:min-h-0"
      >
        <div className="flex-1 relative">
          <canvas
            ref={canvasRef}
            onPointerDown={(e) => {
              isDraggingGraphRef.current = true;
              setIsPlaying(false);
              handleCanvasPointer(e.clientX, e.clientY);
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (isDraggingGraphRef.current) {
                handleCanvasPointer(e.clientX, e.clientY);
              }
            }}
            onPointerUp={(e) => {
              isDraggingGraphRef.current = false;
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
            }}
            className="w-full h-full block cursor-crosshair touch-none"
          />
        </div>
      </section>

      {/* RIGHT TELEMETRY PANEL (Fixed 330px on desktop) */}
      <aside className="w-full lg:w-[310px] xl:w-[330px] shrink-0 bg-white/95 backdrop-blur border border-sky-200 shadow-sm rounded-2xl p-5 flex flex-col gap-4 lab-scroll lg:overflow-y-auto">
        <div className="flex items-center justify-between border-b border-sky-100 pb-3">
          <h2 className="text-[15px] font-bold text-slate-950">{t.telemetryTitle}</h2>
          <Thermometer className="w-4 h-4 text-sky-600 shrink-0" />
        </div>

        {/* Instantaneous Temperature & Phase Status */}
        <div className="bg-sky-50/80 border border-sky-200 rounded-xl p-3.5 space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600">{t.instantTemp}</span>
            <span
              className={`font-mono-num text-2xl font-bold ${
                state.isPlateau ? 'text-emerald-700' : 'text-slate-950'
              }`}
            >
              {state.temperature.toFixed(1)}°C
            </span>
          </div>
          <div className="text-xs font-semibold text-slate-900 leading-snug">
            {activeStageInfo.name}
          </div>
          <div className="pt-1.5 border-t border-sky-200/70 flex items-center justify-between text-[11.5px]">
            <span className="text-slate-600">{t.stageFormula}</span>
            <span className="font-mono-num font-semibold text-sky-800">{activeStageInfo.formula.split(' (')[0]}</span>
          </div>
        </div>

        {/* Core Heat & Time Readouts */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="p-3 rounded-xl bg-slate-50 border border-sky-100">
            <div className="text-[11px] font-medium text-slate-600">{t.cumulativeHeat}</div>
            <div className="font-mono-num text-base font-bold text-slate-950 mt-0.5">
              {(state.qCurrent / 1000).toFixed(1)} kJ
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-sky-100">
            <div className="text-[11px] font-medium text-slate-600 flex items-center gap-1">
              <Clock className="w-3 h-3 text-slate-500" />
              <span>{t.elapsedTime}</span>
            </div>
            <div className="font-mono-num text-base font-bold text-slate-950 mt-0.5">
              {formatTimeMMSS(state.elapsedSeconds)}
            </div>
          </div>
        </div>

        {/* Sensible vs Latent Heat Split Bar */}
        <div className="space-y-2 pt-2 border-t border-sky-100">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-800">
            <span>{t.sensibleVsLatent}</span>
            <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
          </div>
          <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex border border-sky-100">
            <div
              className="bg-sky-500 transition-all duration-150"
              style={{ width: `${sensiblePct}%` }}
            />
            <div
              className="bg-emerald-600 transition-all duration-150"
              style={{ width: `${latentPct}%` }}
            />
          </div>
          <div className="space-y-1 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-sky-800 font-medium">{t.sensibleLabel}</span>
              <span className="font-mono-num font-semibold text-slate-950">
                {(state.sensibleHeat / 1000).toFixed(1)} kJ
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-emerald-800 font-medium">{t.latentLabel}</span>
              <span className="font-mono-num font-semibold text-emerald-700">
                {(state.latentHeat / 1000).toFixed(1)} kJ
              </span>
            </div>
          </div>
        </div>

        {/* 5-Stage Energy Breakdown Ledger */}
        <div className="space-y-1.5 pt-2 border-t border-sky-100">
          <div className="text-xs font-semibold text-slate-600 mb-1">{t.stageHeat} (Q₁ – Q₅)</div>
          {(
            [
              { idx: 1 as const, label: 'Q₁', val: state.q1, isLatent: false },
              { idx: 2 as const, label: 'Q₂ (Lf)', val: state.q2, isLatent: true },
              { idx: 3 as const, label: 'Q₃', val: state.q3, isLatent: false },
              { idx: 4 as const, label: 'Q₄ (Lv)', val: state.q4, isLatent: true },
              { idx: 5 as const, label: 'Q₅', val: state.q5, isLatent: false },
            ]
          ).map((row) => {
            const isActive = state.stage === row.idx;
            const isCompleted = state.stage > row.idx;
            return (
              <div
                key={row.idx}
                className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                  isActive
                    ? row.isLatent
                      ? 'bg-emerald-50 text-emerald-950 font-semibold border border-emerald-300'
                      : 'bg-sky-50 text-slate-950 font-semibold border border-sky-300'
                    : isCompleted
                      ? 'text-slate-600 bg-slate-50/70'
                      : 'text-slate-500'
                }`}
              >
                <span className="truncate pr-2">
                  <span className="font-mono-num font-semibold mr-1.5">{row.label}</span>
                  {t.stages[row.idx].short}
                </span>
                <span className="font-mono-num font-semibold shrink-0">
                  {(row.val / 1000).toFixed(1)} kJ
                </span>
              </div>
            );
          })}
        </div>
      </aside>
    </div>
  );
};
