import { useTranslation } from 'react-i18next'
import { Mic } from 'lucide-react'
import type { VoiceCommand } from '../lib/voiceCommands'

/** Indicador del control por voz en la cámara: "Escuchando…" y la orden que ha entendido. */
export default function VoiceCommandBadge({ listening, heard }: { listening: boolean; heard: VoiceCommand | null }) {
  const { t } = useTranslation()
  if (!listening && !heard) return null
  return (
    <div className="pointer-events-none absolute inset-x-4 top-[calc(max(16px,env(safe-area-inset-top))+150px)] flex justify-center" role="status" aria-live="polite">
      {heard ? (
        <span className="rounded-2xl bg-rodi-yellow px-5 py-2.5 text-lg font-extrabold text-black shadow-lg">“{t(`voiceCmd.${heard}`)}”</span>
      ) : (
        <span className="flex items-center gap-2 rounded-2xl bg-black/65 px-3.5 py-2 text-[13px] font-semibold">
          <span className="relative flex h-6 w-6 items-center justify-center rounded-full bg-[#2F9E44]">
            <span className="absolute inset-0 animate-ping rounded-full bg-[#2F9E44]/60" />
            <Mic size={14} className="relative" />
          </span>
          {t('voiceCmd.hint')}
        </span>
      )}
    </div>
  )
}
