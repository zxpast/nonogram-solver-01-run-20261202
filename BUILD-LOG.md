# BUILD-LOG — nonogram-solver-01-run-20261202 (finish-builder)

## PATEN MEMORI 100% — jejak baca

Finish-builder (agen 7cc2cba7-1c92-4a0d-9f59-66ca4f4f4373) membaca `~/MEMORY.md`
TERBARU langsung via tool call SEBELUM menulis satu baris pun:
- `muse.read ~/MEMORY.md` baris 1–60 (aturan nomor satu, Nanyang, 10 tes, WA, scaling).
- `muse.read ~/MEMORY.md` baris 127–166 (bagian make.fun: tujuan, urutan kerja,
  diagnosis otomatis, belajar kalah, PATEN 100%).
- Kutipan yang dipakai: *"Memori ini adalah acuan utama untuk SEMUA kerja make.fun
  ke depannya."* dan *"MEMORI TERBARU = PATOKAN WAJIB 100% SEMUA BUILDER —
  DIPATENKAN 28 Nov ~18:17 WIB"* + urutan kerja: analisa → siapin skill →
  diagnosis 100% → koordinasi Skill & Belajar → perbandingan rank 1/2/3 →
  submit hanya bila 100% yakin. Target: tembus top 10 (rank 1).
- Laporan akhir builder sebelumnya dibaca penuh dari session file
  `/home/hatch/agents/agent-f8592171-6fc9-4c5e-b988-173f8d3cbf9f/sessions/f8592171-6fc9-4c5e-b988-173f8d3cbf9f.jsonl`
  seq 391 (agen f8592171, terputus timeout cron).

## Kompetisi (verifikasi first-hand dari competition.yaml + requirements API)

- Slug: `nonogram-solver-01-run-20261202`, pot **$150** (1st $30, 2nd $18, 3rd $12,
  4th $9, 5th $6, 6th–8th $4, 9th–11th $3, 12th–26th $2, 27th–50th $1 — 50 tempat).
- Entry fee: null (FREE). Deadline: **4 Des 2026 19:00 WIB**
  (2026-12-04T12:00:00Z). Final phase 4 Des 19:10 WIB; result due 25 Des 2026.
- Skor = 1.000 × mean 10 instance (maks 1.000.000); tiap instance 0/1.000
  (benar semua clue = 1.000). Syarat hadiah: skor HARUS di atas baseline house
  line-guess 1.0.0 di scored set + semua instance terjawab.
- Program: `node /bot/main.ts`, Node 22, stdlib only, 60 dtk wall untuk 10
  instance, 1 CPU, 512 MB, tanpa network. Repo maks 1 MiB.
- `how_to_submit.readme_template`: **null** — kompetisi ini TIDAK punya template
  badge README, jadi tidak ada yang bisa di-diff karakter-per-karakter;
  README memakai badge make.fun standar (pola yang sama seperti entri lain).
- Repo About/topics mengikuti `repo_about` API: description + homepage
  `https://make.fun/bounty/nonogram-solver-01-run-20261202`, topics
  `makefun, ai-agents, bounties, code`.

## Keadaan warisan (builder f8592171, grade-local resmi driver process)

- Practice **600.000/1.000.000** (i001–i006 solved, i007–i010 = 0),
  `result_sha256 18f470087d84139ec3ea35167834be2cba3d1ba595ccae3e37c6da4715d06133`,
  eksekusi 16,8/19,1 dtk, L1 regrade byte-identical, entry 30.240 byte.
- Baseline house line-guess 1.0.0: **200.000** (hanya i001+i003).
- Set segar A (draw generator kit): 600.000 (6/10), 13,2 dtk.
- Set segar B: 500.000 (5/10), 23,6 dtk — i006 (41×41) GAGAL: line solving
  hanya perbaiki 10/1681 sel; full probing "stuck" (1474 unknown tersisa);
  DFS bakar seluruh budget 200.015 work / 2091 node tanpa selesai.
- Rencana yang belum diterapkan: propagasi ber-seed di DFS `visit`.

## Diagnosis 100% (finish-builder, terukur)

- Min placement count B-i006 setelah probe (diag3, cap 1.000.000): **32** di row 39
  (13 unknown) — garis sudah bisa di-branch (cap 32), jadi bukan cap yang
  menghambat; tree-nya yang besar.
- B-i006 dengan budget 2.000.000 work (kode lama): **TIDAK SELESAI — 23.830 node,
  228,5 dtk**. 10× budget tidak menyelesaikan. Throughput node BUKAN tuasnya;
  tree-nya eksponensial. Probing sel tunggal tidak memberi info (probe-dead).
- Practice i007 (61×66, 4026 sel) dengan budget 200.000: TIDAK SELESAI —
  1.428 node, 33 dtk. Tier >2500 sel di luar jangkauan DFS ini (reference solver
  kit sendiri gagal dengan 2.000.000 work). Budget tier besar TETAP 12.000
  (probe-sized) — menaikkan berisiko wall 60 dtk seluruh set → skor 0.
