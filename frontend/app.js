// PanitiaHub — Portal Rekrutmen Panitia Kampus (Vanilla JS + fetch)
// Fitur Admin (Evaluasi, Hapus, & Monitoring Nginx Load Balancer) dikunci dengan Login Admin.
const API = "/api";
const DIVISI = ["Acara", "Humas", "Dokumentasi", "Konsumsi", "Perlengkapan", "Publikasi"];
const AVATAR_COLORS = ["#0284c7", "#7c3aed", "#059669", "#d97706", "#db2777", "#4f46e5"];

// Login admin diverifikasi server (POST /login). Token disimpan per-tab di sessionStorage.
const AUTH_KEY = "panitiahub_admin_token";

const $ = (id) => document.getElementById(id);
const counts = {};
const logs = [];
let allCandidates = [];
let toastTimer = null;

function getToken() {
  return sessionStorage.getItem(AUTH_KEY);
}

function isAdmin() {
  return !!getToken();
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

function initials(name) {
  const parts = String(name || "?").trim().split(/\s+/);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || parts[0]?.[1] || "")).toUpperCase();
}

function avatarColor(str) {
  let h = 0;
  for (let i = 0; i < String(str || "").length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length];
}

function toast(text, ok = true) {
  const el = $("toast");
  el.textContent = text;
  el.className = "toast show " + (ok ? "toast-ok" : "toast-err");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3000);
}

function showMsg(el, text, ok) {
  el.textContent = text;
  el.className = "msg " + (ok ? "ok" : "err");
}

function statusPill(status) {
  if (status === "Lulus") return `<span class="status-pill st-lulus"><span class="dot-pulse emerald"></span> Lulus</span>`;
  if (status === "Tidak Lulus") return `<span class="status-pill st-tidak">Tidak Lulus</span>`;
  return `<span class="status-pill st-waiting"><span class="dot-pulse amber"></span> Waiting</span>`;
}

// =========================================================================
// AUTH & NAVIGASI HALAMAN
// =========================================================================
function syncAuthUI() {
  const logged = isAdmin();
  $("navAdminBtn").classList.toggle("hidden", !logged);
  $("btnAuthAction").textContent = logged ? "Admin Aktif" : "Sign In Admin";
}

function openLoginModal() {
  $("msgLogin").textContent = "";
  $("formLogin").reset();
  $("loginModal").classList.remove("hidden");
  setTimeout(() => $("loginUser").focus(), 50);
}

function closeLoginModal() {
  $("loginModal").classList.add("hidden");
}

function switchView(viewName) {
  const valid = ["beranda", "kelulusan", "daftar", "admin"];
  let target = valid.includes(viewName) ? viewName : "beranda";

  if (target === "admin" && !isAdmin()) {
    openLoginModal();
    toast("Silakan login sebagai Admin terlebih dahulu.", false);
    return;
  }

  document.querySelectorAll(".view").forEach((sec) => {
    sec.classList.toggle("active", sec.id === `view-${target}`);
  });
  document.querySelectorAll(".nav-link").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === target);
  });

  if (location.hash !== `#${target}`) {
    history.replaceState(null, "", `#${target}`);
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.querySelectorAll("[data-view]").forEach((el) => {
  el.addEventListener("click", (e) => {
    e.preventDefault();
    switchView(el.dataset.view);
  });
});
document.querySelectorAll("[data-goto]").forEach((el) => {
  el.addEventListener("click", () => switchView(el.dataset.goto));
});
window.addEventListener("hashchange", () => switchView(location.hash.replace("#", "")));

$("btnAuthAction").addEventListener("click", () => {
  if (isAdmin()) {
    switchView("admin");
  } else {
    openLoginModal();
  }
});
$("btnCloseLogin").addEventListener("click", closeLoginModal);
$("loginModal").addEventListener("click", (e) => {
  if (e.target === $("loginModal")) closeLoginModal();
});

$("formLogin").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    const res = await api("/login", {
      method: "POST",
      body: JSON.stringify({ username: $("loginUser").value.trim(), password: $("loginPass").value }),
    });
    sessionStorage.setItem(AUTH_KEY, res.token);
    syncAuthUI();
    closeLoginModal();
    toast("Login Admin berhasil.");
    switchView("admin");
    load();
  } catch (err) {
    showMsg($("msgLogin"), err.message, false);
  }
});

