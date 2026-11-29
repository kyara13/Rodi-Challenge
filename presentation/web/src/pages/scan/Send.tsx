import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Ban, CheckCircle2, FileText, Loader2, Mail, Send as SendIcon } from 'lucide-react'
import { api, mediaUrl } from '../../api/client'
import type { Inspection, SaveResult } from '../../api/types'
import ScanHeader from '../../components/scan/ScanHeader'
import { vibrate } from '../../lib/feedback'
import { say } from '../../lib/voice'
import { toInspection, useScan, type SentItem } from '../../store/scan'

const eur = (v: number) => v.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })

/** Paso 4: presupuesto propuesto con el porqué de cada línea, nota y envío del reporte a recepción. */
export default function Send() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { draft, update, reset } = useScan()
  const [preview, setPreview] = useState<Inspection | null>(null)
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState<SaveResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [report, setReport] = useState<string | null>(null)
  const [loadingReport, setLoadingReport] = useState(false)
  const evalKey = JSON.stringify([draft.plate, draft.kind, draft.tires, draft.damages])

  async function showReport() {
    setLoadingReport(true)
    try {
      const rawHtml = await api.emailPreview(toInspection(draft))
      const mediaPrefix = mediaUrl('/media/') ?? '/media/'
      const html = rawHtml
        .replace(/src="\/media\//g, `src="${mediaPrefix}`)
        .replace(/src='\/media\//g, `src='${mediaPrefix}`)
      setReport(html)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoadingReport(false)
    }
  }

  useEffect(() => {
    if (sent) return
    let cancelled = false
    setError(null)
    api
      .evaluate(toInspection(draft))
      .then((r) => {
        if (!cancelled) setPreview(r)
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message)
      })
    return () => {
      cancelled = true
    }
  }, [evalKey, sent])

  async function send(decision?: 'accepted' | 'rejected') {
    setSending(true)
    setError(null)
    try {
      const r = await api.send({ ...toInspection(draft), decision: draft.kind === 'entry' ? decision ?? 'accepted' : null })
      const i = r.inspection
      const list: SentItem[] = JSON.parse(localStorage.getItem('rodi-sent') ?? '[]')
      list.unshift({
        id: i.inspection_id,
        plate: i.plate,
        car: [i.vehicle.brand, i.vehicle.model].filter(Boolean).join(' '),
        at: Date.now(),
        headline: r.status.subject ?? i.plate,
      })
      localStorage.setItem('rodi-sent', JSON.stringify(list.slice(0, 20)))
      setSent(r)
      reset()
      vibrate('success')
      say('sent')
    } catch (e) {
      vibrate('error')
      setError((e as Error).message)
    } finally {
      setSending(false)
    }
  }

  const visibleDamages = draft.damages.filter((d) => d.status !== 'discarded')
  const seconds = toInspection(draft).duration_seconds
  const clock = seconds ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : '—'

  if (sent) {
    const ok = (v?: string) => !!v && (v.startsWith('enviado') || v.startsWith('ok') || v === 'guardado')
    return (
      <div className="flex min-h-full flex-col gap-4">
        <ScanHeader back="/" onBack={reset} step={sent.inspection.kind === 'exit' ? t('scan.exitStep', { n: 2 }) : t('scan.step', { n: 4 })} title={t('scan.sentTitle')} />
        {sent.inspection.decision === 'rejected' ? (
          <section className="flex flex-col items-center gap-2 rounded-2xl bg-[#EDEDEA] p-6 text-center text-[#3F4044]">
            <Ban size={48} />
            <strong className="text-xl">{t('scan.rejectedOk')}</strong>
            <span className="text-sm">{t('scan.rejectedHelp')}</span>
          </section>
        ) : (
          <section className="flex flex-col items-center gap-2 rounded-2xl bg-[#E3F4EA] p-6 text-center text-[#1B6B3A]">
            <CheckCircle2 size={48} />
            <strong className="text-xl">{t('scan.sentOk')}</strong>
            <span className="text-sm">{sent.status.subject}</span>
            <span className="text-sm font-bold">{t(sent.inspection.kind === 'exit' ? 'carStatus.delivered' : 'carStatus.in_progress')}</span>
          </section>
        )}
        {sent.inspection.kind === 'exit' && (sent.status.new_damages?.length ?? 0) > 0 && (
          <p role="alert" className="rounded-xl bg-[#FDE2E2] p-3 text-sm font-bold text-[#A11D1D]">
            {t('scan.newDamages', { count: sent.status.new_damages!.length, list: sent.status.new_damages!.join(', ') })}
          </p>
        )}
        <section className="flex flex-col gap-2 rounded-2xl bg-white p-4 text-sm">
          {(['database', 'email', 'webhook'] as const).map((k) => (
            <div key={k} className="flex justify-between gap-3">
              <span className="font-bold">{t(`scan.channel_${k}`)}</span>
              <span className={ok(sent.status[k]) ? 'text-[#1B6B3A]' : 'text-[#5E5F63]'}>{sent.status[k]}</span>
            </div>
          ))}
        </section>
        {sent.inspection.inspection_id && (
          <a
            href={api.emailPreviewUrl(sent.inspection.inspection_id)}
            target="_blank"
            rel="noreferrer"
            className="flex h-12 items-center justify-center gap-2 rounded-2xl border-[1.5px] border-rodi-dark bg-white font-bold text-rodi-dark"
          >
            <Mail size={18} /> {t('scan.seeEmail')}
          </a>
        )}
        <button
          type="button"
          onClick={() => {
            reset()
            navigate('/')
          }}
          className="mt-auto h-14 rounded-2xl bg-rodi-yellow text-[17px] font-extrabold text-rodi-dark"
        >
          {t('scan.newScan')}
        </button>
      </div>
    )
  }

  return (
    <div className="flex min-h-full flex-col gap-3">
      <ScanHeader
        back="/scan/video"
        step={draft.kind === 'exit' ? t('scan.exitStep', { n: 2 }) : t('scan.step', { n: 4 })}
        title={draft.kind === 'exit' ? t('scan.sendExitTitle') : t('scan.sendTitle')}
      />

      {draft.kind === 'entry' && (<>
      <section aria-label={t('scan.summaryTitle')} className="grid grid-cols-3 gap-2">
        <div className="flex flex-col rounded-xl bg-white p-2.5">
          <span className="text-xl font-extrabold text-[#A63E00]">{preview?.summary.tires_replace ?? '—'}</span>
          <span className="text-xs text-[#5E5F63]">{t('scan.toChange')}</span>
        </div>
        <div className="flex flex-col rounded-xl bg-white p-2.5">
          <span className="text-xl font-extrabold">{visibleDamages.length}</span>
          <span className="text-xs text-[#5E5F63]">{t('scan.damages')}</span>
        </div>
        <div className="flex flex-col rounded-xl bg-white p-2.5">
          <span className="text-xl font-extrabold">{clock}</span>
          <span className="text-xs text-[#5E5F63]">{t('scan.minutes')}</span>
        </div>
      </section>

      <section aria-label={t('scan.quote')} className="flex flex-col gap-3 rounded-2xl bg-white p-4">
        <div className="flex items-center justify-between">
          <span className="text-sm font-bold tracking-wide text-[#5E5F63] uppercase">{t('scan.quote')}</span>
          <span className="rounded-lg bg-[#E6EEFB] px-2 py-0.5 text-xs font-bold text-[#1F4E9C]">{t('scan.automatic')}</span>
        </div>
        {!preview && !error && <Loader2 className="animate-spin" />}
        {preview && preview.quote.length === 0 && <p className="text-sm">{t('scan.noWork')}</p>}
        {preview?.quote.map((q) => (
          <div key={q.price_code} className="flex flex-col gap-1 border-b border-[#EDEDEA] pb-3">
            <div className="flex justify-between gap-2">
              <strong className="text-[15px]">{q.quantity} × {q.label ?? q.price_code}</strong>
              <span className="text-[15px] font-bold whitespace-nowrap">{eur(q.unit_price_eur * q.quantity)}</span>
            </div>
            {q.reason && (
              <span className="text-[13px] leading-snug text-[#3F4044]">
                <strong className="text-[#A63E00]">{t('scan.why')}:</strong> {q.reason}
              </span>
            )}
          </div>
        ))}
        {preview && preview.quote.length > 0 && (
          <div className="flex items-baseline justify-between">
            <span className="text-[15px] font-bold">{t('scan.estimatedTotal')}</span>
            <span className="text-xl font-extrabold">{eur(preview.total_eur ?? 0)}</span>
          </div>
        )}
      </section>
      </>)}

      {draft.kind === 'exit' && (
        <section className="flex flex-col gap-1 rounded-2xl bg-white p-4">
          <span className="text-sm font-bold tracking-wide text-[#5E5F63] uppercase">{t('scan.exitSummary')}</span>
          <span className="text-[15px]">{t('scan.damagesFound', { count: visibleDamages.length })}</span>
          <span className="text-[13px] text-[#5E5F63]">{t('scan.exitCompareHelp')}</span>
        </section>
      )}

      <label className="flex flex-col gap-1.5 text-sm font-bold">
        {t('scan.noteForReception')}
        <textarea
          rows={2}
          value={draft.mechanicNotes}
          onChange={(e) => update({ mechanicNotes: e.target.value })}
          className="resize-none rounded-xl border-[1.5px] border-[#C9CACD] bg-white p-3 text-sm font-normal outline-none focus:border-rodi-dark"
        />
      </label>

      <button
        type="button"
        onClick={() => (report ? setReport(null) : showReport())}
        className="flex h-12 items-center justify-center gap-2 rounded-2xl border-[1.5px] border-rodi-dark bg-white font-bold text-rodi-dark"
      >
        {loadingReport ? <Loader2 size={18} className="animate-spin" /> : <FileText size={18} />}
        {report ? t('scan.hideReport') : t('scan.showReport')}
      </button>
      {report && (
        <iframe
          title={t('scan.showReport')}
          srcDoc={report}
          sandbox="allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation"
          className="h-[70vh] w-full rounded-2xl border border-[#D5D5D2] bg-white"
        />
      )}

      {error && <p role="alert" className="rounded-xl bg-[#FDE2E2] p-3 text-sm text-[#A11D1D]">{t('scan.backendError')}: {error}</p>}

      <div className="mt-auto flex flex-col gap-2">
        {draft.kind === 'entry' && <p className="text-center text-sm font-bold">{t('scan.clientDecides')}</p>}
        <button
          type="button"
          onClick={() => send('accepted')}
          disabled={sending}
          className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-rodi-yellow text-[17px] font-extrabold text-rodi-dark disabled:opacity-60"
        >
          {sending ? <Loader2 className="animate-spin" size={20} /> : <SendIcon size={20} />}
          {draft.kind === 'entry' ? t('scan.acceptAndSend') : t('scan.sendToReception')}
        </button>
        {draft.kind === 'entry' && (
          <button
            type="button"
            onClick={() => send('rejected')}
            disabled={sending}
            className="flex h-12 items-center justify-center gap-2 rounded-2xl border-[1.5px] border-rodi-dark bg-white font-bold text-rodi-dark disabled:opacity-60"
          >
            <Ban size={18} /> {t('scan.reject')}
          </button>
        )}
        <span className="text-center text-xs text-[#5E5F63]">{draft.kind === 'entry' ? t('scan.decisionHelp') : t('scan.sendHelp')}</span>
        {draft.kind === 'entry' && <Link to="/scan/tires" className="py-1 text-center text-sm font-semibold underline">{t('scan.backToWheels')}</Link>}
      </div>
    </div>
  )
}
