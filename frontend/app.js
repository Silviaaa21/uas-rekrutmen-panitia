// Vanilla JS + fetch(). Seluruh request melewati Nginx Reverse Proxy Load Balancer.
const API = "/api";
const DIVISI = ["Acara", "Humas", "Dokumentasi", "Konsumsi", "Perlengkapan", "Publikasi"];
const $ = (id) => document.getElementById(id);
const counts = {}; // { labelKontainer: jumlah request }

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

function show(el, text, ok) {
  el.textContent = text;
  el.className = "msg " + (ok ? "ok" : "err");
}

function statusClass(status) {
  if (status === "Lulus") return "status status-lulus";
  if (status === "Tidak Lulus") return "status status-tidak-lulus";
  return "status status-terdaftar";
}

// Pembungkus fetch: mencatat container_id & header X-Handled-By sebagai bukti Load Balancing.
async function api(path, options = {}) {
  const res = await fetch(API + path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });

  let body = {};
  try {
    body = await res.json();
  } catch (_) {
    /* respons non-JSON */
  }

  const upstream = res.headers.get("X-Handled-By");
  const cid = body.container_id;
  const label = cid && upstream ? `${cid} (${upstream})` : (cid || upstream);
  if (label) {
    counts[label] = (counts[label] || 0) + 1;
    renderDistribusi(label);
  }

  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body;
}

function renderDistribusi(last) {
  $("handledBy").textContent = last;
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  $("distribusi").innerHTML = Object.entries(counts)
    .map(([id, n]) => `<div><b>${esc(id)}</b>${n} request (${Math.round((n / total) * 100)}%)</div>`)
    .join("");
}

function fillDivisi() {
  const opts = DIVISI.map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join("");
  document.querySelector("[name=divisi]").innerHTML = opts;
  $("filterDivisi").innerHTML += opts;
}

async function load() {
  try {
    const res = await api("/candidates");
    const list = Array.isArray(res.candidates) ? res.candidates : [];
    const f = $("filterDivisi").value;
    const rows = list.filter((c) => !f || c.divisi === f);
    $("totalCount").textContent = rows.length;
    $("tbody").innerHTML = rows.length
      ? rows.map(rowHtml).join("")
      : '<tr><td colspan="9">Belum ada kandidat.</td></tr>';
  } catch (e) {
    show($("msgTable"), "Gagal memuat data: " + e.message, false);
  }
}

function rowHtml(c) {
  const shortId = String(c.id || "").slice(0, 8);
  const selLulus = c.status === "Lulus" ? "selected" : "";
  const selTidak = c.status === "Tidak Lulus" ? "selected" : "";
  return `<tr data-id="${esc(c.id)}">
    <td class="mono" title="${esc(c.id)}">${esc(shortId)}</td>
    <td>${esc(c.nama)}</td>
    <td>${esc(c.email)}</td>
    <td>${esc(c.divisi)}</td>
    <td><a href="${esc(c.portfolio_url)}" target="_blank" rel="noopener noreferrer">buka</a></td>
    <td>${c.score ?? "-"}</td>
    <td class="${statusClass(c.status)}">${esc(c.status)}</td>
    <td>
      <div class="eval">
        <input type="number" min="0" max="100" step="1" value="${c.score ?? ""}" placeholder="0-100" aria-label="score">
        <select aria-label="status">
          <option value="Lulus" ${selLulus}>Lulus</option>
          <option value="Tidak Lulus" ${selTidak}>Tidak Lulus</option>
        </select>
        <button type="button" data-act="score">Simpan</button>
      </div>
    </td>
    <td><button type="button" class="danger" data-act="del">Hapus</button></td>
  </tr>`;
}

$("formRegister").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  const payload = Object.fromEntries(new FormData(form));
  try {
    const res = await api("/register", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    const cand = res.candidate || {};
    show($("msgRegister"), `Terdaftar: ${cand.nama || payload.nama} (${String(cand.id || "").slice(0, 8)})`, true);
    form.reset();
    load();
  } catch (err) {
    show($("msgRegister"), err.message, false);
  }
});

$("tbody").addEventListener("click", async (e) => {
  const btn = e.target.closest("button[data-act]");
  if (!btn) return;
  const tr = btn.closest("tr");
  const id = tr.dataset.id;
  try {
    if (btn.dataset.act === "del") {
      if (!confirm(`Hapus kandidat ${id.slice(0, 8)}?`)) return;
      await api(`/candidates/${id}`, { method: "DELETE" });
      show($("msgTable"), `Kandidat ${id.slice(0, 8)} dihapus.`, true);
    } else {
      const score = Number(tr.querySelector("input").value);
      const status = tr.querySelector("select").value;
      if (Number.isNaN(score) || score < 0 || score > 100) {
        throw new Error("Skor harus berupa angka antara 0 dan 100");
      }
      await api(`/candidates/${id}/score`, {
        method: "PUT",
        body: JSON.stringify({ score, status }),
      });
      show($("msgTable"), `Skor kandidat ${id.slice(0, 8)} disimpan.`, true);
    }
    load();
  } catch (err) {
    show($("msgTable"), err.message, false);
  }
});

$("filterDivisi").addEventListener("change", load);

// Uji distribusi beban: 10 request GET /health berurutan
$("btnPing").addEventListener("click", async () => {
  $("btnPing").disabled = true;
  for (let i = 0; i < 10; i++) {
    try {
      await api("/health");
    } catch (_) {
      break;
    }
  }
  $("btnPing").disabled = false;
});

fillDivisi();
load();
