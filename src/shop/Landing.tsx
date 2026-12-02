import {useEffect,useRef,useState,type CSSProperties,type ReactNode} from 'react';
import {money,type Business,type Category,type Product} from '../model';
import {bolivares} from './checkoutModel';
import {menuPhoto} from './featuredMenu';
import {hoursStatus,hoursText} from './hours';
import {useNow} from '../data';
import {useCurrency} from './currency';

type Order = (product:Product)=>void;

// Reveal sections as they enter the viewport. Content stays visible without
// JavaScript and for visitors who prefer reduced motion (see landing.css).
export function useReveal() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = root.current;
    if (!element || !('IntersectionObserver' in window)) return;
    element.classList.add('reveal-ready');
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-revealed');
        observer.unobserve(entry.target);
      }
    },{threshold:.14,rootMargin:'0px 0px -6% 0px'});
    element.querySelectorAll('[data-reveal]').forEach(item => observer.observe(item));
    return () => observer.disconnect();
  });
  return root;
}

function normalize(text:string) {
  return text.trim().normalize('NFD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase('es');
}

type Dish = {
  key:string; category:string; lines:[string,string]; accent:string; lead:string;
  stickers:[string,string,string]; alt:string; tone?:'green'; cta:string;
};

// Hero-style showcases for the rest of the menu, in the order they appear on scroll.
const dishes:readonly Dish[] = [
  {key:'hamburguesa',category:'Hamburguesas',lines:['La burger','más'],accent:'completa',cta:'Ver hamburguesas',
    lead:'Croqueta de res o filete de pollo, chuleta, tocineta, huevo, quesos y papas fritas. Para llegar con hambre.',
    stickers:['¡Con papas!','Tocineta','Huevo frito'],alt:'Q’ Hamburguesa con huevo, tocineta y papas fritas'},
  {key:'pabellon',category:'Almuerzos',lines:['Almuerzos','con sazón'],accent:'criolla',tone:'green',cta:'Ver almuerzos',
    lead:'Pabellón, pollo guisado, asado negro y pescado frito con sus contornos de siempre.',
    stickers:['Pabellón criollo','Tajadas','Caraotas'],alt:'Pabellón criollo con caraotas, arroz, carne mechada y tajadas'},
  {key:'patacon',category:'Patacones',lines:['El patacón','que'],accent:'cruje',cta:'Ver patacones',
    lead:'Plátano verde frito, relleno de carne, pollo o cochino, jamón, quesos y salsas.',
    stickers:['Plátano verde','¡Mixto!','Bien relleno'],alt:'Patacón mixto relleno de carnes, jamón y quesos'},
  {key:'perro',category:'Perros calientes',lines:['El perro','bien'],accent:'cargado',tone:'green',cta:'Ver perros calientes',
    lead:'Salchicha frita, jamón, queso amarillo, ensalada rallada, salsas, pepinillos y papas fritas.',
    stickers:['Papas fritas','Queso rallado','Salsas'],alt:'Perro caliente con salsas, queso y papas fritas'},
];

function Frame({photo,alt,stickers,steam=false,priority=false}:{
  photo:string; alt:string; stickers:readonly string[]; steam?:boolean; priority?:boolean;
}) {
  return <div className="dish-frame">
    <div className="dish-frame-photo">
      <img src={'/escaparate/'+photo+'.webp'} srcSet={'/escaparate/'+photo+'-480.webp 480w, /escaparate/'+photo+'.webp 768w'}
        sizes="(max-width: 860px) 92vw, 36rem" width={768} height={1024} alt={alt}
        loading={priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : 'auto'}/>
      {steam && <span className="steam" aria-hidden="true"><i/><i/><i/></span>}
    </div>
    <ul className="dish-stickers" aria-hidden="true">{stickers.map(label => <li key={label}>{label}</li>)}</ul>
  </div>;
}

function Headline({lines,accent,id,as:Tag='h2'}:{lines:readonly string[]; accent:string; id:string; as?:'h1'|'h2'}) {
  return <Tag id={id} className="dish-title">
    {lines.map(line => <span className="hero-line" key={line}>{line}</span>)}
    <span className="hero-line hero-accent">{accent}</span>
  </Tag>;
}

export function Hero({business,products,ordering,onMenu,onLocation,onOrder}:{
  business:Business; products:readonly Product[]; ordering:boolean; onMenu:()=>void; onLocation:()=>void; onOrder:Order;
}) {
  const currency = useCurrency(business);
  const featured = products.find(product => product.available && product.price > 0 && normalize(product.name) === 'cachapa con queso');
  const featuredPhoto = featured && menuPhoto(featured);
  const settings = business.checkout;
  const fee = Number(settings?.delivery_fee);
  const delivery = settings?.delivery_enabled && fee > 0 ? money(fee) : null;
  const rate = settings?.ves_rate ? Number(settings.ves_rate) : null;
  const now = useNow();
  const status = hoursStatus(now,business.opening_hours,business.timezone);
  const open = status?.open ?? true;
  const facts:[string,string,ReactNode][] = [
    ['Recién hecha','Del budare a tu pedido',<path key="f" d="M12 3c1 3 4 4.5 4 8a4 4 0 0 1-8 0c0-2 1-3 1-5 1 1 2 1.5 3-3Z"/>],
    [delivery ? 'Delivery '+delivery : 'Retiro en el local',delivery ? 'O retíralo en el local' : business.address ?? 'Te esperamos',
      <path key="d" d="M5 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0Zm10 0a2 2 0 1 0 4 0 2 2 0 0 0-4 0ZM7 17h8M3 7h9v8M12 10h4l3 4v3"/>],
    ['Dólares o bolívares',rate ? 'Tasa del día · '+bolivares(rate) : 'Efectivo, punto y pago móvil',
      <path key="p" d="M3 7h18v10H3zM7 12h.01M17 12h.01M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z"/>],
  ];
  return <section className="hero" aria-labelledby="hero-title">
    <div className="shell hero-layout">
      <div className="hero-copy">
        <p className={'hero-status'+(ordering && open ? ' is-open' : '')}>
          <span aria-hidden="true"/>{!ordering ? 'Pedidos en línea cerrados' : open ? 'Abierto · recibiendo pedidos' : 'Cerrado ahora'}
          {(status?.text ?? business.hours) && <small>{status?.text ?? business.hours}</small>}
        </p>
        <Headline as="h1" id="hero-title" lines={['La cachapa','que te']} accent="derrite"/>
        <p className="hero-lead">Maíz tierno dorado al budare, queso de mano que se estira y todo el sabor de Venezuela en cada mordisco.</p>
        <div className="hero-actions">
          <a className="hero-cta" href="#menu" onClick={onMenu}>
            {ordering && open ? 'Pedir ahora' : ordering && settings?.schedule_enabled ? 'Programar pedido' : 'Ver la carta'}
            <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
          </a>
          <button type="button" className="hero-ghost" aria-haspopup="dialog" onClick={onLocation}>Cómo llegar</button>
        </div>
      </div>
      <div className="hero-visual">
        <Frame photo="cachapa" alt="Cachapa dorada con queso de mano" stickers={['¡Queso de mano!','Maíz tierno','Recién hecha']} steam priority/>
        <svg className="hero-stamp" viewBox="0 0 120 120" aria-hidden="true">
          <defs><path id="hero-stamp-ring" d="M60 60m-44 0a44 44 0 1 1 88 0a44 44 0 1 1-88 0"/></defs>
          <circle cx="60" cy="60" r="58"/>
          <text><textPath href="#hero-stamp-ring">HECHA AL BUDARE ✺ MAÍZ 100% TIERNO ✺</textPath></text>
          <g className="hero-stamp-corn" transform="translate(60 60)">
            <ellipse rx="9" ry="17"/>
            <path d="M-9 4c-8-2-12-10-11-18 6 3 9 8 11 13M9 4c8-2 12-10 11-18-6 3-9 8-11 13"/>
          </g>
        </svg>
        {featured && <div className="hero-order-card">
          {featuredPhoto && <img src={featuredPhoto} alt="" width={64} height={64}/>}
          <span><small>La clásica</small><strong>{featured.name}</strong><b>{currency.format(featured.price)}</b></span>
          {ordering && <button type="button" onClick={() => onOrder(featured)} aria-label={'Agregar '+featured.name}>
            <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M12 5v14M5 12h14"/></svg>
          </button>}
        </div>}
      </div>
    </div>
    <ul className="shell hero-facts" aria-label="Datos del servicio">
      {facts.map(([title,detail,icon]) => <li key={title}>
        <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{icon}</svg>
        <span><strong>{title}</strong><small>{detail}</small></span>
      </li>)}
    </ul>
  </section>;
}

export function DishShowcase({business,products,categories,onBrowse}:{
  business:Business; products:readonly Product[]; categories:readonly Category[]; onBrowse:(categoryId:string)=>void;
}) {
  const currency = useCurrency(business);
  return <div className="dish-showcase">
    {dishes.map((dish,index) => {
      const category = categories.find(item => normalize(item.name) === normalize(dish.category));
      const prices = category ? products.filter(item => item.available && item.price > 0 && item.category_id === category.id).map(item => item.price) : [];
      const from = prices.length ? Math.min(...prices) : null;
      return <section key={dish.key} className={'dish-show'+(index % 2 ? ' is-flipped' : '')+(dish.tone ? ' tone-'+dish.tone : '')}
        aria-labelledby={'dish-'+dish.key}>
        <div className="shell dish-show-layout">
          <div className="dish-show-copy" data-reveal="">
            <p className="dish-show-kicker">{dish.category}{from !== null && <span>Desde {currency.format(from)}</span>}</p>
            <Headline id={'dish-'+dish.key} lines={dish.lines} accent={dish.accent}/>
            <p className="hero-lead">{dish.lead}</p>
            <div className="hero-actions">
              <a className="hero-cta" href="#menu" onClick={() => {if (category) onBrowse(category.id);}}>
                {dish.cta}
                <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
              </a>
            </div>
          </div>
          <div className="dish-show-media" data-reveal="">
            <Frame photo={dish.key} alt={dish.alt} stickers={dish.stickers} steam={dish.key !== 'perro'}/>
          </div>
        </div>
      </section>;
    })}
  </div>;
}

const ribbon = ['Cachapas','Almuerzos','Q’ Hamburguesa','Arepas de maíz','Patacones','Perros calientes','Tequeños','Merengadas'];

export function Ribbons() {
  const words = (key:string) => [...ribbon,...ribbon].map((word,index) => <span key={key+index}>{word}<i aria-hidden="true">✺</i></span>);
  return <div className="ribbons" aria-hidden="true">
    <div className="ribbon ribbon-back"><div>{words('b')}</div></div>
    <div className="ribbon ribbon-front"><div>{words('f')}</div></div>
  </div>;
}

export function Signature({business,products,categories,ordering,onOrder}:{
  business:Business; products:readonly Product[]; categories:readonly Category[]; ordering:boolean; onOrder:Order;
}) {
  const currency = useCurrency(business);
  const authorIds = new Set(categories.filter(category => normalize(category.name).includes('de autor')).map(category => category.id));
  const cachapaIds = new Set(categories.filter(category => normalize(category.name).startsWith('cachapa')).map(category => category.id));
  const available = products.filter(product => product.available && product.price > 0);
  const picks = [...available.filter(product => authorIds.has(product.category_id)),
    ...available.filter(product => cachapaIds.has(product.category_id) && !authorIds.has(product.category_id))].slice(0,6);
  if (!picks.length) return null;
  return <section className="signature" aria-labelledby="signature-title">
    <div className="shell">
      <header className="landing-head" data-reveal="">
        <p className="landing-kicker">Las consentidas de la casa</p>
        <h2 id="signature-title">Cachapas <em>de autor</em></h2>
        <p>Recetas propias que no vas a encontrar en otro lado. Elige la tuya y personalízala a tu gusto.</p>
      </header>
      <ul className="signature-list">
        {picks.map((product,index) => {
          const photo = menuPhoto(product);
          return <li key={product.id} data-reveal="" style={{'--delay':index*70+'ms'} as CSSProperties}>
            <article className="signature-card">
              <div className="signature-plate">{photo && <img src={photo} alt="" loading="lazy" width={411} height={405}/>}</div>
              <h3>{product.name}</h3>
              <p>{product.description}</p>
              <footer>
                <strong>{currency.format(product.price)}</strong>
                {ordering ? <button type="button" onClick={() => onOrder(product)} aria-label={'Agregar '+product.name}>
                  <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M12 5v14M5 12h14"/></svg>
                </button> : <a href="#menu" aria-label={'Ver '+product.name+' en la carta'}>Ver</a>}
              </footer>
            </article>
          </li>;
        })}
      </ul>
    </div>
  </section>;
}

export function Budare() {
  const points = [
    ['01','Hecha al momento','Cada cachapa se dora en el budare cuando haces tu pedido.'],
    ['02','Quesos de verdad','Queso de mano, guayanés y queso frito: los quesos venezolanos de siempre.'],
    ['03','Como tú quieras','Delivery, retiro o en tu mesa. Paga en dólares, bolívares o pago móvil.'],
  ];
  return <section className="budare" aria-labelledby="budare-title">
    <div className="shell budare-layout">
      <figure className="budare-photo" data-reveal="">
        <img src="/cocina-personal.webp" alt="Una cachapa dorándose en el budare de nuestra cocina" loading="lazy"/>
        <figcaption>Así se hace</figcaption>
      </figure>
      <div className="budare-copy">
        <header className="landing-head" data-reveal="">
          <p className="landing-kicker">¿Por qué Q’Cachapas?</p>
          <h2 id="budare-title">Del budare <em>a tu mesa</em></h2>
        </header>
        <ol>
          {points.map(([number,title,text],index) => <li key={number} data-reveal="" style={{'--delay':index*90+'ms'} as CSSProperties}>
            <span aria-hidden="true">{number}</span><div><h3>{title}</h3><p>{text}</p></div>
          </li>)}
        </ol>
      </div>
    </div>
  </section>;
}

export function Closing({business,ordering,onMenu,onLocation}:{business:Business; ordering:boolean; onMenu:()=>void; onLocation:()=>void}) {
  const hours = hoursText(business);
  const whatsapp = business.whatsapp?.replace(/\D/g,'');
  return <section className="closing" aria-labelledby="closing-title">
    <div className="shell closing-layout" data-reveal="">
      <div>
        <h2 id="closing-title">¿Antojo de <em>cachapa</em>?</h2>
        <p>{ordering ? 'Pídela ahora y te avisamos cuando esté lista.' : 'Revisa la carta y visítanos en el local.'}</p>
      </div>
      <div className="closing-actions">
        <a className="hero-cta" href="#menu" onClick={onMenu}>{ordering ? 'Hacer mi pedido' : 'Ver la carta'}</a>
        {whatsapp && <a className="closing-whatsapp" href={'https://wa.me/'+whatsapp} target="_blank" rel="noopener noreferrer">Escríbenos por WhatsApp</a>}
      </div>
      {(business.address || hours) && <dl className="closing-info">
        {business.address && <div><dt>Dónde</dt><dd><button type="button" aria-haspopup="dialog" onClick={onLocation}>{business.address}</button></dd></div>}
        {hours && <div><dt>Horario</dt><dd>{hours}</dd></div>}
      </dl>}
    </div>
  </section>;
}

export function WhatsAppButton({business}:{business:Business}) {
  const whatsapp = business.whatsapp?.replace(/\D/g,'');
  const [shown,setShown] = useState(false);
  useEffect(() => {
    // Appear once the hero (and its own call to action) has scrolled away.
    const update = () => setShown(scrollY > innerHeight * .6);
    update();
    addEventListener('scroll',update,{passive:true});
    return () => removeEventListener('scroll',update);
  },[]);
  if (!whatsapp || !shown) return null;
  return <a className="whatsapp-float" href={'https://wa.me/'+whatsapp} target="_blank" rel="noopener noreferrer" aria-label="Escríbenos por WhatsApp">
    <svg aria-hidden="true" viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.3 2.2 2.2 0 0 0 .1-1.3c0-.1-.2-.2-.4-.3Z"/></svg>
  </a>;
}

// Christmas runs from December 1 to January 6; outside it the section keeps a neutral tone.
function christmasSeason(date:Date, zone:string) {
  const [month,day] = new Intl.DateTimeFormat('en-CA',{timeZone:zone,month:'numeric',day:'numeric'}).format(date).split(/\D+/).map(Number);
  return month === 12 || (month === 1 && day <= 6);
}

const flakes = Array.from({length:36},(_,index) => ({
  left:(index*37)%100, size:3+(index*7)%6, delay:-((index*1.7)%14), duration:9+(index*3)%8, drift:((index%5)-2)*14,
}));

export function Facade({business,onLocation}:{business:Business; onLocation:()=>void}) {
  const christmas = christmasSeason(new Date(),business.timezone);
  const hours = hoursText(business);
  return <section className={'facade'+(christmas ? ' is-christmas' : '')} aria-labelledby="facade-title">
    <img className="facade-backdrop" src="/fachada/navidad.webp" alt="" aria-hidden="true" loading="lazy"/>
    {christmas && <>
      <div className="facade-lights" aria-hidden="true">{Array.from({length:28},(_,index) => <i key={index}/>)}</div>
      <div className="facade-snow" aria-hidden="true">{flakes.map((flake,index) => <i key={index} style={{
        left:flake.left+'%',width:flake.size,height:flake.size,animationDelay:flake.delay+'s',animationDuration:flake.duration+'s','--drift':flake.drift+'px',
      } as CSSProperties}/>)}</div>
    </>}
    <div className="shell facade-layout">
      <figure className="facade-postcard" data-reveal="">
        <div className="facade-photo"><img src="/fachada/navidad.webp" width={468} height={623} loading="lazy"
          alt="Fachada de Q’Cachapas decorada para Navidad, con bastones de caramelo y un muñeco de jengibre"/></div>
        <figcaption>{christmas ? '¡Feliz Navidad desde nuestra casa!' : 'Nuestra casa'}</figcaption>
      </figure>
      <div className="facade-copy" data-reveal="">
        <p className="landing-kicker">{christmas ? 'Navidad en Q’Cachapas' : 'Visítanos'}</p>
        <h2 id="facade-title">La casa que <em>todo el pueblo</em> conoce</h2>
        <p>{christmas
          ? 'En cada fecha especial nos vestimos de fiesta, y esta Navidad la casa se llenó de bastones de caramelo, luces y jengibre. Ven a tomarte la foto y quédate a comer.'
          : 'En cada fecha especial nos vestimos de fiesta. Ven a conocernos y quédate a comer.'}</p>
        <dl className="facade-info">
          {business.address && <div><dt>Dónde</dt><dd>{business.address}</dd></div>}
          {hours && <div><dt>Horario</dt><dd>{hours}</dd></div>}
        </dl>
        <button type="button" className="hero-cta" aria-haspopup="dialog" onClick={onLocation}>Cómo llegar
          <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
        </button>
      </div>
    </div>
  </section>;
}
