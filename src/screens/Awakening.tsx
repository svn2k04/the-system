import { useState } from 'react'
import './Awakening.css'

interface AwakeningProps {
  onConfirm: (hunterName: string) => void
}

function Awakening({ onConfirm }: AwakeningProps) {
  const [name, setName] = useState('')
  const trimmed = name.trim()

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (trimmed.length > 0) {
      onConfirm(trimmed)
    }
  }

  return (
    <div className="awakening">
      <p className="awk-line awk-line-1">[ SYSTEM ]</p>
      <p className="awk-line awk-line-2">A PLAYER HAS BEEN DETECTED.</p>
      <p className="awk-line awk-line-3">ENTER YOUR HUNTER NAME.</p>

      <form className="awk-form" onSubmit={handleSubmit}>
        <input
          className="awk-input"
          type="text"
          value={name}
          maxLength={24}
          placeholder="HUNTER NAME"
          autoComplete="off"
          onChange={(event) => setName(event.target.value)}
        />
        <button className="awk-button" type="submit" disabled={trimmed.length === 0}>
          AWAKEN
        </button>
      </form>
    </div>
  )
}

export default Awakening