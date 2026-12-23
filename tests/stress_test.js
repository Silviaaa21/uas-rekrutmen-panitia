import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [
    { duration: '15s', target: 20 }, // Ramp-up ke 20 Virtual Users
    { duration: '30s', target: 50 }, // Beban puncak 50 Virtual Users
    { duration: '15s', target: 0 },  // Ramp-down ke 0
  ],
  thresholds: {
    http_req_duration: ['p(95)<300'], // Target p(95) < 300 ms
    http_req_failed: ['rate<0.01'],   // Error rate < 1%
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://nginx:80';

export default function () {
  // 1. Cek Health
  const resHealth = http.get(`${BASE_URL}/health`);
  check(resHealth, { 'GET /health 200': (r) => r.status === 200 });

  // 2. Ambil daftar kandidat
  const resList = http.get(`${BASE_URL}/candidates`);
  check(resList, { 'GET /candidates 200': (r) => r.status === 200 });

  // 3. Daftarkan kandidat baru
 const payload = JSON.stringify({
  nama: `Kandidat ${__VU}-${__ITER}`,
  email: `kandidat${__VU}.${__ITER}@kampus.ac.id`,
  divisi: 'Acara',
  portfolio_url: 'https://example.com/portfolio',
 });

 const params = {
  headers: { 'Content-Type': 'application/json' },
 };

 const resCreate = http.post('http://nginx/register', payload, params);
 check(resCreate, {
  'POST /register 201': (r) => r.status === 201,
 });

  // 4. Update skor & hapus kandidat jika berhasil dibuat
  if (resCreate.status === 201) {
    const body = resCreate.json();
    const id = body.id || (body.data && body.data.id);

    if (id) {
      const scorePayload = JSON.stringify({ score: 90, status: 'Lulus' });
      const resScore = http.put(
        `${BASE_URL}/candidates/${id}/score`,
        scorePayload,
        params
      );
      check(resScore, { 'PUT /score 200': (r) => r.status === 200 });

      const resDel = http.del(`${BASE_URL}/candidates/${id}`);
      check(resDel, { 'DELETE 200': (r) => r.status === 200 });
    }
  }

  sleep(0.5);
}