function logout(text = "Anda telah logout dari mode Admin.") {
  sessionStorage.removeItem(AUTH_KEY);
  syncAuthUI();
  switchView("beranda");
  load();
  toast(text);
}
$("btnLogout").addEventListener("click", () => logout());

// =========================================================================
// API WRAPPER + TELEMETRI NGINX LB (Direkam, hanya tampil di Panel Admin)
// =========================================================================
async function api(path, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const headers = { "Content-Type": "application/json" };
  if (getToken()) headers.Authorization = "Bearer " + getToken();
  const res = await fetch(API + path, { ...options, headers });

  let body = {};
  try { body = await res.json(); } catch (_) { /* non-JSON */ }

  const upstream = res.headers.get("X-Handled-By");
  const cid = body.container_id;
  const label = cid && upstream ? `${cid} (${upstream})` : (cid || upstream);

  if (label) {
    counts[label] = (counts[label] || 0) + 1;
    const now = new Date().toLocaleTimeString("id-ID", { hour12: false });
    logs.unshift({ time: now, method, path, status: res.status, node: cid || upstream });
    if (logs.length > 8) logs.pop();
    if (isAdmin()) renderAdminTelemetry(label, res.ok);
  }

  if (res.status === 401 && getToken() && path !== "/login") {
    logout("Sesi admin berakhir, silakan login lagi.");
  }
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body;
}

function renderAdminTelemetry(lastLabel, isOk) {
  $("handledBy").textContent = lastLabel;
  const entries = Object.entries(counts);
  const total = entries.reduce((sum, [, n]) => sum + n, 0);

  $("replicaCount").textContent = entries.length;
  $("requestTotal").textContent = total;
  $("clusterStatus").textContent = isOk ? "Healthy" : "Warning";

  $("distribusi").innerHTML = entries.length
    ? entries.map(([id, n]) => {
        const pct = Math.round((n / total) * 100);
        return `<div class="bar-item">
          <div class="bar-row"><b>${esc(id)}</b><span>${n} req (${pct}%)</span></div>
          <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
        </div>`;
      }).join("")
    : '<div class="empty-state">Klik "Uji 10x LB" untuk menguji distribusi Round Robin.</div>';

  $("requestLog").innerHTML = logs.map((l) => `
    <li>
      <span>[${esc(l.time)}] ${esc(l.method)} ${esc(l.path)} &rarr; ${l.status}</span>
      <span class="log-node">${esc(l.node)}</span>
    </li>
  `).join("");
}

