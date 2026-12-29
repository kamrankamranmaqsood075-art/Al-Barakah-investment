import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall.ts';
import { useLang } from '../lib/i18n.tsx';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { isUrdu } = useLang();
  const [showGuide, setShowGuide] = useState(false);

  // Hide when already launched as an installed standalone app
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        setShowGuide(false);
      }
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="inline-flex items-center gap-1 rounded-md bg-blue-600 hover:bg-blue-500 active:scale-[0.98] px-2 sm:px-2.5 h-7 text-[10px] sm:text-[11px] font-semibold text-white shadow-[0_2px_8px_rgba(37,99,235,0.32)] transition-all whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-3 h-3 shrink-0" />
        <span>{isUrdu ? 'انسٹال کریں' : 'Install Now'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-[#0A1411] border border-[#1E362E] p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-blue-400">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display text-base font-semibold text-white">
                    {isUrdu ? 'ایپ انسٹال کریں' : 'Install Al Barakah App'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {isUrdu ? 'ہوم اسکرین پر فوری رسائی' : 'Add to your home screen'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close"
                className="text-slate-400 hover:text-white p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="rounded-xl bg-[#08120F] border border-[#1E362E] p-4 text-xs text-slate-200 space-y-2 leading-relaxed">
                <p>1. Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.</p>
                <p>2. Scroll down and tap <strong>Add to Home Screen</strong>.</p>
                <p>3. Tap <strong>Add</strong> to launch Al Barakah like a native app.</p>
              </div>
            ) : (
              <div className="rounded-xl bg-[#08120F] border border-[#1E362E] p-4 text-xs text-slate-200 space-y-2 leading-relaxed">
                <p>
                  <strong>Android (Chrome):</strong> Tap the browser menu (<strong>⋮</strong>) and choose{' '}
                  <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                </p>
                <p>
                  <strong>Desktop (Chrome / Edge):</strong> Click the <strong>Install</strong> icon inside the browser address bar to download and pin Al Barakah.
                </p>
                <p dir="rtl" className="font-urdu text-sm text-[#F5C451] pt-2 border-t border-[#1E362E] text-right">
                  براؤزر مینو (⋮) کھولیں اور «Install App» یا «Add to Home Screen» منتخب کریں۔
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full h-10 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors"
            >
              {isUrdu ? 'سمجھ گیا' : 'Got It'}
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-20 lg:bottom-4 left-4 z-[60] flex items-center gap-2 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-medium text-[#08120F] shadow-lg">
      <span className="h-2 w-2 rounded-full bg-[#08120F] animate-pulse" />
      Offline Mode — Reconnecting when online.
    </div>
  );
};
