import React, { useState } from 'react';
import { FileText, ShieldCheck, X } from 'lucide-react';
import type { SiteConfig } from '../types/meetyou';

interface LegalModalProps {
  open: boolean;
  initialTab?: 'terms' | 'privacy';
  siteConfig: SiteConfig;
  onClose: () => void;
}

export const LegalModal: React.FC<LegalModalProps> = ({
  open,
  initialTab = 'terms',
  siteConfig,
  onClose,
}) => {
  const [tab, setTab] = useState<'terms' | 'privacy'>(initialTab);

  if (!open) return null;

  const appName = siteConfig.appName || 'MEET YOU';
  const accent = siteConfig.accentColor || '#0284C7';
  const bodyText = tab === 'terms' ? siteConfig.termsText : siteConfig.privacyText;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="max-w-lg w-full bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 max-h-[85vh] flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#102A43] dark:text-white">
              {tab === 'terms' ? `${appName} Terms of Use` : `${appName} Privacy Policy`}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Zero-Phone Registration · Permanent Accounts · End-to-End Encrypted
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close legal policy"
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-[#16324F] text-slate-500 dark:text-slate-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#F4F6F8] dark:bg-[#0D1B2A] shrink-0">
          <button
            type="button"
            onClick={() => setTab('terms')}
            className={`min-h-[38px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              tab === 'terms'
                ? 'bg-white dark:bg-[#16324F] text-[#102A43] dark:text-white shadow-2xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Terms of Use</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('privacy')}
            className={`min-h-[38px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              tab === 'privacy'
                ? 'bg-white dark:bg-[#16324F] text-[#102A43] dark:text-white shadow-2xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Privacy Policy</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
          {bodyText
            .split(/\n{2,}/)
            .filter(Boolean)
            .map((section, idx) => (
              <div
                key={idx}
                className="p-3.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0D1B2A] border border-slate-200/70 dark:border-slate-800 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap"
              >
                {section}
              </div>
            ))}
        </div>

        <button
          type="button"
          onClick={onClose}
          style={{ backgroundColor: accent }}
          className="w-full min-h-[44px] py-2.5 rounded-xl text-white text-sm font-semibold hover:opacity-95 transition-opacity"
        >
          Close
        </button>
      </div>
    </div>
  );
};
