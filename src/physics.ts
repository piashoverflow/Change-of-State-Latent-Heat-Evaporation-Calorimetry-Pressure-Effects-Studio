// Thermal Physics Engine: Constants & Exact Analytical Solvers

export const THERMAL_CONSTANTS = {
  S_ICE: 2100, // J/(kg·K)
  S_WATER: 4200, // J/(kg·K)
  S_STEAM: 2000, // J/(kg·K)
  L_FUSION: 336000, // 3.36 × 10^5 J/kg
  L_VAPOR: 2268000, // 2.268 × 10^6 J/kg
  S_COPPER_CAL: 400, // J/(kg·K)
  T_START: -20, // °C
  T_MELT: 0, // °C
  T_BOIL: 100, // °C
  T_END: 120, // °C
} as const;

export interface HeatingCurveState {
  stage: 1 | 2 | 3 | 4 | 5;
  temperature: number; // °C
  isPlateau: boolean;
  iceFraction: number; // 0..1
  liquidFraction: number; // 0..1
  steamFraction: number; // 0..1
  q1: number; // J (Ice warming)
  q2: number; // J (Melting latent)
  q3: number; // J (Water warming)
  q4: number; // J (Boiling latent)
  q5: number; // J (Steam warming)
  qTotalMax: number; // J
  qCurrent: number; // J
  qCurrentStage: number; // J supplied within current stage
  qStageTarget: number; // J needed for full current stage
  sensibleHeat: number; // J
  latentHeat: number; // J
  elapsedSeconds: number; // s
  stageProgress: number; // 0..1 within current stage
}

export function computeHeatingState(massKg: number, powerW: number, heatJ: number): HeatingCurveState {
  const { S_ICE, S_WATER, S_STEAM, L_FUSION, L_VAPOR, T_START, T_MELT, T_BOIL, T_END } = THERMAL_CONSTANTS;

  const q1 = massKg * S_ICE * (T_MELT - T_START);
  const q2 = massKg * L_FUSION;
  const q3 = massKg * S_WATER * (T_BOIL - T_MELT);
  const q4 = massKg * L_VAPOR;
  const q5 = massKg * S_STEAM * (T_END - T_BOIL);
  const qTotalMax = q1 + q2 + q3 + q4 + q5;

  const qClamped = Math.max(0, Math.min(heatJ, qTotalMax));
  const c1 = q1;
  const c2 = q1 + q2;
  const c3 = q1 + q2 + q3;
  const c4 = q1 + q2 + q3 + q4;

  let stage: 1 | 2 | 3 | 4 | 5 = 1;
  let temperature: number = T_START;
  let isPlateau = false;
  let iceFraction = 1;
  let liquidFraction = 0;
  let steamFraction = 0;
  let qCurrentStage = 0;
  let qStageTarget = q1;
  let sensibleHeat = 0;
  let latentHeat = 0;

  if (qClamped <= c1) {
    stage = 1;
    qCurrentStage = qClamped;
    qStageTarget = q1;
    const p = q1 > 0 ? qCurrentStage / q1 : 0;
    temperature = T_START + p * (T_MELT - T_START);
    iceFraction = 1;
    liquidFraction = 0;
    steamFraction = 0;
    sensibleHeat = qClamped;
    latentHeat = 0;
  } else if (qClamped <= c2) {
    stage = 2;
    isPlateau = true;
    qCurrentStage = qClamped - c1;
    qStageTarget = q2;
    const p = q2 > 0 ? qCurrentStage / q2 : 0;
    temperature = T_MELT;
    iceFraction = 1 - p;
    liquidFraction = p;
    steamFraction = 0;
    sensibleHeat = q1;
    latentHeat = qCurrentStage;
  } else if (qClamped <= c3) {
    stage = 3;
    qCurrentStage = qClamped - c2;
    qStageTarget = q3;
    const p = q3 > 0 ? qCurrentStage / q3 : 0;
    temperature = T_MELT + p * (T_BOIL - T_MELT);
    iceFraction = 0;
    liquidFraction = 1;
    steamFraction = 0;
    sensibleHeat = q1 + qCurrentStage;
    latentHeat = q2;
  } else if (qClamped <= c4) {
    stage = 4;
    isPlateau = true;
    qCurrentStage = qClamped - c3;
    qStageTarget = q4;
    const p = q4 > 0 ? qCurrentStage / q4 : 0;
    temperature = T_BOIL;
    iceFraction = 0;
    liquidFraction = 1 - p;
    steamFraction = p;
    sensibleHeat = q1 + q3;
    latentHeat = q2 + qCurrentStage;
  } else {
    stage = 5;
    qCurrentStage = qClamped - c4;
    qStageTarget = q5;
    const p = q5 > 0 ? qCurrentStage / q5 : 0;
    temperature = T_BOIL + p * (T_END - T_BOIL);
    iceFraction = 0;
    liquidFraction = 0;
    steamFraction = 1;
    sensibleHeat = q1 + q3 + qCurrentStage;
    latentHeat = q2 + q4;
  }

  return {
    stage,
    temperature,
    isPlateau,
    iceFraction,
    liquidFraction,
    steamFraction,
    q1,
    q2,
    q3,
    q4,
    q5,
    qTotalMax,
    qCurrent: qClamped,
    qCurrentStage,
    qStageTarget,
    sensibleHeat,
    latentHeat,
    elapsedSeconds: powerW > 0 ? qClamped / powerW : 0,
    stageProgress: qStageTarget > 0 ? Math.min(1, qCurrentStage / qStageTarget) : 0,
  };
}

