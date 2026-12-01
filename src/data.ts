import {useCallback,useEffect,useRef,useState} from 'react';
import {db, initialBusiness, type Business, type Category, type Product} from './model';

export function useCatalog(refreshWhileVisible = false) {
  const [business,setBusiness] = useState<Business>(initialBusiness);
  const [categories,setCategories] = useState<Category[]>([]);
  const [products,setProducts] = useState<Product[]>([]);
  const [loading,setLoading] = useState(Boolean(db));
  const [error,setError] = useState('');
  const [popular,setPopular] = useState<ReadonlySet<string>>(new Set());
  const request = useRef(0);
  const refresh = useCallback(async () => {
    if (!db) return;
    const version = ++request.current;
    const [settings,groups,items] = await Promise.all([
      db.from('business').select('*').single(),
      db.from('categories').select('*').order('name'),
      db.from('products').select('*').order('name'),
    ]);
    if (version !== request.current) return;
    const problem = settings.error || groups.error || items.error;
    setError(problem?.message ?? '');
    if (settings.data) setBusiness(settings.data);
    if (groups.data) setCategories(groups.data);
    if (items.data) setProducts(items.data);
    setLoading(false);
  },[]);
  useEffect(() => {
    // Best sellers for the "Más pedido" badge; optional until its migration is applied.
    void db?.rpc('popular_products').then(({data}) => {
      if (Array.isArray(data)) setPopular(new Set(data.map((row:{product_id:string}) => row.product_id)));
    });
  },[]);
  useEffect(() => {
    void refresh();
    const channel = db?.channel('menu')
      .on('postgres_changes',{event:'*',schema:'public',table:'categories'},refresh)
      .on('postgres_changes',{event:'*',schema:'public',table:'products'},refresh)
      .on('postgres_changes',{event:'*',schema:'public',table:'business'},refresh)
      .subscribe();
    window.addEventListener('online',refresh);
    const refreshVisible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) void refresh();
    };
    const timer = db && refreshWhileVisible ? window.setInterval(refreshVisible,20000) : undefined;
    if (timer !== undefined) document.addEventListener('visibilitychange',refreshVisible);
    return () => {
      request.current++;
      if (timer !== undefined) {
        window.clearInterval(timer);
        document.removeEventListener('visibilitychange',refreshVisible);
      }
      if (channel) void db?.removeChannel(channel);
      window.removeEventListener('online',refresh);
    };
  },[refresh,refreshWhileVisible]);
  return {business,categories,products,loading,error,refresh,popular};
}
export type Catalog = ReturnType<typeof useCatalog>;

export function useOnline() {
  const [online,setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online',update);
    window.addEventListener('offline',update);
    return () => {
      window.removeEventListener('online',update);
      window.removeEventListener('offline',update);
    };
  },[]);
  return online;
}

// Current time, refreshed every minute, for opening-hours displays.
export function useNow() {
  const [now,setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()),30000);
    return () => window.clearInterval(timer);
  },[]);
  return now;
}
