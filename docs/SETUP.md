# Gymfullness — Guía de despliegue (Cloudflare Pages, costo $0)

Todo corre gratis para pocos usuarios y se puede usar comercialmente.

## Qué corre dónde

| Pieza | Servicio | Plan | Costo |
|---|---|---|---|
| App (PWA estática) | Cloudflare Pages | Free | $0, ancho de banda ilimitado, uso comercial permitido |
| Entrenador IA (`/api/coach`) y asistente (`/api/agent`) | Cloudflare Pages Functions | Free (100.000 peticiones/día) | $0 |
| Login con Google + copia en la nube | Firebase Auth + Firestore | Spark | $0 (límites muy por encima de pocos usuarios) |
| IA del entrenador (opcional) | Gemini / GLM / Groq / Claude | ver abajo | $0 – centavos |

Sin nada configurado la app ya funciona completa: sin cuenta, datos en el teléfono, comandos de voz locales y respuestas de técnica sin internet.

## 1. Publicar en Cloudflare Pages (obligatorio, ~3 min)

1. Entra a <https://dash.cloudflare.com> → **Workers & Pages → Create → Pages → Connect to Git**.
2. Autoriza GitHub y elige el repositorio `Gymfullness`.
3. Configuración de build:
   - **Framework preset:** Vite (o ninguno)
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
   - **Variable:** `NODE_VERSION` = `22`
4. **Save and Deploy**. Cada `git push` a `main` publica solo. Quedará en `https://gymfullness.pages.dev`.
5. En el celular abre esa dirección → menú del navegador → **Añadir a pantalla de inicio** (se instala como app).

Dominio propio (opcional): proyecto → **Custom domains**.

## 2. Login con Google + sincronización (opcional, ~5 min)

### Qué ve la persona

- **Sin configurar nada:** la bienvenida muestra un solo botón, **Empezar**, y un enlace discreto «¿Ya tienes una copia?
  Restaurar» (importa el `.json` exportado desde Perfil). No aparece ningún botón de Google roto o deshabilitado.
- **Con Firebase configurado:** el botón principal es **Continuar con Google** (ventana emergente; si el navegador la bloquea
  o es una PWA de iPhone, usa redirección). Si la cuenta ya tenía datos, se restauran perfil, plan e historial y entra directo
  a **Hoy**. Si es nueva, pasa a «Tu perfil» con su nombre de Google ya puesto. «Empezar sin cuenta» sigue disponible debajo.
- En ambos casos, «Tu perfil» es UNA sola pantalla (nombre opcional, objetivo, días por semana, dónde entrenas) con valores
  ya marcados: **Continuar** crea el plan al instante y **Saltar** entra con un plan de cuerpo completo de 3 días. Quien ya
  pasó por aquí nunca vuelve a ver la bienvenida.

### Decisión: Firebase Auth con Google (evaluado para $0 y cero mantenimiento)

| Opción | Costo | Mantenimiento | Qué resuelve | Veredicto |
|---|---|---|---|---|
| **Firebase Auth (Google) + Firestore** | $0 en el plan Spark (login con Google sin costo; Firestore gratis hasta ~50 000 lecturas y 20 000 escrituras al día) | Ninguno: Google gestiona sesiones, tokens y reglas | Login **y** copia en la nube entre teléfonos | **Elegida.** Ya está integrada; el SDK solo se descarga al tocar «Continuar con Google». |
| Google Identity Services (solo el botón de Google) | $0 | Bajo, pero solo da un token de identidad | Identidad, **no** guarda datos: haría falta un backend propio para validar el token y una base de datos | Descartada: más piezas que mantener para el mismo resultado. |
| Enlace mágico por correo | $0 con Firebase (límite diario de correos) o servicio de correo externo | Correos que caen en spam, plantillas y dominio de envío | Login sin contraseña | Descartada: más pasos para la persona (salir de la app, abrir el correo) que un toque en Google. |

El modo invitado sigue siendo el predeterminado: sin cuenta todo funciona y los datos viven en el teléfono.

### Pasos para el dueño (Vercel, ~5 min)

1. <https://console.firebase.google.com> → **Add project** (sin Analytics).
2. **Build → Authentication → Get started → Sign-in method → Google → Enable** (elige el correo de soporte) → Save.
3. **Authentication → Settings → Authorized domains → Add domain** → `gymfullness.vercel.app` (y tu dominio propio si
   tienes uno; `localhost` ya viene incluido).
4. **Project settings (⚙) → General → Your apps → Web (`</>`)** → registra la app (sin Hosting) y copia `apiKey`,
   `authDomain`, `projectId`, `appId` (opcionales: `storageBucket`, `messagingSenderId`).
5. **Build → Firestore Database → Create database** (modo producción, región cercana, p. ej. `southamerica-east1` o
   `us-east1`) → pestaña **Rules** → pega el contenido de [`firestore.rules`](../firestore.rules) → **Publish**.
