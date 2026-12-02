import {useEffect,useRef,useState,type CSSProperties,type PointerEvent} from 'react';
import type {Business,Product} from '../model';
import {useCurrency} from './currency';
import './featured.css';

type Floater = {src:string; x:number; y:number; size:number; rotate:number; depth:number; front?:boolean};
type Slide = {
  key:string; match:readonly string[]; label:string; ghost:string; tagline:string;
  color:string; deep:string; ink:'light'|'dark'; photo:string; floaters:readonly Floater[];
};

// Ingredient cutouts live in /destacados/ingredientes/. Missing files simply do
// not render, so the slider works before they are added.
const ing = (name:string) => '/destacados/ingredientes/'+name+'.webp';

const slides:readonly Slide[] = [
  {key:'cachapa',match:['cachapa con queso'],label:'Cachapa',ghost:'CACHAPA',tagline:'Queso de mano que se estira',
    color:'#e9a11b',deep:'#b86f00',ink:'dark',photo:'/destacados/cachapa.webp',floaters:[
      {src:ing('mazorca'),x:-6,y:2,size:22,rotate:-28,depth:1.4},
      {src:ing('queso'),x:80,y:-2,size:19,rotate:12,depth:1},
      {src:ing('granos'),x:80,y:64,size:18,rotate:0,depth:1.8,front:true},
      {src:ing('queso-rallado'),x:-4,y:64,size:20,rotate:-8,depth:1.2,front:true},
    ]},
  {key:'hamburguesa',match:['q hamburguesa','hamburguesa'],label:'Q’ Hamburguesa',ghost:'BURGER',tagline:'La más completa de la casa',
    color:'#c62a1e',deep:'#8d140c',ink:'light',photo:'/destacados/hamburguesa.webp',floaters:[
      {src:ing('tomate'),x:80,y:0,size:20,rotate:18,depth:1.2},
      {src:ing('lechuga'),x:-8,y:0,size:24,rotate:-18,depth:1.5},
      {src:ing('tocineta'),x:82,y:60,size:22,rotate:-30,depth:1,front:true},
      {src:ing('huevo'),x:-6,y:62,size:20,rotate:10,depth:1.7,front:true},
    ]},
  {key:'patacon',match:['patacon mixto','patacon'],label:'Patacón',ghost:'PATACÓN',tagline:'Plátano verde bien crujiente',
    color:'#2f6a29',deep:'#17410f',ink:'light',photo:'/destacados/patacon.webp',floaters:[
      {src:ing('platano'),x:-8,y:-2,size:26,rotate:-24,depth:1.3},
      {src:ing('carne-mechada'),x:80,y:-2,size:20,rotate:12,depth:1.6},
      {src:ing('queso-amarillo'),x:82,y:62,size:20,rotate:-14,depth:1,front:true},
      {src:ing('tajada'),x:-6,y:64,size:20,rotate:22,depth:1.8,front:true},
    ]},
];

