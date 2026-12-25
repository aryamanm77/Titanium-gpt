// A machined, exploded assembly. The side walls are separate from the
// planar top so the brushed grain follows the perspective of each face.
const plate =
  'M-143 -7 L-16 -66 Q0 -73 16 -66 L143 -7 Q158 0 143 7 L16 66 Q0 73 -16 66 L-143 7 Q-158 0 -143 -7Z'
const rim = 'M-150.5 0 Q-150.5 3.5 -143 7 L-16 66 Q0 73 16 66 L143 7 Q150.5 3.5 150.5 0'
const side = rim + 'V18 Q150.5 21.5 143 25 L16 84 Q0 91 -16 84 L-143 25 Q-150.5 21.5 -150.5 18 Z'
const plus = 'M-4 0H4 M0 -4V4'
function Sheet({ y, top = false }: { y: number; top?: boolean }) {
  return (
    <g transform={'translate(0 ' + y + ')'}>
      <path d={side} fill="url(#metal)" stroke="#0a0b0d" strokeWidth=".6" />
      <path d={side} opacity=".32" fill="url(#lines)" />
      <path d={rim} transform="translate(0 16)" fill="none" stroke="#101216" strokeOpacity=".7" />
      <path d={rim} transform="translate(0 17)" fill="none" stroke="#fff" strokeOpacity=".35" />
      <path d={plate} fill={top ? 'url(#face)' : 'url(#base)'} stroke="url(#edge)" strokeWidth="1.5" />
      <path d={plate} fill="url(#grain)" opacity=".36" />
      <path d={rim} transform="translate(0 1)" fill="none" stroke="url(#edge)" strokeWidth="1.3" />
      {top && (
        <>
          <g transform="matrix(1.32 .61 -1.32 .61 -6 -20)">
            <path
              id="engraving"
              fill="#272c34"
              d="M6 2H39L35 9H2ZM11 12H19L9 29H1ZM22 12H30L20 29H12Z"
            />
            <use href="#engraving" transform="translate(.85 .85)" opacity=".36" />
          </g>
          {[
            [0, -57],
            [125, 0],
            [-125, 0],
            [0, 57],
          ].map(([x, y]) => (
            <g key={x + ':' + y} transform={'translate(' + x + ' ' + y + ')'}>
              <ellipse rx="3.2" ry="1.55" fill="#ecf2ff" />
              <ellipse rx="3" ry="1.42" cy="-.7" fill="#313641" />
              <ellipse rx="1.6" ry=".8" cy="-.3" fill="#a9adb4" />
            </g>
          ))}
          <g transform="matrix(1 -.465 0 1 69 45)">
            {Array.from({ length: 19 }, (_, i) => (
              <rect
                key={i}
                x={i * 3}
                y="0"
                rx=".8"
                width="1.55"
                height="8"
                fill="#0a0b0d"
                stroke="#fff"
                strokeWidth=".22"
              />
            ))}
          </g>
        </>
      )}
    </g>
  )
}
function Spacer({ y }: { y: number }) {
  return (
    <g transform={'translate(0 ' + y + ') scale(.88 .88)'}>
      <path d={side} fill="url(#dark)" />
      <path d={plate} fill="#101216" />
      <path
        d={rim}
        transform="translate(0 11)"
        stroke="#00adff"
        fill="none"
        strokeWidth="6"
        filter="url(#glow)"
      />
      <path d={rim} transform="translate(0 11)" stroke="#38bdf8" fill="none" strokeWidth="3" />
      <path d={rim} transform="translate(0 11)" stroke="#e3fbff" fill="none" strokeWidth="1.2" />
    </g>
  )
}
export function Core() {
  return (
    <svg viewBox="-390 -146 780 292" className="core" aria-hidden="true">
      <defs>
        {Object.entries({
          metal: [
            '#515760',
            '#d1d7dd',
            '#646a73',
            '#303843',
            '#737b86',
            '#c6cdd5',
            '#5e6570',
            '#2c323c',
            '#101318',
            '#565d68',
            '#a1a7b0',
            '#262a31',
            '#565b61',
          ],
          edge: ['#b5bcc8', '#fff', '#808792', '#fff', '#636873', '#e2e8ee', '#999faa'],
          dark: ['#0a0b0d', '#454b56', '#090a0d', '#090a0d', '#454e58', '#101216', '#050608'],
          base: ['#bec3ce', '#434953', '#050608', '#0a0b0d', '#333842', '#b1b8c1'],
          face: ['#858c97', '#d3d6db', '#a1a8b2', '#ebedf0', '#acb1b9', '#777d88'],
        }).map(([id, stops]) => (
          <linearGradient
            key={id}
            id={id}
            x1="0"
            x2="1"
            y1={id === 'face' ? '.2' : '0'}
            y2={id === 'face' ? '.76' : '0'}
          >
            {stops.map((c, i) => (
              <stop key={i} offset={i / (stops.length - 1)} stopColor={c} />
            ))}
          </linearGradient>
        ))}
        <filter id="glow" x="-50%" y="-70%" width="200%" height="240%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
        <filter id="grainNoise">
          <feTurbulence
            type="fractalNoise"
            baseFrequency=".035 .88"
            numOctaves="3"
            stitchTiles="stitch"
          />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <pattern
          id="grain"
          width="200"
          height="140"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(-25)"
        >
          <rect width="200" height="140" filter="url(#grainNoise)" />
        </pattern>
        <pattern id="lines" width="4" height="6" patternUnits="userSpaceOnUse">
          <path d="M0 0H4M0 2H4M0 4H4" stroke="#fff" strokeOpacity=".32" strokeWidth=".6" />
        </pattern>
        <radialGradient id="halo">
          <stop stopColor="#38bdf8" stopOpacity=".18" />
          <stop offset="1" stopColor="#38bdf8" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse rx="292" ry="155" fill="url(#halo)" cy="12" />
      <g fill="none" stroke="#9ba3b0" strokeWidth=".7">
        <g opacity=".36">
          {[175, 211, 258].map((r) => (
            <ellipse key={r} rx={r} ry={r * 0.465} strokeDasharray={r === 211 ? '2 4' : undefined} />
          ))}
          <path
            d="M-340 -90L140 134M-340 90L140 -134M340 -90L-140 134M340 90L-140 -134M-390 0H390M0 -150V150"
            strokeDasharray="4 5"
          />
          <path d="M-285 -132L285 132M-285 132L285 -132M-151 -110V108M151 -110V108" />
          <path d="M-293 -76H-222L-164 -49M174 42L244 74H339M179 -41L248 -73H335" />
        </g>
        {Array.from({ length: 136 }, (_, i) => {
          const angle = (i / 68) * Math.PI,
            cos = Math.cos(angle),
            sin = Math.sin(angle),
            r = i % 4 ? 266 : 273
          return (
            <path
              key={i}
              opacity=".48"
              d={'M' + 260 * cos + ' ' + 121 * sin + 'L' + r * cos + ' ' + r * 0.465 * sin}
            />
          )
        })}
        {[-330, -220, 220, 330].flatMap((x) =>
          [-105, 0, 105].map((y) => (
            <path
              key={x + ':' + y}
              d={plus}
              transform={'translate(' + x + ' ' + y + ')'}
              opacity=".72"
            />
          )),
        )}
      </g>
      {[
        [151, 0],
        [-151, 0],
        [-222, -76],
        [244, 74],
        [248, -73],
      ].map(([x, y]) => (
        <circle key={x} cx={x} cy={y} fill="#38bdf8" r="2.5" />
      ))}
      <Sheet y={34} />
      <Spacer y={20} />
      <Sheet y={-9} />
      <Spacer y={-23} />
      <Sheet y={-52} top />
    </svg>
  )
}
