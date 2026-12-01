begin;

-- Web orders must pass through place_web_order, which validates contact, payment,
-- delivery and schedule details. place_order remains the entry point for staff
-- (pos and floor); the shared implementation moves to place_order_core, which no
-- client role may execute directly.
alter table public.orders add column client_ip inet;

drop function public.place_order(uuid,text,text,text,text,text,text,jsonb);

create function public.place_order_core(
  p_key uuid, p_source text, p_mode text, p_customer text, p_phone text,
  p_table text, p_notes text, p_lines jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  sale public.orders;
  item jsonb;
  product public.products;
  units integer;
  chosen_ids jsonb;
  chosen_options jsonb;
  line_price numeric;
  option_notes text;
  amount numeric(12,2) := 0;
  minutes integer := 1;
  active_shift uuid;
  service_session uuid;
  service_name text;
  actor_role text := coalesce(public.staff_role(),'');
begin
  if p_key is null or p_source is null or p_source not in ('web','pos','floor') then
    raise exception 'Solicitud inválida';
  end if;
  if p_source = 'pos' then
    if coalesce(public.staff_role(), '') not in ('admin','cashier') then raise exception 'Sin permiso'; end if;
  end if;
  if p_source = 'floor' then
    if actor_role not in ('waiter','cashier','admin') then raise exception 'Sin permiso'; end if;
    if p_table is null or p_table !~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' then
      raise exception 'Selecciona una cuenta de mesa válida';
    end if;
    select s.id,d.name into service_session,service_name
    from public.table_sessions s join public.dining_tables d on d.id=s.table_id
    where s.id=p_table::uuid and (s.waiter=auth.uid() or actor_role in ('admin','cashier')) for update of s;
    if not found then raise exception 'Sin permiso sobre esta cuenta de mesa'; end if;
    p_mode := 'table'; p_customer := service_name; p_table := service_name; p_phone := null;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_key::text, 0));
  select * into sale from public.orders where request_key = p_key and source = p_source
    and (p_source <> 'floor' or table_session_id=service_session);
  if found then
    return jsonb_build_object('number',sale.number,'tracking_key',sale.tracking_key,'total',sale.total);
  end if;
  if p_source = 'pos' then
    select id into active_shift from public.shifts where cashier = auth.uid() and closed_at is null for update;
    if not found then raise exception 'Abre un turno de caja'; end if;
  elsif p_source = 'floor' then
    if not exists(select 1 from public.table_sessions where id=service_session and closed_at is null) then
      raise exception 'La cuenta de esta mesa está cerrada';
    end if;
  elsif not exists(select 1 from public.business where accepting_orders) then
    raise exception 'Los pedidos en línea están cerrados';
  end if;
  if p_source = 'web' then
    perform pg_catalog.pg_advisory_xact_lock(101891, 1);
    if (select count(*) from public.orders where source = 'web' and created_at > now() - interval '1 minute') >= 120 then
      raise exception 'Hay muchos pedidos en este momento. Intenta nuevamente en un minuto';
    end if;
  end if;
  if p_mode is null or p_mode not in ('pickup','table') or
     (p_mode = 'table' and coalesce(length(trim(p_table)),0) = 0) or
     coalesce(length(trim(p_customer)),0) not between 1 and 100 or
     length(p_phone) > 40 or length(p_table) > 40 or length(p_notes) > 500 or
     jsonb_typeof(p_lines) is distinct from 'array' then
    raise exception 'Revisa los datos del pedido';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 40 then raise exception 'Revisa los productos del pedido'; end if;

  insert into public.orders(request_key,source,mode,customer,phone,table_name,notes,shift_id,table_session_id)
    values(p_key,p_source,p_mode,trim(p_customer),p_phone,p_table,p_notes,active_shift,service_session)
    returning * into sale;
  for item in select value from jsonb_array_elements(p_lines) loop
    select * into product from public.products where id = (item->>'product_id')::uuid and available for share;
    if not found then raise exception 'Un producto ya no está disponible'; end if;
    chosen_ids := coalesce(item->'option_ids','[]'::jsonb);
    if jsonb_typeof(chosen_ids) is distinct from 'array' then
      raise exception 'Revisa las opciones del producto';
    end if;
    if jsonb_array_length(chosen_ids) > 12 then raise exception 'Revisa las opciones del producto'; end if;

    -- Resolve choices against the currently published catalog. Preserve their
    -- labels and prices in the order even if staff later edit the product.
    select coalesce(jsonb_agg(entry order by position),'[]'::jsonb),
      product.price + coalesce(sum((entry->>'price')::numeric),0),
      string_agg(case entry->>'kind' when 'remove' then 'Sin ' else 'Extra: ' end || (entry->>'label'), ', ' order by position)
      into chosen_options,line_price,option_notes
      from jsonb_array_elements(product.options) with ordinality as choices(entry,position)
      where chosen_ids ? (entry->>'id');
    if jsonb_array_length(chosen_options) <> jsonb_array_length(chosen_ids) then
      raise exception 'Las opciones del producto cambiaron. Revisa tu pedido';
    end if;
    if (item->>'expected_price')::numeric is distinct from line_price then
      raise exception 'Cambió el precio de un producto. Revisa el total antes de confirmar';
    end if;
    units := (item->>'quantity')::integer;
    if units is null or units not between 1 and 99 or length(item->>'notes') > 300 then
      raise exception 'Revisa las cantidades y observaciones';
    end if;
    insert into public.order_lines(order_id,product_id,name,price,quantity,notes,options)
      values(sale.id,product.id,product.name,line_price,units,
        concat_ws(E'\n',option_notes,nullif(item->>'notes','')),chosen_options);
    amount := amount + line_price * units;
    minutes := greatest(minutes, product.prep_minutes);
  end loop;
  update public.orders set total = amount, prep_minutes = minutes where id = sale.id;
  insert into public.order_events(order_id,status,actor) values(sale.id,'received',auth.uid());
  if p_source='floor' then
    update public.orders set status='confirmed' where id=sale.id;
    insert into public.order_events(order_id,status,actor) values(sale.id,'confirmed',auth.uid());
    perform public.publish_kitchen_ticket(sale.id);
  end if;
  return jsonb_build_object('number',sale.number,'tracking_key',sale.tracking_key,'total',amount);
