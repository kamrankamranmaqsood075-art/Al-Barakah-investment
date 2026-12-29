import React, { createContext, useContext, useState } from 'react';
import { Globe } from 'lucide-react';

export type Lang = 'en' | 'ur';

interface LangContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  toggleLang: () => void;
  isUrdu: boolean;
}

const LangContext = createContext<LangContextValue>({
  lang: 'en',
  setLang: () => undefined,
  toggleLang: () => undefined,
  isUrdu: false,
});

const STORAGE_KEY = 'albarakah_ui_lang';

export function LangProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved === 'ur' ? 'ur' : 'en';
    } catch {
      return 'en';
    }
  });

  const setLang = (next: Lang) => {
    setLangState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage quota errors
    }
  };

  const toggleLang = () => setLang(lang === 'en' ? 'ur' : 'en');

  return (
    <LangContext.Provider value={{ lang, setLang, toggleLang, isUrdu: lang === 'ur' }}>
      {children}
    </LangContext.Provider>
  );
}

export function useLang(): LangContextValue {
  return useContext(LangContext);
}

export function LangToggle() {
  const { lang, setLang } = useLang();
  return (
    <div
      role="group"
      aria-label="Language Switcher"
      className="inline-flex items-center p-0.5 rounded-md bg-[#0F1D18] border border-[#1E362E] shrink-0"
    >
      <Globe className="w-3 h-3 text-[#F5C451] ml-1.5 mr-0.5 hidden sm:block shrink-0" />
      <button
        type="button"
        onClick={() => setLang('en')}
        className={`px-1.5 sm:px-2 py-0.5 rounded text-[10px] sm:text-[11px] font-semibold transition-colors whitespace-nowrap ${
          lang === 'en' ? 'bg-[#F5C451] text-[#08120F]' : 'text-slate-300 hover:text-white'
        }`}
      >
        EN
      </button>
      <button
        type="button"
        onClick={() => setLang('ur')}
        className={`px-1.5 sm:px-2 py-0.5 rounded text-[10px] sm:text-[11px] font-semibold font-urdu transition-colors whitespace-nowrap ${
          lang === 'ur' ? 'bg-[#F5C451] text-[#08120F]' : 'text-slate-300 hover:text-white'
        }`}
      >
        اردو
      </button>
    </div>
  );
}
