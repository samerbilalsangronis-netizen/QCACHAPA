import type {CSSProperties} from 'react';

// Christmas decorations for the storefront: candy canes, peppermint lollipops,
// gingerbread figures, string lights and snow. Shown from December 1 to
// January 6 in the business time zone.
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