6. Vercel → proyecto `gymfullness` → **Settings → Environment Variables** → agrega en *Production* y *Preview*:

   | Variable | Valor |
   |---|---|
   | `VITE_FIREBASE_API_KEY` | `apiKey` |
   | `VITE_FIREBASE_AUTH_DOMAIN` | `authDomain` (p. ej. `tu-proyecto.firebaseapp.com`) |
   | `VITE_FIREBASE_PROJECT_ID` | `projectId` |
   | `VITE_FIREBASE_APP_ID` | `appId` |

   Son valores públicos de una app web (no son secretos); la seguridad la dan las reglas de Firestore.
7. **Deployments → ⋯ → Redeploy** (las `VITE_*` se leen al compilar: sin redeploy no aparece el botón).
8. Prueba: abre `https://gymfullness.vercel.app` en una ventana privada → debe verse **Continuar con Google**.

Errores comunes (la app los muestra en español): «Dominio no autorizado» → falta el paso 3; «El acceso con Google no está
activado» → paso 2; «La configuración de Firebase no es válida» → revisa `VITE_FIREBASE_API_KEY`.

**iPhone instalado como app (pantalla de inicio):** ahí la ventana emergente no funciona y se usa redirección, que Safari
puede bloquear si `authDomain` es otro dominio (almacenamiento de terceros). Solución opcional: servir las páginas de
Firebase desde tu dominio. En `vercel.json`, **antes** de la regla que reescribe todo a `/index.html`, agrega
`{ "source": "/__/auth/:path*", "destination": "https://TU-PROYECTO.firebaseapp.com/__/auth/:path*" }`, pon
`VITE_FIREBASE_AUTH_DOMAIN` = `gymfullness.vercel.app` y añade `https://gymfullness.vercel.app/__/auth/handler` en Google
Cloud → APIs & Services → Credentials → tu OAuth client (Web) → **Authorized redirect URIs**. Redeploy.
(En Cloudflare Pages esto lo hace `functions/__/auth` con la variable `FIREBASE_PROJECT_ID`.)

## 3. Entrenador con IA (opcional)

La app resuelve gratis y sin internet las órdenes comunes ("80 kilos 10 reps", "siguiente", "descanso"). La IA
solo responde preguntas abiertas. Elige UN proveedor y agrega las variables como **Secrets** en
**Settings → Variables and secrets** (no uses el prefijo `VITE_`); luego redeploy:

