import React, { useEffect, useState } from 'react';
import { FileText, HelpCircle, ShieldCheck, X } from 'lucide-react';
import type { SiteConfig } from '../types/meetyou';

interface LegalModalProps {
  open: boolean;
  initialTab?: 'terms' | 'privacy' | 'faq';
  siteConfig: SiteConfig;
  onClose: () => void;
}

export const LegalModal: React.FC<LegalModalProps> = ({
  open,
  initialTab = 'terms',
  siteConfig,
  onClose,
}) => {
  const [tab, setTab] = useState<'terms' | 'privacy' | 'faq'>(initialTab);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  if (!open) return null;

  const appName = siteConfig.appName || 'MEET YOU';
  const accent = siteConfig.accentColor || '#0284C7';
  const bodyText = tab === 'terms' ? siteConfig.termsText : siteConfig.privacyText;
  const faqList = siteConfig.faqItems || [];
  const faqFeatures = (siteConfig.customFeatures || []).filter((f) => f.enabled && f.placement === 'faq');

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
              {tab === 'terms'
                ? `${appName} Terms of Use`
                : tab === 'privacy'
                  ? `${appName} Privacy Policy`
                  : `${appName} FAQ`}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              User Guidelines · Privacy · Helpful Answers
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

        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#F4F6F8] dark:bg-[#0D1B2A] shrink-0">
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
            <span>Terms</span>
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
            <span>Privacy</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('faq')}
            className={`min-h-[38px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              tab === 'faq'
                ? 'bg-white dark:bg-[#16324F] text-[#102A43] dark:text-white shadow-2xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span>FAQ</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
          {tab === 'faq' ? (
            <>
              {faqFeatures.map((feat) => (
                <div
                  key={feat.id}
                  className="p-3.5 rounded-xl bg-[#EAF7FC]/80 dark:bg-[#16324F] border border-[#87CEEB]/30 space-y-1.5"
                >
                  <div className="flex items-center gap-2">
                    {feat.badge && (
                      <span className="px-2 py-0.5 rounded-full bg-[#0284C7] text-white text-[10px] font-bold">
                        {feat.badge}
                      </span>
                    )}
                    <div className="text-xs sm:text-sm font-bold text-[#102A43] dark:text-white">{feat.title}</div>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{feat.description}</p>
                  {feat.ctaUrl && feat.ctaLabel && (
                    <a
                      href={feat.ctaUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-block text-xs font-semibold text-[#0284C7] dark:text-[#87CEEB] hover:underline"
                    >
                      {feat.ctaLabel}
                    </a>
                  )}
                </div>
              ))}
              {faqList.length === 0 ? (
                <div className="p-4 rounded-xl bg-[#F4F6F8] dark:bg-[#0D1B2A] text-xs text-slate-500 dark:text-slate-400 text-center">
                  No FAQ entries added yet.
                </div>
              ) : (
                faqList.map((item) => (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0D1B2A] border border-slate-200/70 dark:border-slate-800 space-y-1"
                  >
                    <div className="text-xs sm:text-sm font-bold text-[#102A43] dark:text-white">{item.question}</div>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                      {item.answer}
                    </p>
                  </div>
                ))
              )}
            </>
          ) : (
            bodyText
              .split(/\n{2,}/)
              .filter(Boolean)
              .map((section, idx) => (
                <div
                  key={idx}
                  className="p-3.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0D1B2A] border border-slate-200/70 dark:border-slate-800 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap"
                >
                  {section}
                </div>
              ))
          )}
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