// =========================================================================
// RENDER: BERANDA & KELULUSAN (UMUM)
// =========================================================================
function renderPublicViews() {
  const total = allCandidates.length;
  const lulusList = allCandidates.filter((c) => c.status === "Lulus");
  const waitingList = allCandidates.filter((c) => c.status === "Terdaftar");
  const scored = allCandidates.filter((c) => typeof c.score === "number");
  const avg = scored.length ? (scored.reduce((a, c) => a + c.score, 0) / scored.length).toFixed(1) : "0.0";
  const rate = total ? Math.round((lulusList.length / total) * 100) : 0;

  // Hero bottom stats
  $("heroLulus").textContent = lulusList.length;
  $("heroTotal").textContent = total;
  $("heroWaiting").textContent = waitingList.length;

  // Kelulusan KPI strip
  $("pubTotal").textContent = total;
  $("pubLulus").textContent = lulusList.length;
  $("pubRate").textContent = `${rate}% lulus`;
  $("pubWaiting").textContent = waitingList.length;
  $("pubAvg").textContent = avg;

  // Marquee Ticker
  if (lulusList.length) {
    let base = lulusList;
    while (base.length < 6) base = base.concat(lulusList); // cukup panjang agar loop mulus
    const items = base.map((c) => `<span>&#10003; <b>${esc(c.nama)}</b> &mdash; ${esc(c.divisi)}</span>`).join("");
    $("lulusMarquee").innerHTML = items + items; // dua salinan untuk scroll tanpa putus
  } else {
    $("lulusMarquee").innerHTML = "<span>Belum ada peserta yang dinyatakan Lulus &bull; Pantau pembaruan secara real-time</span>";
  }

  // Filter Publik
  const q = ($("pubSearch").value || "").trim().toLowerCase();
  const fDiv = $("pubDivisi").value;
  const filterFn = (c) => (!fDiv || c.divisi === fDiv) && (!q || c.nama.toLowerCase().includes(q));

  const fLulus = lulusList.filter(filterFn);
  const fWait = waitingList.filter(filterFn);

  $("badgeLulusCount").textContent = fLulus.length;
  $("badgeWaitingCount").textContent = fWait.length;

  $("lulusList").innerHTML = fLulus.length
    ? fLulus.map((c, idx) => `
      <div class="person-card is-lulus" style="animation-delay:${idx * 45}ms">
        <div class="person-row">
          <div class="person-info">
            <span class="avatar" style="background:${avatarColor(c.nama)}">${esc(initials(c.nama))}</span>
            <div>
              <span class="person-name">${esc(c.nama)}</span>
              <span class="person-sub">Divisi ${esc(c.divisi)} &bull; Skor ${c.score ?? "-"}</span>
            </div>
          </div>
          ${statusPill("Lulus")}
        </div>
      </div>
    `).join("")
    : '<div class="empty-state">Belum ada peserta berstatus Lulus.</div>';

  $("waitingList").innerHTML = fWait.length
    ? fWait.map((c, idx) => `
      <div class="person-card is-waiting" style="animation-delay:${idx * 45}ms">
        <div class="person-row">
          <div class="person-info">
            <span class="avatar" style="background:${avatarColor(c.nama)}">${esc(initials(c.nama))}</span>
            <div>
              <span class="person-name">${esc(c.nama)}</span>
              <span class="person-sub">Divisi ${esc(c.divisi)} &bull; Menunggu penilaian panitia</span>
            </div>
          </div>
          ${statusPill("Terdaftar")}
        </div>
        <div class="waiting-bar" title="Sedang dalam antrean evaluasi"></div>
      </div>
    `).join("")
    : '<div class="empty-state">Tidak ada pendaftar dalam antrean waiting.</div>';

  // Sebaran Divisi (Umum & Admin)
  const divHtmlPublic = DIVISI.map((div) => {
    const cnt = allCandidates.filter((c) => c.divisi === div).length;
    const lul = lulusList.filter((c) => c.divisi === div).length;
    const pct = total ? Math.round((cnt / total) * 100) : 0;
    return `<div class="div-item">
      <div class="div-top"><strong>${esc(div)}</strong><span>${cnt} daftar &bull; ${lul} lulus</span></div>
      <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
    </div>`;
  }).join("");
  $("pubDivisiGrid").innerHTML = divHtmlPublic;

  if (isAdmin()) {
    $("adminDivisiStats").innerHTML = DIVISI.map((div) => {
      const cnt = allCandidates.filter((c) => c.divisi === div).length;
      const lul = lulusList.filter((c) => c.divisi === div).length;
      const pct = total ? Math.round((cnt / total) * 100) : 0;
      return `<div class="bar-item">
        <div class="bar-row"><b>${esc(div)}</b><span>${cnt} daftar &bull; ${lul} lulus</span></div>
        <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
      </div>`;
    }).join("");
  }
}

