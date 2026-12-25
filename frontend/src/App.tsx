import { useState } from 'react'
import { MotionConfig, useReducedMotion } from 'framer-motion'
import { Navbar, type Recent, type Settings } from './components/Navbar'
import { HeroSection } from './components/HeroSection'
import { DropzoneWorkbench } from './components/DropzoneWorkbench'
import { MatrixExplorer, type Preset } from './components/MatrixExplorer'
export default function App() {
  const [settings, change] = useState<Settings>({ motion: true, history: true, quality: 90 })
  const [recent, save] = useState<Recent[]>([])
  const [preset, choose] = useState<Preset>()
  const animate = !useReducedMotion() && settings.motion
  return (
    <MotionConfig reducedMotion={animate ? 'never' : 'always'}>
      <div id="top" className={animate ? '' : 'still'}>
        <Navbar settings={settings} change={change} recent={recent} clear={() => save([])} />
        <main className="shell">
          <HeroSection animate={animate} />
          <DropzoneWorkbench
            preset={preset}
            quality={settings.quality}
            record={(r) => {
              if (settings.history) save((prev) => [r, ...prev].slice(0, 25))
            }}
          />
          <MatrixExplorer choose={choose} />
        </main>
        <footer className="shell">
          <span>TITANIUM</span>
          <span className="micro">Universal Conversion Engine</span>
        </footer>
      </div>
    </MotionConfig>
  )
}
