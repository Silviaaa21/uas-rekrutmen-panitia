# Sistem Rekrutmen & Seleksi Panitia Kampus (Topik #9)

Repositori: https://github.com/Silviaaa21/uas-rekrutmen-panitia

## Identitas Kelompok & Pembagian Peran
- Anggota 1 (Backend REST API & Persistensi Data): [Adinda Putri Silvia] - [101012300197]
- Anggota 2 (Frontend UI, Nginx LB & Compose): [Aldora Rian Perdana] - [101012300289]
- Anggota 3 (Stress Test k6, Jenkins CI/CD & Docs): [Hanifah Kamiliya Darmawan] - [101012300127]

## Arsitektur Jaringan & Volume
`Client -> Nginx LB (8080) [app-net] -> Backend Flask/Python (Scale N Replika) -> Named Volume: event-recruitment-data`

## Daftar Endpoint API (Topik #9)
- `GET /candidates`
- `POST /register`
- `PUT /candidates/{id}/score`
- `DELETE /candidates/{id}`
- `GET /health`

## Panduan Menjalankan Secara Lokal
```bash
git clone [https://github.com/Silviaaa21/uas-rekrutmen-panitia.git](https://github.com/Silviaaa21/uas-rekrutmen-panitia.git)
cd uas-rekrutmen-panitia
docker compose up -d --build --scale backend=2
```

## Hasil Benchmark Grafana k6 (1 vs 2-3 Replika)
| Skenario | Throughput (RPS) | p(95) Latency | Error Rate | Data Received | Status |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Replika Backend (Skenario A) | 137.34 req/s | 102.48 ms | 0.00% | 457 MB | Lulus |
| Replika Backend (Skenario B) | 98.08 req/s | 287.67 ms | 0.00% | 887 MB | Lulus |

## Akun Admin
- Username: admin
- Password: panitia2026
- Login: buka http://localhost:8080, klik Sign In Admin di pojok kanan atas.
