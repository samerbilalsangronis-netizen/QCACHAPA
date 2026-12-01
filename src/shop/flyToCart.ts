// Sends a small copy of the product photo from the sheet to the basket button,
// then bumps the basket. Purely decorative: skipped for reduced motion.
export const flightMs = 620;

export function flyToCart(source:Element|null, photo:string|null|undefined) {
  if (!source || !photo || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const from = source.getBoundingClientRect();
  // Wait two frames so a basket bar rendered by this addition exists to aim at.
  requestAnimationFrame(() => requestAnimationFrame(() => launch(from,photo)));
}

function launch(from:DOMRect, photo:string) {
  const visible = (element:HTMLElement) => {
    const box = element.getBoundingClientRect();
    // offsetParent is null for fixed elements such as the basket bar, so check the box itself.
    return box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < innerHeight;
  };
  const target = [...document.querySelectorAll<HTMLElement>('.floating-basket, .portal-cart-link')].find(visible);
  if (!target) return;
  const to = target.getBoundingClientRect();
  const size = Math.min(from.width, from.height, 160);
  const ghost = document.createElement('img');
  ghost.src = photo;
  ghost.alt = '';
  ghost.className = 'fly-to-cart';
  Object.assign(ghost.style,{width:size+'px',height:size+'px',left:from.left+from.width/2-size/2+'px',top:from.top+from.height/2-size/2+'px'});
  document.body.append(ghost);
  const dx = to.left + to.width/2 - (from.left + from.width/2);
  const dy = to.top + to.height/2 - (from.top + from.height/2);
  const flight = ghost.animate([
    {transform:'translate(0,0) scale(1)',opacity:1},
    {transform:`translate(${dx*.55}px,${dy*.35 - 60}px) scale(.55)`,opacity:1,offset:.55},
    {transform:`translate(${dx}px,${dy}px) scale(.12)`,opacity:.4},
  ],{duration:flightMs,easing:'cubic-bezier(.5,0,.3,1)'});
  flight.onfinish = flight.oncancel = () => {
    ghost.remove();
    target.classList.remove('is-bumped');
    void target.offsetWidth;
    target.classList.add('is-bumped');
  };
}
