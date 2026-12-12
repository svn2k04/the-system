import { useState } from 'react'
import './LogWorkout.css'
import LogWorkout from './LogWorkout'
import PlanBuilder from './PlanBuilder'

type View = 'plan' | 'log'

// TRAIN tab: switch between building the plan and logging sets.
function Train() {
  const [view, setView] = useState<View>('plan')

  return (
    <>
      <div className="train-switch">
        {(['plan', 'log'] as View[]).map((option) => (
          <button
            key={option}
            type="button"
            className={option === view ? 'train-switch-button train-switch-on' : 'train-switch-button'}
            aria-pressed={option === view}
            onClick={() => setView(option)}
          >
            {option === 'plan' ? 'PLAN' : 'LOG'}
          </button>
        ))}
      </div>
      {view === 'plan' ? <PlanBuilder key="plan" /> : <LogWorkout key="log" />}
    </>
  )
}

export default Train
