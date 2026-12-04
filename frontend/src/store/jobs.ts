import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type JobRecord = {
  jobId: string
  downloadEndpoint: string
  fileName: string
  createdAt: number
  fromCount: number
  continueFrom: number | null
  done: boolean
  message: string
  mock: boolean
}

export const JOB_TTL_MS = 24 * 3600 * 1000

type JobsState = {
  jobs: JobRecord[]
  add: (j: JobRecord) => void
  remove: (id: string) => void
  prune: () => void
}

export const useJobs = create<JobsState>()(
  persist(
    (set) => ({
      jobs: [],
      add: (j) => set((s) => ({ jobs: [j, ...s.jobs.filter((x) => x.jobId !== j.jobId)].slice(0, 50) })),
      remove: (id) => set((s) => ({ jobs: s.jobs.filter((j) => j.jobId !== id) })),
      prune: () => set((s) => ({ jobs: s.jobs.filter((j) => Date.now() - j.createdAt < JOB_TTL_MS) })),
    }),
    { name: 'rc-jobs' },
  ),
)
