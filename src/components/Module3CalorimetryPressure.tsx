import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Scale, Gauge, ArrowDownToLine, RotateCcw, CheckCircle2, Flame } from 'lucide-react';
import { COPY, Lang } from '../i18n';
import {
  boilingPointFromPressureAtm,
  HOT_MATERIALS,
  HotMaterialKey,
  regelationMetrics,
  solveCalorimetry,
  THERMAL_CONSTANTS,
} from '../physics';
import { ProgressiveSlider } from './ProgressiveSlider';

interface Module3Props {
  lang: Lang;
  resetSignal: number;
}

type Module3View = 'calorimetry' | 'pressure';

export const Module3CalorimetryPressure: React.FC<Module3Props> = ({ lang, resetSignal }) => {
  const t = COPY[lang].m3;
  const [view, setView] = useState<Module3View>('calorimetry');

  // View A: Calorimetry state
  const [material, setMaterial] = useState<HotMaterialKey>('copper');
  const [m1Kg, setM1Kg] = useState<number>(0.25);
  const [t1C, setT1C] = useState<number>(110);
  const [m2Kg, setM2Kg] = useState<number>(0.4);
  const [t2C, setT2C] = useState<number>(22);
  const [mcKg, setMcKg] = useState<number>(0.15);
  const [isMixed, setIsMixed] = useState<boolean>(true);

  // View B: Pressure state
  const [pressureAtm, setPressureAtm] = useState<number>(1.0);
  const [wireLoadKg, setWireLoadKg] = useState<number>(6.0);

  // Animation refs (0 = lifted/start, 1 = fully immersed/equilibrated)
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const plungeProgressRef = useRef<number>(1);
  const eqProgressRef = useRef<number>(0.85);
  const wireCutProgressRef = useRef<number>(0.32);

  // Reset handler
  useEffect(() => {
    if (resetSignal > 0) {
      setMaterial('copper');
      setM1Kg(0.25);
      setT1C(110);
      setM2Kg(0.4);
      setT2C(22);
      setMcKg(0.15);
      setIsMixed(true);
      plungeProgressRef.current = 0;
      eqProgressRef.current = 0;
      setPressureAtm(1.0);
      setWireLoadKg(6.0);
      wireCutProgressRef.current = 0.05;
    }
  }, [resetSignal]);

  const effectiveT1 = material === 'ice' ? 0 : t1C;

  const calResult = useMemo(
    () =>
      solveCalorimetry({
        material,
        m1Kg,
        t1C: effectiveT1,
        m2Kg,
        t2C,
        mcKg,
      }),
    [material, m1Kg, effectiveT1, m2Kg, t2C, mcKg]
  );

  const boilingTempC = useMemo(() => boilingPointFromPressureAtm(pressureAtm), [pressureAtm]);
  const regMetrics = useMemo(() => regelationMetrics(wireLoadKg), [wireLoadKg]);

  // Whenever calorimetry inputs change while mixed, gently re-animate thermal convergence
  useEffect(() => {
    if (isMixed) {
      eqProgressRef.current = Math.min(eqProgressRef.current, 0.35);
    }
  }, [material, m1Kg, effectiveT1, m2Kg, t2C, mcKg, isMixed]);

  const simRef = useRef({
    view,
    material,
    m1Kg,
    effectiveT1,
    m2Kg,
    t2C,
    mcKg,
    isMixed,
    calResult,
    pressureAtm,
    boilingTempC,
    wireLoadKg,
    regMetrics,
    lang,
  });
  simRef.current = {
    view,
    material,
    m1Kg,
    effectiveT1,
    m2Kg,
    t2C,
    mcKg,
    isMixed,
    calResult,
    pressureAtm,
    boilingTempC,
    wireLoadKg,
    regMetrics,
    lang,
  };

  // Trigger plunge & mix replay
  const handleToggleMix = () => {
    if (isMixed) {
      setIsMixed(false);
      plungeProgressRef.current = 0;
      eqProgressRef.current = 0;
    } else {
      setIsMixed(true);
      plungeProgressRef.current = 0;
      eqProgressRef.current = 0;
    }
  };

  // 60 FPS Canvas Renderer for both View A & View B
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const cur = simRef.current;

      if (cur.view === 'calorimetry') {
        if (cur.isMixed) {
          plungeProgressRef.current = Math.min(1, plungeProgressRef.current + dt * 1.45);
          if (plungeProgressRef.current >= 0.95) {
            eqProgressRef.current = Math.min(1, eqProgressRef.current + dt * 0.32);
          }
        } else {
          plungeProgressRef.current = Math.max(0, plungeProgressRef.current - dt * 2.2);
          eqProgressRef.current = 0;
        }
        drawCalorimetry(now / 1000);
      } else {
        // Advance weighted wire cutting slowly through ice block
        wireCutProgressRef.current += dt * 0.065 * cur.regMetrics.cuttingSpeedNorm;
        if (wireCutProgressRef.current > 1.08) {
          wireCutProgressRef.current = 0.0;
        }
        drawPressureEffects(now / 1000);
      }

      rafId = requestAnimationFrame(loop);
    };

    const prepareCanvas = () => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return null;
      const targetW = Math.round(rect.width * dpr);
      const targetH = Math.round(rect.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      ctx.save();
      ctx.scale(dpr, dpr);
      return { ctx, W: rect.width, H: rect.height };
    };

    // =========================================================================
    // VIEW A: INSULATED COPPER CALORIMETER MIXING WORKBENCH
    // =========================================================================
    const drawCalorimetry = (timeSec: number) => {
      const setup = prepareCanvas();
      if (!setup) return;
      const { ctx, W, H } = setup;
      const cur = simRef.current;
      const copy = COPY[cur.lang].m3;
      const matSpec = HOT_MATERIALS[cur.material];

      // Background
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);

      ctx.fillStyle = '#0f172a';
      ctx.font = '600 13.5px "Hind Siliguri", "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(copy.canvasATitle, 20, 28);

      const plunge = plungeProgressRef.current;
      const eq = eqProgressRef.current;
      // Smooth exponential approach curve for live visual temperatures
      const easeEq = 1 - Math.exp(-3.6 * eq);
      const liveObjTemp = cur.effectiveT1 + (cur.calResult.tEq - cur.effectiveT1) * easeEq;
      const liveWaterTemp = cur.t2C + (cur.calResult.tEq - cur.t2C) * easeEq;

      // Calorimeter vessel geometry (left-center)
      const cx = W >= 620 ? W * 0.36 : W * 0.5;
      const baseY = H - 56;
      const outerW = Math.min(236, W * 0.44);
      const outerH = Math.min(230, H * 0.48);
      const outerX = cx - outerW * 0.5;
      const outerY = baseY - outerH;

      // Lab table line
      ctx.fillStyle = '#f1f5f9';
      ctx.fillRect(0, baseY, W, 56);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, baseY);
      ctx.lineTo(W, baseY);
      ctx.stroke();

      // 1. Outer Wooden / Foam Insulating Jacket
      ctx.fillStyle = '#fef3c7';
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(outerX, outerY, outerW, outerH, [4, 4, 14, 14]);
      ctx.fill();
      ctx.stroke();

      // Insulation cross-hatch pattern inside jacket wall
      ctx.fillStyle = '#fffbeb';
      const innerPad = 18;
      const innerW = outerW - innerPad * 2;
      const innerH = outerH - innerPad - 10;
      const innerX = outerX + innerPad;
      const innerY = outerY + 10;
      ctx.beginPath();
      ctx.roundRect(innerX, innerY, innerW, innerH, [2, 2, 10, 10]);
      ctx.fill();

      // Air gap label
      ctx.fillStyle = '#92400e';
      ctx.font = '600 9.5px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('INSULATION', cx, baseY - 5);

      // 2. Inner Copper Calorimeter Cup
      const cupPad = 10;
      const cupX = innerX + cupPad;
      const cupY = innerY + 10;
      const cupW = innerW - cupPad * 2;
      const cupH = innerH - cupPad - 10;

      // Water inside copper cup
      const waterFrac = Math.min(0.84, 0.42 + (cur.m2Kg / 1.5) * 0.36 + (plunge > 0.7 ? 0.06 : 0));
      const waterH = cupH * waterFrac;
      const waterTop = cupY + cupH - 4 - waterH;

      const tempNorm = Math.max(0, Math.min(1, liveWaterTemp / 100));
      const waterGrad = ctx.createLinearGradient(0, waterTop, 0, cupY + cupH);
      waterGrad.addColorStop(
        0,
        `rgba(${Math.round(56 + tempNorm * 90)}, ${Math.round(189 - tempNorm * 55)}, ${Math.round(248 - tempNorm * 95)}, 0.78)`
      );
      waterGrad.addColorStop(
        1,
        `rgba(${Math.round(2 + tempNorm * 110)}, ${Math.round(132 - tempNorm * 40)}, ${Math.round(199 - tempNorm * 85)}, 0.9)`
      );

      ctx.fillStyle = waterGrad;
      ctx.beginPath();
      ctx.moveTo(cupX + 4, cupY + cupH - 4);
      ctx.lineTo(cupX + 4, waterTop);
      for (let wx = cupX + 4; wx <= cupX + cupW - 4; wx += 8) {
        const wave = Math.sin(wx * 0.09 + timeSec * 4) * (plunge > 0.4 && plunge < 0.98 ? 3.2 : 1.0);
        ctx.lineTo(wx, waterTop + wave);
      }
      ctx.lineTo(cupX + cupW - 4, cupY + cupH - 4);
      ctx.closePath();
      ctx.fill();

      // Copper Calorimeter Walls (Polished Copper Gradient)
      const copperGrad = ctx.createLinearGradient(cupX, 0, cupX + cupW, 0);
      copperGrad.addColorStop(0, '#9a3412');
      copperGrad.addColorStop(0.5, '#ea580c');
      copperGrad.addColorStop(1, '#9a3412');
      ctx.strokeStyle = copperGrad;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(cupX, cupY);
      ctx.lineTo(cupX, cupY + cupH - 8);
      ctx.quadraticCurveTo(cupX, cupY + cupH, cupX + 8, cupY + cupH);
      ctx.lineTo(cupX + cupW - 8, cupY + cupH);
      ctx.quadraticCurveTo(cupX + cupW, cupY + cupH, cupX + cupW, cupY + cupH - 8);
      ctx.lineTo(cupX + cupW, cupY);
      ctx.stroke();

      // Stirrer rod (left side of cup)
      const stirOffset = Math.sin(timeSec * 3.5) * (plunge >= 0.9 ? 8 : 0);
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cupX + 20, outerY - 26 + stirOffset);
      ctx.lineTo(cupX + 20, cupY + cupH - 18 + stirOffset);
      ctx.moveTo(cupX + 12, cupY + cupH - 18 + stirOffset);
      ctx.lineTo(cupX + 28, cupY + cupH - 18 + stirOffset);
      ctx.stroke();

      // 3. Dropped Sample Block OR 0°C Ice Cubes
      const blockSize = 36 + Math.min(22, cur.m1Kg * 24);
      const startY = Math.max(66, outerY - blockSize - 38);
      const endY = cupY + cupH - 14 - blockSize;
      const curBlockY = startY + (endY - startY) * (plunge * plunge * (3 - 2 * plunge));
      const blockX = cx - blockSize * 0.5;

      // Suspension thread
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, 44);
      ctx.lineTo(cx, curBlockY);
      ctx.stroke();
      ctx.setLineDash([]);

      if (matSpec.isIce) {
        // Ice cubes shrinking as they melt
        const meltedFrac = cur.m1Kg > 0 ? (cur.calResult.iceMeltedKg / cur.m1Kg) * easeEq : 0;
        const remainScale = Math.max(0.08, Math.pow(1 - meltedFrac, 0.55));
        if (1 - meltedFrac > 0.03) {
          const iceW = blockSize * remainScale;
          const iceH = blockSize * 0.72 * remainScale;
          const ix = cx - iceW * 0.5;
          const iy = plunge > 0.7 ? waterTop + 6 + Math.sin(timeSec * 2.5) * 2.5 : curBlockY;
          const ig = ctx.createLinearGradient(ix, iy, ix + iceW, iy + iceH);
          ig.addColorStop(0, '#f0f9ff');
          ig.addColorStop(1, '#7dd3fc');
          ctx.fillStyle = ig;
          ctx.strokeStyle = '#0284c7';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.roundRect(ix, iy, iceW, iceH, 6);
          ctx.fill();
          ctx.stroke();
        }
      } else {
        // Metallic Hot Solid Block with subtle thermal glow proportional to (liveObjTemp - liveWaterTemp)
        const heatDiff = Math.max(0, liveObjTemp - liveWaterTemp);
        if (heatDiff > 2) {
          const glowR = blockSize * 0.95;
          const hg = ctx.createRadialGradient(
            cx,
            curBlockY + blockSize * 0.5,
            blockSize * 0.2,
            cx,
            curBlockY + blockSize * 0.5,
            glowR
          );
          hg.addColorStop(0, `rgba(249, 115, 22, ${Math.min(0.42, heatDiff / 180)})`);
          hg.addColorStop(1, 'rgba(249, 115, 22, 0)');
          ctx.fillStyle = hg;
          ctx.beginPath();
          ctx.arc(cx, curBlockY + blockSize * 0.5, glowR, 0, Math.PI * 2);
          ctx.fill();
        }

        const mg = ctx.createLinearGradient(blockX, curBlockY, blockX + blockSize, curBlockY + blockSize);
        mg.addColorStop(0, matSpec.colorHighlight);
        mg.addColorStop(0.5, matSpec.colorPrimary);
        mg.addColorStop(1, matSpec.colorDark);
        ctx.fillStyle = mg;
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(blockX, curBlockY, blockSize, blockSize, 6);
        ctx.fill();
        ctx.stroke();

        // Temperature stamp on metal block
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 11px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`${liveObjTemp.toFixed(0)}°C`, cx, curBlockY + blockSize * 0.55);
      }

      // 4. Glowing Animated Thermal Transfer Arrows (when submerged & delta T > 1°C)
      const tempGap = Math.abs(liveObjTemp - liveWaterTemp);
      if (plunge > 0.85 && tempGap > 0.8) {
        const flowOutward = cur.calResult.hotIsObject;
        const pulse = (timeSec * 1.4) % 1;
        const arrowColor = flowOutward ? '#ea580c' : '#0284c7';

        for (let i = 0; i < 6; i++) {
          const angle = (i / 6) * Math.PI * 2 + timeSec * 0.4;
          const rStart = flowOutward ? blockSize * 0.55 + pulse * 18 : blockSize * 0.55 + (1 - pulse) * 24;
          const rEnd = flowOutward ? rStart + 14 : rStart - 14;
          const x1 = cx + Math.cos(angle) * rStart;
          const y1 = curBlockY + blockSize * 0.5 + Math.sin(angle) * rStart * 0.7;
          const x2 = cx + Math.cos(angle) * rEnd;
          const y2 = curBlockY + blockSize * 0.5 + Math.sin(angle) * rEnd * 0.7;

          ctx.strokeStyle = arrowColor;
          ctx.globalAlpha = Math.max(0.2, (1 - pulse) * Math.min(1, tempGap / 25));
          ctx.lineWidth = 2.2;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      // 5. Immersion Digital Thermometer in Water (right side of calorimeter)
      const thX = cupX + cupW - 22;
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(thX, outerY - 34);
      ctx.lineTo(thX, waterTop + Math.min(48, waterH * 0.6));
      ctx.stroke();

      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.roundRect(thX - 28, outerY - 60, 68, 24, 6);
      ctx.fill();
      ctx.fillStyle = '#38bdf8';
      ctx.font = '700 11.5px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${liveWaterTemp.toFixed(1)}°C`, thX + 6, outerY - 44);

      // =======================================================================
      // RIGHT INSET: LIVE THERMAL EQUILIBRIUM CONVERGENCE GRAPH (T vs Time)
      // =======================================================================
      if (W >= 540) {
        const gX = Math.round(W * 0.62);
        const gY = 64;
        const gW = W - gX - 24;
        const gH = Math.min(260, H - 140);

        ctx.fillStyle = '#f8fafc';
        ctx.strokeStyle = '#bae6fd';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(gX - 38, gY - 24, gW + 52, gH + 58, 12);
        ctx.fill();
        ctx.stroke();

        const tMin = Math.min(0, cur.effectiveT1, cur.t2C) - 5;
        const tMax = Math.max(100, cur.effectiveT1, cur.t2C) + 10;
        const mapTY = (tc: number) => gY + gH - ((tc - tMin) / (tMax - tMin)) * gH;

        // Axes
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(gX, gY);
        ctx.lineTo(gX, gY + gH);
        ctx.lineTo(gX + gW, gY + gH);
        ctx.stroke();

        // T_eq dashed horizontal target line
        const eqY = mapTY(cur.calResult.tEq);
        ctx.strokeStyle = '#059669';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(gX, eqY);
        ctx.lineTo(gX + gW, eqY);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#047857';
        ctx.font = '700 10.5px "IBM Plex Mono", monospace';
        ctx.textAlign = 'right';
        ctx.fillText(`Teq ${cur.calResult.tEq.toFixed(1)}°`, gX + gW, eqY - 6);

        // Plot hot & cold convergence curves up to eqProgress
        const steps = 40;
        const activeSteps = Math.max(2, Math.floor(steps * eq));

        // Sample curve
        ctx.strokeStyle = cur.calResult.isIceMode ? '#0284c7' : '#ea580c';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        for (let i = 0; i <= activeSteps; i++) {
          const u = i / steps;
          const tu = cur.effectiveT1 + (cur.calResult.tEq - cur.effectiveT1) * (1 - Math.exp(-3.6 * u));
          const px = gX + u * gW;
          const py = mapTY(tu);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();

        // Water/Calorimeter curve
        ctx.strokeStyle = '#0ea5e9';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        for (let i = 0; i <= activeSteps; i++) {
          const u = i / steps;
          const tu = cur.t2C + (cur.calResult.tEq - cur.t2C) * (1 - Math.exp(-3.6 * u));
          const px = gX + u * gW;
          const py = mapTY(tu);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();

        // Labels
        ctx.fillStyle = '#334155';
        ctx.font = '600 10.5px "IBM Plex Mono", monospace';
        ctx.textAlign = 'right';
        ctx.fillText(`${cur.effectiveT1}°`, gX - 6, mapTY(cur.effectiveT1) + 3);
        ctx.fillText(`${cur.t2C}°`, gX - 6, mapTY(cur.t2C) + 3);
        ctx.textAlign = 'center';
        ctx.fillText('Time (t) →', gX + gW * 0.5, gY + gH + 20);
      }

      ctx.restore();
    };

    // =========================================================================
    // VIEW B: REGELATION (BOTTOMLEY'S WIRE) + BOILING POINT VS PRESSURE
    // =========================================================================
    const drawPressureEffects = (timeSec: number) => {
      const setup = prepareCanvas();
      if (!setup) return;
      const { ctx, W, H } = setup;
      const cur = simRef.current;
      const copy = COPY[cur.lang].m3;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);

      const isHorizontal = W >= 600;
      const halfW = isHorizontal ? Math.round(W * 0.48) : W;
      const halfH = isHorizontal ? H : Math.round(H * 0.5);
      const rightX = isHorizontal ? halfW : 0;
      const rightY = isHorizontal ? 0 : halfH;
      const rightW = isHorizontal ? W - halfW : W;
      const rightH = isHorizontal ? H : H - halfH;

      // Divider
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      if (isHorizontal) {
        ctx.moveTo(halfW, 16);
        ctx.lineTo(halfW, H - 16);
      } else {
        ctx.moveTo(16, halfH);
        ctx.lineTo(W - 16, halfH);
      }
      ctx.stroke();

      // -----------------------------------------------------------------------
      // LEFT HALF: BOTTOMLEY'S WEIGHTED-WIRE REGELATION APPARATUS
      // -----------------------------------------------------------------------
      ctx.fillStyle = '#0f172a';
      ctx.font = '600 13px "Hind Siliguri", "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(copy.canvasBLeftTitle, 18, 28);

      const rCx = halfW * 0.5;
      const iceW = Math.min(186, halfW * 0.58);
      const iceH = 104;
      const iceX = rCx - iceW * 0.5;
      const iceY = Math.max(76, halfH * 0.24);
      const tableY = Math.min(halfH - 36, iceY + iceH + 132);

      // Two wooden support stands
      const standW = 28;
      const standH = tableY - (iceY + iceH);
      ctx.fillStyle = '#d97706';
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(iceX - 10, iceY + iceH, standW, standH, 4);
      ctx.roundRect(iceX + iceW - standW + 10, iceY + iceH, standW, standH, 4);
      ctx.fill();
      ctx.stroke();

      // Base bench
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(14, tableY, halfW - 28, 12);

      // Ice Block (crystalline gradient)
      const iceGrad = ctx.createLinearGradient(iceX, iceY, iceX, iceY + iceH);
      iceGrad.addColorStop(0, '#f0f9ff');
      iceGrad.addColorStop(0.5, '#bae6fd');
      iceGrad.addColorStop(1, '#7dd3fc');
      ctx.fillStyle = iceGrad;
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(iceX, iceY, iceW, iceH, 8);
      ctx.fill();
      ctx.stroke();

      // Cutting progress (0 = top edge, 1 = bottom edge)
      const cutFrac = Math.min(1, wireCutProgressRef.current);
      const wireY = iceY + cutFrac * iceH;

      // Refrozen healed crystal seam ABOVE the wire (demonstrates regelation!)
      if (cutFrac > 0.04) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.lineWidth = 2.6;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(rCx, iceY + 2);
        ctx.lineTo(rCx, Math.max(iceY + 2, wireY - 4));
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Pressurized thin liquid meltwater film directly beneath the wire
      if (cutFrac > 0.01 && cutFrac < 0.99) {
        ctx.fillStyle = 'rgba(2, 132, 199, 0.55)';
        ctx.beginPath();
        ctx.ellipse(rCx, wireY + 3, 12, 4.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Copper wire passing through ice & hanging down on both sides
      const weightDropY = wireY + 62;
      const wireLeftX = rCx - 36;
      const wireRightX = rCx + 36;

      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(wireLeftX, weightDropY);
      ctx.lineTo(wireLeftX, wireY + 6);
      ctx.quadraticCurveTo(rCx, wireY - 2, wireRightX, wireY + 6);
      ctx.lineTo(wireRightX, weightDropY);
      ctx.stroke();

      // Wire contact highlight inside ice
      ctx.fillStyle = '#ea580c';
      ctx.beginPath();
      ctx.arc(rCx, wireY, 4.2, 0, Math.PI * 2);
      ctx.fill();

      // Cast-iron hanging weights (size scales with loadKg)
      const wtW = 22 + cur.wireLoadKg * 1.1;
      const wtH = 26 + cur.wireLoadKg * 1.3;
      [wireLeftX, wireRightX].forEach((wx) => {
        ctx.fillStyle = '#334155';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(wx - wtW * 0.5, weightDropY, wtW, wtH, 5);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = '700 10px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`${(cur.wireLoadKg / 2).toFixed(1)}kg`, wx, weightDropY + wtH * 0.6);
      });

      // Callout badges for Refrozen Ice vs Melt Film
      ctx.fillStyle = '#0369a1';
      ctx.font = '600 10.5px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        `Tm = ${cur.regMetrics.meltingPointC.toFixed(2)}°C`,
        rCx,
        iceY - 12
      );

      // -----------------------------------------------------------------------
      // RIGHT HALF: PRESSURE CHAMBER / BOILING POINT VS PRESSURE
      // -----------------------------------------------------------------------
      ctx.fillStyle = '#0f172a';
      ctx.font = '600 13px "Hind Siliguri", "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(copy.canvasBRightTitle, rightX + 18, rightY + 28);

      const pCx = rightX + rightW * 0.44;
      const flaskW = Math.min(160, rightW * 0.42);
      const flaskH = Math.min(165, rightH * 0.36);
      const flaskX = pCx - flaskW * 0.5;
      const flaskY = rightY + 72;
      const flaskBottom = flaskY + flaskH;

      // Burner flame underneath boiling chamber
      const fFlicker = Math.sin(timeSec * 20) * 2;
      ctx.fillStyle = 'rgba(249, 115, 22, 0.85)';
      ctx.beginPath();
      ctx.moveTo(pCx - 16, flaskBottom + 28);
      ctx.quadraticCurveTo(pCx, flaskBottom + 2 + fFlicker, pCx + 16, flaskBottom + 28);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#475569';
      ctx.fillRect(pCx - 24, flaskBottom + 28, 48, 7);

      // Boiling water inside pressure chamber
      const liqH = flaskH * 0.52;
      const liqTop = flaskBottom - 4 - liqH;
      const waterGrad = ctx.createLinearGradient(0, liqTop, 0, flaskBottom);
      waterGrad.addColorStop(0, '#38bdf8');
      waterGrad.addColorStop(1, '#0284c7');
      ctx.fillStyle = waterGrad;
      ctx.fillRect(flaskX + 4, liqTop, flaskW - 8, liqH);

      // Animated boiling bubbles
      for (let i = 0; i < 16; i++) {
        const phase = (timeSec * (1.2 + (i % 4) * 0.3) + i * 0.27) % 1;
        const bx = flaskX + 14 + ((i * 37) % Math.max(20, Math.floor(flaskW - 28)));
        const by = flaskBottom - 8 - phase * (liqH - 8);
        ctx.beginPath();
        ctx.arc(bx, by, 2.5 + (i % 3), 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.78)';
        ctx.fill();
      }

      // Downward Pressure Force Arrows acting on liquid surface
      const arrowCount = Math.max(2, Math.round(cur.pressureAtm * 3.2));
      const arrowBounce = Math.sin(timeSec * 5) * 3;
      ctx.strokeStyle = cur.pressureAtm > 1.2 ? '#dc2626' : cur.pressureAtm < 0.8 ? '#059669' : '#0284c7';
      ctx.lineWidth = 1.8;
      for (let a = 0; a < arrowCount; a++) {
        const ax = flaskX + 16 + ((a + 0.5) / arrowCount) * (flaskW - 32);
        const ay1 = flaskY + 18 + arrowBounce;
        const ay2 = liqTop - 10 + arrowBounce;
        ctx.beginPath();
        ctx.moveTo(ax, ay1);
        ctx.lineTo(ax, ay2);
        ctx.moveTo(ax - 4, ay2 - 5);
        ctx.lineTo(ax, ay2);
        ctx.lineTo(ax + 4, ay2 - 5);
        ctx.stroke();
      }

      // Heavy Sealed Pressure Vessel Wall & Lid
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.roundRect(flaskX, flaskY, flaskW, flaskH, 12);
      ctx.stroke();

      // Clamped lid + weight valve on top
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.roundRect(flaskX - 6, flaskY - 10, flaskW + 12, 12, 4);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(pCx - 10, flaskY - 24, 20, 14);

      // Bourdon Analog Pressure Gauge to the right of flask
      const gCx = Math.min(rightX + rightW - 44, flaskX + flaskW + 46);
      const gCy = flaskY + 46;
      const gR = 28;
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(flaskX + flaskW, gCy);
      ctx.lineTo(gCx - gR, gCy);
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(gCx, gCy, gR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Gauge needle (0.4 -> 2.5 atm mapped across -130° to +130°)
      const pNorm = (cur.pressureAtm - 0.4) / 2.1;
      const needleAng = (-2.2 + pNorm * 4.4) - Math.PI / 2;
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(gCx, gCy);
      ctx.lineTo(gCx + Math.cos(needleAng) * (gR - 6), gCy + Math.sin(needleAng) * (gR - 6));
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(gCx, gCy, 3.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = '700 10.5px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0f172a';
      ctx.fillText(`${cur.pressureAtm.toFixed(2)} atm`, gCx, gCy + gR + 15);
      ctx.fillStyle = '#047857';
      ctx.fillText(`Tb ${cur.boilingTempC.toFixed(1)}°C`, gCx, gCy + gR + 30);

      // Mini P vs Boiling Point Curve below the vessel
      const cX = rightX + 46;
      const cY = flaskBottom + 54;
      const cW = Math.max(120, rightW - 72);
      const cH = Math.max(76, rightY + rightH - cY - 34);

      if (cH >= 56) {
        const mapPX = (p: number) => cX + ((p - 0.4) / 2.1) * cW;
        const mapBY = (tb: number) => cY + cH - ((tb - 70) / 65) * cH;

        ctx.fillStyle = '#f8fafc';
        ctx.strokeStyle = '#bae6fd';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(cX - 28, cY - 12, cW + 40, cH + 34, 10);
        ctx.fill();
        ctx.stroke();

        // Axes
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(cX, cY);
        ctx.lineTo(cX, cY + cH);
        ctx.lineTo(cX + cW, cY + cH);
        ctx.stroke();

        // Plot exact Antoine curve
        ctx.strokeStyle = '#0284c7';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        for (let i = 0; i <= 35; i++) {
          const p = 0.4 + (i / 35) * 2.1;
          const tb = boilingPointFromPressureAtm(p);
          const px = mapPX(p);
          const py = mapBY(tb);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();

        // Operating point dot
        const opX = mapPX(cur.pressureAtm);
        const opY = mapBY(cur.boilingTempC);
        ctx.fillStyle = '#059669';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(opX, opY, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Axis ticks
        ctx.fillStyle = '#475569';
        ctx.font = '600 9.5px "IBM Plex Mono", monospace';
        ctx.textAlign = 'right';
        ctx.fillText('130°', cX - 4, mapBY(130) + 3);
        ctx.fillText('100°', cX - 4, mapBY(100) + 3);
        ctx.fillText('75°', cX - 4, mapBY(75) + 3);
        ctx.textAlign = 'center';
        ctx.fillText('0.5', mapPX(0.5), cY + cH + 14);
        ctx.fillText('1.0 atm', mapPX(1.0), cY + cH + 14);
        ctx.fillText('2.0', mapPX(2.0), cY + cH + 14);
      }

      ctx.restore();
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const matSpec = HOT_MATERIALS[material];

  return (
    <div className="flex flex-col lg:flex-row gap-4 items-stretch min-h-[calc(100vh-88px)]">
      {/* LEFT VERTICAL SIDEBAR (Fixed 340px) */}
      <aside className="w-full lg:w-[340px] shrink-0 bg-white/95 backdrop-blur border border-sky-200 shadow-sm rounded-2xl p-5 flex flex-col gap-4 lab-scroll lg:overflow-y-auto">
        {/* View Switcher */}
        <div className="grid grid-cols-2 gap-1 p-1 bg-sky-50 border border-sky-200 rounded-xl">
          <button
            type="button"
            onClick={() => setView('calorimetry')}
            className={`px-2.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer leading-tight ${
              view === 'calorimetry'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-700 hover:bg-sky-100'
            }`}
          >
            {t.viewA}
          </button>
          <button
            type="button"
            onClick={() => setView('pressure')}
            className={`px-2.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer leading-tight ${
              view === 'pressure'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-700 hover:bg-sky-100'
            }`}
          >
            {t.viewB}
          </button>
        </div>

        {view === 'calorimetry' ? (
          <>
            <div className="flex items-center justify-between border-b border-sky-100 pb-2.5">
              <h2 className="text-[15px] font-bold text-slate-950">{t.controlsTitleA}</h2>
              <Scale className="w-4 h-4 text-sky-600 shrink-0" />
            </div>

            {/* Dropped Sample Selector */}
            <div className="space-y-1.5">
              <div className="text-[13px] font-semibold text-slate-900">{t.objectType}</div>
              <div className="grid grid-cols-2 gap-1.5">
                {(['copper', 'iron', 'aluminum', 'lead', 'ice'] as HotMaterialKey[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setMaterial(key)}
                    className={`px-2.5 py-2 rounded-xl text-xs font-semibold text-left border transition-colors cursor-pointer truncate ${
                      material === key
                        ? 'bg-emerald-50 border-emerald-500 text-emerald-950'
                        : 'bg-slate-50 border-sky-100 text-slate-700 hover:bg-sky-50'
                    } ${key === 'ice' ? 'col-span-2' : ''}`}
                  >
                    {t.materials[key]}
                  </button>
                ))}
              </div>
            </div>

            {/* Mixing Sliders */}
            <div className="space-y-3.5 pt-2 border-t border-sky-100">
              <ProgressiveSlider
                label={t.m1Label}
                value={m1Kg}
                min={0.05}
                max={1.0}
                step={0.05}
                valueDisplay={`${m1Kg.toFixed(2)} kg`}
                onChange={setM1Kg}
              />

              <ProgressiveSlider
                label={t.t1Label}
                value={effectiveT1}
                min={material === 'ice' ? 0 : 30}
                max={150}
                step={2}
                valueDisplay={`${effectiveT1}°C`}
                disabled={material === 'ice'}
                onChange={setT1C}
              />

              <ProgressiveSlider
                label={t.m2Label}
                value={m2Kg}
                min={0.1}
                max={1.5}
                step={0.05}
                valueDisplay={`${m2Kg.toFixed(2)} kg`}
                onChange={setM2Kg}
              />

              <ProgressiveSlider
                label={t.t2Label}
                value={t2C}
                min={5}
                max={60}
                step={1}
                valueDisplay={`${t2C}°C`}
                onChange={setT2C}
              />

              <ProgressiveSlider
                label={t.mcLabel}
                value={mcKg}
                min={0.05}
                max={0.5}
                step={0.05}
                valueDisplay={`${mcKg.toFixed(2)} kg`}
                onChange={setMcKg}
              />
            </div>

            <button
              type="button"
              onClick={handleToggleMix}
              className={`mt-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-bold text-sm transition-colors cursor-pointer whitespace-nowrap ${
                isMixed
                  ? 'bg-sky-50 hover:bg-sky-100 border border-sky-200 text-slate-900'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'
              }`}
            >
              {isMixed ? <RotateCcw className="w-4 h-4" /> : <ArrowDownToLine className="w-4 h-4" />}
              <span>{isMixed ? t.liftBtn : t.dropBtn}</span>
            </button>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between border-b border-sky-100 pb-2.5">
              <h2 className="text-[15px] font-bold text-slate-950">{t.controlsTitleB}</h2>
              <Gauge className="w-4 h-4 text-emerald-600 shrink-0" />
            </div>

            <div className="space-y-4">
              <ProgressiveSlider
                label={t.pressureLabel}
                value={pressureAtm}
                min={0.4}
                max={2.5}
                step={0.05}
                valueDisplay={`${pressureAtm.toFixed(2)} atm`}
                minLabel="0.40 atm"
                maxLabel="2.50 atm"
                onChange={setPressureAtm}
              />

              {/* Quick Pressure Presets */}
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-600">{t.presetsLabel}</div>
                <div className="grid grid-cols-1 gap-1.5">
                  {[
                    { p: 0.5, label: t.presetMountain, tb: '≈ 81.3°C' },
                    { p: 1.0, label: t.presetSea, tb: '100.0°C' },
                    { p: 2.0, label: t.presetCooker, tb: '≈ 120.2°C' },
                  ].map((item) => (
                    <button
                      key={item.p}
                      type="button"
                      onClick={() => setPressureAtm(item.p)}
                      className={`px-3 py-2 rounded-xl text-xs font-semibold border flex items-center justify-between transition-colors cursor-pointer ${
                        Math.abs(pressureAtm - item.p) < 0.06
                          ? 'bg-emerald-50 border-emerald-500 text-emerald-950'
                          : 'bg-slate-50 border-sky-100 text-slate-700 hover:bg-sky-50'
                      }`}
                    >
                      <span>{item.label}</span>
                      <span className="font-mono-num text-emerald-700">{item.tb}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-2 border-t border-sky-100 space-y-3">
                <ProgressiveSlider
                  label={t.wireLoadLabel}
                  value={wireLoadKg}
                  min={2}
                  max={12}
                  step={0.5}
                  valueDisplay={`${wireLoadKg.toFixed(1)} kg`}
                  minLabel="2 kg"
                  maxLabel="12 kg"
                  onChange={setWireLoadKg}
                />

                <button
                  type="button"
                  onClick={() => {
                    wireCutProgressRef.current = 0;
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-slate-900 text-xs font-bold transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-sky-700" />
                  <span>{t.regelationReset}</span>
                </button>
              </div>
            </div>

            <div className="mt-auto p-3.5 rounded-xl bg-sky-50 border border-sky-200 text-xs text-slate-700 leading-relaxed">
              {t.regelationExplain}
            </div>
          </>
        )}
      </aside>

      {/* CENTER CANVAS STAGE */}
      <section className="flex-1 min-w-0 bg-white border border-sky-200 shadow-sm rounded-2xl overflow-hidden flex flex-col min-h-[480px] lg:min-h-0">
        <div className="flex-1 relative">
          <canvas ref={canvasRef} className="w-full h-full block" />
        </div>
      </section>

      {/* RIGHT TELEMETRY PANEL (Fixed 330px) */}
      <aside className="w-full lg:w-[310px] xl:w-[330px] shrink-0 bg-white/95 backdrop-blur border border-sky-200 shadow-sm rounded-2xl p-5 flex flex-col gap-4 lab-scroll lg:overflow-y-auto">
        {view === 'calorimetry' ? (
          <>
            <div className="flex items-center justify-between border-b border-sky-100 pb-3">
              <h2 className="text-[15px] font-bold text-slate-950">{t.telemetryTitleA}</h2>
              <Flame className="w-4 h-4 text-orange-500 shrink-0" />
            </div>

            {/* Final Equilibrium Temperature */}
            <div className="bg-emerald-50/85 border border-emerald-200 rounded-xl p-4 space-y-1.5">
              <div className="text-xs font-semibold text-emerald-900">{t.eqTemp}</div>
              <div className="font-mono-num text-3xl font-bold text-emerald-800">
                {calResult.tEq.toFixed(2)}°C
              </div>
              {calResult.isIceMode && !calResult.iceFullyMelted && (
                <p className="text-[11.5px] text-amber-800 font-medium pt-1">
                  {t.partialMeltNote} ({t.iceMeltedLabel}: {(calResult.iceMeltedKg * 1000).toFixed(0)} g)
                </p>
              )}
            </div>

            {/* Heat Lost vs Heat Gained Balancer */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-3 rounded-xl bg-orange-50/70 border border-orange-200">
                <div className="text-[11px] font-semibold text-orange-900">{t.heatLost}</div>
                <div className="font-mono-num text-base font-bold text-orange-950 mt-0.5">
                  {(calResult.qLostJ / 1000).toFixed(2)} kJ
                </div>
              </div>
              <div className="p-3 rounded-xl bg-sky-50/80 border border-sky-200">
                <div className="text-[11px] font-semibold text-sky-900">{t.heatGained}</div>
                <div className="font-mono-num text-base font-bold text-sky-950 mt-0.5">
                  {(calResult.qGainedJ / 1000).toFixed(2)} kJ
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 bg-emerald-50/60 border border-emerald-200 rounded-xl px-3 py-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{t.balanceVerified}</span>
            </div>

            {/* Step-by-Step Equation Substitution Card */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-sky-200 space-y-2.5 text-xs">
              <div className="font-bold text-slate-900">{t.equationCard}</div>
              {!calResult.isIceMode ? (
                <div className="space-y-2 font-mono-num text-[11.5px] text-slate-800 leading-relaxed">
                  <div className="text-slate-600">
                    m₁s₁(T₁ − T_eq) = (m₂s_w + m_c s_c)(T_eq − T₂)
                  </div>
                  <div className="p-2 rounded-lg bg-white border border-sky-100">
                    <div className="text-orange-800 font-semibold">Q_lost:</div>
                    <div>
                      {m1Kg.toFixed(2)} × {matSpec.specificHeat} × ({effectiveT1} − {calResult.tEq.toFixed(2)})
                    </div>
                    <div className="font-bold text-slate-950">= {Math.round(calResult.qLostJ).toLocaleString()} J</div>
                  </div>
                  <div className="p-2 rounded-lg bg-white border border-sky-100">
                    <div className="text-sky-800 font-semibold">Q_gained:</div>
                    <div>
                      ({m2Kg.toFixed(2)}×{THERMAL_CONSTANTS.S_WATER} + {mcKg.toFixed(2)}×{THERMAL_CONSTANTS.S_COPPER_CAL}) × ({calResult.tEq.toFixed(2)} − {t2C})
                    </div>
                    <div className="font-bold text-slate-950">= {Math.round(calResult.qGainedJ).toLocaleString()} J</div>
                  </div>
                </div>
              ) : (
                <div className="space-y-2 font-mono-num text-[11.5px] text-slate-800 leading-relaxed">
                  <div className="text-slate-600">
                    (m₂s_w + m_c s_c)(T₂ − T_eq) = m_melt·L_f + m₁s_w·T_eq
                  </div>
                  <div className="p-2 rounded-lg bg-white border border-sky-100">
                    <div className="text-orange-800 font-semibold">Q_lost (Water + Cup):</div>
                    <div>
                      ({m2Kg.toFixed(2)}×4200 + {mcKg.toFixed(2)}×400) × ({t2C} − {calResult.tEq.toFixed(2)})
                    </div>
                    <div className="font-bold text-slate-950">= {Math.round(calResult.qLostJ).toLocaleString()} J</div>
                  </div>
                  <div className="p-2 rounded-lg bg-white border border-sky-100">
                    <div className="text-sky-800 font-semibold">Q_gained (Ice Fusion + Warming):</div>
                    <div>
                      {calResult.iceMeltedKg.toFixed(2)}×3.36×10⁵ + {m1Kg.toFixed(2)}×4200×{calResult.tEq.toFixed(2)}
                    </div>
                    <div className="font-bold text-slate-950">= {Math.round(calResult.qGainedJ).toLocaleString()} J</div>
                  </div>
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between border-b border-sky-100 pb-3">
              <h2 className="text-[15px] font-bold text-slate-950">{t.telemetryTitleB}</h2>
              <Gauge className="w-4 h-4 text-sky-600 shrink-0" />
            </div>

            {/* Pressure-Shifted Boiling Point */}
            <div className="bg-emerald-50/85 border border-emerald-200 rounded-xl p-4 space-y-1.5">
              <div className="text-xs font-semibold text-emerald-900">{t.boilTempReadout}</div>
              <div className="flex items-baseline justify-between">
                <span className="font-mono-num text-3xl font-bold text-emerald-800">
                  {boilingTempC.toFixed(1)}°C
                </span>
                <span className="font-mono-num text-xs font-semibold text-emerald-700">
                  @ {pressureAtm.toFixed(2)} atm
                </span>
              </div>
              <div className="font-mono-num text-[11px] text-slate-600 pt-1 border-t border-emerald-200/70">
                P = {(pressureAtm * 101.325).toFixed(1)} kPa · {(pressureAtm * 760).toFixed(0)} mmHg
              </div>
            </div>

            {/* Regelation Melting Point Depression */}
            <div className="bg-sky-50/85 border border-sky-200 rounded-xl p-4 space-y-2">
              <div className="text-xs font-semibold text-sky-900">{t.meltTempReadout}</div>
              <div className="font-mono-num text-2xl font-bold text-sky-800">
                {regMetrics.meltingPointC.toFixed(2)}°C
              </div>
              <div className="flex items-center justify-between text-xs pt-1 border-t border-sky-200/70">
                <span className="text-slate-600">{t.wirePressureReadout}</span>
                <span className="font-mono-num font-bold text-slate-950">
                  ≈ {Math.round(regMetrics.contactPressureAtm)} atm
                </span>
              </div>
            </div>

            {/* Boiling Physics Explanation */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-sky-100 space-y-2 text-xs text-slate-700 leading-relaxed">
              <div className="font-mono-num text-[11px] font-semibold text-slate-900">
                ΔT_m / ΔP ≈ −0.0074 °C/atm (Ice)
              </div>
              <p>{t.boilingExplain}</p>
            </div>
          </>
        )}
      </aside>
    </div>
  );
};
