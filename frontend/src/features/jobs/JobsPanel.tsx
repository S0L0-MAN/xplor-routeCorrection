import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import clsx from 'clsx'
import { CircleCheck, Clock, Download, History, Trash2 } from 'lucide-react'
import { JOB_TTL_MS, useJobs, type JobRecord } from '../../store/jobs'
import { getApi, useSession } from '../../store/session'
import { useUi } from '../../store/ui'
import { SidePanel } from '../../components/SidePanel'
import { Badge, Button, IconButton } from '../../components/ui'
import { downloadJob } from '../../lib/api/endpoints'
import { toFriendlyError } from '../../lib/api/errors'
import { downloadBlob } from '../../lib/csv'
import { timeAgo, useNow } from '../../lib/hooks'

export function JobsPanel() {
  const jobs = useJobs((s) => s.jobs)
  const prune = useJobs((s) => s.prune)
  const now = useNow(30_000)
  useEffect(() => { prune() }, [prune, now])

  return (
    <SidePanel panelKey="jobs" label="Jobs" eyebrow="Server output files" title="Recent jobs" icon={<History className="size-5" />}>
      <p className="text-[13px] leading-relaxed text-ink-2">
        Every Fix Stops call produces a corrected CSV on the server. Files are kept for 24 hours, so download the ones you need.
      </p>
      {jobs.length === 0 ? (
        <div className="mt-6 flex flex-col items-center gap-2 rounded-[2px] border border-dashed border-rule px-4 py-10 text-center">
          <History className="size-8 text-ink-3" aria-hidden />
          <p className="text-sm font-medium text-ink">No jobs yet</p>
          <p className="text-xs text-ink-3">Run Fix Stops and each partial run appears here.</p>
        </div>
      ) : (
        <ul className="mt-4 space-y-2">
          <AnimatePresence initial={false}>
            {jobs.map((j) => <JobRow key={j.jobId} job={j} now={now} />)}
          </AnimatePresence>
        </ul>
      )}
    </SidePanel>
  )
}

function JobRow({ job, now }: { job: JobRecord; now: number }) {
  const remove = useJobs((s) => s.remove)
  const mockNow = useSession((s) => s.mock)
  const [busy, setBusy] = useState(false)
  const left = JOB_TTL_MS - (now - job.createdAt)
  const hours = Math.max(0, Math.floor(left / 3600_000))
  const mins = Math.max(0, Math.floor((left % 3600_000) / 60_000))
  const wrongMode = job.mock !== mockNow

  const download = async () => {
    setBusy(true)
    try {
      downloadBlob(await downloadJob(getApi(), job.downloadEndpoint), `processed_file_${job.jobId.slice(0, 8)}.csv`)
    } catch (e) {
      const fe = toFriendlyError(e, 'download')
      useUi.getState().toast({ tone: 'error', title: fe.title, message: fe.message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <motion.li layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: -20 }} className="rounded-[2px] border border-rule bg-paper-2 p-3.5">
      <div className="flex items-start gap-3">
        <div className={clsx('mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[2px]', job.done ? 'bg-ok/15 text-ok' : 'bg-mark-soft text-mark')}>
          {job.done ? <CircleCheck className="size-4" /> : <Clock className="size-4" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="truncate text-[13px] font-semibold text-ink">{job.fileName}</p>
            {job.mock && <Badge tone="brand">mock</Badge>}
          </div>
          <p className="mt-0.5 text-[11px] text-ink-3">
            Routes from {job.fromCount}{job.done ? ' to the end' : job.continueFrom !== null ? ` to ${job.continueFrom - 1}` : ''} · {timeAgo(job.createdAt, now)}
          </p>
          <p className="mt-1 font-mono text-[10px] text-ink-3">{job.jobId}</p>
          <p className={clsx('mt-1.5 text-[11px] font-medium', hours < 2 ? 'text-warn' : 'text-ink-2')}>
            Expires in {hours}h {String(mins).padStart(2, '0')}m
          </p>
        </div>
        <IconButton label="Remove from list" onClick={() => remove(job.jobId)}><Trash2 className="size-4" /></IconButton>
      </div>
      <Button size="sm" variant="secondary" className="mt-3 w-full" icon={<Download className="size-3.5" />} loading={busy} onClick={download} disabled={wrongMode}
        title={wrongMode ? `Switch to ${job.mock ? 'mock' : 'live'} mode to download this file` : undefined}>
        {wrongMode ? `Created in ${job.mock ? 'mock' : 'live'} mode` : 'Download CSV'}
      </Button>
    </motion.li>
  )
}
