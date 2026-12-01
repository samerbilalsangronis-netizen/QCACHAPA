import {after,before,test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

const db = new PGlite();
const admin = '77fa6c1a-1283-436b-ab70-f87fd51b7e15';
const cashier = '77fa6c1a-1283-436b-ab70-f87fd51b7e16';
const kitchen = '77fa6c1a-1283-436b-ab70-f87fd51b7e17';
const secondAdmin = '77fa6c1a-1283-436b-ab70-f87fd51b7e18';
const group = 'd5ce2fa7-259d-49da-af8b-31df7784648d';
const product = 'd5ce2fa7-259d-49da-af8b-31df7784648e';

before(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
    grant usage on schema auth to authenticated, anon;
    create schema storage;
    create table storage.buckets (
      id text primary key, name text not null, public boolean not null,
      file_size_limit bigint, allowed_mime_types text[]
    );
    create table storage.objects (
      bucket_id text not null references storage.buckets(id),
      name text not null, owner_id text default auth.uid()::text, primary key (bucket_id,name)
    );
    create function storage.foldername(text) returns text[] language sql immutable as
      'select (string_to_array($1, ''/''))[1:cardinality(string_to_array($1, ''/''))-1]';
    grant usage on schema storage to anon, authenticated;
    grant select, insert, delete on storage.objects to authenticated;
    alter table storage.objects enable row level security;
    create publication supabase_realtime;
  `);
  for (const file of ['202611250001_core.sql','202611250002_reports.sql','202611250003_catalog_images.sql','202611250004_menu_starters.sql','202611250005_product_options.sql','202611260001_table_service.sql','202611280001_web_checkout.sql','202612010001_web_order_guard.sql','202612020001_option_groups.sql','202612020002_opening_hours.sql','202612020003_menu_display.sql','202612020004_dashboard.sql','202612030001_counter.sql','202612030002_organizer_reminders.sql']) {
    await db.exec(await readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
  }
  for (const [id,role] of [[admin,'admin'],[cashier,'cashier'],[kitchen,'kitchen'],[secondAdmin,'admin']]) {
    await db.query('insert into auth.users values($1)',[id]);
    await db.query('insert into staff(id,role) values($1,$2)',[id,role]);
  }
  await db.query('insert into categories(id,name) values($1,$2)',[group,'Categoría de prueba']);
  await db.query('insert into products(id,category_id,name,price) values($1,$2,$3,5.55)',[product,group,'Producto de prueba']);
});
after(() => db.close());

async function acting(user) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user || '']);
  await db.exec(user ? 'set role authenticated' : 'set role anon');
}
async function value(query,params = []) {
  return (await db.query(query,params)).rows[0]?.value;
}
const randomPhone = () => '0414'+String(Math.floor(Math.random()*1e7)).padStart(7,'0');
function place(key,source='web',expectedPrice=5.55,phone=randomPhone()) {
  const lines = JSON.stringify([{product_id:product,quantity:2,expected_price:expectedPrice,notes:'Sin mantequilla'}]);
  if (source === 'web') {
    return value("select place_web_order($1,'pickup','Cliente de prueba',$2,null,'Sin cubiertos',$3,$4) value",
      [key,phone,lines,JSON.stringify({payment:'cash',cash_currency:'USD',expected_fee:0})]);
  }
  return value("select place_order($1,$2,'pickup','Cliente de prueba',null,null,'Sin cubiertos',$3) value",[key,source,lines]);
}

test('pedido público, caja, cocina, cobro y cierre con permisos e idempotencia', async () => {
  const key = crypto.randomUUID();
  await acting(null);
  await assert.rejects(place(key),/cerrados/);
  await assert.rejects(db.query('select * from orders'),/permission denied/);
  await assert.rejects(place(key,'pos'),/permission denied/);
  await acting(admin);
  await db.exec('update business set accepting_orders = true');
  await acting(null);
  await assert.rejects(place(key,'web',1),/Cambió el precio/);
  const placed = await place(key,'web',5.55,'04140000001');
  assert.equal(placed.total,11.1);
  assert.deepEqual(await place(key,'web',5.55,'04140000001'),placed);
  assert.equal(await value('select track_order($1) value',[crypto.randomUUID()]),null);
  assert.equal((await value('select track_order($1) value',[placed.tracking_key])).status,'received');

  await acting(cashier);
  const order = await value('select id value from orders where number = $1',[placed.number]);
  await assert.rejects(place(crypto.randomUUID(),'pos'),/Abre un turno/);
  assert.equal((await db.query('update products set price = 1 where id = $1',[product])).affectedRows,0);
  await assert.rejects(db.query("select sales_summary('2000-01-01','2100-01-01')"),/Sin permiso/);
  await db.query("select change_shift('open',20)");
  await db.query("select move_order($1,'confirmed')",[order]);
  await assert.rejects(db.query("select move_order($1,'ready')",[order]),/no permitido/);
  await acting(kitchen);
  assert.equal(await value('select count(*) value from orders'),0);
  const ticket = await value('select to_jsonb(kitchen_tickets) value from kitchen_tickets where id=$1',[order]);
  assert.equal(ticket.lines[0].notes,'Sin mantequilla');
  assert.equal('customer' in ticket,false);
  assert.equal('total' in ticket,false);
  await db.query("select move_order($1,'preparing')",[order]);
  await db.query("select prepare_line($1,$2,true)",[order,ticket.lines[0].id]);
  assert.equal(await value("select lines->0->'prepared' value from kitchen_tickets where id=$1",[order]),true);
  await db.query("select move_order($1,'ready')",[order]);
  await assert.rejects(db.query("select move_order($1,'delivered')",[order]),/no permitido/);
  await acting(null);
  assert.equal((await value('select track_order($1) value',[placed.tracking_key])).status,'ready');

  await acting(cashier);
  await db.query("select move_order($1,'delivered')",[order]);
  assert.equal(await value('select status value from orders where id=$1',[order]),'delivered');
  await db.query("select record_payment($1,'cash')",[order]);
  await assert.rejects(db.query("select record_payment($1,'cash')",[order]),/ya fue cobrado/);
  await db.exec('reset role');
  await db.exec("update shifts set opened_at = now() - interval '2 days'");
  await acting(cashier);
  await db.query("select change_shift('close',31.10)");
  assert.equal(Number(await value('select expected_cash value from shifts')),31.1);
  assert.equal(Number(await value('select counted_cash value from shifts')),31.1);
  await acting(admin);
  const summary = await value("select sales_summary('2000-01-01','2100-01-01') value");
  assert.equal(summary.sales,11.1);
  assert.equal(summary.finished,1);
  assert.equal((await db.query('select status from order_events where order_id=$1 order by id',[order])).rows.length,5);
});

test('anulación conserva motivo; los apuntes privados se aíslan por autor', async () => {
  await acting(null);
  const placed = await place(crypto.randomUUID());
  await acting(admin);
  const order = await value('select id value from orders where number=$1',[placed.number]);
  await db.query("select move_order($1,'cancelled','Solicitud del cliente')",[order]);
  assert.equal(await value("select reason value from order_events where order_id=$1 and status='cancelled'",[order]),'Solicitud del cliente');
  await db.exec(`
    insert into organizer(kind,title) values('note','Privado');
    insert into organizer(kind,title,private) values('task','Compartido',false);
    insert into organizer(kind,title,due_on) values('event','Agenda','2026-11-25');
    insert into organizer(kind,title) values('incident','Incidencia');
  `);
  assert.equal(await value("select due_on::text value from organizer where kind='event'"),'2026-11-25');
  assert.equal(await value("select title value from organizer where kind='incident'"),'Incidencia');
  await acting(secondAdmin);
  assert.deepEqual((await db.query('select title from organizer')).rows,[{title:'Compartido'}]);
  assert.equal((await db.exec("update organizer set status='completed'"))[0].affectedRows,0);
  await acting(kitchen);
  assert.equal(await value('select count(*) value from organizer'),0);
});

test('el consolidado agrega más de mil cobros en la base de datos', async () => {
  await db.exec('reset role');
  const shift = await value('select id value from shifts where cashier=$1',[cashier]);
  await db.query(`
    with inserted as (
      insert into orders(request_key,source,mode,customer,status,total)
        select gen_random_uuid(),'web','pickup','Prueba de volumen','delivered',2.25 from generate_series(1,1001)
        returning id,total
    )
    insert into payments(order_id,shift_id,method,amount,actor)
      select id,$1,'transfer',total,$2 from inserted
  `,[shift,cashier]);
  await acting(admin);
  const summary = await value("select sales_summary('2000-01-01','2100-01-01') value");
  assert.equal(summary.paid,1002);
  assert.equal(summary.methods.transfer,2252.25);
});

test('solo administración modifica el menú y los agotados se ven en la tienda sin poder pedirse', async () => {
  await acting(admin);
  const category = await value("insert into categories(name) values ('Categoría de menú') returning id value");
  const item = await value("insert into products(category_id,name,price) values ($1,'Producto editable',6) returning id value",[category]);
  await assert.rejects(db.query('delete from categories where id=$1',[category]),{code:'23503'});
  await db.query("update categories set name='Categoría renombrada' where id=$1",[category]);
  await db.query("update products set name='Producto renombrado',price=7,available=false where id=$1",[item]);

  await acting(cashier);
  assert.equal(await value('select available value from products where id=$1',[item]),false);
  assert.equal((await db.query('update products set available=true where id=$1',[item])).affectedRows,0);
  await acting(null);
  assert.equal(await value('select available value from products where id=$1',[item]),false);
  assert.equal(await value('select name value from categories where id=$1',[category]),'Categoría renombrada');
  await acting(admin);
  await db.query('update products set listed=false where id=$1',[item]);
  await acting(null);
  assert.equal(await value('select id value from products where id=$1',[item]),undefined);

  await acting(admin);
  await db.query('update products set available=true, listed=true where id=$1',[item]);
  const empty = await value("insert into categories(name) values ('Categoría vacía') returning id value");
  assert.equal(await value('delete from categories where id=$1 returning id value',[empty]),empty);
  await acting(null);
  assert.equal(await value('select name value from products where id=$1',[item]),'Producto renombrado');
});

test('Storage autoriza imágenes de administradores y protege archivos de otras sesiones', async () => {
  await db.exec('reset role');
  const bucket = await value("select to_jsonb(buckets) value from storage.buckets where id='qcachapa-images'");
  assert.equal(bucket.public,true);
  assert.equal(Number(bucket.file_size_limit),5242880);
  assert.deepEqual(bucket.allowed_mime_types,['image/jpeg','image/png','image/webp','image/avif']);
  const upload = (id) => db.query("insert into storage.objects(bucket_id,name) values ('qcachapa-images',$1)",[id+'/foto.png']);
  await acting(cashier);
  await assert.rejects(upload(cashier),{code:'42501'});
  await acting(admin);
  await assert.rejects(upload(secondAdmin),{code:'42501'});
  await upload(admin);
  await acting(secondAdmin);
  assert.equal((await db.query("delete from storage.objects where name=$1",[admin+'/foto.png'])).affectedRows,0);
  await acting(admin);
  assert.equal((await db.query("delete from storage.objects where name=$1",[admin+'/foto.png'])).affectedRows,1);
});

test('los platos iniciales quedan como borradores editables del menú', async () => {
  await acting(admin);
  const rows = (await db.query(`
    select products.name, products.price, products.available
    from products join categories on categories.id = products.category_id
    where categories.name in ('Almuerzos','Cachapas','Hamburguesas','Perros calientes')
  `)).rows;
  assert.equal(rows.length,7);
  assert.ok(rows.every(product => !product.available && Number(product.price) === 0));
  await acting(null);
  assert.equal(await value("select count(*) value from products where name='Pabellón criollo'"),0);
});

test('el servidor valida opciones, calcula recargos y conserva el pedido histórico', async () => {
  const choices = [
    {id:'queso',label:'Queso',kind:'extra',price:1.25},
    {id:'tomate',label:'Tomate',kind:'remove',price:0},
  ];
  await acting(admin);
  await db.query('update products set options=$1 where id=$2',[JSON.stringify(choices),product]);
  await assert.rejects(db.query('update products set options=$1 where id=$2',
    [JSON.stringify([{...choices[1],price:4}]),product]),{code:'23514'});
  await db.query("select change_shift('open',0)");
  const placeConfigured = (ids,price) =>
    value("select place_order($1,'pos','pickup','Ensayo',null,null,null,$2) value",
      [crypto.randomUUID(),JSON.stringify([{product_id:product,quantity:2,notes:'Bien cocido',expected_price:price,option_ids:ids}])]);
  await assert.rejects(placeConfigured(['inventada'],5.55),/opciones del producto cambiaron/);
  await assert.rejects(placeConfigured(['queso','queso'],6.8),/opciones del producto cambiaron/);
  await assert.rejects(placeConfigured(['queso','tomate'],5.55),/Cambió el precio/);
  const sale = await placeConfigured(['queso','tomate'],6.8);
  assert.equal(sale.total,13.6);
  const order = await value('select id value from orders where number=$1',[sale.number]);
  await db.query("update products set options='[]' where id=$1",[product]);
  assert.deepEqual(await value('select options value from order_lines where order_id=$1',[order]),choices);
  assert.equal(await value('select notes value from order_lines where order_id=$1',[order]),'Extra: Queso, Sin Tomate\nBien cocido');
  // Counter orders reach the kitchen without a separate confirmation.
  assert.equal(await value('select status value from orders where id=$1',[order]),'confirmed');
  await acting(kitchen);
  assert.equal(await value("select lines->0->>'notes' value from kitchen_tickets where id=$1",[order]),'Extra: Queso, Sin Tomate\nBien cocido');
});

test('tres mozos llevan cuentas separadas y cocina recibe cada comanda sin intervención de caja', async () => {
  const waiters = Array.from({length:3},() => crypto.randomUUID());
  const tables = [];
  const sessions = [];
  const orderIds = [];
  await db.exec('reset role');
  for (const id of waiters) {
    await db.query('insert into auth.users values($1)',[id]);
    await db.query("insert into staff(id,role) values($1,'waiter')",[id]);
  }
  await acting(admin);
  for (let i=1;i<=3;i++) tables.push(await value('insert into dining_tables(name) values($1) returning id value',['Mesa '+i]));
  const open = table => value('select open_table_session($1) value',[table]);
  const overview = () => value('select table_service_overview() value');
  const submit = (session,key=crypto.randomUUID()) => value(
    "select place_order($1,'floor','table',null,null,$2,null,$3) value",
    [key,session,JSON.stringify([{product_id:product,quantity:1,expected_price:5.55,notes:'Sin ensalada'}])],
  );
  for (const [index,waiter] of waiters.entries()) {
    await acting(waiter);
    assert.equal((await overview()).length,3);
    if (index) await assert.rejects(open(tables[0]),/ya abrió/);
    sessions[index] = await open(tables[index]);
    assert.equal(await open(tables[index]),sessions[index]);
    const key = crypto.randomUUID();
    const order = await submit(sessions[index],key);
    assert.deepEqual(await submit(sessions[index],key),order);
    assert.equal(order.total,5.55);
    const view = await overview();
    assert.equal(view.filter(table => table.session).length,1);
    assert.equal(view[index].session.orders[0].status,'confirmed');
    if (index) await assert.rejects(submit(sessions[0]),/Sin permiso sobre esta cuenta/);
    await assert.rejects(db.query("select close_table_session($1,'cash')",[sessions[index]]),/Sin permiso/);
    orderIds[index] = view[index].session.orders[0].id;
  }
  await acting(admin);
  assert.equal((await overview()).filter(table => table.session).length,3);
  await assert.rejects(db.query("select close_table_session($1,'cash')",[sessions[0]]),/comandas pendientes/);

  await acting(kitchen);
  assert.equal((await db.query("select * from kitchen_tickets where source='floor'")).rows.length,3);
  assert.equal(await value("select lines->0->>'notes' value from kitchen_tickets where id=$1",[orderIds[0]]),'Sin ensalada');
  await db.query("select move_order($1,'preparing')",[orderIds[0]]);
  await db.query("select move_order($1,'ready')",[orderIds[0]]);
  await acting(cashier);
  await db.query("select move_order($1,'delivered')",[orderIds[0]]);
  await assert.rejects(db.query("select close_table_session($1,'cash')",[sessions[0]]),/Abre un turno/);
  assert.equal((await overview())[0].occupied,true);
  await db.query("select change_shift('open',0)");
  await db.query("select close_table_session($1,'cash')",[sessions[0]]);
  assert.equal(Number(await value('select amount value from payments where order_id=$1',[orderIds[0]])),5.55);
  assert.equal((await overview())[0].occupied,false);
  await acting(waiters[0]);
  await assert.rejects(submit(sessions[0]),/cuenta de esta mesa está cerrada/);
  assert.notEqual(await open(tables[0]),sessions[0]);
});

test('el menú impreso incorpora sus 23 precios y conserva los productos y ajustes existentes', async () => {
  await db.exec('reset role');
  const traditional = await value("select id value from products where name='Cachapa con queso'");
  const edited = await value(`
    insert into products(category_id,name,description,price,available,image_url)
    select id,'Chuleta ahumada','Descripción del negocio',11,false,'/foto-real.webp'
    from categories where name='Cachapas' returning id value
  `);
  const menuSql = await readFile(new URL('../supabase/migrations/202611270001_original_menu.sql',import.meta.url),'utf8');
  await db.exec(menuSql);
  await db.exec(menuSql);
  await acting(admin);
  const rows = (await db.query(`
    select p.name,p.price from products p join categories c on c.id=p.category_id
    where c.name in ('Cachapas','Cachapas de autor','Cachapas especiales','Arepas de maíz','Patacones','Hamburguesas','Perros calientes','Tequeños')
  `)).rows;
  assert.equal(rows.length,23);
  assert.deepEqual(Object.fromEntries(rows.map(({name,price}) => [name,Number(price)])),{
    'Cachapa con queso':5, 'Cachapa 4 quesos':6, 'Cachapa Media Zuliana':6, 'Cachapa Andina':6,
    'Q’ Molleja':10, 'Cachapa con chuleta ahumada':9, 'Cachapa de carne o pollo':8, 'Cachapa de cochino frito':9,
    'Cachapa mixta':10, 'Cachapa hawaiana':10, 'Cachapa Burger':8, 'Cachapa barquisimetana':7,
    'Cachapa guayanesa':7, 'Cachapa sifrina de pollo o carne':9, 'Arepa de carne o pollo':7, 'Arepa mixta':8,
    'Patacón de carne o pollo mechado':8, 'Patacón de cochino frito':8, 'Patacón mixto':10,
    'Q’ Hamburguesa':10, 'Hamburguesa Junior':7, 'Perro caliente':5, 'Tequeños (10 unidades)':5,
  });
  assert.equal(await value("select id value from products where name='Cachapa con queso'"),traditional);
  assert.equal(await value('select available value from products where id=$1',[traditional]),true);
  assert.equal(await value('select description value from products where id=$1',[edited]),'Descripción del negocio');
  assert.equal(await value('select image_url value from products where id=$1',[edited]),'/foto-real.webp');
  assert.equal(await value('select available value from products where id=$1',[edited]),false);
  assert.equal(await value("select count(*) value from products p join categories c on c.id=p.category_id where c.name='Almuerzos'"),4);
  await acting(null);
  assert.equal(Number(await value("select price value from products where name='Q’ Hamburguesa'")),10);
  // A priced product that is not available is listed as sold out.
  assert.equal(await value('select available value from products where id=$1',[edited]),false);
});

test('la segunda hoja incorpora solo bebidas y conserva los precios que ya están configurados', async () => {
  await db.exec('reset role');
  await db.exec("update products set price=2,available=true where name='Agua'");
  const menuSql = await readFile(new URL('../supabase/migrations/202611270001_original_menu.sql',import.meta.url),'utf8');
  await db.exec(menuSql);
  await acting(admin);
  const drinks = (await db.query(`
    select p.name,p.price,p.available from products p join categories c on c.id=p.category_id where c.name='Bebidas'
  `)).rows;
  assert.deepEqual(drinks.map(row => row.name).sort(),[
    'Agua','Cerveza','Jugos naturales','Malta','Merengadas','Nestea','Refrescos','Tobo de cerveza','Toddy','Vaso de sangría',
  ].sort());
  assert.equal(Number(drinks.find(row => row.name==='Agua').price),2);
  assert.ok(drinks.filter(row => row.name!=='Agua').every(row => !row.available));
  assert.equal(await value("select count(*) value from categories where lower(name)='adicionales'"),0);
  await acting(null);
  assert.equal(await value("select name value from products where name='Agua'"),'Agua');
  assert.equal(await value("select name value from products where name='Merengadas'"),undefined);
});

test('checkout valida delivery, hora y efectivo, despacha y protege datos personales', async () => {
  await db.exec("reset role; update orders set created_at=now()-interval '2 minutes' where source='web' and created_at>now()-interval '1 minute'");
  const key = crypto.randomUUID();
  const when = await value(`select to_char((now()+interval '1 hour') at time zone 'America/Caracas','YYYY-MM-DD"T"HH24:MI') value`);
  const lines = JSON.stringify([{product_id:product,quantity:2,expected_price:5.55,notes:'Sin mantequilla'}]);
  const choices = {address:'Calle 5, casa 12',landmark:'Portón negro',latitude:8.33,longitude:-71.75,
    expected_fee:2.5,schedule_local:when,payment:'cash',cash_currency:'VES',expected_rate:50,cash_amount:700};
  const submit = (details=choices, phone='0412 123 4567') => value(
    "select place_web_order($1,'delivery','Cliente web',$2,null,'Sin cubiertos',$3,$4) value",
    [key,phone,lines,JSON.stringify(details)]);
  await acting(admin);
  await db.exec(`update business set accepting_orders=true, checkout='{"delivery_enabled":false,"schedule_enabled":true,"delivery_fee":2.5,"ves_rate":50}'`);
  await acting(null);
  await assert.rejects(submit(),/delivery ya no está disponible/);
  await acting(admin);
  await db.exec("update business set checkout=jsonb_set(checkout,'{delivery_enabled}','true')");
  await acting(null);
  await assert.rejects(submit(choices,'123'),/WhatsApp válido/);
  await assert.rejects(submit({...choices,expected_fee:0}),/costo de entrega/);
  await assert.rejects(submit({...choices,expected_rate:49}),/tasa en bolívares/);
  await assert.rejects(submit({...choices,cash_amount:600}),/cubrir el total/);
  await assert.rejects(submit({...choices,schedule_local:'2001-01-01T12:00'}),/Programa el pedido/);
  await assert.rejects(submit({...choices,longitude:null}),/Ubicación inválida/);
  await assert.rejects(submit({...choices,payment:'binance'}),/método de pago disponible/);
  const order = await submit();
  assert.equal(order.total,13.6);
  assert.deepEqual(await submit(),order);
  const loadTracking = () => value('select track_order($1) value',[order.tracking_key]);
  const receipt = await loadTracking();
  assert.equal(receipt.mode,'delivery');
  assert.equal(receipt.delivery_fee,2.5);
  assert.equal(receipt.payment,'cash');
  assert.equal(receipt.paid,false);
  assert.equal(receipt.items[0].notes,'Sin mantequilla');
  assert.equal('address' in receipt || 'phone' in receipt || 'latitude' in receipt,false);
  await acting(cashier);
  const id = await value('select id value from orders where request_key=$1',[key]);
  assert.equal(await value("select checkout_details->>'address' value from orders where id=$1",[id]),choices.address);
  await assert.rejects(db.query('select dispatch_web_order($1)',[id]),/no está listo/);
  await db.query("select move_order($1,'confirmed')",[id]);
  await acting(kitchen);
  assert.equal(await value('select scheduled_at::text value from kitchen_tickets where id=$1',[id]) !== null,true);
  await db.query("select move_order($1,'preparing')",[id]);
  await db.query("select move_order($1,'ready')",[id]);
  await assert.rejects(db.query('select dispatch_web_order($1)',[id]),/Sin permiso/);
  await acting(cashier);
  await db.query('select dispatch_web_order($1)',[id]);
  assert.equal((await loadTracking()).status,'out_for_delivery');
  await db.query("select move_order($1,'delivered')",[id]);
  assert.equal((await loadTracking()).status,'delivered');
  if (!await value('select id value from shifts where closed_at is null')) await db.query("select change_shift('open',0)");
  await db.query("select record_payment($1,'cash')",[id]);
  await acting(null);
  assert.equal((await loadTracking()).paid,true);
  await acting(admin);
  await db.exec("update business set checkout=jsonb_set(checkout,'{transfer_instructions}',to_jsonb('Datos de pago originales'::text))");
  await acting(null);
  const transfer = await value("select place_web_order($1,'pickup','Cliente web','04121234567',null,null,$2,$3) value",
    [crypto.randomUUID(),lines,JSON.stringify({expected_fee:0,expected_rate:50,payment:'transfer'})]);
  await acting(admin);
  await db.exec("update business set checkout=jsonb_set(checkout,'{transfer_instructions}',to_jsonb('Datos de pago nuevos'::text))");
  await acting(null);
  const trackedTransfer = await value('select track_order($1) value',[transfer.tracking_key]);
  assert.equal(trackedTransfer.payment_instructions,'Datos de pago originales');
  assert.equal(trackedTransfer.ves_rate,50);
});

test('los pedidos web solo entran por el checkout y los límites protegen a los demás clientes', async () => {
  await db.exec("reset role; update orders set created_at=now()-interval '1 hour' where source='web'");
  await db.exec("update business set accepting_orders=true");
  const lines = JSON.stringify([{product_id:product,quantity:1,expected_price:5.55}]);
  const direct = (role) => db.query("select place_order($1,'web','pickup','Atajo',null,null,null,$2)",[crypto.randomUUID(),lines]);
  await acting(null);
  await assert.rejects(direct(),/permission denied/);
  await assert.rejects(db.query("select place_order_core($1,'web','pickup','Atajo',null,null,null,$2)",[crypto.randomUUID(),lines]),/permission denied/);
  await acting(cashier);
  await assert.rejects(direct(),/Solicitud inválida/);
  await assert.rejects(db.query("select place_order_core($1,'web','pickup','Atajo',null,null,null,$2)",[crypto.randomUUID(),lines]),/permission denied/);

  await acting(null);
  for (let i = 0; i < 3; i++) await place(crypto.randomUUID(),'web',5.55,'0412 555 0000');
  await assert.rejects(place(crypto.randomUUID(),'web',5.55,'+58 412-555-0000'),/varios pedidos con este WhatsApp/);
  assert.ok(await place(crypto.randomUUID()));

  await db.exec("reset role; update orders set created_at=now()-interval '1 hour' where source='web'");
  const fromConnection = async (ip) => {
    await db.query("select set_config('request.headers',$1,false)",[JSON.stringify({'x-forwarded-for':ip+', 10.0.0.1'})]);
    return place(crypto.randomUUID());
  };
  await acting(null);
  for (let i = 0; i < 10; i++) await fromConnection('203.0.113.7');
  await assert.rejects(fromConnection('203.0.113.7'),/desde esta conexión/);
  assert.ok(await fromConnection('198.51.100.4'));
  await db.query("select set_config('request.headers',$1,false)",[JSON.stringify({'cf-connecting-ip':'198.51.100.9','x-forwarded-for':'203.0.113.7'})]);
  assert.ok(await place(crypto.randomUUID()));
  await db.query("select set_config('request.headers','',false)");
  await db.exec('reset role');
  assert.equal(await value("select count(*)::int value from orders where source='web' and client_ip='198.51.100.9'"),1);
  assert.equal(await value("select count(*)::int value from orders where source='web' and created_at > now()-interval '1 minute' and checkout_details = '{}'::jsonb"),0);
});

test('los grupos de opciones exigen las elecciones obligatorias y respetan el máximo', async () => {
  const groups = [{id:'queso',label:'Elige tu queso',min:1,max:1},{id:'extra',label:'Adicionales',min:0,max:2}];
  const options = [
    {id:'mano',label:'Queso de mano',kind:'extra',price:0,group:'queso'},
    {id:'guayanes',label:'Guayanés',kind:'extra',price:0.5,group:'queso'},
    {id:'cochino',label:'Cochino frito',kind:'extra',price:2.5,group:'extra'},
    {id:'jamon',label:'Jamón',kind:'extra',price:1,group:'extra'},
    {id:'tocineta',label:'Tocineta',kind:'extra',price:1.5,group:'extra'},
    {id:'nata',label:'nata',kind:'remove',price:0},
  ];
  const save = (nextOptions,nextGroups) => db.query('update products set options=$1, option_groups=$2 where id=$3',
    [JSON.stringify(nextOptions),JSON.stringify(nextGroups),product]);
  await acting(admin);
  await assert.rejects(save(options,[{...groups[0],min:2,max:1}]),{code:'23514'});
  await assert.rejects(save(options,[{...groups[0],min:3,max:3}]),{code:'23514'});
  await assert.rejects(save(options,[{...groups[0],max:1.5}]),{code:'23514'});
  await assert.rejects(save([...options,{id:'huerfana',label:'Sin grupo real',kind:'extra',price:0,group:'otro'}],groups),{code:'23514'});
  await save(options,groups);
  if (!await value('select id value from shifts where closed_at is null and cashier=$1',[admin])) await db.query("select change_shift('open',0)");
  const order = (ids,price) => value("select place_order($1,'pos','pickup','Ensayo',null,null,null,$2) value",
    [crypto.randomUUID(),JSON.stringify([{product_id:product,quantity:1,expected_price:price,option_ids:ids}])]);
  await assert.rejects(order([],5.55),/Completa las opciones obligatorias/);
  await assert.rejects(order(['mano','guayanes'],6.05),/Completa las opciones obligatorias/);
  await assert.rejects(order(['mano','cochino','jamon','tocineta'],10.55),/Completa las opciones obligatorias/);
  const sale = await order(['guayanes','cochino','nata'],8.55);
  assert.equal(sale.total,8.55);
  assert.equal(await value('select l.notes value from order_lines l join orders o on o.id=l.order_id where o.number=$1',[sale.number]),
    'Elige tu queso: Guayanés, Adicionales: Cochino frito, Sin nata');
  await db.query("update products set options='[]', option_groups='[]' where id=$1",[product]);
});

test('el horario semanal decide si se pide ya o se programa, incluso pasada la medianoche', async () => {
  await db.exec("reset role; update orders set created_at=now()-interval '1 hour' where source='web'; update business set accepting_orders=true, checkout=checkout||'{\"schedule_enabled\":true}'");
  const local = (minutes) => value(`select to_char((now()+make_interval(mins=>$1)) at time zone 'America/Caracas','HH24:MI') value`,[minutes]);
  const slot = (minutes) => value(`select to_char((now()+make_interval(mins=>$1)) at time zone 'America/Caracas','YYYY-MM-DD"T"HH24:MI') value`,[minutes]);
  const week = (open,close) => JSON.stringify(Array(7).fill({open,close}));
  const setHours = (hours) => db.query('update business set opening_hours=$1',[hours]);
  await assert.rejects(setHours(JSON.stringify(Array(6).fill({open:'07:00',close:'22:00'}))),{code:'23514'});
  await assert.rejects(setHours(week('07:00','07:00')),{code:'23514'});
  await assert.rejects(setHours(week('7:00','22:00')),{code:'23514'});

  const at = (iso) => value("select business_open_at(($1::timestamp at time zone 'America/Caracas')) value",[iso]);
  await setHours(JSON.stringify([null,...Array(6).fill({open:'18:00',close:'02:00'})]));
  assert.equal(await at('2026-12-01T23:00'),true);
  assert.equal(await at('2026-12-02T01:30'),true);
  assert.equal(await at('2026-12-02T03:00'),false);
  assert.equal(await at('2026-12-01T17:59'),false);
  // 2026-12-07 is a Monday: open after Sunday's closed day, so 01:00 belongs to no window.
  assert.equal(await at('2026-12-07T01:00'),false);

  const order = async (schedule) => {
    await acting(null);
    try {
      return await value("select place_web_order($1,'pickup','Cliente',$2,null,null,$3,$4) value",[crypto.randomUUID(),randomPhone(),
        JSON.stringify([{product_id:product,quantity:1,expected_price:5.55}]),
        JSON.stringify({payment:'cash',cash_currency:'USD',expected_fee:0,...(schedule && {schedule_local:schedule})})]);
    } finally { await db.exec('reset role'); }
  };
  await setHours(week(await local(120),await local(180)));
  await assert.rejects(order(),/Estamos cerrados/);
  await assert.rejects(order(await slot(60)),/dentro de nuestro horario/);
  assert.ok(await order(await slot(150)));
  await setHours(week(await local(-60),await local(60)));
  assert.ok(await order());
  await setHours('[]');
  assert.ok(await order());
});

test('la carta muestra agotados y etiquetas, oculta borradores y calcula los más pedidos', async () => {
  await db.exec('reset role');
  const sold = crypto.randomUUID(), draft = crypto.randomUUID();
  await db.query("insert into products(id,category_id,name,price,available) values($1,$2,'Agotado de prueba',4,false),($3,$2,'Borrador de prueba',0,true)",[sold,group,draft]);
  await db.query('update products set listed=false where id=$1',[draft]);
  await assert.rejects(db.query("update products set tags='{inventada}' where id=$1",[sold]),{code:'23514'});
  await db.query("update products set tags='{nuevo,picante}' where id=$1",[sold]);
  await acting(null);
  const names = (await db.query('select name,tags from products')).rows;
  assert.ok(names.some(row => row.name === 'Agotado de prueba' && row.tags.join() === 'nuevo,picante'));
  assert.ok(!names.some(row => row.name === 'Borrador de prueba'));
  await assert.rejects(value("select place_order($1,'pos','pickup','x',null,null,null,'[]') value",[crypto.randomUUID()]),/permission denied/);
  const popular = (await db.query('select product_id from popular_products()')).rows.map(row => row.product_id);
  assert.ok(popular.includes(product));
  assert.ok(!popular.includes(sold));
  await acting(admin);
  assert.ok((await db.query('select id from products where id=$1',[draft])).rows.length === 1);
  await db.exec('reset role');
  await db.query('delete from products where id = any($1)',[[sold,draft]]);
});

test('el panel resume ventas, horas, productos, canales y clientes solo para administración', async () => {
  await acting(cashier);
  await assert.rejects(db.query("select dashboard('2026-01-01','2026-01-31')"),/Sin permiso/);
  await acting(admin);
  await assert.rejects(db.query("select dashboard('2026-01-31','2026-01-01')"),/Rango inválido/);
  const today = await value("select (now() at time zone 'America/Caracas')::date::text value");
  const board = await value('select dashboard($1,$1) value',[today]);
  assert.equal(board.days,1);
  assert.equal(board.hourly.length,24);
  assert.equal(board.daily.length,1);
  assert.ok(Number(board.current.orders) > 0);
  assert.ok(board.products.some(item => item.name === 'Producto de prueba'));
  assert.ok(board.extras.some(item => item.name === 'Cochino frito'));
  assert.ok(board.channels.web.orders > 0 && board.channels.pos.orders > 0);
  assert.ok(Number(board.customers.total) > 0);
  assert.ok(Number(board.customers.returning) >= 0);
  assert.ok('previous' in board && 'methods' in board && 'cancel_reasons' in board);
  const week = await value("select dashboard(($1::date - 6),$1::date) value",[today]);
  assert.equal(week.daily.length,7);
  assert.equal(Number(week.current.sales),week.daily.reduce((sum,day) => sum + Number(day.sales),0));
});

test('caja envía directo a cocina y comparte las cuentas de mesa entre administración y caja', async () => {
  await db.exec('reset role');
  const table = await value("insert into dining_tables(name) values ('Mesa compartida') returning id value");
  await acting(admin);
  const session = await value('select open_table_session($1) value',[table]);
  await acting(cashier);
  assert.equal(await value('select open_table_session($1) value',[table]),session);
  const lines = JSON.stringify([{product_id:product,quantity:1,expected_price:5.55}]);
  const sale = await value("select place_order($1,'floor','table',null,null,$2,null,$3) value",[crypto.randomUUID(),session,lines]);
  assert.equal(await value('select status value from orders where number=$1',[sale.number]),'confirmed');
  if (!await value('select id value from shifts where closed_at is null and cashier=$1',[cashier])) await db.query("select change_shift('open',0)");
  const counter = await value("select place_order($1,'pos','pickup','Mostrador',null,null,null,$2) value",[crypto.randomUUID(),lines]);
  const id = await value('select id value from orders where number=$1',[counter.number]);
  assert.equal(await value('select status value from orders where id=$1',[id]),'confirmed');
  await acting(kitchen);
  assert.equal(await value('select status value from kitchen_tickets where id=$1',[id]),'confirmed');
  await db.query("select move_order($1,'preparing')",[id]);
  await db.query("select move_order($1,'ready')",[id]);
});

test('el organizador guarda faltantes y recordatorios solo para su autora', async () => {
  await acting(admin);
  await db.query("insert into organizer(kind,title,remind_at) values('shortage','Harina de maíz',now()+interval '1 hour')");
  await db.query("insert into organizer(kind,title,remind_at) values('task','Pagar el gas',now()-interval '5 minutes')");
  await assert.rejects(db.query("insert into organizer(kind,title) values('inventado','x')"),{code:'23514'});
  const due = (await db.query("select title from organizer where remind_at <= now() and status='pending'")).rows.map(row => row.title);
  assert.deepEqual(due,['Pagar el gas']);
  await db.query("update organizer set status='completed', remind_at=null where title='Pagar el gas'");
  await acting(secondAdmin);
  assert.equal((await db.query("select id from organizer where title='Harina de maíz'")).rows.length,0);
  await acting(cashier);
  assert.equal((await db.query('select id from organizer')).rows.length,0);
});