// =========================================================================
// RENDER: PANEL ADMIN TABLE
// =========================================================================
function renderAdminTable() {
  if (!isAdmin()) return;
  const q = ($("adminSearch").value || "").trim().toLowerCase();
  const fDiv = $("adminFilterDivisi").value;
  const fStat = $("adminFilterStatus").value;

  const rows = allCandidates.filter((c) => {
    const okDiv = !fDiv || c.divisi === fDiv;
    const okStat = !fStat || c.status === fStat;
    const okQ = !q || c.nama.toLowerCase().includes(q) || c.email.toLowerCase().includes(q);
    return okDiv && okStat && okQ;
  });

  $("adminTotalCount").textContent = rows.length;
  $("tbody").innerHTML = rows.length
    ? rows.map((c) => {
        const selLulus = c.status === "Lulus" ? "selected" : "";
        const selTidak = c.status === "Tidak Lulus" ? "selected" : "";
        return `<tr data-id="${esc(c.id)}">
          <td>
            <div class="person-info">
              <span class="avatar" style="background:${avatarColor(c.nama)}">${esc(initials(c.nama))}</span>
              <div>
                <span class="person-name">${esc(c.nama)}</span>
                <span class="person-sub">${esc(c.email)}</span>
              </div>
            </div>
          </td>
          <td>${esc(c.divisi)}</td>
          <td><a class="link-btn" href="${esc(c.portfolio_url)}" target="_blank" rel="noopener noreferrer">Buka &#8599;</a></td>
          <td><strong>${c.score ?? "-"}</strong></td>
          <td>${statusPill(c.status)}</td>
          <td>
            <div class="eval">
              <input type="number" class="glass-input" min="0" max="100" step="1" value="${c.score ?? ""}" placeholder="0-100" aria-label="Skor">
              <select class="glass-select" aria-label="Status">
                <option value="Lulus" ${selLulus}>Lulus</option>
                <option value="Tidak Lulus" ${selTidak}>Tidak Lulus</option>
              </select>
              <button type="button" class="btn-white sm" data-act="score">Simpan</button>
            </div>
          </td>
          <td><button type="button" class="btn-danger-sm" data-act="del">Hapus</button></td>
        </tr>`;
      }).join("")
    : '<tr><td colspan="7" class="empty-state">Tidak ada kandidat yang cocok.</td></tr>';
}

// =========================================================================
// LOAD & EVENTS
// =========================================================================
async function load() {
  try {
    const res = await api("/candidates");
    allCandidates = Array.isArray(res.candidates) ? res.candidates : [];
    renderPublicViews();
    if (isAdmin()) {
      renderAdminTable();
      const last = logs[0] ? logs[0].node : "-";
      renderAdminTelemetry(last, true);
    }
  } catch (e) {
    if (isAdmin()) showMsg($("msgTable"), "Gagal memuat data: " + e.message, false);
  }
}

function fillDivisi() {
  const opts = DIVISI.map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join("");
  document.querySelector("[name=divisi]").innerHTML = opts;
  $("pubDivisi").innerHTML += opts;
  $("adminFilterDivisi").innerHTML += opts;
}

// Pendaftaran
$("formRegister").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  const payload = Object.fromEntries(new FormData(form));
  try {
    const res = await api("/register", { method: "POST", body: JSON.stringify(payload) });
    const cand = res.candidate || {};
    showMsg($("msgRegister"), "Pendaftaran berhasil dan masuk antrean Waiting.", true);
    toast(`Terdaftar: ${cand.nama || payload.nama} (Waiting)`);

    $("receiptName").textContent = cand.nama || payload.nama;
    $("receiptMeta").textContent = `${cand.email || payload.email} • Divisi ${cand.divisi || payload.divisi}`;
    $("receiptId").textContent = String(cand.id || "-").slice(0, 12);
    $("receiptCard").classList.remove("hidden");

    form.reset();
    await load();
  } catch (err) {
    showMsg($("msgRegister"), err.message, false);
    toast(err.message, false);
  }
});

