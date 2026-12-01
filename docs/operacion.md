# Configuración y recuperación

## Proyecto de Supabase

1. Crea un proyecto exclusivo para QCACHAPA. Copia la URL y la clave publicable del proyecto al archivo local de entorno.
2. Vincula el CLI de Supabase a ese proyecto y ejecuta `supabase db push`, o aplica cada archivo de `supabase/migrations` por orden desde el editor SQL. Las migraciones se ejecutan una vez por base de datos.
3. Configura la URL del sitio y las URL autorizadas de retorno en Authentication. Agrega el origen local y el de Netlify con la ruta `/personal/` para recuperación de acceso. Deshabilita altas públicas de Auth si solo se crearán cuentas desde el panel.
4. Crea un usuario de personal en Authentication con su correo individual. Copia el UUID y ejecuta en el editor SQL:

   ```sql
   insert into public.staff (id, role)
   values ('UUID-DEL-USUARIO', 'admin');
   ```

   Para empleados adicionales usa `cashier` o `kitchen`. Desactiva el acceso cambiando `active` a `false` en `public.staff`. Las políticas y funciones comprueban este campo durante las operaciones.
5. En **Ajustes**, selecciona archivos para el logo y la portada. En **Menú**, agrega la foto desde el formulario del producto. Puedes cargar JPG, PNG, WebP o AVIF de hasta 5 MB. Si ya aplicaste las dos primeras migraciones, ejecuta únicamente `202611250003_catalog_images.sql` en el SQL Editor del proyecto QCACHAPA. Esta migración crea el bucket público de imágenes y reserva las escrituras a administradores activos. Los archivos se publican al guardar el formulario.
6. Crea categorías y productos reales antes de habilitar pedidos web. Completa el flujo de validación con cuentas distintas de caja y cocina antes de abrirlo al público. Si ya tienes el proyecto configurado, ejecuta `202611250004_menu_starters.sql` para agregar categorías y platos de ejemplo como borradores. Pon sus precios y actívalos desde **Menú** cuando estén listos.

## Netlify

Importa el repositorio QCACHAPA en Netlify. `netlify.toml` declara el comando de compilación, la carpeta de salida y la redirección de SPA. Configura Node 22 o 24 y ambas variables públicas de entorno. Despliega y registra el dominio final en Supabase Auth. Verifica la instalación PWA en dispositivos compatibles bajo HTTPS y repite el flujo de operaciones en un entorno de ensayo antes de abrir pedidos reales.

## Respaldo y restauración

- Verifica en Supabase los backups disponibles para el plan y descarga o exporta periódicamente un respaldo PostgreSQL protegido. Registra la fecha, el origen y la versión de migraciones. Conserva aparte una copia de los archivos de Storage, una copia de migraciones y la configuración de Auth, redirecciones y hosting. El respaldo de la base de datos solo incluye metadatos de los objetos de Storage.
- Para restaurar, crea primero un proyecto de ensayo y sigue el procedimiento de restauración de Supabase compatible con el formato del respaldo. Restaura los archivos de Storage y vuelve a configurar las URL de Auth y las claves del proyecto. Comprueba la correspondencia entre las cuentas de Auth y `public.staff` antes de habilitar accesos.
- Compara conteos de pedidos, pagos y eventos con el respaldo. Verifica acceso por rol, comandas, reportes, fotos y seguimiento. Cambia las variables de Netlify al nuevo proyecto únicamente después de esa validación y verifica que el tráfico quede en una sola base.

Si QCACHAPA ya está instalado, aplica `202611250005_product_options.sql` desde el SQL Editor antes de guardar opciones por producto. Los productos y pedidos anteriores se migran con una lista de opciones vacía.

Para habilitar **Mesas**, aplica `202611260001_table_service.sql` después de la migración de opciones. Crea las cuentas del equipo en Supabase Auth y asigna a cada mozo un perfil activo con el rol `waiter`. La primera vez, entra como administradora y crea las mesas del local desde el panel.

Para incorporar los 23 productos y referencias del menú impreso, ejecuta `202611270001_original_menu.sql` en el SQL Editor después de las migraciones anteriores. Los importes se muestran en USD. La migración actualiza las referencias de productos coincidentes y activa los nuevos y los borradores iniciales que reutiliza. Puedes ajustar precios o disponibilidad desde **Menú**.

La misma migración incorpora las diez bebidas de la segunda hoja como borradores. Confirma su precio y activa cada una desde **Menú**. Los adicionales se configuran en **Menú → Editar producto → Añadir opción** para los platos donde se ofrecen, con el recargo correspondiente.

Aplica [la migración del pedido en línea](../supabase/migrations/202611280001_web_checkout.sql) en el SQL Editor para habilitar delivery, programación y métodos de pago. En **Ajustes → Delivery**, activa **Ofrecer delivery** y guarda un costo mayor que cero en USD. El checkout muestra la tarifa y la suma una vez al pedido cuando el cliente elige delivery. En **Ajustes → Formas de pago**, agrega los datos públicos de los métodos que aceptas y, si corresponde, la tasa en bolívares. En Caja usa **Marcar en camino** al despachar un delivery y **Confirmar entrega** cuando llegue. Cocina recibe la hora solicitada en los pedidos programados.

## Diciembre 2026: seguridad, carta y panel

Aplica estas migraciones en orden desde el SQL Editor, o con `supabase db push`, después de las anteriores:

1. `202612010001_web_order_guard.sql`: los pedidos web solo entran por el checkout. Limita a 3 pedidos cada 15 minutos por WhatsApp y a 10 por conexión. Después de aplicarla, confirma que Supabase envía la IP del cliente (`cf-connecting-ip` o `x-forwarded-for`); si no llega, el límite por conexión no se aplica.
2. `202612020001_option_groups.sql`: grupos de opciones. En **Menú → Editar producto → Añadir grupo**, crea por ejemplo «Elige tu queso» con mínimo 1 y máximo 1, y asigna cada opción a su grupo.
3. `202612020002_opening_hours.sql`: horario semanal. En **Ajustes → Pedidos y horario**, marca los días que abres y sus horas. Mientras no guardes un horario, la tienda acepta pedidos a cualquier hora, como antes.
4. `202612020003_menu_display.sql`: un producto con precio que no está disponible se muestra como «Agotado». Para ocultarlo, desmarca **Mostrar en la carta**. Los borradores sin precio nunca se muestran. Las etiquetas se eligen en el formulario del producto; «Más pedido» se asigna solo con las ventas de los últimos 30 días.
5. `202612020004_dashboard.sql`: el **Resumen** del panel con comparación contra el período anterior, gráficos y descarga de pedidos para Excel.
6. `202612030001_counter.sql`: los pedidos que se toman en **Caja** (para llevar o en mesa) van directo a cocina, y la propietaria y caja comparten las cuentas de mesa abiertas. Los pedidos web siguen llegando a **Caja → Por atender** para aceptarlos con **Enviar a cocina**. Las mesas se crean en **Caja → Mesas → Administrar mesas**.
7. `202612030002_organizer_reminders.sql`: el **Organizador** guarda pendientes, faltantes y apuntes con recordatorio. Los avisos suenan y aparecen en el panel mientras está abierto; pulsa **Activar avisos** para recibir también la notificación del navegador.

El panel del personal queda en seis secciones: Caja, Cocina, Menú, Reportes, Organizador y Ajustes. Las direcciones antiguas (`/personal/pedidos/`, `/personal/pedidos/nuevo/`) abren Caja.
