import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ExternalLink,
  FileText,
  HelpCircle,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { SiteConfig } from '../types/meetyou';

interface LegalPageProps {
  initialTab?: 'terms' | 'privacy' | 'faq';
  siteConfig: SiteConfig;
  onBack: () => void;
}

export const LegalPage: React.FC<LegalPageProps> = ({
  initialTab = 'terms',
  siteConfig,
  onBack,
}) => {
  const [tab, setTab] = useState<'terms' | 'privacy' | 'faq'>(initialTab);
  const [faqSearch, setFaqSearch] = useState('');
  const [openFaqIds, setOpenFaqIds] = useState<Record<string, boolean>>({});

  const appName = siteConfig.appName || 'MEET YOU';
  const accent = siteConfig.accentColor || '#0284C7';
  const bodyText = tab === 'terms' ? siteConfig.termsText : siteConfig.privacyText;

  const faqList = useMemo(() => {
    const base =
      siteConfig.faqItems && siteConfig.faqItems.length > 0
        ? siteConfig.faqItems
        : [
            {
              id: 'faq_1',
              question: 'How do I get started without a phone number or email?',
              answer: `${appName} assigns every account a unique 10-digit Private Number during sign-up so your personal phone number and email are never required.`,
            },
            {
              id: 'faq_2',
              question: 'How do I start a chat or add someone?',
              answer:
                'Tap the + Start Chat button on the Chats page or open Contacts and enter any 10-digit MEET YOU Private Number.',
            },
            {
              id: 'faq_3',
              question: 'How do View-Once photos and videos work?',
              answer:
                'In the Camera preview before sending, tap the ① icon inside the caption bar. Recipients can view it once and downloads are disabled.',
            },
            {
              id: 'faq_4',
              question: 'How do Locked Chats stay private?',
              answer:
                'Locked chats stay hidden from your main list behind a 4-digit passcode and automatically lock again as soon as you leave Locked Chats.',
            },
          ];
    const q = faqSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (item) => item.question.toLowerCase().includes(q) || item.answer.toLowerCase().includes(q),
    );
  }, [siteConfig.faqItems, faqSearch, appName]);

  const faqFeatures = useMemo(
    () => (siteConfig.customFeatures || []).filter((f) => f.enabled && f.placement === 'faq'),
    [siteConfig.customFeatures],
  );

  const toggleFaq = (id: string) => {
    setOpenFaqIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#F4F6F8] dark:bg-[#0B141A] text-[#102A43] dark:text-white flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 bg-white/95 dark:bg-[#111B21]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-3 sm:px-6 h-14 flex items-center justify-between gap-3 shrink-0">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[40px] px-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-[#1F2C34] flex items-center gap-1.5 text-xs font-semibold text-[#0284C7] dark:text-[#87CEEB]"
        >
          <ChevronLeft className="w-5 h-5" />
          <span>Back</span>
        </button>

        <h1 className="font-display font-bold text-sm sm:text-base text-[#102A43] dark:text-white truncate">
          {tab === 'terms'
            ? `${appName} Terms of Use`
            : tab === 'privacy'
              ? `${appName} Privacy Policy`
              : `${appName} Help & FAQ`}
        </h1>

        <div className="w-16 text-right text-[11px] font-semibold text-slate-400">
          {appName}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 pb-safe">
        <div className="max-w-2xl mx-auto space-y-5">
          {/* Segmented Page Switcher */}
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-slate-800 shadow-2xs">
            <button
              type="button"
              onClick={() => setTab('terms')}
              className={`min-h-[42px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                tab === 'terms'
                  ? 'text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#1F2C34]'
              }`}
              style={tab === 'terms' ? { backgroundColor: accent } : undefined}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Terms</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('privacy')}
              className={`min-h-[42px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                tab === 'privacy'
                  ? 'text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#1F2C34]'
              }`}
              style={tab === 'privacy' ? { backgroundColor: accent } : undefined}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Privacy</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('faq')}
              className={`min-h-[42px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                tab === 'faq'
                  ? 'text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#1F2C34]'
              }`}
              style={tab === 'faq' ? { backgroundColor: accent } : undefined}
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>FAQ</span>
            </button>
          </div>

          {tab === 'faq' ? (
            <div className="space-y-4">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={faqSearch}
                  onChange={(e) => setFaqSearch(e.target.value)}
                  placeholder="Search questions or topics..."
                  className="w-full min-h-[44px] pl-10 pr-9 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-slate-800 text-sm text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#87CEEB]"
                />
                {faqSearch && (
                  <button
                    type="button"
                    onClick={() => setFaqSearch('')}
                    aria-label="Clear FAQ search"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {faqFeatures.map((feat) => {
                const safeUrl =
                  feat.ctaUrl && /^(https?:\/\/|\/)/i.test(feat.ctaUrl.trim()) ? feat.ctaUrl.trim() : '';
                return (
                  <div
                    key={feat.id}
                    className="p-4 rounded-2xl bg-[#EAF7FC] dark:bg-[#16324F] border border-[#87CEEB]/40 space-y-2"
                  >
                    <div className="flex items-center gap-2">
                      {feat.badge && (
                        <span className="px-2 py-0.5 rounded-full bg-[#0284C7] text-white text-[10px] font-bold">
                          {feat.badge}
                        </span>
                      )}
                      <h3 className="text-sm font-bold text-[#102A43] dark:text-white">{feat.title}</h3>
                    </div>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {feat.description}
                    </p>
                    {safeUrl && (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#0284C7] dark:text-[#87CEEB] hover:underline"
                      >
                        <span>{feat.ctaLabel || 'Learn more'}</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                );
              })}

              {faqList.length === 0 ? (
                <div className="p-8 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
                  No FAQ entries matched your search.
                </div>
              ) : (
                <div className="bg-white dark:bg-[#111B21] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                  {faqList.map((item, idx) => {
                    const isOpen = openFaqIds[item.id] ?? idx === 0;
                    return (
                      <div key={item.id}>
                        <button
                          type="button"
                          onClick={() => toggleFaq(item.id)}
                          className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-[#1A262E]"
                        >
                          <span className="text-sm font-bold text-[#102A43] dark:text-white">
                            {item.question}
                          </span>
                          <ChevronDown
                            className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                              isOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                        {isOpen && (
                          <div className="px-4 pb-4 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                            {item.answer}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="p-4 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-slate-800 flex items-center gap-3">
                <div
                  className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0"
                  style={{ backgroundColor: accent }}
                >
                  {tab === 'terms' ? <FileText className="w-5 h-5" /> : <ShieldCheck className="w-5 h-5" />}
                </div>
                <div>
                  <h2 className="text-sm font-bold text-[#102A43] dark:text-white">
                    {tab === 'terms' ? `${appName} Terms of Use` : `${appName} Privacy Policy`}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {siteConfig.footerText || `${appName} Communication Platform`}
                  </p>
                </div>
              </div>

              {bodyText
                .split(/\n{2,}/)
                .filter(Boolean)
                .map((section, idx) => (
                  <div
                    key={idx}
                    className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap"
                  >
                    {section}
                  </div>
                ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
