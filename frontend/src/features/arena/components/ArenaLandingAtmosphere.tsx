import { useArenaTheme } from '../context/ArenaThemeContext'
import { Cubes } from './Cubes'
import { SplashCursor } from './SplashCursor'

/**
 * Shared Cubes backdrop + WebGL2 SplashCursor fluid effect.
 * Mounted ONLY on public signed-out landing views (/arena and /arena/assessments)
 * so logged-in dashboards, contests, and assessment rooms stay distraction-free.
 */
export function ArenaLandingAtmosphere() {
  const { theme } = useArenaTheme()

  return (
    <>
      <div className="a-landing-cubes-backdrop" aria-hidden="true">
        <Cubes
          gridSize={10}
          faceColor={theme === 'light' ? '#eceee9' : '#0b0b0c'}
          edgeColor={theme === 'light' ? 'rgba(12,18,14,0.28)' : '#ffffff'}
          maxAngle={45}
          radius={3}
          rippleColor={theme === 'light' ? '#15803d' : '#ffffff'}
          gap={0.18}
          edgeStyle="solid"
          edgeWidth={1}
          faceOpacity={1}
          shading={0.6}
          perspective={0}
          speed={1}
          bounce={0.4}
          brush={1}
          rippleSpeed={1}
          autoAnimate
          rippleOnClick
          intro
        />
      </div>
      <SplashCursor
        colors={theme === 'light' ? ['#15803d', '#16a34a', '#0c120e'] : ['#34d373', '#22c55e', '#f0f2f1']}
        rainbow={false}
        intensity={0.75}
        theme={theme}
        zIndex={2}
      />
    </>
  )
}
