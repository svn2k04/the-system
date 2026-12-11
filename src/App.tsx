import { useEffect, useState } from 'react'
import './App.css'
import Awakening from './screens/Awakening'
import DataPanel from './screens/DataPanel'
import Status from './screens/Status'
import { useProfileStore } from './store/profileStore'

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

  useEffect(() => {
    void load()
  }, [load])

  if (status === 'loading') {
    return (
      <div className="boot-message">
        <p>LOADING...</p>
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

  let content
  if (tab === 'status' && profile) {
    content = <Status key="status" profile={profile} />
  } else if (tab === 'more') {
    content = <DataPanel key="more" />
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
      <header className="shell-header">THE SYSTEM</header>

      <main className="shell-content">{content}</main>

      <nav className="tab-bar">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={t.id === tab ? 'tab active' : 'tab'}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  )
}

export default App