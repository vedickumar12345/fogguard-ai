import React, { useEffect, useState } from 'react';
import { Volume2, Square } from 'lucide-react';

interface VoiceBriefingButtonProps {
  text: string;
  language?: 'en' | 'hi';
  label?: string;
  compact?: boolean;
}

export function VoiceBriefingButton({
  text,
  language = 'en',
  label,
  compact = false,
}: VoiceBriefingButtonProps) {
  const [speaking, setSpeaking] = useState(false);
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  useEffect(() => {
    return () => {
      if (supported) {
        window.speechSynthesis.cancel();
      }
    };
  }, [supported]);

  if (!supported || !text.trim()) return null;

  const handleToggle = () => {
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }

    window.speechSynthesis.cancel();
    const cleaned = text
      .replace(/[*#_`•]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
    }
    const utterance = new SpeechSynthesisUtterance(cleaned);
    const voices = window.speechSynthesis.getVoices();
    const order =
      language === 'hi' ? ['hi-in', 'hi', 'en-in', 'en'] : ['en-in', 'en-us', 'en-gb', 'en'];
    let picked: SpeechSynthesisVoice | undefined;
    for (const prefix of order) {
      picked = voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
      if (picked) break;
    }
    if (picked) {
      utterance.voice = picked;
      utterance.lang = picked.lang;
    } else {
      utterance.lang = language === 'hi' ? 'hi-IN' : 'en-IN';
    }
    utterance.rate = 0.98;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);

    setSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-label={speaking ? 'Stop voice briefing' : 'Listen to voice briefing'}
      className={`inline-flex items-center gap-1.5 rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
        speaking
          ? 'bg-sky-300/20 border-sky-300/70 text-sky-100'
          : 'bg-[#07101D] border-sky-200/18 text-slate-200 hover:border-sky-300/60 hover:text-white'
      } ${compact ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs font-medium'}`}
    >
      {speaking ? (
        <>
          <Square className="w-3 h-3 fill-current" />
          <span>Stop Audio</span>
        </>
      ) : (
        <>
          <Volume2 className="w-3.5 h-3.5 text-sky-300" />
          <span>{label || (language === 'hi' ? 'आवाज़ में सुनें' : 'Voice Briefing')}</span>
        </>
      )}
    </button>
  );
}
