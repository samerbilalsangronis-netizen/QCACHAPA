begin;

-- "listed" decides whether a product appears on the public menu. A listed
-- product that is not available shows as sold out instead of disappearing.
-- Drafts (unavailable and without a price) never reach the public menu.
alter table public.products add column listed boolean not null default true;

alter table public.products add column tags text[] not null default '{}'
  check (tags <@ array['nuevo','picante','recomendado','vegetariano']::text[] and cardinality(tags) <= 4);

drop policy products_read on public.products;
create policy products_read on public.products for select using
  ((listed and (available or price > 0)) or public.staff_role() in ('admin','cashier'));

-- The best sellers of the last 30 days, for the public "Más pedido" badge.
-- Only product ids leave the function; a product needs a few sales to count.
create function public.popular_products(p_limit integer default 3)
returns table(product_id uuid) language sql stable security definer set search_path = '' as $$
  select l.product_id
  from public.order_lines l
  join public.orders o on o.id = l.order_id
  join public.products p on p.id = l.product_id
  where o.status <> 'cancelled' and o.created_at > now() - interval '30 days' and p.listed
  group by l.product_id
  having sum(l.quantity) >= 5
  order by sum(l.quantity) desc, l.product_id
  limit least(greatest(coalesce(p_limit,3),1),6)
$$;
revoke all on function public.popular_products(integer) from public;
grant execute on function public.popular_products(integer) to anon, authenticated;

commit;
