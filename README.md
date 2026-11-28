# Gymfullness

Asistente de gimnasio para el celular (PWA): rutina guiada, descansos con aviso, registro de series por voz o con un toque,
progreso y un asistente de IA. Gratis de operar y casi sin mantenimiento.

**Producción:** https://gymfullness.vercel.app

## Arquitectura

| Capa | Tecnología | Notas |
|---|---|---|
| App | Vite + React 19 + TypeScript (estricto), wouter, zustand | PWA instalable y con modo sin internet |
| Datos | IndexedDB en el teléfono (local-first) | Funciona sin cuenta; el estado se valida al abrir |
| Cuenta (opcional) | Firebase Auth (Google) + Firestore | Cargado bajo demanda; ver `docs/SETUP.md` |
| Asistente | Router local gratis → IA con herramientas (`/api/agent`) | Claude Haiku, Gemini (gratis) o cualquier API compatible con OpenAI |
| Servidor | Funciones sin estado: `functions/api/*` (Cloudflare Pages) y `api/*` (Vercel) | Mismo código, dos entradas |

```
src/
  lib/            lógica pura y probada: motor de entreno, estadísticas, voz, planificador, agente
  store/          estado global (zustand) + persistencia + validación (sanitize)
  screens/        pantallas por área (workout, home, routines, exercises, progress, profile, assistant)
  ui/             sistema de diseño "vidrio" (componentes y gráficos SVG propios)
  data/           biblioteca de 120 ejercicios y plantillas de rutina
functions/        funciones de servidor (coach, agent, proxy de auth de Firebase)
api/              entradas para Vercel que reexportan functions/
tests/e2e/        Playwright (iPhone y Android emulados), incluye pruebas de casos erróneos
docs/             SPEC.md (producto y diseño) y SETUP.md (despliegue y variables)
```

## Comandos

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unitarios (Vitest)
npm run build      # tsc + vite build
npm run e2e        # Playwright; BASE_URL=https://... para probar un despliegue remoto
```

## Despliegue y variables

Ver [`docs/SETUP.md`](docs/SETUP.md). Resumen: conectar el repositorio a Vercel (o Cloudflare Pages) y, opcionalmente,
definir `GEMINI_API_KEY` (IA gratis) o `ANTHROPIC_API_KEY`, y las `VITE_FIREBASE_*` para el login con Google.
Sin ninguna variable la app funciona completa en modo local.

## Notas de seguridad y privacidad

- Las preguntas abiertas a la IA se envían al proveedor configurado. En el plan gratuito de Gemini, Google puede usarlas
  para mejorar sus productos; la app lo avisa y recomienda no incluir datos sensibles.
- `npm audit` reporta alertas altas transitivas de `firebase` (`@grpc/grpc-js`). Es código de servidor que este proyecto
  no ejecuta ni incluye en el bundle del navegador (se usa `firebase/firestore/lite`).
- Los límites por IP y diarios de las funciones son por instancia (en memoria). El control fuerte del gasto es la cuota o el
  tope de facturación de la clave del proveedor.
