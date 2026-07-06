import { useState } from 'react'
import Gate from './components/Gate'
import Field from './components/Field'

function App() {
  const [unlocked, setUnlocked] = useState(false)
  return unlocked ? <Field /> : <Gate onUnlock={() => setUnlocked(true)} />
}

export default App