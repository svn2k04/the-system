import { useUpdateStore } from './registerSW'
import './UpdateBanner.css'

function UpdateBanner() {
  const updateReady = useUpdateStore((state) => state.updateReady)
  const applyUpdate = useUpdateStore((state) => state.applyUpdate)

  if (!updateReady) return null

  return (
    <div className="update-banner" role="status">
      <p>A new version is ready. Restart to update</p>
      <button type="button" className="update-button" onClick={applyUpdate}>
        RESTART
      </button>
    </div>
  )
}

export default UpdateBanner
