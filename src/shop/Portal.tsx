import {useEffect,useRef,useState} from 'react';
import {Store,type StoreActions} from '../Store';
import Brand from '../Brand';
import {useCatalog} from '../data';
import {Budare,Closing,DishShowcase,Hero,Ribbons,Signature,WhatsAppButton,useReveal} from './Landing';
import VisitorDialogs,{type VisitorSection} from './VisitorDialogs';
import {Lights,christmasSeason} from './Christmas';
import Featured from './Featured';
import './landing.css';
import './carta.css';

export default function Portal() {
  const catalog = useCatalog(true);
  const {business,categories,products} = catalog;
  const ordering = business.accepting_orders && !catalog.loading && !catalog.error;
  const cartDialog = useRef<HTMLDialogElement>(null);
  const store = useRef<StoreActions>(null);
  const [visitor,setVisitor] = useState<VisitorSection|null>(null);
  const reveal = useReveal();
  const christmas = christmasSeason(new Date(),business.timezone);
  const [scrolled,setScrolled] = useState(false);
  useEffect(() => {
    const update = () => setScrolled(scrollY > 40);
    update();
    addEventListener('scroll',update,{passive:true});
    return () => removeEventListener('scroll',update);
  },[]);
  const cachapas = categories.find(category => category.name.trim().toLocaleLowerCase('es').startsWith('cachapa'));
  const showCachapas = () => {if (cachapas) store.current?.browseCategory(cachapas.id);};
  const showLocation = () => setVisitor('location');

  return <div className={'portal'+(christmas ? ' is-christmas' : '')} ref={reveal}>
    <a className="portal-skip" href="#menu">Saltar al menú</a>
    <header className={'portal-header storefront-header'+(scrolled ? ' is-scrolled' : '')}>
      <div className="shell masthead">
        <Brand business={business}/>
        <nav aria-label="Navegación principal">
          <a href="#menu">Menú</a>
          <button type="button" aria-haspopup="dialog" onClick={showLocation}>Ubicación</button>
          <button type="button" className="storefront-reserve" aria-haspopup="dialog" onClick={() => setVisitor('reserve')}>Reserva</button>
        </nav>
        <button type="button" className="portal-cart-link" aria-haspopup="dialog" onClick={() => cartDialog.current?.showModal()}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 8h16l1 13H3L4 8Z"/><path d="M8 10V6a4 4 0 0 1 8 0v4"/>
          </svg>
          <span>Pedido</span>
        </button>
      </div>
    </header>
    <main>
      <Hero business={business} products={products} ordering={ordering} christmas={christmas} onMenu={showCachapas} onLocation={showLocation}
        onOrder={product => store.current?.orderFeatured(product)}/>
      <Ribbons/>
      {christmas && <Lights count={30} className="section-lights"/>}
      <Featured business={business} products={products} ordering={ordering} onOrder={product => store.current?.orderFeatured(product)}/>
      <Signature business={business} products={products} categories={categories} ordering={ordering} onOrder={product => store.current?.orderFeatured(product)}/>
      <DishShowcase business={business} products={products} categories={categories} onBrowse={id => store.current?.browseCategory(id)}/>
      <Budare/>
      <Store catalog={catalog} cartDialog={cartDialog} actionsRef={store}/>
      <Closing business={business} ordering={ordering} onMenu={showCachapas} onLocation={showLocation}/>
    </main>
    <footer id="contacto" className="footer">
      <div className="shell portal-footer">
        <Brand business={business}/>
        <p>{business.slogan}</p>
        <a href="/personal/">Acceso del personal</a>
      </div>
    </footer>
    <WhatsAppButton business={business}/>
    {visitor && <VisitorDialogs key={visitor} section={visitor} business={business} onClose={() => setVisitor(null)}/>}
  </div>;
}