// Module 2: Evaporation & 6 Controlling Factors
export type LiquidKey = 'spirit' | 'water' | 'glycerin';

export interface LiquidSpec {
  key: LiquidKey;
  volatility: number; // relative to water = 1.0
  boilingPointC: number;
  latentHeatJPerKg: number;
  specificHeatJPerKgK: number;
  colorLight: string;
  colorDeep: string;
  vaporColor: string;
  humiditySensitivity: number; // water strongly affected by air RH, spirit less so
}

export const LIQUID_SPECS: Record<LiquidKey, LiquidSpec> = {
  spirit: {
    key: 'spirit',
    volatility: 2.85,
    boilingPointC: 78.4,
    latentHeatJPerKg: 846000,
    specificHeatJPerKgK: 2440,
    colorLight: '#c7d2fe',
    colorDeep: '#6366f1',
    vaporColor: '#818cf8',
    humiditySensitivity: 0.45,
  },
  water: {
    key: 'water',
    volatility: 1.0,
    boilingPointC: 100.0,
    latentHeatJPerKg: 2268000,
    specificHeatJPerKgK: 4200,
    colorLight: '#bae6fd',
    colorDeep: '#0284c7',
    vaporColor: '#38bdf8',
    humiditySensitivity: 0.92,
  },
  glycerin: {
    key: 'glycerin',
    volatility: 0.22,
    boilingPointC: 290.0,
    latentHeatJPerKg: 974000,
    specificHeatJPerKgK: 2430,
    colorLight: '#fde68a',
    colorDeep: '#d97706',
    vaporColor: '#f59e0b',
    humiditySensitivity: 0.55,
  },
};

export interface EvaporationInputs {
  windSpeed: number; // 0..10 m/s
  surfaceAreaCm2: number; // 10..120 cm^2
  liquidType: LiquidKey;
  pressureAtm: number; // 0.2..1.0 atm
  ambientTempC: number; // 15..45 °C
  humidityPct: number; // 10..95 %
}

export type DominantFactorKey =
  | 'wind'
  | 'area'
  | 'liquid'
  | 'pressure'
  | 'temperature'
  | 'humidity';

export interface EvaporationMetrics {
  rateGPerMin: number;
  targetCoolingDropC: number;
  dominantFactor: DominantFactorKey;
  factorMultipliers: Record<DominantFactorKey, number>;
}

