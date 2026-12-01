# DCS

港龍貨櫃場管理系統（雪櫃表、路線圖、埋數、PDF 文件庫）。

Repo：https://github.com/DCS-AI-ADMIN/DCS

This project was bootstrapped with [v0](https://v0.app). You can keep iterating there:

[Continue working on v0 →](https://v0.app/chat/projects/prj_6IT3EtseQcQwNFjfutf9B2wnHrCs)

## Setup

1. Copy `.env.example` to `.env.local` and fill in Supabase (+ optional AI gateway) values.
2. Apply SQL under `supabase/migrations` to your Supabase project.
3. PDF routes need `fonts/NotoSansTC-*.otf` (vendored; see `fonts/SOURCE.txt`).
4. Install and run:

```bash
pnpm install
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

## Scripts

```bash
pnpm dev        # local development
pnpm build      # production build
pnpm typecheck  # TypeScript (`tsc --noEmit`)
pnpm start      # run production server
```

## Learn More

- [Next.js Documentation](https://nextjs.org/docs)
- [v0 Documentation](https://v0.app/docs)