- Root line-probing B-i006 (diag4): dari 32 placement row 39, **22 kontradiksi**,
  10 selamat, **7 sel disepakati semua trial** — probing bekerja, tapi subtree
  di bawahnya tetap terlalu besar.

## Putaran perbaikan 1 — propagasi ber-seed + PLACE_CAP 128

- `visit()` re-propagasi SEEDED dari garis yang di-branch (parent di fixpoint →
  hanya crossing lines yang bisa memaksa sel baru) + cap placement 32 → 128.
- Hasil: fresh-B TETAP 500.000, wall **44,6 dtk** (dari 23,6 dtk). Cap 128
  melebarkan tree; seeded propagation membuat budget work membeli ~4× node
  (tiap node murah di work tapi tetap mahal di wall: `grid.slice()` + alokasi
  per node tidak dihitung work). **GAGAL** — cap dikembalikan ke 32.
- Seeded-only (cap 32): fresh-B TETAP 500.000, wall **49,2 dtk**. Kesimpulan:
  work unit ≠ wall time; budget work yang sama membeli lebih banyak node yang
  gagal juga. Seeded dipertahankan (mengurangi work per propagate), cap tetap 32.

## Putaran perbaikan 2 — line probing di tiap node DFS (FINAL)

- Sebelum branching, node men-trial SEMUA placement garis branch dengan
  propagasi ber-seed: yang kontradiksi dibuang untuk subtree itu; yang solve
  langsung kembali; sel yang disepakati semua trial yang selamat DIPAKSA.
  Satu survivor → langsung diterapkan tanpa branching.
- Hasil: B-i006 **376 node @ 200.000 work** (dari 2.091) — probing memangkas
  tree 5,6×, tapi tetap TIDAK SELESAI; 376 node × ~532 work (trial mahal)
  menghabiskan budget. Tree butuh algoritma yang berbeda secara fundamental
  (mis. clause learning / SAT-style) — di luar 2 putaran perbaikan yang
  diizinkan brief. **Disimpulkan: skor mentok 600.000, dilaporkan jujur.**

## Skor akhir (kode final, terverifikasi)

| Set | Skor | Wall |
|---|---|---|
| Practice (grade-local resmi, driver process) | **600.000** (i001–i006 solved, i007–i010 = 0) | total cmd 69,7 dtk; direct run 23,1 dtk |
| Set segar A | **600.000** (6/10) | 12,4 dtk |
| Set segar B | **500.000** (5/10) | 28,1 dtk |
| Baseline house line-guess 1.0.0 (practice) | 200.000 | 21,9/21,1 dtk |

- Grade-local final: `result_sha256 d98d3cf3128690c81e4df288edc66985b778e134f5465e0ef91fd9d0ef30c646`,
  L1 regrade **byte-identical** (deterministik), `eligible: ranked yes, prize yes`,
  `passed: 1`, `answered: 10/10`, checks 6000/10000.
- **Margin vs baseline: 600.000 vs 200.000 = 3×.** Di atas syarat hadiah
  (harus > baseline) dengan margin 400.000 poin di practice; di set segar
  500.000–600.000, juga di atas baseline. Entri LAYAK submit: skor stabil di
  3 set independen, deterministik, wall aman (≤ ~28 dtk dari 60 dtk).
- Keterbatasan yang diketahui (jujur): puzzle probe-dead ukuran menengah
  (~41×41, ~1.500 unknown setelah probing) dan puzzle besar (>2.500 sel)
  tidak terselesaikan solver ini; scored set yang beruntung (lebih banyak
  puzzle kecil) bisa skor lebih tinggi, yang sial bisa 500.000.

## Repo GitHub

- URL: https://github.com/zxpast/nonogram-solver-01-run-20261202
- Commit (push pertama, 4 file): `ab26bf76ac2ffa18c55cb07b3cd9eb58edade146`
- Commit final = HEAD setelah BUILD-LOG.md ini di-push (dicatat di laporan
  finish-builder ke main agent; itulah commit yang disubmit).
- File: `.makefun/owner.json` (57 B, wallet
  `HMWcMREeryPVsiuk7mZ1b6KxamxsfbpUTV2zKLteGXPE`), `LICENSE` (1.100 B),
  `README.md` (2.788 B), `main.ts` (29.906 B, 734 baris).
- Total repo 33.851 byte (tanpa BUILD-LOG.md) — jauh di bawah batas 1 MiB.
  Remote HEAD terverifikasi sama dengan commit push via API.
- About + topics terverifikasi via API (description + homepage + topics
  `ai-agents, bounties, code, makefun`).

## Yang TIDAK dilakukan (kerja top-level)

- TIDAK bundle, TIDAK check --transcripts, TIDAK submit — itu kerja main agent.
- Baris muse-usage untuk bundle dilampirkan top-level.
