import { Icon, Mark } from './identity';

export function RelayMap() {
  return (
    <div className="relay-map" aria-hidden="true">
      <svg viewBox="0 0 600 460" fill="none">
        <defs>
          <pattern id="dots" width="16" height="16" patternUnits="userSpaceOnUse">
            <circle cx="8" cy="8" r="1" fill="currentColor" opacity=".22" />
          </pattern>
          <radialGradient id="fade">
            <stop offset=".46" stopColor="white" />
            <stop offset="1" stopColor="white" stopOpacity="0" />
          </radialGradient>
          <mask id="map-mask">
            <rect width="600" height="460" fill="url(#fade)" />
          </mask>
          <linearGradient id="signal">
            <stop stopColor="currentColor" stopOpacity=".22" />
            <stop offset=".5" stopColor="var(--accent)" />
            <stop offset="1" stopColor="var(--accent)" stopOpacity=".55" />
          </linearGradient>
          <linearGradient id="chip" x2="1" y2="1">
            <stop stopColor="#e4ffa4" />
            <stop offset=".65" stopColor="#b6f54b" />
            <stop offset="1" stopColor="#88cf26" />
          </linearGradient>
          <filter id="light" x="-150%" y="-150%" width="400%" height="400%">
            <feGaussianBlur stdDeviation="13" />
          </filter>
        </defs>
        <rect width="600" height="460" fill="url(#dots)" mask="url(#map-mask)" />
        {[145, 190].map((r) => (
          <circle
            key={r}
            cx="300"
            cy="230"
            r={r}
            stroke="currentColor"
            strokeOpacity=".13"
            strokeDasharray="3 7"
          />
        ))}
        <g stroke="currentColor" opacity=".15">
          <path d="M300 24v412M0 230h600M152 82l296 296m0-296L152 378" />
        </g>
        {[0, 1].map((side) => (
          <g key={side} transform={side ? 'translate(600 0) scale(-1 1)' : undefined}>
            <path
              d="M72 109H135Q160 109 160 134V179Q160 207 188 207H260M72 351H135Q160 351 160 326V281Q160 253 188 253H260M72 230H260"
              stroke="url(#signal)"
              strokeWidth="2"
            />
            <g fill="var(--accent)">
              {[
                [160, side ? 157 : 300],
                [side ? 194 : 114, 230],
                [side ? 125 : 191, side ? 351 : 207],
              ].map(([x, y]) => (
                <g key={x}>
                  <circle cx={x} cy={y} r={8} opacity=".2" />
                  <circle cx={x} cy={y} r={3.5} />
                </g>
              ))}
            </g>
          </g>
        ))}
        {(
          [
            ['code', 'inbox', 'pulse'],
            ['send', 'layers', 'check'],
          ] as const
        ).map((icons, i) =>
          icons.map((name, j) => (
            <g key={name} transform={`translate(${i ? 528 : 72} ${109 + j * 121})`}>
              <rect
                x="-31"
                y="-31"
                width="62"
                height="62"
                rx="17"
                fill="var(--surface)"
                stroke="var(--line)"
                strokeWidth="2"
              />
              <g transform="translate(-13 -13)" color={i ? 'var(--accent)' : 'var(--ink)'}>
                <Icon name={name} size={26} />
              </g>
            </g>
          )),
        )}
        <g transform="translate(300 230)">
          <rect
            x="-69"
            y="-69"
            width="138"
            height="138"
            rx="38"
            fill="#b5f848"
            opacity=".28"
            filter="url(#light)"
          />
          {[92, 77, 64].map((r) => (
            <rect
              key={r}
              x={-r}
              y={-r}
              width={r * 2}
              height={r * 2}
              rx={r * 0.33}
              stroke="var(--accent)"
              strokeOpacity={r === 64 ? 0.7 : 0.25}
              fill="var(--surface)"
              fillOpacity=".5"
            />
          ))}
          <rect
            x="-54"
            y="-54"
            width="108"
            height="108"
            rx="23"
            fill="url(#chip)"
            stroke="#efffc7"
            strokeWidth="2"
          />
          <g transform="translate(-32 -28) scale(1.75)" color="#162208">
            <Mark />
          </g>
        </g>
        <g
          fill="currentColor"
          fontFamily="monospace"
          fontSize="11"
          letterSpacing="2"
          textAnchor="middle"
        >
          <text x="72" y="52">
            SOURCES
          </text>
          <text x="528" y="52">
            TARGETS
          </text>
        </g>
      </svg>
    </div>
  );
}