export function computeEvaporationMetrics(inputs: EvaporationInputs): EvaporationMetrics {
  const spec = LIQUID_SPECS[inputs.liquidType];
  const baseRate = 0.26; // g/min baseline for water at 25°C, 40 cm², 0 wind, 1 atm, 50% RH

  const windMult = 1 + 0.36 * Math.pow(inputs.windSpeed, 0.85);
  const areaMult = inputs.surfaceAreaCm2 / 40;
  const liquidMult = spec.volatility;
  const pressureMult = Math.pow(1.0 / Math.max(0.15, inputs.pressureAtm), 0.78);
  const tempMult = Math.exp(0.056 * (inputs.ambientTempC - 25));
  const humidityDriving = Math.max(0.06, 1 - (inputs.humidityPct / 100) * spec.humiditySensitivity);
  const baselineHumidityDriving = 1 - 0.5 * spec.humiditySensitivity;
  const humidityMult = humidityDriving / baselineHumidityDriving;

  const rateGPerMin =
    baseRate * windMult * areaMult * liquidMult * pressureMult * tempMult * humidityMult;

  // Steady-state evaporative cooling depression ΔT (capped physically to wet-bulb limits)
  const coolingStrength =
    (rateGPerMin * (spec.latentHeatJPerKg / 2268000) * 2.15) /
    (1 + 0.14 * rateGPerMin);
  const maxDepression = inputs.liquidType === 'spirit' ? 14.5 : inputs.liquidType === 'water' ? 9.5 : 3.2;
  const targetCoolingDropC = Math.min(maxDepression, Math.max(0.2, coolingStrength * (1.25 - inputs.humidityPct / 160)));

  // Determine dominant factor by deviation from neutral 1.0
  const factorMultipliers: Record<DominantFactorKey, number> = {
    wind: windMult,
    area: areaMult,
    liquid: liquidMult,
    pressure: pressureMult,
    temperature: tempMult,
    humidity: humidityMult,
  };

  let dominantFactor: DominantFactorKey = 'temperature';
  let maxDeviation = -1;
  (Object.keys(factorMultipliers) as DominantFactorKey[]).forEach((key) => {
    const val = factorMultipliers[key];
    const dev = Math.abs(Math.log(Math.max(0.05, val)));
    if (dev > maxDeviation) {
      maxDeviation = dev;
      dominantFactor = key;
    }
  });

  return {
    rateGPerMin,
    targetCoolingDropC,
    dominantFactor,
    factorMultipliers,
  };
}

// Module 3: Calorimetry & Pressure Effects
export type HotMaterialKey = 'copper' | 'iron' | 'aluminum' | 'lead' | 'ice';

export interface HotMaterialSpec {
  key: HotMaterialKey;
  specificHeat: number; // J/(kg·K)
  colorPrimary: string;
  colorHighlight: string;
  colorDark: string;
  isIce?: boolean;
}

export const HOT_MATERIALS: Record<HotMaterialKey, HotMaterialSpec> = {
  copper: {
    key: 'copper',
    specificHeat: 400,
    colorPrimary: '#c2613a',
    colorHighlight: '#ea946d',
    colorDark: '#8c3b1c',
  },
  iron: {
    key: 'iron',
    specificHeat: 450,
    colorPrimary: '#475569',
    colorHighlight: '#94a3b8',
    colorDark: '#1e293b',
  },
  aluminum: {
    key: 'aluminum',
    specificHeat: 900,
    colorPrimary: '#94a3b8',
    colorHighlight: '#e2e8f0',
    colorDark: '#475569',
  },
  lead: {
    key: 'lead',
    specificHeat: 130,
    colorPrimary: '#64748b',
    colorHighlight: '#cbd5e1',
    colorDark: '#334155',
  },
  ice: {
    key: 'ice',
    specificHeat: 2100,
    colorPrimary: '#7dd3fc',
    colorHighlight: '#e0f2fe',
    colorDark: '#0284c7',
    isIce: true,
  },
};

export interface CalorimetryInputs {
  material: HotMaterialKey;
  m1Kg: number; // Hot solid or 0°C ice mass
  t1C: number; // Initial temp of solid (fixed at 0°C when ice)
  m2Kg: number; // Cold/warm water mass
  t2C: number; // Initial water & calorimeter temp
  mcKg: number; // Copper calorimeter mass
}

export interface CalorimetryResult {
  tEq: number;
  qLostJ: number;
  qGainedJ: number;
  isIceMode: boolean;
  iceFullyMelted: boolean;
  iceMeltedKg: number;
  waterThermalCap: number;
  calThermalCap: number;
  solidThermalCap: number;
  hotIsObject: boolean; // true if object transfers heat to water, false if water transfers heat to object
}

