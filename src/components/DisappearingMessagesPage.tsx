import React, { useState } from 'react';
import { Check, ChevronLeft, Loader2, Timer } from 'lucide-react';
import { updateConversationApi } from '../lib/apiClient';

interface DisappearingMessagesPageProps {
  convId: string;
  currentSec: number;
  title: string;
  onBack: () => void;
  onUpdated: (nextSec: number) => Promise<void> | void;
}

const TIMER_OPTIONS = [
  { label: '24 hours', seconds: 86400, subtitle: 'Messages vanish 24 hours after sending' },
  { label: '7 days', seconds: 604800, subtitle: 'Messages vanish 7 days after sending' },
  { label: '90 days', seconds: 7776000, subtitle: 'Messages vanish 90 days after sending' },
  { label: 'Off', seconds: 0, subtitle: 'Keep messages in this chat normally' },
];

export const DisappearingMessagesPage: React.FC<DisappearingMessagesPageProps> = ({
  convId,
  currentSec,
  title,
  onBack,
  onUpdated,
}) => {
  const [selectedSec, setSelectedSec] = useState<number>(currentSec);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSelect = async (sec: number) => {
    setSelectedSec(sec);
    setSaving(true);
    setError(null);
    try {
      await updateConversationApi(convId, { disappearingSec: sec });
      await onUpdated(sec);
      onBack();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update disappearing message timer.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#F4F6F8] dark:bg-[#0B141A] text-[#102A43] dark:text-white flex flex-col">
      <header className="sticky top-0 z-20 bg-white/95 dark:bg-[#111B21]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-3 sm:px-6 h-14 flex items-center justify-between gap-3 shrink-0">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[40px] px-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-[#1F2C34] flex items-center gap-1 text-xs font-semibold text-[#0284C7] dark:text-[#87CEEB]"
        >
          <ChevronLeft className="w-5 h-5" />
          <span>Back</span>
        </button>
        <h1 className="font-display font-bold text-sm sm:text-base text-[#102A43] dark:text-white truncate">
          Disappearing messages
        </h1>
        <div className="w-16 flex justify-end">
          {saving && <Loader2 className="w-4 h-4 animate-spin text-[#0284C7]" />}
        </div>
      </header>

      <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-6 pb-safe">
        <div className="max-w-lg mx-auto space-y-6">
          <div className="p-6 rounded-3xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-slate-800 text-center space-y-3">
            <div className="w-16 h-16 mx-auto rounded-full bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] flex items-center justify-center">
              <Timer className="w-8 h-8" />
            </div>
            <h2 className="font-display text-lg font-bold text-[#102A43] dark:text-white">
              {title}
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
              For added privacy, choose how long new messages sent in this chat stay visible before they automatically disappear.
            </p>
          </div>

          {error && (
            <div className="p-3 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div className="bg-white dark:bg-[#111B21] border border-slate-200 dark:border-slate-800 rounded-3xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            {TIMER_OPTIONS.map((opt) => {
              const active = selectedSec === opt.seconds;
              return (
                <button
                  key={opt.seconds}
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSelect(opt.seconds)}
                  className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-[#1A262E] transition-colors"
                >
                  <div>
                    <div className="text-sm font-bold text-[#102A43] dark:text-white">{opt.label}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{opt.subtitle}</div>
                  </div>
                  <div
                    className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 ${
                      active
                        ? 'bg-[#0284C7] border-[#0284C7] text-white'
                        : 'border-slate-300 dark:border-slate-600'
                    }`}
                  >
                    {active && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </main>
    </div>
  );
};
