import { useEffect, useRef } from 'react'
import type { CSSProperties } from 'react'
import './HunterAvatar.css'
import { getRankTheme } from '../data/rankThemes'
import type { RankId } from '../data/rankThemes'

// Hunter avatar. The art (src/assets/avatar-assets/avatar) is original,
// generated for this project: static WebP layers on one 216 x 250 canvas
// (flames behind, figure in front, glowing eyes painted in), no AI at runtime,
// no network. The motion is CSS only (HunterAvatar.css).

// Kill switch: set to false to turn EVERY avatar animation off (for example to
// test scrolling on the iPhone). The avatar then looks exactly like the
// reduced-motion version.
const AVATAR_MOTION = true

const CANVAS_WIDTH = 216
const CANVAS_HEIGHT = 250
const ART_DIR = '../assets/avatar-assets/avatar/'

// All 16 images are imported, so the build emits all of them and the service
// worker precaches them: a rank-up while offline still finds its art. The
// browser only downloads the two images on screen.
const ART = import.meta.glob('../assets/avatar-assets/avatar/*.webp', {
  eager: true,
  import: 'default',
}) as Record<string, string>

function artUrl(kind: 'figure' | 'flames', rank: RankId): string | undefined {
  return ART[`${ART_DIR}${kind}-${rank}.webp`]
}

const EMBER_COUNT: Record<RankId, number> = {
  E: 3,
  D: 4,
  C: 6,
  B: 6,
  A: 7,
  S: 9,
  NATIONAL: 10,
  MONARCH: 12,
}

// Fixed ember paths (no randomness): start x and height (% of the box),
// sideways drift, duration (4 to 7 s) and delay. A rank shows the first N.
const EMBERS: readonly { x: string; y: string; dx: string; dur: string; delay: string }[] = [
  { x: '22%', y: '8%', dx: '4px', dur: '4.5s', delay: '0s' },
  { x: '74%', y: '12%', dx: '-5px', dur: '5.5s', delay: '-2.1s' },
  { x: '40%', y: '5%', dx: '3px', dur: '4s', delay: '-3.2s' },
  { x: '62%', y: '10%', dx: '-3px', dur: '6.5s', delay: '-1.3s' },
  { x: '15%', y: '18%', dx: '5px', dur: '5s', delay: '-3.4s' },
  { x: '84%', y: '20%', dx: '-4px', dur: '6s', delay: '-4.6s' },
  { x: '50%', y: '14%', dx: '2px', dur: '7s', delay: '-0.7s' },
  { x: '30%', y: '22%', dx: '-2px', dur: '4.2s', delay: '-2.8s' },
  { x: '68%', y: '6%', dx: '4px', dur: '5.8s', delay: '-5.1s' },
  { x: '10%', y: '12%', dx: '3px', dur: '6.2s', delay: '-1.9s' },
  { x: '90%', y: '9%', dx: '-3px', dur: '4.8s', delay: '-3.9s' },
  { x: '56%', y: '25%', dx: '-4px', dur: '6.8s', delay: '-0.4s' },
]

interface HunterAvatarProps {
  rank: RankId
  size: number // width in px; the height follows 216:250 (CSS may shrink it on narrow screens)
}

function HunterAvatar({ rank, size }: HunterAvatarProps) {
  const ref = useRef<HTMLDivElement>(null)

  // Pause the animation while the avatar is off screen. An attribute only:
  // no React state, so no re-render.
  useEffect(() => {
    const box = ref.current
    if (!box || typeof IntersectionObserver === 'undefined') {
      return
    }
    const observer = new IntersectionObserver(([entry]) => {
      box.toggleAttribute('data-paused', !entry.isIntersecting)
    })
    observer.observe(box)
    return () => observer.disconnect()
  }, [])

  const flames = artUrl('flames', rank)
  const figure = artUrl('figure', rank)
  const gold = rank === 'NATIONAL' || rank === 'MONARCH'

  // One flame image, drawn as the base and as three moving copies (two rising
  // "licks" and a larger shimmer). The copies are invisible when static.
  const flameLayers = ['av-flames', 'av-flames av-lick-a', 'av-flames av-lick-b', 'av-flames av-shimmer']

  return (
    <div
      ref={ref}
      className="hunter-avatar"
      style={{ width: size }}
      role="img"
      aria-label={`Hunter avatar, rank ${getRankTheme(rank).name}`}
      data-motion={AVATAR_MOTION ? undefined : 'off'}
    >
      <div className="av-aura" aria-hidden="true" />
      <div className="av-frame" aria-hidden="true">
        {flames &&
          flameLayers.map((className) => (
            <img
              key={className}
              className={className}
              src={flames}
              alt=""
              width={CANVAS_WIDTH}
              height={CANVAS_HEIGHT}
              decoding="async"
              draggable={false}
            />
          ))}
        {figure && (
          <img
            className="av-figure"
            src={figure}
            alt=""
            width={CANVAS_WIDTH}
            height={CANVAS_HEIGHT}
            decoding="async"
            draggable={false}
          />
        )}
        <div className="av-embers">
          {EMBERS.slice(0, EMBER_COUNT[rank]).map((ember, index) => (
            <span
              key={index}
              className={gold && index % 2 === 1 ? 'av-ember av-ember-gold' : 'av-ember'}
              style={
                {
                  '--x': ember.x,
                  '--y': ember.y,
                  '--dx': ember.dx,
                  '--dur': ember.dur,
                  '--delay': ember.delay,
                } as CSSProperties
              }
            />
          ))}
        </div>
      </div>
    </div>
  )
}

export default HunterAvatar
