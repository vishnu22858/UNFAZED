# Backend deployment configuration

## Render

Set `NODE_ENV=production` and set `FRONTEND_URL` to the public HTTPS **origin** of the deployed frontend, for example `https://your-app.vercel.app`. Use only the scheme and host (plus an optional port); do not include a path, query, or fragment.

`FRONTEND_URL` is required for production startup. The API uses this same validated origin to build booking intake links and to allow browser API and Socket.IO traffic. If it is missing or invalid, the backend exits with a configuration error instead of starting with a localhost link or open CORS policy. Update this variable in the Render service's Environment settings and redeploy after changing the frontend domain.

Do not set `FRONTEND_ALLOWED_ORIGINS` in production. It is an optional, comma-separated list of extra loopback origins for local development only, such as `http://127.0.0.1:5173` when the canonical local origin is `http://localhost:5173`.

## Local development

The backend defaults to `http://localhost:5173` when running outside production and `FRONTEND_URL` is unset, preserving the Vite development setup. The backend `.env.example` includes the local value. Set `FRONTEND_URL` explicitly if the frontend uses a different local origin.
