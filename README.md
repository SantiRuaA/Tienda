# Sistema POS e Inventario — Tienda de Barrio (Colombia)

Sistema completo de **Punto de Venta (POS) e Inventario 100% local/offline** pensado para un computador todo en uno táctil (ej. Jaltech 15.6") con Windows 10/11, lector de código de barras USB, impresora térmica de 58mm/80mm y cajón monedero.

- **Moneda:** Pesos Colombianos (COP, sin decimales).
- **Base de datos:** SQLite (`better-sqlite3`) en modo WAL con claves foráneas activas y transacciones atómicas (`/backend/data/pos.db`).
- **Backend:** Node.js + Express 5 (ESM).
- **Frontend:** Angular (componentes standalone) + Tailwind CSS, diseñado para uso táctil rápido (botones >= 48px, alto contraste).

---

## Credenciales iniciales (PIN de 4 dígitos)

Al iniciar por primera vez se crean automáticamente los datos de prueba de una tienda de barrio colombiana:

| Rol | Usuario | PIN |
| --- | --- | --- |
| Administrador | Administrador | `1234` |
| Cajero | Cajero | `0000` |

> Puedes cambiar el nombre del negocio (por defecto **"Mi Tienda"**), los usuarios y los PIN en el módulo **Configuración** (solo Admin).

---

## Estructura del proyecto

```text
pos-tienda/
├── backend/          # API REST, SQLite (data/pos.db), impresión ESC/POS y servidor de producción
├── frontend/         # Aplicación Angular + Tailwind CSS
├── scripts/          # Scripts de operación para Windows (.bat)
│   ├── iniciar-pos.bat
│   ├── iniciar-dev.bat
│   └── backup-db.bat
├── backups/          # Copias de seguridad automáticas y manuales de pos.db
└── README.md
```

---

## 1. Correr en modo desarrollo

1. Haz doble clic en `scripts\iniciar-dev.bat`, **o** ejecuta en dos terminales:

```powershell
# Terminal 1 - Backend (http://localhost:3000)
cd backend
npm run dev

# Terminal 2 - Frontend con proxy a /api (http://localhost:4200)
cd frontend
npm start
```

---

## 2. Compilar y ejecutar en producción (Modo Kiosco)

1. Compilar el frontend de Angular (solo necesario si hiciste cambios en el código):

```powershell
cd frontend
npm run build
```

2. Arrancar el POS en producción:
   - Haz doble clic en **`scripts\iniciar-pos.bat`**.
   - El script inicia el servidor en `http://localhost:3000` (sirviendo el build de Angular) y abre Google Chrome o Microsoft Edge en modo pantalla completa con impresión directa (`--kiosk --kiosk-printing --app=http://localhost:3000`).
   - Para salir del modo kiosco en cualquier momento, presiona `Alt + F4`.

---

## 3. Configurar autoarranque al encender Windows (`shell:startup`)

Para que la tienda abra el POS automáticamente cada mañana al encender el equipo:

1. Presiona `Win + R`, escribe `shell:startup` y presiona `Enter`.
2. Haz clic derecho sobre `scripts\iniciar-pos.bat` → **Mostrar más opciones** → **Crear acceso directo**.
3. Mueve ese acceso directo dentro de la carpeta `Inicio` (`shell:startup`) que abriste en el paso 1.
4. *(Opcional)* También puedes programar `scripts\backup-db.bat` en el **Programador de tareas de Windows** todos los días al cierre (ej. 9:00 p.m.) para mantener los últimos 30 respaldos en `/backups`.

---

## 4. Conectar impresora térmica USB y cajón monedero

El cajón monedero estándar se conecta mediante su cable **RJ11** directamente al puerto trasero de la **impresora térmica**.

### Paso A: Instalar la impresora en Windows
1. Conecta la impresora térmica por USB e instala su driver oficial de Windows (ej. POS-58, POS-80, Epson TM-T20, Jaltech, Xprinter).
2. En **Configuración de Windows → Bluetooth y dispositivos → Impresoras y escáneres**, establécela como **Impresora predeterminada** (para el modo navegador `--kiosk-printing`) y verifica su nombre exacto.

### Paso B: Configurar en el POS
1. Entra con PIN de Administrador (`1234`) y ve a **Configuración**.
2. Selecciona el ancho de papel (**58mm** u **80mm**).
3. Haz clic en **Detectar impresoras** y selecciona tu impresora térmica de la lista.
4. Elige el modo de impresión:
   - **Navegador (`--kiosk-printing`):** usa la vista limpia `@media print` y envía el ticket sin mostrar diálogo de impresión cuando abres el POS con `iniciar-pos.bat`.
   - **ESC/POS directo (Windows RAW):** envía los comandos ESC/POS directamente al spooler de Windows (más rápido, corta el papel y abre el cajón en un solo comando).
5. Usa los botones **Probar ticket** y **Probar cajón** para confirmar que ambos funcionan.

### Paso C: Lector de código de barras USB
- Conecta el lector USB (funciona como teclado HID). No requiere drivers ni configuración adicional.
- Asegúrate de que termine cada lectura con `Enter` (viene así de fábrica). En la pantalla **Caja**, basta con pasar el producto por el lector sin hacer clic en ningún campo.