export function solveCalorimetry(inputs: CalorimetryInputs): CalorimetryResult {
  const { S_WATER, S_COPPER_CAL, L_FUSION } = THERMAL_CONSTANTS;
  const spec = HOT_MATERIALS[inputs.material];
  const waterThermalCap = inputs.m2Kg * S_WATER;
  const calThermalCap = inputs.mcKg * S_COPPER_CAL;
  const vesselCap = waterThermalCap + calThermalCap;

  if (spec.isIce) {
    // 0°C Ice cubes added to water at t2C (> 0)
    const qAvailableToZero = vesselCap * Math.max(0, inputs.t2C);
    const qToMeltAll = inputs.m1Kg * L_FUSION;

    if (qAvailableToZero >= qToMeltAll) {
      const tEq = (qAvailableToZero - qToMeltAll) / (vesselCap + inputs.m1Kg * S_WATER);
      const qLostJ = vesselCap * (inputs.t2C - tEq);
      const qGainedJ = qToMeltAll + inputs.m1Kg * S_WATER * tEq;
      return {
        tEq,
        qLostJ,
        qGainedJ,
        isIceMode: true,
        iceFullyMelted: true,
        iceMeltedKg: inputs.m1Kg,
        waterThermalCap,
        calThermalCap,
        solidThermalCap: inputs.m1Kg * S_WATER,
        hotIsObject: false,
      };
    } else {
      const iceMeltedKg = qAvailableToZero / L_FUSION;
      return {
        tEq: 0,
        qLostJ: qAvailableToZero,
        qGainedJ: qAvailableToZero,
        isIceMode: true,
        iceFullyMelted: false,
        iceMeltedKg,
        waterThermalCap,
        calThermalCap,
        solidThermalCap: inputs.m1Kg * S_WATER,
        hotIsObject: false,
      };
    }
  }

  const solidThermalCap = inputs.m1Kg * spec.specificHeat;
  const tEq = (solidThermalCap * inputs.t1C + vesselCap * inputs.t2C) / (solidThermalCap + vesselCap);
  const hotIsObject = inputs.t1C >= inputs.t2C;
  const qExchange = Math.abs(solidThermalCap * (inputs.t1C - tEq));

  return {
    tEq,
    qLostJ: qExchange,
    qGainedJ: qExchange,
    isIceMode: false,
    iceFullyMelted: false,
    iceMeltedKg: 0,
    waterThermalCap,
    calThermalCap,
    solidThermalCap,
    hotIsObject,
  };
}

/**
 * Exact water boiling point (°C) vs external pressure (atm) using Antoine equation
 * Accurate across 0.35 atm to 3.0 atm:
 * 0.5 atm -> 81.3°C | 1.0 atm -> 100.0°C | 2.0 atm -> 120.2°C | 2.5 atm -> 127.4°C
 */
export function boilingPointFromPressureAtm(pressureAtm: number): number {
  const pMmHg = Math.max(200, pressureAtm * 760);
  if (pressureAtm <= 1.05) {
    // Antoine constants for 1–100°C
    return 1730.63 / (8.07131 - Math.log10(pMmHg)) - 233.426;
  }
  // Antoine constants for 99–374°C
  return 1810.94 / (8.14019 - Math.log10(pMmHg)) - 244.485;
}

/**
 * Ice melting point depression under localized wire pressure (Clausius-Clapeyron)
 * ΔT/ΔP ≈ -0.0074 °C/atm. A thin copper wire (0.5 mm dia, 10 cm contact) with 2–12 kg load
 * generates ~60–360 atm of local contact pressure beneath the wire.
 */
export function regelationMetrics(loadKg: number) {
  const contactPressureAtm = 1 + loadKg * 32; // realistic stress concentration under thin copper wire
  const meltingPointC = -0.0074 * (contactPressureAtm - 1);
  const cuttingSpeedNorm = Math.max(0.15, (loadKg / 10) * 1.15);
  return {
    contactPressureAtm,
    meltingPointC,
    cuttingSpeedNorm,
  };
}

export function formatTimeMMSS(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}
