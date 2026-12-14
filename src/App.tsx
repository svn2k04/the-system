import { useEffect, useLayoutEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import './App.css'
import { getRankTheme } from './data/rankThemes'
import type { RankId } from './data/rankThemes'
import DevPanel from './dev/DevPanel'
import { TRIAL_CEILING_THIS_BATCH, getLevelProgress, hunterRank } from './engine/progression'
import { useTabPillDrag } from './hooks/useTabPillDrag'
import UpdateBanner from './pwa/UpdateBanner'
import AppInfo from './screens/AppInfo'
import ViewportDebug from './screens/ViewportDebug'
import Awakening from './screens/Awakening'
import BodyPanel from './screens/BodyPanel'
import DataPanel from './screens/DataPanel'
import HealthPanel from './screens/HealthPanel'
import Quests from './screens/Quests'
import Status from './screens/Status'
import SystemHeader from './screens/SystemHeader'
import Train from './screens/Train'
import { useBodyStore } from './store/bodyStore'
import { useHealthStore } from './store/healthStore'
import { usePlanStore } from './store/planStore'
import { useProfileStore } from './store/profileStore'
import { useQuestStore } from './store/questStore'
import { applyRankTheme, useRankPreview } from './theme/rankTheme'

type Tab = 'status' | 'quests' | 'train' | 'mind' | 'more'

const TABS: { id: Tab; label: string }[] = [
  { id: 'status', label: 'STATUS' },
  { id: 'quests', label: 'QUESTS' },
  { id: 'train', label: 'TRAIN' },
  { id: 'mind', label: 'MIND' },
  { id: 'more', label: 'MORE' },
]

function App() {
  const [tab, setTab] = useState<Tab>('status')
  const status = useProfileStore((state) => state.status)
  const profile = useProfileStore((state) => state.profile)
  const errorMessage = useProfileStore((state) => state.errorMessage)
  const load = useProfileStore((state) => state.load)
  const createProfile = useProfileStore((state) => state.createProfile)
  const loadHealth = useHealthStore((state) => state.load)
  const loadBody = useBodyStore((state) => state.load)
  const loadPlans = usePlanStore((state) => state.load)
  const syncQuests = useQuestStore((state) => state.sync)

  useEffect(() => {
    void load()
    void loadHealth()
    void loadBody()
    void loadPlans()
  }, [load, loadHealth, loadBody, loadPlans])

  // Daily quests: closes finished days and pays quest XP. On start, and each
  // time the app comes back to the screen (a new day may have begun).
  useEffect(() => {
    void syncQuests()
    function onVisible() {
      if (document.visibilityState === 'visible') {
        void syncQuests()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [syncQuests])

  // Rank colour theme. Real rank from the same maths as Status; the
  // dev-only preview (memory only, never saved) is ignored in production.
  const previewRank = useRankPreview((state) => state.previewRank)
  const previewXp = useRankPreview((state) => state.previewXp)
  const hunter = profile ? getLevelProgress(profile.hunterXp) : null
  // Real rank = the lowest of level rank, strength gate and trial ceiling.
  // The strength gate is not connected yet (batch 2, step 9): until then it
  // counts as unproven (E). The trial ceiling is E until batch 3.
  // The pinned header now SHOWS this rank (chip): in batch 3 it MUST use the
  // strength store like STATUS, or the header and STATUS would disagree.
  const realRank: RankId = hunter
    ? hunterRank({ level: hunter.level, gateRank: 'E', trialCeiling: TRIAL_CEILING_THIS_BATCH })
    : 'E'
  const activeRank = import.meta.env.DEV && previewRank ? previewRank : realRank

  // Header XP bar: the real progress into the current level. In Developer
  // Mode only, SHOW IN HEADER can replace it with simulated XP.
  const headerProgress =
    import.meta.env.DEV && previewXp !== null ? getLevelProgress(previewXp) : hunter

  useLayoutEffect(() => {
    applyRankTheme(activeRank)
  }, [activeRank])

  // Position of the sliding dock pill (0-4). Never -1 today (tab is always
  // one of TABS); the guard keeps the pill inside the dock if that changes.
  const tabIndex = Math.max(0, TABS.findIndex((t) => t.id === tab))

  // Press-and-drag on the pill. A hook, so it must run before the early
  // returns below. It commits the new tab once, on release.
  const { navRef, navHandlers } = useTabPillDrag({
    count: TABS.length,
    activeIndex: tabIndex,
    onCommit: (index) => setTab(TABS[index].id),
  })

  // Every tab change starts at the very top, BEFORE the new tab is painted
  // (layout effect: no frame with the old position). Covers tap, keyboard and
  // the dock pill drag, which all end in setTab. A hook: it must run before
  // the early returns below.
  useLayoutEffect(() => {
    window.scrollTo(0, 0)
  }, [tab])

  if (status === 'loading') {
    return (
      <div className="boot-message" role="status" aria-label="Loading">
        <p className="boot-loading">LOADING...</p>
      </div>
    )
  }

  if (status === 'error') {
    return (
      <div className="boot-message">
        <p>SYSTEM ERROR</p>
        <p className="boot-detail">{errorMessage}</p>
      </div>
    )
  }

  if (status === 'none') {
    return <Awakening onConfirm={(name) => void createProfile(name)} />
  }

  const current = TABS.find((t) => t.id === tab)

  // Tapping (or Enter/Space on) the tab that is already open: glide to the
  // top (instant under reduced motion). Another tab: switch; the layout
  // effect above puts it at the top.
  function selectTab(id: Tab) {
    if (id === tab) {
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' })
      return
    }
    setTab(id)
  }

  let content
  if (tab === 'status' && profile) {
    content = <Status key="status" profile={profile} />
  } else if (tab === 'quests') {
    content = <Quests key="quests" />
  } else if (tab === 'train') {
    content = <Train key="train" />
  } else if (tab === 'more') {
    content = (
      <>
        {import.meta.env.DEV && <DevPanel key="dev" />}
        <BodyPanel key="body" />
        <HealthPanel key="health" />
        <DataPanel key="data" />
        <AppInfo key="info" />
      </>
    )
  } else {
    content = (
      <section className="panel" key={tab}>
        <h2>{current?.label}</h2>
        <p>No data yet.</p>
      </section>
    )
  }

  return (
    <div className="shell">
      <SystemHeader
        fraction={headerProgress ? headerProgress.fraction : null}
        level={headerProgress ? headerProgress.level : null}
        rankName={hunter ? getRankTheme(activeRank).name : null}
      />

      <UpdateBanner />

      <ViewportDebug />

      <main className="shell-content">{content}</main>

      <nav
        ref={navRef}
        className="tab-bar"
        style={{ '--tab-index': tabIndex } as CSSProperties}
        {...navHandlers}
      >
        <span className="tab-pill" aria-hidden="true" />
        {TABS.map((t, i) => (
          <button
            key={t.id}
            type="button"
            className={i === tabIndex ? 'tab active' : 'tab'}
            onClick={() => selectTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  )
}

export default App