import './AppInfo.css'

// Shows which build is installed. Both values are fixed when the app is built
// (see define in vite.config.ts); nothing here reads the clock.
function AppInfo() {
  return (
    <p className="app-info">
      THE SYSTEM v{__APP_VERSION__} · built {__BUILD_DATE__}
    </p>
  )
}

export default AppInfo
