import { motion, useScroll, useTransform } from 'framer-motion'
import { Core } from './Core'

export function HeroSection({ animate }: { animate: boolean }) {
  const { scrollY } = useScroll()
  const y = useTransform(scrollY, [0, 400], [0, 48])
  return (
    <section className="hero">
      <motion.div className="illustration" style={{ y: animate ? y : 0 }}>
        <Core />
      </motion.div>
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: animate ? 0.48 : 0 }}
        className="hero-copy"
      >
        <h1>TITANIUM</h1>
        <p>Universal Client-Side Conversion Engine</p>
      </motion.div>
    </section>
  )
}
