import type {CSSProperties} from 'react';

// Seasonal decorations drawn from the storefront's famous Christmas facade:
// candy canes, peppermint lollipops, gingerbread figures, the red and white
// scalloped roof trim, string lights and the brick path. Shown from
// December 1 to January 6 in the business time zone.
export function christmasSeason(date:Date, zone:string) {
  const [month,day] = new Intl.DateTimeFormat('en-CA',{timeZone:zone,month:'numeric',day:'numeric'})
    .format(date).split(/\D+/).map(Number);
  return month === 12 || (month === 1 && day <= 6);
}

export function Gingerbread({className='',style}:{className?:string; style?:CSSProperties}) {
  return <svg className={'xmas-ginger '+className} style={style} viewBox="0 0 100 124" aria-hidden="true">
    <g fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="50" cy="20" r="15"/>
      <path d="M40 34c-6 1-14 2-24 4-9 2-9 15 0 15h14l-4 40c-1 9-7 16-1 20s13-2 17-12l8-15 8 15c4 10 11 16 17 12s0-11-1-20l-4-40h14c9 0 9-13 0-15-10-2-18-3-24-4"/>
      <path d="M12 42l4 3 4-3 4 3M76 42l4 3 4-3 4 3M30 100l4 3 4-3M62 100l4 3 4-3" strokeWidth="2.4"/>
      <path d="M43 25c4 4 10 4 14 0" strokeWidth="2.6"/>
    </g>
    <g fill="currentColor"><circle cx="44" cy="16" r="2.4"/><circle cx="56" cy="16" r="2.4"/><circle cx="50" cy="50" r="3"/><circle cx="50" cy="62" r="3"/><circle cx="50" cy="74" r="3"/></g>
  </svg>;
}

export function CandyCane({className='',style}:{className?:string; style?:CSSProperties}) {
  return <svg className={'xmas-cane '+className} style={style} viewBox="0 0 60 140" aria-hidden="true">
    <path d="M22 134V40a16 16 0 0 1 32 0v8" fill="none" stroke="#fff" strokeWidth="13" strokeLinecap="round"/>
    <path d="M22 134V40a16 16 0 0 1 32 0v8" fill="none" stroke="#d62828" strokeWidth="13" strokeDasharray="9 9" strokeLinecap="butt"/>
  </svg>;
}

export function Lollipop({className='',style,green=false}:{className?:string; style?:CSSProperties; green?:boolean}) {
  return <span className={'xmas-lollipop'+(green ? ' is-green' : '')+' '+className} style={style} aria-hidden="true"><i/></span>;
}

export function Lights({count=24,className=''}:{count?:number; className?:string}) {
  return <div className={'xmas-lights '+className} aria-hidden="true">{Array.from({length:count},(_,index) => <i key={index}/>)}</div>;
}

const flakes = Array.from({length:40},(_,index) => ({
  left:(index*37)%100, size:3+(index*7)%6, delay:-((index*1.7)%14), duration:9+(index*3)%8, drift:((index%5)-2)*14,
}));
export function Snow({className=''}:{className?:string}) {
  return <div className={'xmas-snow '+className} aria-hidden="true">{flakes.map((flake,index) => <i key={index} style={{
    left:flake.left+'%',width:flake.size,height:flake.size,animationDelay:flake.delay+'s',animationDuration:flake.duration+'s','--drift':flake.drift+'px',
  } as CSSProperties}/>)}</div>;
}

