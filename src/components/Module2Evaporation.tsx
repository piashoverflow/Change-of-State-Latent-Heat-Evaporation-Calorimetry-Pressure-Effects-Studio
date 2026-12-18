import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Wind, Droplets, RotateCcw, ThermometerSnowflake, Gauge } from 'lucide-react';
import { COPY, Lang } from '../i18n';
import {
  computeEvaporationMetrics,
  DominantFactorKey,
  LIQUID_SPECS,
  LiquidKey,
} from '../physics';
import { ProgressiveSlider } from './ProgressiveSlider';

interface Module2Props {
  lang: Lang;
  resetSignal: number;
}

interface VaporParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  maxLife: number;
}

interface AirMolecule {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

const INITIAL_MASS_G = 100.0;

export const Module2Evaporation: React.FC<Module2Props> = ({ lang, resetSignal }) => {
  const t = COPY[lang].m2;

  const [windSpeed, setWindSpeed] = useState<number>(3.0);
  const [surfaceAreaCm2, setSurfaceAreaCm2] = useState<number>(60);
  const [liquidType, setLiquidType] = useState<LiquidKey>('water');
  const [pressureAtm, setPressureAtm] = useState<number>(1.0);
  const [ambientTempC, setAmbientTempC] = useState<number>(30);
  const [humidityPct, setHumidityPct] = useState<number>(40);

  const [evaporatedMassG, setEvaporatedMassG] = useState<number>(0);
  const [coolingDropC, setCoolingDropC] = useState<number>(1.4);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const vaporPoolRef = useRef<VaporParticle[]>([]);
  const airMolsRef = useRef<AirMolecule[]>([]);
  const fanAngleRef = useRef<number>(0);
  const spawnAccumRef = useRef<number>(0);

  const metrics = useMemo(
    () =>
      computeEvaporationMetrics({
        windSpeed,
        surfaceAreaCm2,
        liquidType,
        pressureAtm,
        ambientTempC,
        humidityPct,
      }),
    [windSpeed, surfaceAreaCm2, liquidType, pressureAtm, ambientTempC, humidityPct]
  );

  // Reset handler
  useEffect(() => {
    if (resetSignal > 0) {
      setWindSpeed(3.0);
      setSurfaceAreaCm2(60);
      setLiquidType('water');
      setPressureAtm(1.0);
      setAmbientTempC(30);
      setHumidityPct(40);
      setEvaporatedMassG(0);
      setCoolingDropC(1.2);
    }
  }, [resetSignal]);

  const simRef = useRef({
    windSpeed,
    surfaceAreaCm2,
    liquidType,
    pressureAtm,
    ambientTempC,
    humidityPct,
    metrics,
    evaporatedMassG,
    coolingDropC,
    lang,
  });
  simRef.current = {
    windSpeed,
    surfaceAreaCm2,
    liquidType,
    pressureAtm,
    ambientTempC,
    humidityPct,
    metrics,
    evaporatedMassG,
    coolingDropC,
    lang,
  };

  // Initialize ambient air / humidity molecules
  useEffect(() => {
    const arr: AirMolecule[] = [];
    for (let i = 0; i < 48; i++) {
      arr.push({
        x: Math.random(),
        y: Math.random(),
        vx: (Math.random() - 0.5) * 0.25,
        vy: (Math.random() - 0.5) * 0.25,
      });
    }
    airMolsRef.current = arr;
  }, []);

  // Main 60 FPS Canvas & Continuous Evaporation Physics Loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let uiSyncAccum = 0;
    let localEvapG = simRef.current.evaporatedMassG;
    let localCoolingC = simRef.current.coolingDropC;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const cur = simRef.current;

      // Keep localEvapG synced if user clicked Refill or Reset
      if (Math.abs(localEvapG - cur.evaporatedMassG) > 1.5) {
        localEvapG = cur.evaporatedMassG;
      }

      const remaining = Math.max(0, INITIAL_MASS_G - localEvapG);
      // Accelerated time display (1 real sec = 12 sim sec) so mass visibly drops smoothly
      if (remaining > 0.2) {
        const dmG = (cur.metrics.rateGPerMin / 60) * dt * 14;
        localEvapG = Math.min(INITIAL_MASS_G - 0.2, localEvapG + dmG);
        // Smooth exponential approach toward evaporative cooling steady-state ΔT
        localCoolingC += (cur.metrics.targetCoolingDropC - localCoolingC) * Math.min(1, dt * 1.8);
      } else {
        // Vessel nearly dry -> temperature returns slowly toward ambient
        localCoolingC += (0 - localCoolingC) * Math.min(1, dt * 0.8);
      }

      uiSyncAccum += dt;
      if (uiSyncAccum >= 0.08) {
        uiSyncAccum = 0;
        setEvaporatedMassG(localEvapG);
        setCoolingDropC(localCoolingC);
      }

      drawScene(now / 1000, dt, localEvapG, localCoolingC);
      rafId = requestAnimationFrame(tick);
    };

