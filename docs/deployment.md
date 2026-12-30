# Free deployment

[← Back to the README](../README.md)

This setup needs no credit card. PostgreSQL is the single source of truth: it stores uploaded file bytes, chunks, users and chats. The vector index and BM25 index live in the API's memory and are rebuilt from PostgreSQL on every start, so the free tier's ephemeral disk and sleep cycles lose nothing.

| Piece | Host | Free-tier notes |
|---|---|---|
| PostgreSQL | Supabase | 500 MB. Pauses after a week without activity (resume from the dashboard). |
| API | Render (Docker, [render.yaml](../render.yaml)) | 512 MB RAM. Sleeps after 15 min idle, and the first request after that takes ~1 min. |
| Frontend | Vercel ([frontend/vercel.json](../frontend/vercel.json)) | Static build that calls the API directly via `VITE_API_URL`. |

To fit 512 MB, [backend/Dockerfile.render](../backend/Dockerfile.render) runs the same two MiniLM models through ONNX Runtime ([fastembed](https://github.com/qdrant/fastembed)) instead of PyTorch, in their int8-quantised builds (`ONNX_INT8=true`). Measured in that image under a 512 MB cap: about 190 MB idle, and 445 MB peak while ingesting the six sample documents, answering questions and then running the full benchmark. Quality matched the fp32 models: hybrid + rerank scored R@5 0.968, MRR 0.944 and NDCG@5 0.940 (vs 0.968 / 0.944 / 0.941 in the [main benchmark](evaluation.md#benchmark-results)).

Steps:

1. **Supabase.** Create a project. In **Connect → Session pooler**, copy the URI (`postgresql://postgres.<ref>:<password>@aws-…pooler.supabase.com:5432/postgres`). Use the pooler because Render has no IPv6 route to the direct host. Migrations run automatically.
2. **Render.** Go to **New → Blueprint** and pick this repo. Fill in `DATABASE_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `CORS_ORIGINS` (`["https://<your-app>.vercel.app"]`) and optionally `LLM_API_KEY`. `JWT_SECRET` is generated for you.
3. **Vercel.** Import the repo with **Root Directory** `frontend` and set `VITE_API_URL=https://<your-service>.onrender.com`. Then put the final Vercel URL into Render's `CORS_ORIGINS`, and your API address into `connect-src` in [frontend/vercel.json](../frontend/vercel.json); otherwise the browser blocks every API call.
4. Sign in with the admin account and upload documents in the UI. The CLI `seed` command writes to PostgreSQL directly, and a running in-memory index only picks those documents up after a restart.