| Proveedor | Variables | Costo aproximado |
|---|---|---|
| **Gemini** (recomendado para $0) | `GEMINI_API_KEY` (de <https://aistudio.google.com/apikey>), opcional `COACH_MODEL` | Capa gratuita |
| **Claude Haiku 5.5** | `ANTHROPIC_API_KEY`, opcional `COACH_MODEL` | ~US$0.0015 por pregunta |
| **GLM / Groq / OpenRouter / DeepSeek / otro compatible OpenAI** | `COACH_API_KEY`, `COACH_BASE_URL` (p. ej. `https://open.bigmodel.cn/api/paas/v4`, `https://api.groq.com/openai/v1`, `https://openrouter.ai/api/v1`), `COACH_MODEL` | Muchos tienen modelos gratuitos |

Opcional: `COACH_PROVIDER` (`anthropic`, `gemini` u `openai`) para forzar uno si hay varias claves;
`COACH_DAILY_LIMIT` (p. ej. `200`) para limitar preguntas al día; `COACH_ALLOWED_ORIGINS` para dominios extra.
Si el proveedor falla o se agota la cuota, la app responde con su entrenador sin internet.

### 3b. Asistente con IA que "hace todo en la app" (opcional, mismas claves)

El asistente (`/api/agent`) usa **las mismas variables** del entrenador: si ya configuraste la IA en el paso 3, ya funciona;
no hay nada más que activar. Cómo está pensado para costar casi $0:

1. **Capa local gratis (sin internet):** órdenes como «80 por 10», «siguiente», «deshacer», «descanso de 2 minutos»,
   «registra mi peso 78», «qué entreno hoy», «cómo voy en press de banca», «añade dominadas», «cambia a libras» o dudas
   de técnica se resuelven en el teléfono, sin llamar a ninguna IA.
2. **«Pídele el entreno y te lo deja listo».** «Hazme un entreno de potencia para boxeo», «rutina rápida de pierna»,
   «full body 30 min en casa con mancuernas» o «cardio sin equipo 20 min» se arman **al instante y sin IA** con el
   compositor local (`src/lib/workout/compose.ts`): elige ejercicios según tu equipo y nivel, ordena calentamiento →
   explosivos → básicos → accesorios → rounds/finalizador → core, ajusta series, reps y descansos al objetivo y a los
   minutos pedidos, y **lo inicia** (herramienta `build_workout`; si ya hay un entreno en curso pregunta «¿Reemplazar el
   entreno en curso?» y guarda lo que ya registraste). Política: el compositor local responde primero; la IA solo entra
   cuando la petición es poco común o con condiciones (lesiones, «sin saltos», ejercicios concretos, esquemas de series),
   o cuando el compositor no la reconoce. Si la IA no está disponible, el compositor la arma igual (salvo lesiones).
   Durante el entreno, «hice 8 repeticiones con 70 kilos», «8 con 70», «70 kilos 8 reps» o «listo 10 reps» se guardan
   localmente al instante y arrancan el descanso.
3. **Solo lo abierto va a la IA** («crea una rutina de pecho y tríceps» para guardarla en tu plan, preguntas largas). El modelo propone acciones (herramientas) que el
   **navegador ejecuta sobre los datos locales**; el servidor solo ve los mensajes de ese turno (≤ 12 mensajes, ≤ 24 KB), no
   guarda nada y no tiene acceso a tu base de datos.
4. Las acciones delicadas (terminar el entreno, crear rutinas, cambiar el plan o ajustes, reemplazar el entreno en curso)
   piden **confirmación** en pantalla.
5. Si la IA falla, se acaba la cuota o no hay clave, la app responde con lo que sabe hacer sin IA (nunca se queda en blanco).

Variables opcionales (si no existen se usan las `COACH_*` equivalentes): `AGENT_PROVIDER`, `AGENT_MODEL`,
`AGENT_DAILY_LIMIT` (tope diario por instancia del servidor), `AGENT_ALLOWED_ORIGINS`. Cada instalación además tiene un
tope suave de **40 consultas con IA por día** (guardado en el teléfono; las órdenes locales no cuentan).

Modelos por defecto: Claude `claude-haiku-5-5` (esfuerzo bajo, pensamiento desactivado, caché de prompt en instrucciones y
herramientas) y Gemini `gemini-3.5-flash-lite` (capa gratuita). Para GLM/Groq/OpenRouter/DeepSeek elige un modelo que
soporte *tool calling*. Límite por IP: 60 peticiones/hora. `COACH_BASE_URL` debe ser `https://…` (o `http://localhost`
real); cualquier otra cosa se rechaza.

**Costo estimado por consulta con IA** (medido: instrucciones ≈ 4 KB y 21 herramientas ≈ 10 KB, unos 3 900 tokens fijos
que se cachean; contexto de la app + mensaje ≈ 350 tokens; el caché de Haiku 5.5 empieza en 512 tokens, así que aplica):

| Concepto (Claude Haiku 5.5: US$0.10 entrada / US$0.50 salida por MTok, hasta 100 K de prompt) | Tokens | US$ |
| --- | --- | --- |
| Prefijo fijo con caché leído (0.1×) | 3 900 | 0.000039 |
| Prefijo fijo sin caché (primer uso o tras 5 min: escritura 1.25×) | 3 900 | 0.00049 |
| Contexto + mensaje (sin caché) | 350 | 0.000035 |
| Salida de una llamada a herramienta o respuesta corta | 60–100 | 0.00003–0.00005 |
| **Consulta típica (2 vueltas al modelo: acción + respuesta), caché caliente** | | **≈ 0.0003** |
| Consulta típica con caché frío | | ≈ 0.0007 |
| Peor caso (4 vueltas, caché frío) | | ≈ 0.002 |

Es decir, unos **US$0.30 por cada 1 000 consultas** con caché caliente. Con el tope de 40 consultas/día por instalación,
un usuario muy intensivo cuesta como máximo ≈ US$0.08/día y uno normal (≈ 10/día) ≈ US$0.003/día. Las órdenes locales
(«80 por 10», «siguiente»…) cuestan US$0 y suelen ser la mayoría.

**Gemini gratis (`gemini-3.5-flash-lite`):** sin costo (precio de entrada y salida «Free of charge» en la tabla oficial), pero la
capa gratuita tiene cuotas por proyecto que verás en Google AI Studio (RPM, TPM y RPD; el diario se reinicia a medianoche
hora del Pacífico). `gemini-2.5-flash-lite` ya solo se sirve a proyectos que lo usaban antes. Cada consulta
usa 1–3 peticiones, así que alcanza para uso personal o un grupo pequeño; con muchos usuarios verás 429 (la app responde en
modo básico). Además, en la capa gratuita Google puede usar los mensajes para mejorar sus productos: no pongas datos sensibles.
Se activa con `GEMINI_API_KEY` (paso 3).

## 4. Desarrollo local

```bash
npm install
npm run dev          # app en http://localhost:5173 (el coach IA responde sin internet)
npm test             # pruebas unitarias
npm run e2e          # pruebas de extremo a extremo (Playwright)
npx wrangler pages dev dist   # (tras npm run build) probar también las Functions
```

## 5. Respaldo y mantenimiento

- Los datos de cada persona están en su teléfono; con Google además en Firestore.
- **Perfil → Exportar datos** descarga un JSON de respaldo; **Importar** lo restaura.
- Mantenimiento esperado ≈ 0: sin servidores que cuidar, sin base de datos propia, actualizaciones solo con `git push`.
- Si el tráfico crece: Pages Functions Free permite 100k peticiones/día; Firebase Spark ~50k lecturas/día.