end $$;
revoke all on function public.place_order_core(uuid,text,text,text,text,text,text,jsonb) from public, anon, authenticated;

create function public.place_order(
  p_key uuid, p_source text, p_mode text, p_customer text, p_phone text,
  p_table text, p_notes text, p_lines jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_source is distinct from 'pos' and p_source is distinct from 'floor' then
    raise exception 'Solicitud inválida';
  end if;
  return public.place_order_core(p_key,p_source,p_mode,p_customer,p_phone,p_table,p_notes,p_lines);
end $$;
revoke all on function public.place_order(uuid,text,text,text,text,text,text,jsonb) from public, anon;
grant execute on function public.place_order(uuid,text,text,text,text,text,text,jsonb) to authenticated;

create or replace function public.place_web_order(
  p_key uuid, p_mode text, p_customer text, p_phone text, p_table text,
  p_notes text, p_lines jsonb, p_details jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  sale public.orders;
  business_row public.business;
  result jsonb;
  address text := nullif(trim(p_details->>'address'),'');
  landmark text := nullif(trim(p_details->>'landmark'),'');
  latitude numeric;
  longitude numeric;
  local_slot text := nullif(p_details->>'schedule_local','');
  scheduled timestamptz;
  payment text := p_details->>'payment';
  payment_instructions text;
  tender_currency text;
  tender_amount numeric;
  rate numeric;
  fee numeric := 0;
  total_due numeric;
  -- 0412… and +58 412… are the same WhatsApp number: compare the last 10 digits.
  phone_digits text := right(regexp_replace(coalesce(p_phone,''),'[^0-9]','','g'),10);
  forwarded text;
  client inet;
begin
  if p_key is null or p_mode is null or p_mode not in ('pickup','table','delivery')
    or jsonb_typeof(p_details) is distinct from 'object' then
    raise exception 'Revisa los datos del pedido';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_key::text,0));
  select * into sale from public.orders where request_key=p_key and source='web';
  if found then
    return jsonb_build_object('number',sale.number,'tracking_key',sale.tracking_key,'total',sale.total);
  end if;

  select * into strict business_row from public.business where id for share;
  if length(regexp_replace(coalesce(p_phone,''),'[^0-9]','','g')) not between 10 and 15 then
    raise exception 'Escribe un número de WhatsApp válido';
  end if;

  -- Per-customer limits run before the shared backstop in place_order_core, so a
  -- single sender cannot use up the capacity that real customers need.
  begin
    -- Prefer the address set by the edge proxy; shared mobile connections are
    -- common, so the per-connection limit stays generous.
    forwarded := nullif(trim(coalesce(current_setting('request.headers',true)::json->>'cf-connecting-ip',
      split_part(current_setting('request.headers',true)::json->>'x-forwarded-for',',',1))),'');
    client := forwarded::inet;
  exception when others then client := null;
  end;
  perform pg_catalog.pg_advisory_xact_lock(101891, 2);
  if (select count(*) from public.orders where source='web' and created_at > now()-interval '15 minutes'
      and right(regexp_replace(coalesce(phone,''),'[^0-9]','','g'),10) = phone_digits) >= 3 then
    raise exception 'Ya recibimos varios pedidos con este WhatsApp. Espera unos minutos o escríbenos';
  end if;
  if client is not null and (select count(*) from public.orders where source='web'
      and created_at > now()-interval '15 minutes' and client_ip = client) >= 10 then
    raise exception 'Recibimos varios pedidos desde esta conexión. Espera unos minutos o escríbenos';
  end if;
  if p_mode='delivery' then
    if (business_row.checkout->>'delivery_enabled')::boolean is distinct from true then
      raise exception 'El delivery ya no está disponible';
    end if;
    if coalesce(length(address),0) not between 5 and 240 or length(landmark) > 160 then
      raise exception 'Revisa la dirección y el punto de referencia';
    end if;
    fee := coalesce((business_row.checkout->>'delivery_fee')::numeric,0);
    if fee not between 0 and 9999.99 or fee <> round(fee,2) then
      raise exception 'El delivery no está disponible en este momento';
    end if;
    latitude := (p_details->>'latitude')::numeric;
    longitude := (p_details->>'longitude')::numeric;
    if (latitude is null) <> (longitude is null) or latitude not between -90 and 90
       or longitude not between -180 and 180 then
      raise exception 'Ubicación inválida';
    end if;
  else
    address := null; landmark := null;
  end if;
  if (p_details->>'expected_fee')::numeric is distinct from fee then
    raise exception 'Cambió el costo de entrega. Revisa el total antes de confirmar';
  end if;

  if local_slot is not null then
    if (business_row.checkout->>'schedule_enabled')::boolean is distinct from true or p_mode='table' then
      raise exception 'Esta modalidad no admite pedidos programados';
    end if;
    if local_slot !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$' then
      raise exception 'Elige una fecha y hora válidas';
    end if;
    begin
      scheduled := local_slot::timestamp at time zone business_row.timezone;
    exception when datetime_field_overflow or invalid_datetime_format then
      raise exception 'Elige una fecha y hora válidas';
    end;
    if scheduled < now()+interval '10 minutes' or scheduled > now()+interval '7 days' then
      raise exception 'Programa el pedido entre 10 minutos y 7 días desde ahora';
    end if;
  end if;

  if payment is null or not (
    payment='cash' or
    (payment='terminal' and p_mode<>'delivery' and coalesce((business_row.checkout->>'terminal_enabled')::boolean,false)) or
    (payment='transfer' and coalesce(length(trim(business_row.checkout->>'transfer_instructions')),0)>0) or
    (payment='binance' and coalesce(length(trim(business_row.checkout->>'binance_instructions')),0)>0)
  ) then
    raise exception 'Selecciona un método de pago disponible';
  end if;
  rate := (business_row.checkout->>'ves_rate')::numeric;
  if rate is not null and rate not between 0.0001 and 100000000 then rate := null; end if;
  payment_instructions := case payment
    when 'transfer' then left(business_row.checkout->>'transfer_instructions',500)
    when 'binance' then left(business_row.checkout->>'binance_instructions',500)
  end;

  if payment='cash' then
    tender_currency := p_details->>'cash_currency';
    if tender_currency is null or tender_currency not in ('USD','VES') or (tender_currency='VES' and rate is null) then
      raise exception 'Selecciona una moneda válida para el efectivo';
    end if;
    tender_amount := (p_details->>'cash_amount')::numeric;
    if tender_amount is not null and (tender_amount not between 0 and 999999999999.99 or tender_amount <> round(tender_amount,2)) then
      raise exception 'Revisa el monto del efectivo';
    end if;
  end if;
  if (payment='transfer' or tender_currency='VES') and (p_details->>'expected_rate')::numeric is distinct from rate then
    raise exception 'Cambió la tasa en bolívares. Revisa el total antes de confirmar';
  end if;

  result := public.place_order_core(p_key,'web',case when p_mode='delivery' then 'pickup' else p_mode end,
    p_customer,trim(p_phone),case when p_mode='table' then p_table else null end,p_notes,p_lines);
  total_due := (result->>'total')::numeric + fee;
  if tender_amount < round(total_due * case when tender_currency='VES' then rate else 1 end,2) then
    raise exception 'El efectivo indicado debe cubrir el total del pedido';
  end if;
  update public.orders set mode=p_mode,total=total_due,client_ip=client,checkout_details=jsonb_strip_nulls(jsonb_build_object(
    'address',address,'landmark',landmark,'latitude',latitude,'longitude',longitude,'delivery_fee',fee,
    'scheduled_at',scheduled,'payment',payment,'payment_instructions',payment_instructions,
    'cash_currency',tender_currency,'cash_amount',tender_amount,'ves_rate',rate
  )) where request_key=p_key;
  return result || jsonb_build_object('total',total_due);
end $$;
revoke all on function public.place_web_order(uuid,text,text,text,text,text,jsonb,jsonb) from public;
grant execute on function public.place_web_order(uuid,text,text,text,text,text,jsonb,jsonb) to anon, authenticated;

commit;
