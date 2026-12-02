# Frontend ZitouNet

React / TypeScript / Vite — carte des huileries, réservations et espaces par rôle (FR / AR / EN).

## Lancer

Prérequis : backend Django sur `http://127.0.0.1:8000` (voir le README à la racine).

```bash
npm ci
npm run dev
```

Ouvrir `http://127.0.0.1:5173/`.  
Proxy : `/api`, `/admin`, `/static` → Django. Autre port API :

```bash
ZITOUNET_API_TARGET=http://127.0.0.1:8001 npm run dev
```

## Tests et build

```bash
npm test
npm run build
```