// A flat illustration of the decorated house: white walls, scalloped red trim,
// warm windows, a brick path lined with candy canes and lollipops, a nutcracker
// by the door and a giant gingerbread figure.
export function FacadeScene() {
  const cane = (x:number,y:number,scale:number,flip=false) =>
    <use href="#scene-cane" transform={`translate(${x} ${y}) scale(${flip ? -scale : scale} ${scale})`}/>;
  const pop = (x:number,y:number,r:number,green:boolean,delay:number) => <g transform={`translate(${x} ${y})`}>
    <line x1="0" y1="0" x2="0" y2={r*3.2} stroke="#f4efe6" strokeWidth={r/5} strokeLinecap="round"/>
    <g className="scene-pop" style={{animationDelay:delay+'s'}}>
      <circle r={r} fill="#fff"/>
      <circle r={r/2} fill="none" stroke={green ? '#2f8f3a' : '#d62828'} strokeWidth={r} strokeDasharray={`${Math.PI*r/12} ${Math.PI*r/12}`}/>
      <circle r={r} fill="none" stroke="#0002" strokeWidth="1.5"/>
    </g>
  </g>;
  return <svg className="facade-scene" viewBox="0 0 800 520" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
    <defs>
      <path id="scene-cane-path" d="M0 0V-58a12 12 0 0 1 24 0v6"/>
      <g id="scene-cane">
        <use href="#scene-cane-path" fill="none" stroke="#fff" strokeWidth="8" strokeLinecap="round"/>
        <use href="#scene-cane-path" fill="none" stroke="#d62828" strokeWidth="8" strokeDasharray="6 6"/>
      </g>
      <pattern id="scene-scallop" width="22" height="14" patternUnits="userSpaceOnUse"><circle cx="11" cy="0" r="11" fill="#fff"/><circle cx="11" cy="6" r="2" fill="#d62828"/></pattern>
      <pattern id="scene-bricks" width="28" height="14" patternUnits="userSpaceOnUse">
        <rect width="28" height="14" fill="#a5432b"/><path d="M0 13.5h28M14 0v7M0 7h28M2 7v7M26 7v7" stroke="#7f2f1d" strokeWidth="1.4"/>
      </pattern>
      <linearGradient id="scene-glow" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#ffe3a3"/><stop offset="1" stopColor="#f7a948"/></linearGradient>
    </defs>
    {/* lawn */}
    <path d="M0 360h800v160H0z" fill="#3f5c26"/>
    <path d="M0 360h800v18H0z" fill="#4f7130"/>
    {/* house */}
    <path d="M110 180 400 112l290 68z" fill="#ece5d8"/>
    <rect x="140" y="178" width="520" height="190" fill="#f7f1e6"/>
    <rect x="110" y="172" width="580" height="10" fill="#d62828"/>
    <rect x="110" y="181" width="580" height="14" fill="url(#scene-scallop)"/>
    {/* windows and door */}
    {[[178,232],[528,232]].map(([x,y]) => <g key={x} className="scene-window">
      <rect x={x} y={y} width="94" height="70" rx="4" fill="url(#scene-glow)"/>
      <path d={`M${x} ${y+35}h94M${x+47} ${y}v70`} stroke="#5a3a22" strokeWidth="3"/>
      <rect x={x} y={y} width="94" height="70" rx="4" fill="none" stroke="#5a3a22" strokeWidth="4"/>
    </g>)}
    <rect x="364" y="236" width="72" height="132" rx="4" fill="url(#scene-glow)" className="scene-window"/>
    <rect x="364" y="236" width="72" height="132" rx="4" fill="none" stroke="#5a3a22" strokeWidth="5"/>
    <circle cx="378" cy="300" r="22" fill="#2f6a29"/><circle cx="378" cy="300" r="12" fill="#ffe3a3"/>
    {/* nutcracker */}
    <g transform="translate(330 300)">
      <rect x="-9" y="-46" width="18" height="18" rx="2" fill="#1d1d1d"/>
      <rect x="-8" y="-28" width="16" height="12" rx="3" fill="#f2c9a5"/>
      <rect x="-11" y="-16" width="22" height="34" rx="3" fill="#d62828"/>
      <rect x="-11" y="2" width="22" height="4" fill="#ffc23d"/>
      <rect x="-10" y="18" width="8" height="22" fill="#1d1d1d"/><rect x="2" y="18" width="8" height="22" fill="#1d1d1d"/>
    </g>
    {/* brick path with steps */}
    <path d="M368 368h64l140 152H228z" fill="url(#scene-bricks)"/>
    <path d="M362 368h76M346 392h108M326 420h148M300 452h200M270 486h260" stroke="#c45a3b" strokeWidth="3"/>
    <path d="M368 368 228 520M432 368l140 152" stroke="#6e2717" strokeWidth="6"/>
    {/* candy canes along the path, growing toward the viewer */}
    {cane(352,404,.7,true)}{cane(330,438,.85,true)}{cane(300,478,1.05,true)}{cane(262,520,1.3,true)}
    {cane(448,404,.7)}{cane(470,438,.85)}{cane(500,478,1.05)}{cane(538,520,1.3)}
    {/* lollipops on the lawn */}
    {pop(170,330,22,false,0)}{pop(232,390,16,true,-2)}{pop(612,300,26,true,-1)}{pop(606,436,15,false,-3)}
    {/* giant gingerbread */}
    <g transform="translate(724 322) scale(.95)"><g className="scene-ginger">
      <circle cx="0" cy="-30" r="22" fill="#c8743a"/>
      <path d="M-14-10c-10 1-22 3-34 5-12 3-12 20 0 20h20l-6 56c-1 12-9 22-1 27s18-3 24-16l11-21 11 21c6 13 16 21 24 16s0-15-1-27l-6-56h20c12 0 12-17 0-20-12-2-24-4-34-5z" fill="#c8743a"/>
      <path d="M-42 1l5 4 5-4 5 4M27 1l5 4 5-4 5 4" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round"/>
      <circle cx="-7" cy="-34" r="3" fill="#2a160b"/><circle cx="7" cy="-34" r="3" fill="#2a160b"/>
      <path d="M-8-24c5 5 11 5 16 0" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round"/>
      <circle cy="6" r="4" fill="#d62828"/><circle cy="22" r="4" fill="#2f8f3a"/><circle cy="38" r="4" fill="#d62828"/>
      <path d="M-20-52h40l-6-14h-28z" fill="#d62828"/><circle cy="-70" r="5" fill="#fff"/>
    </g></g>
    {/* lights along the roof edge */}
    <path d="M112 178Q256 196 400 178T688 178" fill="none" stroke="#2b2b1f" strokeWidth="2"/>
    {Array.from({length:22},(_,index) => {
      const x = 124 + index*26.5;
      const y = 178 + Math.sin(index/21*Math.PI*2)*9 + 6;
      return <circle key={index} className="scene-light" cx={x} cy={y} r="4.6" style={{animationDelay:-(index%4)*.55+'s'}}
        fill={['#ff4d4d','#ffd166','#5ce07a','#6ec6ff'][index%4]}/>;
    })}
  </svg>;
}