const normalize = (text:string) => text.trim().normalize('NFD').replace(/\p{Diacritic}/gu,'').replace(/[’']/g,'').toLocaleLowerCase('es');
const interval = 6500;

export default function Featured({business,products,ordering,onOrder}:{
  business:Business; products:readonly Product[]; ordering:boolean; onOrder:(product:Product)=>void;
}) {
  const currency = useCurrency(business);
  const section = useRef<HTMLElement>(null);
  const [active,setActive] = useState(0);
  const [leaving,setLeaving] = useState<number|null>(null);
  const [direction,setDirection] = useState<1|-1>(1);
  const [paused,setPaused] = useState(false);
  const [visible,setVisible] = useState(false);
  const [missing,setMissing] = useState<ReadonlySet<string>>(new Set());
  const swipe = useRef<number|null>(null);
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const items = slides.map(slide => ({slide,product:products.find(product => slide.match.includes(normalize(product.name)) && product.price > 0)}));
  const {slide,product} = items[active];
  const playing = !paused && visible && !reduced;

  function go(next:number, dir:1|-1 = next > active ? 1 : -1) {
    const target = (next + slides.length) % slides.length;
    if (target === active) return;
    setDirection(dir);
    setLeaving(active);
    setActive(target);
  }

  useEffect(() => {
    if (leaving === null) return;
    const timer = window.setTimeout(() => setLeaving(null),700);
    return () => window.clearTimeout(timer);
  },[leaving]);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => go(active+1,1),interval);
    return () => window.clearTimeout(timer);
  });

  useEffect(() => {
    const element = section.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting),{threshold:.35});
    observer.observe(element);
    return () => observer.disconnect();
  },[]);

  const lines = (product?.description ?? '').replace(/\.$/,'').split(/,\s*|\s+y\s+/).map(item => item.trim()).filter(Boolean).slice(0,6);
  const style = {'--slide':slide.color,'--slide-deep':slide.deep,'--dir':direction} as CSSProperties;

  function onPointerDown(event:PointerEvent) { swipe.current = event.clientX; }
  function onPointerUp(event:PointerEvent) {
    if (swipe.current === null) return;
    const distance = event.clientX - swipe.current;
    swipe.current = null;
    if (Math.abs(distance) > 50) go(active + (distance < 0 ? 1 : -1),distance < 0 ? 1 : -1);
  }

  return <section ref={section} className={'featured ink-'+slide.ink} style={style} aria-roledescription="carrusel"
    aria-label="Lo más destacado" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
    onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}
    onKeyDown={event => {
      if (event.key === 'ArrowRight') go(active+1,1);
      if (event.key === 'ArrowLeft') go(active-1,-1);
    }}>
    <div className="featured-ghost" aria-hidden="true"><span key={slide.key}>{slide.ghost}</span></div>
    <div className="shell featured-layout">
      <div className="featured-copy" key={'copy-'+slide.key} aria-live={playing ? 'off' : 'polite'}>
        <p className="featured-kicker"><span>Lo más destacado</span> {String(active+1).padStart(2,'0')} / {String(slides.length).padStart(2,'0')}</p>
        <h2 className={(product?.name ?? slide.label).length > 12 ? 'is-long' : undefined}>{product?.name ?? slide.label}</h2>
        <p className="featured-tagline">{slide.tagline}</p>
        {product?.description && <p className="featured-description">{product.description}</p>}
        <div className="featured-buy">
          {product && <strong>{currency.format(product.price)}</strong>}
          {product && ordering && product.available
            ? <button type="button" onClick={() => onOrder(product)}>Añadir al pedido</button>
            : <a href="#menu" className="featured-link">Ver en la carta</a>}
        </div>
      </div>

      <div className="featured-stage" onPointerDown={onPointerDown} onPointerUp={onPointerUp}>
        {leaving !== null && <Plate key={'out-'+slides[leaving].key+active} slide={slides[leaving]} state="out" missing={missing} onMissing={src => setMissing(new Set(missing).add(src))}/>}
        <Plate key={'in-'+slide.key} slide={slide} state="in" missing={missing} onMissing={src => setMissing(new Set(missing).add(src))}/>
      </div>

      {lines.length > 0 && <aside className="featured-specs" key={'specs-'+slide.key}>
        <p>Lleva</p>
        <ul>{lines.map(line => <li key={line}>{line.charAt(0).toUpperCase()+line.slice(1)}</li>)}</ul>
        {product?.options?.length ? <span className="featured-custom">Personalízala a tu gusto</span> : null}
      </aside>}
    </div>

    <div className="shell featured-nav">
      <button type="button" className="featured-arrow" aria-label="Anterior" onClick={() => go(active-1,-1)}>
        <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 6l-6 6 6 6"/></svg>
      </button>
      {items.map(({slide:item},index) => <button type="button" key={item.key} className="featured-thumb" aria-label={item.label}
        aria-current={index === active ? 'true' : undefined} onClick={() => go(index)}>
        <img src={item.photo.replace('.webp','-mini.webp')} alt="" width={64} height={52}/>
        {index === active && playing && <span className="featured-progress" key={'p'+active} style={{animationDuration:interval+'ms'}}/>}
      </button>)}
      <button type="button" className="featured-arrow" aria-label="Siguiente" onClick={() => go(active+1,1)}>
        <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6"/></svg>
      </button>
    </div>
  </section>;
}

function Plate({slide,state,missing,onMissing}:{slide:Slide; state:'in'|'out'; missing:ReadonlySet<string>; onMissing:(src:string)=>void}) {
  return <div className={'featured-plate is-'+state}>
    {slide.floaters.filter(item => !missing.has(item.src)).map((item,index) => <img key={item.src} className={'featured-floater'+(item.front ? ' is-front' : '')} src={item.src} alt=""
      onError={() => onMissing(item.src)}
      style={{left:item.x+'%',top:item.y+'%',width:item.size+'%','--r':item.rotate+'deg','--depth':item.depth,animationDelay:index*90+'ms'} as CSSProperties}/>)}
    <img className="featured-photo" src={slide.photo} alt={slide.label} width={1000} height={1000}/>
  </div>;
}
