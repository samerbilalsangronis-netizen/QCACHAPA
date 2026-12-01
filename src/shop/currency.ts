import {useEffect,useState} from 'react';
import {money,readStored,saveStored,type Business} from '../model';
import {bolivares} from './checkoutModel';

export type Currency = 'USD'|'VES';
const key = 'qc-currency';
const event = 'qc-currency-change';

// The visitor's preferred display currency, shared by every price on the page.
// Orders are always priced in USD; bolívares are shown at the day's rate.
export function useCurrency(business:Business) {
  const rate = business.checkout?.ves_rate ? Number(business.checkout.ves_rate) : null;
  const [currency,setCurrency] = useState<Currency>(() => readStored<Currency>(key,'USD'));
  useEffect(() => {
    const sync = () => setCurrency(readStored<Currency>(key,'USD'));
    window.addEventListener(event,sync);
    return () => window.removeEventListener(event,sync);
  },[]);
  const active:Currency = rate && currency === 'VES' ? 'VES' : 'USD';
  return {
    currency:active,
    rate,
    format:(amount:number) => active === 'VES' && rate ? bolivares(amount*rate) : money(amount),
    choose(next:Currency) {
      saveStored(key,next);
      window.dispatchEvent(new Event(event));
    },
  };
}
export type CurrencyDisplay = ReturnType<typeof useCurrency>;

export const tagLabels:Record<string,string> = {
  nuevo:'Nuevo', picante:'Picante', recomendado:'Recomendado', vegetariano:'Vegetariano',
};
