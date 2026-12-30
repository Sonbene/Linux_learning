// Board drawing in local PCB coordinates projected onto an isometric grid.
const seq = (n: number) => Array.from({ length: n }, (_, i) => i)
export default function Board() {
  return (
    <svg className="board" aria-hidden="true" viewBox="0 0 440 320" fill="none">
      <defs>
        <linearGradient id="pcb" x2="0.8" y2="1">
          <stop stopColor="#184359" />
          <stop offset="1" stopColor="#092136" />
        </linearGradient>
        <linearGradient id="chip" x2="1" y2="0.8">
          <stop stopColor="#305673" />
          <stop offset=".5" stopColor="#172b46" />
          <stop offset="1" stopColor="#0b1b2f" />
        </linearGradient>
        <linearGradient id="metal" x2="1" y2="1">
          <stop stopColor="#96c2ce" />
          <stop offset=".23" stopColor="#547f97" />
          <stop offset="1" stopColor="#203951" />
        </linearGradient>
        <pattern id="grid" patternUnits="userSpaceOnUse" width="26" height="26">
          <path stroke="#269699" strokeOpacity=".24" d="M26 0H0V26" />
          <circle r="1.5" fill="#35b1b8" />
        </pattern>
        <filter id="glow" x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation="4" />
        </filter>
      </defs>
      <g transform="matrix(1 -.48 .86 .55 -3 172)">
        <rect x="-130" y="-160" width="680" height="550" fill="url(#grid)" opacity=".68" />
        {seq(6).map((i) => (
          <g key={i} stroke={i === 3 ? '#24dac9' : '#196379'} strokeWidth="1.3">
            <path d={`M 10 ${50 + i * 10} h-55 l-30 30 h-80 M 235 ${100 + i * 9} h65 l25 -25 h120`} />
            <circle cx="-75" cy={80 + i * 10} r="2" />
          </g>
        ))}
        <rect
          x="20"
          y="0"
          width="252"
          height="181"
          rx="13"
          fill="#031122"
          transform="translate(-19 22)"
          opacity=".9"
        />
        {seq(10).map((i) => (
          <rect
            key={i}
            x={12 + 0.84 * i}
            y={10 - i}
            width="252"
            height="181"
            rx="13"
            fill="#0b3245"
            stroke={i === 0 ? '#46c6bb' : '#164256'}
          />
        ))}
        <rect
          x="21"
          width="252"
          height="181"
          rx="13"
          fill="url(#pcb)"
          stroke="#45cbbc"
          strokeWidth="1.7"
        />
        {seq(4).map((i) => (
          <g key={i} transform={`translate(${i % 2 ? 259 : 35} ${i < 2 ? 14 : 167})`}>
            <circle r="8" stroke="#81a59e" strokeWidth="3" />
            <circle fill="#04101e" r="6" />
          </g>
        ))}
        {seq(15).map((i) => (
          <g key={i} stroke={i % 4 ? '#247781' : '#4cbbb4'} strokeWidth=".95">
            <path
              d={`M ${100 + i * 4} 90 V${51 - (i % 6) * 3} l-12 -12 V20 m10 72 V${124 + (i % 5) * 4} l14 14 V166`}
            />
            <path
              d={`M130 ${55 + i * 4} H${85 - (i % 4) * 3} l-12 12 H45 M140 ${67 + i * 4} h${43 + (i % 3) * 4} l15 -15 h40`}
            />
            <circle r="1.6" cx={97 + i * 4} cy="166" />
          </g>
        ))}
        {seq(2).map((j) => (
          <g key={j}>
            {seq(18).map((i) => (
              <g key={i} transform={`translate(${58 + i * 9} ${12 + j * 9})`}>
                <rect x="-4" y="-4" width="9" height="9" fill="#061324" stroke="#416977" />
                <path d="M0 0l7 -8" stroke="#c5a96c" strokeWidth="3" />
                <circle cx="7" cy="-8" r="1.7" fill="#ffe6a3" />
              </g>
            ))}
          </g>
        ))}
        {[
          [53, 37],
          [58, 118],
          [172, 133],
          [189, 37],
          [209, 117],
          [46, 80],
        ].map(([x, y], i) => (
          <g key={i} transform={`translate(${x} ${y})`}>
            {seq(5).map((j) => (
              <g key={j} transform={`translate(${j * 6} 0)`}>
                <rect width="3.7" height="13" fill="#aac4c6" />
                <rect width="4" height="8" y="2" fill={i % 2 ? '#c79760' : '#122133'} />
              </g>
            ))}
          </g>
        ))}
        {[
          [183, 60],
          [78, 139],
          [50, 56],
          [53, 96],
        ].map(([x, y], i) => (
          <g transform={`translate(${x} ${y})`} key={i}>
            <rect width="27" height={i === 0 ? 49 : 18} fill="#071427" stroke="#7996ab" />
            {seq(i === 0 ? 10 : 4).map((j) => (
              <path key={j} d={`M-4 ${2 + j * 4.5}h4m27 0h4`} stroke="#7697a4" strokeWidth="2" />
            ))}
          </g>
        ))}
        <g transform="translate(101 46)">
          {seq(4).map((i) => (
            <g key={i} transform={`rotate(${90 * i} 35 35)`}>
              {seq(15).map((k) => (
                <rect key={k} x={3 + k * 4.5} y="-6" width="2.5" height="12" fill="#6ba0ac" />
              ))}
            </g>
          ))}
          <rect width="72" height="72" rx="4" fill="#020c18" />
          <rect
            x="5"
            y="-6"
            width="72"
            height="72"
            rx="4"
            fill="url(#chip)"
            stroke="#5fb6bd"
            strokeWidth="1.6"
          />
          <rect x="10" y="-1" width="62" height="62" rx="3" stroke="#468493" />
          <path
            d="m28 17 13 12-13 12m17 0h13"
            stroke="#61fff0"
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="15" cy="55" r="2.5" fill="#a0c0c9" />
        </g>
        {[
          [232, 36, 49, 43],
          [232, 103, 47, 36],
          [118, 154, 33, 33],
        ].map(([x, y, w, h], i) => (
          <g key={i} transform={`translate(${x} ${y})`}>
            <path d={`M0 0 h${w}v${h}H0z`} fill="#253953" />
            <path d={`M0 0 l14 -16 h${w}v${h}l-14 16H0z`} fill="#365775" stroke="#85aaba" />
            <rect x="14" y="-16" width={w} height={h} rx="2" fill="url(#metal)" stroke="#8ab6c2" />
            <path d={`M${w} 0l14 -16v${h}l-14 16z`} fill="#142338" stroke="#6b91aa" />
            <path d={`M${w + 7} -3v${h - 11}`} stroke="#050e21" strokeWidth="6" />
            <path d="M23 -5h7m6 0h7" stroke="#27465c" strokeWidth="3" />
          </g>
        ))}
        {seq(3).map((i) => (
          <g key={i} transform={`translate(${192 + i * 12} 162)`}>
            <rect width="7" height="10" fill="#86acb1" />
            <circle cx="4" cy="5" r="8" fill={i === 1 ? '#0fe9ff' : '#04ffaf'} filter="url(#glow)" />
            <rect y="2" width="7" height="5" fill="#99fff3" />
          </g>
        ))}
      </g>
    </svg>
  )
}