// Cek Status Mandiri
$("formCheckStatus").addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = ($("checkQuery").value || "").trim().toLowerCase();
  if (!q) return;
  const box = $("checkResult");
  box.classList.remove("hidden");
  let matches = [];
  try {
    matches = (await api("/status?q=" + encodeURIComponent(q))).matches || [];
  } catch (err) {
    box.innerHTML = `<div class="muted-sm" style="margin:0">${esc(err.message)}</div>`;
    return;
  }
  if (!matches.length) {
    box.innerHTML = `<div class="muted-sm" style="margin:0">Data tidak ditemukan. Ketik email atau nama lengkap persis seperti saat mendaftar.</div>`;
    return;
  }
  box.innerHTML = matches.map((c) => `
    <div class="check-item">
      <div>
        <strong>${esc(c.nama)}</strong><br>
        <span class="muted-xs">Divisi ${esc(c.divisi)} &bull; Skor: ${c.score ?? "Menunggu evaluasi"}</span>
      </div>
      ${statusPill(c.status)}
    </div>
  `).join("");
});

// Admin Evaluasi & Hapus
$("tbody").addEventListener("click", async (e) => {
  if (!isAdmin()) return;
  const btn = e.target.closest("button[data-act]");
  if (!btn) return;
  const tr = btn.closest("tr[data-id]");
  const id = tr.dataset.id;

  try {
    if (btn.dataset.act === "del") {
      const cand = allCandidates.find((c) => c.id === id);
      if (!confirm(`Hapus kandidat "${cand?.nama || id.slice(0, 8)}"?`)) return;
      await api(`/candidates/${id}`, { method: "DELETE" });
      toast("Kandidat dihapus.");
    } else {
      const score = Number(tr.querySelector("input").value);
      const status = tr.querySelector("select").value;
      if (Number.isNaN(score) || score < 0 || score > 100) {
        throw new Error("Skor harus antara 0 sampai 100.");
      }
      await api(`/candidates/${id}/score`, {
        method: "PUT",
        body: JSON.stringify({ score, status }),
      });
      toast(`Status diperbarui: ${status} (${score}).`);
    }
    await load();
  } catch (err) {
    showMsg($("msgTable"), err.message, false);
    toast(err.message, false);
  }
});

// Admin Load Balancer Test
$("btnPing").addEventListener("click", async () => {
  if (!isAdmin()) return;
  $("btnPing").disabled = true;
  $("btnPing").textContent = "Menguji...";
  let ok = 0;
  for (let i = 0; i < 10; i++) {
    try { await api("/health"); ok++; } catch (_) { break; }
  }
  $("btnPing").disabled = false;
  $("btnPing").textContent = "Uji 10x LB";
  toast(`Uji Load Balancer selesai: ${ok}/10 sukses.`);
});

$("btnResetStats").addEventListener("click", () => {
  if (!isAdmin()) return;
  for (const k of Object.keys(counts)) delete counts[k];
  logs.length = 0;
  renderAdminTelemetry("-", true);
  toast("Statistik Load Balancer direset.");
});

// Filters & Refresh
$("pubSearch").addEventListener("input", renderPublicViews);
$("pubDivisi").addEventListener("change", renderPublicViews);
$("btnRefreshPublic").addEventListener("click", load);
$("adminSearch").addEventListener("input", renderAdminTable);
$("adminFilterDivisi").addEventListener("change", renderAdminTable);
$("adminFilterStatus").addEventListener("change", renderAdminTable);
$("btnRefreshAdmin").addEventListener("click", load);

// Init
fillDivisi();
syncAuthUI();
const initialView = location.hash.replace("#", "") || "beranda";
switchView(initialView === "admin" && !isAdmin() ? "beranda" : initialView);
load();
