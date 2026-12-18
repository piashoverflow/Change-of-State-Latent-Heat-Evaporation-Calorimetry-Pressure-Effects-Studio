import { useState } from 'react';
import { Globe, RotateCcw } from 'lucide-react';
import { COPY, Lang } from './i18n';
import { Module1LatentHeat } from './components/Module1LatentHeat';
import { Module2Evaporation } from './components/Module2Evaporation';
import { Module3CalorimetryPressure } from './components/Module3CalorimetryPressure';

type ActiveModule = 'm1' | 'm2' | 'm3';

export default function App() {
  const [lang, setLang] = useState<Lang>('bn');
  const [activeModule, setActiveModule] = useState<ActiveModule>('m1');
  const [resetSignal, setResetSignal] = useState<number>(0);

  const t = COPY[lang];

  return (
    <div className="min-h-screen bg-sky-50 text-slate-950 flex flex-col">
      {/* Top Navigation & Branding Bar */}
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-sky-200 shadow-xs">
        <div className="max-w-[1720px] mx-auto px-4 py-2.5 flex flex-wrap lg:flex-nowrap items-center justify-between gap-3">
          {/* Left: Dynamic Studio Title */}
          <div className="min-w-0 max-w-full lg:max-w-[330px] xl:max-w-[380px]">
            <h1
              className="font-display text-[15px] xl:text-[16px] font-extrabold tracking-tight text-slate-950 truncate"
              title={t.studioTitle}
            >
              {t.studioTitle}
            </h1>
          </div>

          {/* Center: 3 Interactive Lab Mode Tabs (Pill Navigation) */}
          <nav
            aria-label="Laboratory Modules"
            className="order-3 lg:order-2 w-full lg:w-auto flex items-center justify-center"
          >
            <div className="inline-flex items-center gap-1 p-1 bg-sky-100/80 border border-sky-200 rounded-full overflow-x-auto max-w-full">
              {(['m1', 'm2', 'm3'] as ActiveModule[]).map((modKey) => {
                const isActive = activeModule === modKey;
                return (
                  <button
                    key={modKey}
                    type="button"
                    onClick={() => setActiveModule(modKey)}
                    className={`px-3.5 py-1.5 rounded-full text-xs xl:text-[13px] font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'text-slate-700 hover:text-slate-950 hover:bg-white/70'
                    }`}
                  >
                    <span className="hidden 2xl:inline">{t.tabs[modKey]}</span>
                    <span className="2xl:hidden">{t.tabsShort[modKey]}</span>
                  </button>
                );
              })}
            </div>
          </nav>

          {/* Right: Language Switcher, Reset Button, and Bold Red Institution Badge */}
          <div className="order-2 lg:order-3 flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setLang((prev) => (prev === 'bn' ? 'en' : 'bn'))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-sky-50 hover:bg-sky-100 border border-sky-200 text-slate-900 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              aria-label="Toggle Language"
            >
              <Globe className="w-3.5 h-3.5 text-sky-700" />
              <span>{t.langToggle}</span>
            </button>

            <button
              type="button"
              onClick={() => setResetSignal((s) => s + 1)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white hover:bg-slate-50 border border-sky-200 text-slate-800 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              aria-label={t.reset}
            >
              <RotateCcw className="w-3.5 h-3.5 text-slate-600" />
              <span>{t.reset}</span>
            </button>

            <span className="bg-rose-50 border border-rose-300 text-rose-600 font-extrabold px-3 py-1 rounded-full text-sm whitespace-nowrap shrink-0">
              উদ্ভাস
            </span>
          </div>
        </div>
      </header>

      {/* Main Workspace Stage */}
      <main className="flex-1 max-w-[1720px] w-full mx-auto px-4 py-3.5">
        {activeModule === 'm1' && <Module1LatentHeat lang={lang} resetSignal={resetSignal} />}
        {activeModule === 'm2' && <Module2Evaporation lang={lang} resetSignal={resetSignal} />}
        {activeModule === 'm3' && (
          <Module3CalorimetryPressure lang={lang} resetSignal={resetSignal} />
        )}
      </main>
    </div>
  );
}
