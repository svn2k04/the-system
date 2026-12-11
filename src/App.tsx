import { useState } from 'react'
import './App.css'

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
  const current = TABS.find((t) => t.id === tab)

  return (
    <div className="shell">
      <header className="shell-header">THE SYSTEM</header>

      <main className="shell-content">
                <section className="panel" key={tab}>
          <h2>{current?.label}</h2>
          <p>No data yet.</p>
        </section>
      </main>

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