    const drawScene = (timeSec: number, dt: number, evapG: number, coolDrop: number) => {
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

      const cur = simRef.current;
      const copy = COPY[cur.lang].m2;
      const spec = LIQUID_SPECS[cur.liquidType];
      const remainingG = Math.max(0, INITIAL_MASS_G - evapG);
      const fillRatio = remainingG / INITIAL_MASS_G;
      const liquidTempC = cur.ambientTempC - coolDrop;

      // Background crisp lab chamber gradient
      const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
      bgGrad.addColorStop(0, '#f8fafc');
      bgGrad.addColorStop(0.76, '#f0f9ff');
      bgGrad.addColorStop(1, '#e0f2fe');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      // Title
      ctx.fillStyle = '#0f172a';
      ctx.font = '600 13.5px "Hind Siliguri", "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(copy.canvasTitle, 20, 28);

      // Ambient humidity mist backdrop particles
      const humidNorm = (cur.humidityPct - 10) / 85;
      const pressNorm = (cur.pressureAtm - 0.2) / 0.8;
      const activeAirCount = Math.floor(12 + (pressNorm * 0.55 + humidNorm * 0.45) * 34);
      const airMols = airMolsRef.current;
      for (let i = 0; i < activeAirCount; i++) {
        const am = airMols[i];
        am.x += (am.vx + cur.windSpeed * 0.045) * dt;
        am.y += am.vy * dt;
        if (am.x > 1.02) am.x = -0.02;
        if (am.x < -0.02) am.x = 1.02;
        if (am.y < 0.08) { am.y = 0.08; am.vy = Math.abs(am.vy); }
        if (am.y > 0.78) { am.y = 0.78; am.vy = -Math.abs(am.vy); }

        ctx.beginPath();
        ctx.arc(am.x * W, am.y * H, 2.2 + humidNorm * 1.4, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(14, 165, 233, ${0.08 + humidNorm * 0.16})`;
        ctx.fill();
      }

      // Lab bench floor
      const benchY = H - 58;
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(0, benchY, W, 58);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, benchY);
      ctx.lineTo(W, benchY);
      ctx.stroke();

      // Center anchor for balance + vessel + bell jar
      const cx = W * 0.54;
      const scaleW = Math.min(250, W * 0.42);
      const scaleH = 54;
      const scaleY = benchY - scaleH;

      // ==================================================
      // DIGITAL PRECISION BALANCE
      // ==================================================
      // Rubber feet
      ctx.fillStyle = '#334155';
      ctx.fillRect(cx - scaleW * 0.42, benchY - 5, 16, 6);
      ctx.fillRect(cx + scaleW * 0.42 - 16, benchY - 5, 16, 6);

      // Main housing
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(cx - scaleW * 0.5, scaleY, scaleW, scaleH - 4, 10);
      ctx.fill();
      ctx.stroke();

      // Stainless weighing platter on top
      const panW = scaleW * 0.88;
      const panY = scaleY - 10;
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(cx - 12, scaleY - 6, 24, 6);
      ctx.fillStyle = '#cbd5e1';
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(cx - panW * 0.5, panY, panW, 8, 4);
      ctx.fill();
      ctx.stroke();

      // Digital LCD readout on scale front
      const lcdW = Math.min(138, scaleW * 0.58);
      const lcdX = cx - lcdW * 0.5;
      const lcdY = scaleY + 11;
      ctx.fillStyle = '#064e3b';
      ctx.beginPath();
      ctx.roundRect(lcdX, lcdY, lcdW, 28, 6);
      ctx.fill();
      ctx.fillStyle = '#6ee7b7';
      ctx.font = '700 15px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${remainingG.toFixed(2)} g`, cx, lcdY + 19.5);

      ctx.fillStyle = '#64748b';
      ctx.font = '600 10px "Hind Siliguri", "Plus Jakarta Sans", sans-serif';
      ctx.fillText(copy.scaleLabel, cx, benchY + 18);

      // ==================================================
      // MORPHING GLASS VESSEL (Narrow Tube -> Beaker -> Wide Saucer)
      // ==================================================
      const areaNorm = (cur.surfaceAreaCm2 - 10) / 110; // 0 = narrow tube, 0.5 = beaker, 1 = wide saucer
      const vesselW = 50 + areaNorm * Math.min(168, panW - 56);
      const vesselH = 190 - areaNorm * 116; // tall tube (190) -> shallow saucer (74)
      const vesselBottom = panY - 1;
      const vesselTop = vesselBottom - vesselH;
      const vesselX = cx - vesselW * 0.5;

      // Liquid inside vessel
      const maxLiquidH = vesselH * 0.78;
      const liquidH = Math.max(3, maxLiquidH * fillRatio);
      const liquidTop = vesselBottom - 4 - liquidH;

      if (fillRatio > 0.005) {
        const liqGrad = ctx.createLinearGradient(0, liquidTop, 0, vesselBottom - 4);
        liqGrad.addColorStop(0, spec.colorLight);
        liqGrad.addColorStop(1, spec.colorDeep);
        ctx.fillStyle = liqGrad;

        ctx.beginPath();
        const rippleAmp = 0.8 + cur.windSpeed * 0.28;
        ctx.moveTo(vesselX + 3, vesselBottom - 4);
        ctx.lineTo(vesselX + 3, liquidTop);
        for (let wx = vesselX + 3; wx <= vesselX + vesselW - 3; wx += 7) {
          const wy = liquidTop + Math.sin(wx * 0.1 - timeSec * (3 + cur.windSpeed * 1.4)) * rippleAmp;
          ctx.lineTo(wx, wy);
        }
        ctx.lineTo(vesselX + vesselW - 3, vesselBottom - 4);
        ctx.closePath();
        ctx.fill();

        // Top meniscus sheen
        ctx.strokeStyle = 'rgba(255,255,255,0.75)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(vesselX + 6, liquidTop + 1);
        ctx.lineTo(vesselX + vesselW - 6, liquidTop + 1);
        ctx.stroke();
      }

      // Vessel glass walls (flared slightly for wide saucer)
      const flare = areaNorm * 14;
      ctx.strokeStyle = '#0369a1';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(vesselX - flare, vesselTop);
      ctx.lineTo(vesselX, vesselBottom - 8);
      ctx.quadraticCurveTo(vesselX, vesselBottom, vesselX + 8, vesselBottom);
      ctx.lineTo(vesselX + vesselW - 8, vesselBottom);
      ctx.quadraticCurveTo(vesselX + vesselW, vesselBottom, vesselX + vesselW, vesselBottom - 8);
      ctx.lineTo(vesselX + vesselW + flare, vesselTop);
      ctx.stroke();

      // Specular glass highlight
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(vesselX + 8, vesselTop + 12);
      ctx.lineTo(vesselX + 8, vesselBottom - 12);
      ctx.stroke();

      // ==================================================
      // ESCAPING VAPOR PARTICLES (Animated Surface Vaporization)
      // ==================================================
      if (remainingG > 0.3) {
        const spawnPerSec = Math.min(72, 4 + cur.metrics.rateGPerMin * 16);
        spawnAccumRef.current += spawnPerSec * dt;
        while (spawnAccumRef.current >= 1) {
          spawnAccumRef.current -= 1;
          if (vaporPoolRef.current.length < 130) {
            vaporPoolRef.current.push({
              x: vesselX + 8 + Math.random() * Math.max(10, vesselW - 16),
              y: liquidTop - 2,
              vx: (Math.random() - 0.5) * 26 + cur.windSpeed * 18,
              vy: -(28 + Math.random() * 44 + (1 - cur.pressureAtm) * 42),
              r: 2.6 + Math.random() * 2.4,
              life: 0,
              maxLife: 1.4 + Math.random() * 1.2,
            });
          }
        }
      }

      const pool = vaporPoolRef.current;
      for (let i = pool.length - 1; i >= 0; i--) {
        const p = pool[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          pool.splice(i, 1);
          continue;
        }
        p.vx += (cur.windSpeed * 22 - p.vx * 0.4) * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        const alpha = Math.max(0, 1 - p.life / p.maxLife);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = spec.vaporColor;
        ctx.globalAlpha = alpha * 0.78;
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      // ==================================================
      // IMMERSED DIGITAL THERMOMETER PROBE (Evaporative Cooling)
      // ==================================================
      const probeX = cx + vesselW * 0.28;
      const probeTipY = Math.min(vesselBottom - 10, liquidTop + Math.min(26, liquidH * 0.7));
      const probeHeadX = Math.min(W - 96, cx + scaleW * 0.5 + 34);
      const probeHeadY = Math.max(92, vesselTop - 48);

      // Stainless angled probe wire dipping into liquid
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(probeX, probeTipY);
      ctx.lineTo(probeX + 16, vesselTop - 20);
      ctx.lineTo(probeHeadX - 10, probeHeadY + 20);
      ctx.stroke();

      // Sensor tip dot
      ctx.fillStyle = '#0284c7';
      ctx.beginPath();
      ctx.arc(probeX, probeTipY, 4, 0, Math.PI * 2);
      ctx.fill();

      // Digital thermometer display card
      const thCardW = 86;
      const thCardH = 52;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(probeHeadX - 10, probeHeadY, thCardW, thCardH, 10);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#0369a1';
      ctx.font = '700 15px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${liquidTempC.toFixed(1)}°C`, probeHeadX - 10 + thCardW * 0.5, probeHeadY + 23);

      ctx.fillStyle = '#059669';
      ctx.font = '600 11px "IBM Plex Mono", monospace';
      ctx.fillText(`ΔT -${coolDrop.toFixed(1)}°`, probeHeadX - 10 + thCardW * 0.5, probeHeadY + 41);

      // ==================================================
      // VACUUM BELL-JAR DOME (Engages smoothly as pressure < 0.98 atm)
      // ==================================================
      const domeEngage = Math.max(0, Math.min(1, (1.0 - cur.pressureAtm) / 0.15));
      const domeRadius = Math.min(scaleW * 0.66, 165);
      const domeLift = (1 - domeEngage) * 44;
      const domeBaseY = benchY - domeLift;
      const domeTopY = Math.max(58, vesselTop - 88 - domeLift);

      ctx.save();
      ctx.globalAlpha = 0.24 + domeEngage * 0.72;
      ctx.strokeStyle = domeEngage > 0.3 ? '#0284c7' : '#94a3b8';
      ctx.lineWidth = domeEngage > 0.3 ? 2.2 : 1.4;
      if (domeEngage < 0.2) ctx.setLineDash([6, 5]);

      ctx.beginPath();
      ctx.moveTo(cx - domeRadius, domeBaseY);
      ctx.lineTo(cx - domeRadius, domeTopY + 56);
      ctx.quadraticCurveTo(cx - domeRadius, domeTopY, cx, domeTopY);
      ctx.quadraticCurveTo(cx + domeRadius, domeTopY, cx + domeRadius, domeTopY + 56);
      ctx.lineTo(cx + domeRadius, domeBaseY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Bell jar top valve & pressure tag
      ctx.fillStyle = '#e0f2fe';
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(cx - 38, domeTopY - 24, 76, 20, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#0f172a';
      ctx.font = '700 11px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${cur.pressureAtm.toFixed(2)} atm`, cx, domeTopY - 10);
      ctx.restore();

      // ==================================================
      // SIDE COOLING FAN & WIND STREAMLINES (Left side)
      // ==================================================
      const fanX = Math.max(54, cx - domeRadius - 48);
      const fanY = Math.min(benchY - 82, liquidTop - 8);
      const fanR = 30;

      // Fan stand
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(fanX, fanY + fanR);
      ctx.lineTo(fanX, benchY);
      ctx.moveTo(fanX - 18, benchY);
      ctx.lineTo(fanX + 18, benchY);
      ctx.stroke();

      // Fan shroud
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(fanX, fanY, fanR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Spinning blades
      fanAngleRef.current += dt * (cur.windSpeed * 2.8);
      ctx.save();
      ctx.translate(fanX, fanY);
      ctx.rotate(fanAngleRef.current);
      ctx.fillStyle = cur.windSpeed > 0.2 ? '#059669' : '#94a3b8';
      for (let b = 0; b < 4; b++) {
        ctx.rotate(Math.PI / 2);
        ctx.beginPath();
        ctx.ellipse(12, 0, 12, 5, 0.25, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = '#475569';
      ctx.font = '600 10.5px "Hind Siliguri", "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${cur.windSpeed.toFixed(1)} m/s`, fanX, benchY + 18);

      // Animated Wind Streamlines sweeping across vessel surface
      if (cur.windSpeed > 0.3) {
        const lineCount = Math.min(6, Math.max(2, Math.ceil(cur.windSpeed * 0.6)));
        const streamStartX = fanX + fanR + 10;
        const streamSpan = Math.max(120, W - streamStartX - 30);
        ctx.strokeStyle = `rgba(5, 150, 105, ${0.18 + (cur.windSpeed / 10) * 0.42})`;
        ctx.lineWidth = 1.8;
        ctx.lineCap = 'round';
        for (let s = 0; s < lineCount; s++) {
          const sy = fanY - 22 + (s / Math.max(1, lineCount - 1)) * 44;
          const phase = ((timeSec * (1.2 + cur.windSpeed * 0.35) + s * 0.37) % 1);
          const segStart = streamStartX + phase * streamSpan * 0.7;
          const segLen = 42 + cur.windSpeed * 4.5;
          ctx.beginPath();
          ctx.moveTo(segStart, sy);
          ctx.quadraticCurveTo(
            segStart + segLen * 0.5,
            sy + Math.sin(timeSec * 6 + s) * 5,
            segStart + segLen,
            sy
          );
          ctx.stroke();
        }
      }

      ctx.restore();
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const liquidTempC = ambientTempC - coolingDropC;
  const remainingMassG = Math.max(0, INITIAL_MASS_G - evaporatedMassG);
  const dominantInfo = t.dominantInsights[metrics.dominantFactor];

  const areaShapeLabel =
    surfaceAreaCm2 < 35 ? t.areaTypes.tube : surfaceAreaCm2 < 85 ? t.areaTypes.beaker : t.areaTypes.saucer;

  const factorRows: { key: DominantFactorKey; label: string; mult: number }[] = [
    { key: 'wind', label: t.windLabel.replace(/^\d+\.\s*/, '').split(' (')[0], mult: metrics.factorMultipliers.wind },
    { key: 'area', label: t.areaLabel.replace(/^\d+\.\s*/, '').split(' (')[0], mult: metrics.factorMultipliers.area },
    { key: 'liquid', label: t.liquidLabel.replace(/^\d+\.\s*/, '').split(' (')[0], mult: metrics.factorMultipliers.liquid },
    { key: 'pressure', label: t.pressureLabel.replace(/^\d+\.\s*/, '').split(' (')[0], mult: metrics.factorMultipliers.pressure },
    { key: 'temperature', label: t.tempLabel.replace(/^\d+\.\s*/, '').split(' (')[0], mult: metrics.factorMultipliers.temperature },
    { key: 'humidity', label: t.humidityLabel.replace(/^\d+\.\s*/, '').split(' (')[0], mult: metrics.factorMultipliers.humidity },
  ];

  return (
    <div className="flex flex-col lg:flex-row gap-4 items-stretch min-h-[calc(100vh-88px)]">
      {/* LEFT VERTICAL SIDEBAR (Fixed 340px) */}
      <aside className="w-full lg:w-[340px] shrink-0 bg-white/95 backdrop-blur border border-sky-200 shadow-sm rounded-2xl p-5 flex flex-col gap-4 lab-scroll lg:overflow-y-auto">
        <div className="flex items-center justify-between border-b border-sky-100 pb-3">
          <h2 className="text-[15px] font-bold text-slate-950">{t.controlsTitle}</h2>
          <Wind className="w-4 h-4 text-emerald-600 shrink-0" />
        </div>

        {/* Factor 1: Wind Speed */}
        <ProgressiveSlider
          label={t.windLabel}
          value={windSpeed}
          min={0}
          max={10}
          step={0.5}
          valueDisplay={`${windSpeed.toFixed(1)} m/s`}
          minLabel="0 m/s"
          maxLabel="10 m/s"
          onChange={setWindSpeed}
        />

        {/* Factor 2: Surface Area + Quick Morph Buttons */}
        <div className="space-y-2 pt-2 border-t border-sky-100">
          <ProgressiveSlider
            label={t.areaLabel}
            value={surfaceAreaCm2}
            min={10}
            max={120}
            step={5}
            valueDisplay={`${surfaceAreaCm2} cm² (${areaShapeLabel})`}
            onChange={setSurfaceAreaCm2}
          />
          <div className="grid grid-cols-3 gap-1.5">
            {[
              { val: 15, label: t.areaTypes.tube },
              { val: 60, label: t.areaTypes.beaker },
              { val: 115, label: t.areaTypes.saucer },
            ].map((preset) => (
              <button
                key={preset.val}
                type="button"
                onClick={() => setSurfaceAreaCm2(preset.val)}
                className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer truncate ${
                  Math.abs(surfaceAreaCm2 - preset.val) <= 15
                    ? 'bg-emerald-50 border-emerald-500 text-emerald-900'
                    : 'bg-slate-50 border-sky-100 text-slate-700 hover:bg-sky-50'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {/* Factor 3: Nature of Liquid */}
        <div className="space-y-2 pt-2 border-t border-sky-100">
          <div className="text-[13px] font-semibold text-slate-900">{t.liquidLabel}</div>
          <div className="grid grid-cols-1 gap-1.5">
            {(['spirit', 'water', 'glycerin'] as LiquidKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setLiquidType(key)}
                className={`px-3 py-2 rounded-xl text-xs font-semibold text-left border transition-colors flex items-center justify-between cursor-pointer ${
                  liquidType === key
                    ? 'bg-emerald-50 border-emerald-500 text-emerald-950'
                    : 'bg-slate-50 border-sky-100 text-slate-700 hover:bg-sky-50'
                }`}
              >
                <span>{t.liquids[key]}</span>
                <span className="font-mono-num text-[11px] text-slate-500">
                  BP {LIQUID_SPECS[key].boilingPointC}°C
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Factors 4, 5, 6 */}
        <div className="space-y-3.5 pt-2 border-t border-sky-100">
          <ProgressiveSlider
            label={t.pressureLabel}
            value={pressureAtm}
            min={0.2}
            max={1.0}
            step={0.05}
            valueDisplay={`${pressureAtm.toFixed(2)} atm`}
            minLabel="0.20 atm"
            maxLabel="1.00 atm"
            onChange={setPressureAtm}
          />

          <ProgressiveSlider
            label={t.tempLabel}
            value={ambientTempC}
            min={15}
            max={45}
            step={1}
            valueDisplay={`${ambientTempC}°C`}
            minLabel="15°C"
            maxLabel="45°C"
            onChange={setAmbientTempC}
          />

          <ProgressiveSlider
            label={t.humidityLabel}
            value={humidityPct}
            min={10}
            max={95}
            step={5}
            valueDisplay={`${humidityPct}%`}
            minLabel="10%"
            maxLabel="95%"
            onChange={setHumidityPct}
          />
        </div>

        <button
          type="button"
          onClick={() => setEvaporatedMassG(0)}
          className="mt-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-slate-900 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5 text-sky-700" />
          <span>{t.refillBtn} (100 g)</span>
        </button>
      </aside>

      {/* CENTER CANVAS STAGE */}
      <section className="flex-1 min-w-0 bg-white border border-sky-200 shadow-sm rounded-2xl overflow-hidden flex flex-col min-h-[480px] lg:min-h-0">
        <div className="flex-1 relative">
          <canvas ref={canvasRef} className="w-full h-full block" />
        </div>
      </section>

      {/* RIGHT TELEMETRY PANEL (Fixed 330px) */}
      <aside className="w-full lg:w-[310px] xl:w-[330px] shrink-0 bg-white/95 backdrop-blur border border-sky-200 shadow-sm rounded-2xl p-5 flex flex-col gap-4 lab-scroll lg:overflow-y-auto">
        <div className="flex items-center justify-between border-b border-sky-100 pb-3">
          <h2 className="text-[15px] font-bold text-slate-950">{t.telemetryTitle}</h2>
          <Droplets className="w-4 h-4 text-sky-600 shrink-0" />
        </div>

        {/* Instantaneous Evaporation Rate */}
        <div className="bg-emerald-50/80 border border-emerald-200 rounded-xl p-3.5 space-y-2">
          <div className="text-xs font-semibold text-emerald-900">{t.evapRate}</div>
          <div className="flex items-baseline justify-between">
            <span className="font-mono-num text-2xl font-bold text-emerald-800">
              {metrics.rateGPerMin.toFixed(2)}
            </span>
            <span className="font-mono-num text-xs font-semibold text-emerald-700">g/min</span>
          </div>
          <div className="h-2 w-full bg-emerald-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-600 transition-all duration-150"
              style={{ width: `${Math.min(100, (metrics.rateGPerMin / 6) * 100)}%` }}
            />
          </div>
        </div>

        {/* Mass Counters */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="p-3 rounded-xl bg-slate-50 border border-sky-100">
            <div className="text-[11px] font-medium text-slate-600">{t.evapMass}</div>
            <div className="font-mono-num text-base font-bold text-slate-950 mt-0.5">
              {evaporatedMassG.toFixed(2)} g
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-sky-100">
            <div className="text-[11px] font-medium text-slate-600">{t.remainingMass}</div>
            <div className="font-mono-num text-base font-bold text-sky-800 mt-0.5">
              {remainingMassG.toFixed(2)} g
            </div>
          </div>
        </div>

        {/* Evaporative Cooling Meter */}
        <div className="p-3.5 rounded-xl bg-sky-50/80 border border-sky-200 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              <ThermometerSnowflake className="w-4 h-4 text-sky-600" />
              {t.coolingDrop}
            </span>
            <span className="font-mono-num text-sm font-bold text-sky-700">
              −{coolingDropC.toFixed(1)}°C
            </span>
          </div>
          <div className="flex items-center justify-between text-xs text-slate-700">
            <span>{t.liquidTemp}</span>
            <span className="font-mono-num font-bold text-slate-950">
              {liquidTempC.toFixed(1)}°C <span className="text-slate-500 font-normal">/ {ambientTempC}°C</span>
            </span>
          </div>
          <p className="text-[11.5px] text-slate-600 leading-relaxed pt-1 border-t border-sky-200/70">
            {t.coolingExplain}
          </p>
        </div>

        {/* Dominant Factor Insight */}
        <div className="p-3.5 rounded-xl bg-white border border-sky-200 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11.5px] font-semibold text-slate-500">{t.dominantTitle}</span>
            <Gauge className="w-3.5 h-3.5 text-emerald-600" />
          </div>
          <div className="text-sm font-bold text-slate-950">{dominantInfo.name}</div>
          <p className="text-xs text-slate-700 leading-relaxed">{dominantInfo.desc}</p>
        </div>

        {/* 6-Factor Relative Multiplier Breakdown */}
        <div className="space-y-1.5 pt-2 border-t border-sky-100">
          {factorRows.map((row) => {
            const isDom = row.key === metrics.dominantFactor;
            return (
              <div
                key={row.key}
                className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs ${
                  isDom
                    ? 'bg-emerald-50 border border-emerald-300 text-emerald-950 font-semibold'
                    : 'bg-slate-50/70 text-slate-700'
                }`}
              >
                <span className="truncate pr-2">{row.label}</span>
                <span className="font-mono-num font-semibold shrink-0">
                  ×{row.mult.toFixed(2)}
                </span>
              </div>
            );
          })}
        </div>
      </aside>
    </div>
  );
};
