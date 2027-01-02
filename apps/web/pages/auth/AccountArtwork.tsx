export default function AccountArtwork({ appname }: { appname: string }) {
  return (
    <aside className="relative hidden overflow-hidden bg-[#091632] text-white md:flex md:flex-col md:justify-center">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_42%,#124d96,transparent_65%),linear-gradient(140deg,#101b47,#081329_75%)]" />
      <div className="absolute inset-0 opacity-20 [background-image:radial-gradient(#81b8ff_1px,transparent_1px)] [background-size:22px_22px]" />
      <div className="relative mx-auto w-full max-w-2xl px-[9%] py-12">
        <svg viewBox="0 0 480 330" className="mx-auto w-full max-h-[44vh]" fill="none" aria-hidden>
          <defs>
            <linearGradient id="disk" x2="1" y2="0">
              <stop stopColor="#225ae8" /><stop offset=".3" stopColor="#388eff" />
              <stop offset=".75" stopColor="#164acb" /><stop offset="1" stopColor="#122781" />
            </linearGradient>
            <linearGradient id="cap" x2=".75" y2="1">
              <stop stopColor="#c7faff" /><stop offset=".55" stopColor="#67ccff" /><stop offset="1" stopColor="#3484ff" />
            </linearGradient>
            <pattern id="mesh" width="80" height="40" patternUnits="userSpaceOnUse">
              <path d="M0 0 80 40M80 0 0 40" stroke="#81bdff" strokeOpacity=".22" />
            </pattern>
          </defs>
          <path d="M0 210 240 90 480 210 240 330Z" fill="url(#mesh)" />
          <g stroke="#76dfff" strokeWidth="1.6" strokeLinejoin="round">
            <path d="m52 155 0 36 115 58 60-30M429 105v64l-125 63M400 240l-81 41-49-24" />
            <path d="m105 222 135-68 135 68-135 68Z" fill="#0e358b" fillOpacity=".7" />
            <path d="m105 222 0 9 135 68 135-68v-9M240 290v9" strokeOpacity=".6" />
          </g>
          {[0,1,2].map(i => (
            <g key={i} transform={`translate(240 ${186-i*54})`}>
              <path d="M-89 0v36a89 35 0 0 0 178 0V0" fill="url(#disk)" stroke="#64adff" />
              <ellipse rx="89" ry="35" fill={i === 2 ? "url(#cap)" : "#11296e"} stroke="#96e6ff" strokeWidth="2" />
              <circle cx="52" cy="44" r="3.4" fill="#75ffe8" />
              <circle cx="65" cy="38" r="3.4" fill="#85bcff" />
            </g>
          ))}
          <ellipse cx="240" cy="78" rx="63" ry="23" stroke="white" strokeOpacity=".55" />
          <g fill="#0e2453" stroke="#6abaff" strokeWidth="1.5">
            <rect x="15" y="98" width="74" height="63" rx="13" />
            <rect x="392" y="48" width="74" height="63" rx="13" />
            <rect x="371" y="212" width="58" height="52" rx="13" />
          </g>
          <g stroke="#a0e4ff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <path d="m34 118 12 12-12 12m20 0h15" />
            <path d="M411 65h36v29h-36ZM411 75h36m-24 0v19" />
            <path d="M389 247v-9m11 9v-19m11 19v-13" strokeWidth="5" />
          </g>
        </svg>
        <div className="mx-auto mt-8 max-w-md">
          <h2 className="text-3xl font-semibold tracking-tight lg:text-4xl leading-tight">
            {appname} keeps your<br /><span className="text-sky-300">workspace together.</span>
          </h2>
          <p className="mt-4 max-w-sm leading-7 text-blue-100/80">
            Save connections, browse tables and return to your open SQL tabs whenever you sign in.
          </p>
        </div>
      </div>
    </aside>
  );
}
