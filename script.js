const API = "api.php";

// ==========================================
// KONFIGURASI FIREBASE ADMIN TUNGGAL
// ==========================================
const firebaseConfig = {
  apiKey: "AIzaSyABnpRn4p451CsSI_L--xj_lhYzXl9y_80",
  authDomain: "hidroponik-39219.firebaseapp.com",
  projectId: "hidroponik-39219",
  appId: "1:359965157093:web:275cefccff0b4230a1960c"
};
const ADMIN_UID = "J4B92h7dgvOTFZRWKxyOtMYe2ok2";

firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();

let currentUser = null;
let isAdmin = false;

// Konfigurasi durasi pengurasan peristaltik (samakan dengan DURASI_BUANG_DETIK di api.php & ESP32 = 10 menit)
const DURASI_BUANG_DETIK = 600;
let drainTimerInterval = null;
let sisaDetikBuang = 0;
let sedangMenguras = false;
let sudahNotifPermintaanBuang = false;
let latestKlasifikasi = 'Sedang';

function formatDurasi(detik) {
  const total = Math.max(0, Math.floor(Number(detik) || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function getDrainAlertElements() {
  const banner = document.getElementById('drainAlertBanner');
  if (!banner) return {};
  return {
    banner,
    iconBox: document.getElementById('drainAlertIconBox'),
    title: document.getElementById('drainAlertTitle') || banner.querySelector('h3'),
    desc: document.getElementById('drainAlertDesc') || banner.querySelector('p'),
    dismissBtn: document.getElementById('drainDismissBtn'),
    alertBtn: document.getElementById('drainAlertBtn') || banner.querySelector('button:last-of-type')
  };
}

lucide.createIcons();

// ==========================================
// 1. NOTIFIKASI TOAST INTERAKTIF
// ==========================================
function showToast(pesan, tipe = 'info', durasi = 3200) {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const gaya = {
    success: {
      bg: 'bg-navy-850/95 border-emerald-500/50 text-emerald-200',
      ikon: 'check-circle-2',
      warnaIkon: 'text-emerald-400'
    },
    warning: {
      bg: 'bg-navy-850/95 border-amber-500/50 text-amber-200',
      ikon: 'alert-triangle',
      warnaIkon: 'text-amber-400'
    },
    error: {
      bg: 'bg-navy-850/95 border-rose-500/50 text-rose-200',
      ikon: 'x-circle',
      warnaIkon: 'text-rose-400'
    },
    info: {
      bg: 'bg-navy-850/95 border-sky-500/50 text-sky-200',
      ikon: 'info',
      warnaIkon: 'text-sky-400'
    }
  }[tipe] || {
    bg: 'bg-navy-850/95 border-slate-700 text-slate-200',
    ikon: 'info',
    warnaIkon: 'text-sky-400'
  };

  const toast = document.createElement('div');
  toast.className = `pointer-events-auto flex items-start gap-2.5 px-3.5 py-3 rounded-2xl border shadow-xl backdrop-blur-md text-xs font-medium transition-all duration-300 opacity-0 -translate-y-2 cursor-pointer ${gaya.bg}`;
  toast.innerHTML = `
    <i data-lucide="${gaya.ikon}" class="w-4 h-4 shrink-0 mt-0.5 ${gaya.warnaIkon}"></i>
    <span class="flex-1 leading-relaxed">${pesan}</span>
  `;

  toast.onclick = () => hapusToast(toast);
  container.appendChild(toast);
  if (window.lucide) lucide.createIcons();

  requestAnimationFrame(() => {
    toast.classList.remove('opacity-0', '-translate-y-2');
    toast.classList.add('opacity-100', 'translate-y-0');
  });

  setTimeout(() => hapusToast(toast), durasi);
}

function hapusToast(el) {
  if (!el || !el.parentNode) return;
  el.classList.remove('opacity-100', 'translate-y-0');
  el.classList.add('opacity-0', '-translate-y-2');
  setTimeout(() => el.remove(), 250);
}

// ==========================================
// 2. LOGIN MODAL / BOTTOM SHEET & AUTENTIKASI
// ==========================================
function openLoginModal() {
  const modal = document.getElementById('loginModal');
  const errBox = document.getElementById('loginError');
  if (errBox) errBox.classList.add('hidden');
  if (modal) {
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    setTimeout(() => document.getElementById('loginEmail')?.focus(), 100);
  }
}

function closeLoginModal() {
  const modal = document.getElementById('loginModal');
  if (modal) {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }
}

function handleAuthButtonClick() {
  if (isAdmin) {
    auth.signOut();
    showToast('Anda telah keluar dari mode Admin.', 'info');
  } else {
    openLoginModal();
  }
}

async function submitLogin(event) {
  event.preventDefault();
  const email = document.getElementById('loginEmail').value.trim();
  const password = document.getElementById('loginPassword').value;
  const errBox = document.getElementById('loginError');
  const submitBtn = document.getElementById('btnSubmitLogin');

  errBox.classList.add('hidden');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Memverifikasi...';

  try {
    const cred = await auth.signInWithEmailAndPassword(email, password);
    if (cred.user.uid !== ADMIN_UID) {
      await auth.signOut();
      throw new Error("Akun ini bukan Admin yang diizinkan.");
    }
    document.getElementById('loginForm').reset();
    closeLoginModal();
    showToast('Login berhasil. Kendali pompa telah dibuka.', 'success');
  } catch (err) {
    errBox.textContent = (err.code === 'auth/invalid-credential' || err.code === 'auth/wrong-password')
      ? 'Email atau password admin salah.'
      : err.message;
    errBox.classList.remove('hidden');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Masuk ke Kontrol';
  }
}

auth.onAuthStateChanged((user) => {
  if (user && user.uid === ADMIN_UID) {
    currentUser = user;
    isAdmin = true;
  } else {
    if (user) auth.signOut();
    currentUser = null;
    isAdmin = false;
  }
  updateAuthUI();
  updateModeUI(currentMode);
});

function updateAuthUI() {
  const authButtons = document.querySelectorAll('.js-auth-btn');
  const btnSettings = document.getElementById('btnAuthSettings');
  const adminDesc = document.getElementById('adminDescText');
  const badgeKunci = document.getElementById('badgeKunciKontrol');

  if (isAdmin) {
    authButtons.forEach(btn => {
      btn.className = "js-auth-btn px-3 lg:px-4 py-1.5 lg:py-2 rounded-full border border-rose-400/60 bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-[11px] lg:text-xs font-semibold tracking-wide whitespace-nowrap shrink-0 transition-all active:scale-95";
      btn.textContent = "Logout Admin";
    });
    if (btnSettings) {
      btnSettings.className = "w-full py-2.5 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-300 font-bold text-xs transition-all";
      btnSettings.textContent = "Logout Admin";
    }
    if (adminDesc) {
      adminDesc.textContent = "Akses admin aktif. Anda dapat mengubah mode AUTO/MANUAL, menyetujui pembuangan air, menyalakan pompa, dan mengonfirmasi pengisian ulang.";
    }
    if (badgeKunci) {
      badgeKunci.className = "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 whitespace-nowrap";
      badgeKunci.innerHTML = `<i data-lucide="unlock" class="w-3 h-3 shrink-0"></i><span>Admin Aktif</span>`;
    }
  } else {
    authButtons.forEach(btn => {
      btn.className = "js-auth-btn px-3 lg:px-4 py-1.5 lg:py-2 rounded-full border border-emerald-400/60 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 text-[11px] lg:text-xs font-semibold tracking-wide whitespace-nowrap shrink-0 transition-all active:scale-95";
      btn.textContent = "Login Admin";
    });
    if (btnSettings) {
      btnSettings.className = "w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-navy-950 font-bold text-xs transition-all";
      btnSettings.textContent = "Login Admin";
    }
    if (adminDesc) {
      adminDesc.textContent = "Saat ini Anda berada dalam mode pemantauan publik. Login sebagai admin untuk membuka kunci kontrol pompa, konfirmasi pembuangan, dan konfirmasi isi ulang.";
    }
    if (badgeKunci) {
      badgeKunci.className = "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30 whitespace-nowrap";
      badgeKunci.innerHTML = `<i data-lucide="lock" class="w-3 h-3 shrink-0"></i><span>Terkunci</span>`;
    }
  }

  lucide.createIcons();
}

// ==========================================
// 3. CHARTS (SPARKLINES + GRAFIK DETAIL)
// ==========================================
let sparkPhChart, sparkTdsChart, sparkSuhuChart;
let fullPhChart, fullTdsChart, fullSuhuChart;

function createGradient(ctx, colorHex, height) {
  const gradient = ctx.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, colorHex + '55');
  gradient.addColorStop(1, colorHex + '00');
  return gradient;
}

function initCharts() {
  const sparkOptions = {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 300 },
    plugins: { legend: { display: false }, tooltip: { enabled: false } },
    scales: { x: { display: false }, y: { display: false } },
    elements: { point: { radius: 0 } }
  };

  const makeSpark = (canvasId, colorHex) => {
    const ctx = document.getElementById(canvasId).getContext('2d');
    return new Chart(ctx, {
      type: 'line',
      data: {
        labels: [],
        datasets: [{
          data: [],
          borderColor: colorHex,
          backgroundColor: createGradient(ctx, colorHex, 48),
          borderWidth: 2.5,
          tension: 0.45,
          fill: true
        }]
      },
      options: sparkOptions
    });
  };

  sparkPhChart = makeSpark('sparkPhChart', '#34d399');
  sparkTdsChart = makeSpark('sparkTdsChart', '#38bdf8');
  sparkSuhuChart = makeSpark('sparkSuhuChart', '#2dd4bf');

  const fullOptions = {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 350 },
    plugins: { legend: { display: false }, tooltip: { mode: 'index', intersect: false } },
    scales: {
      x: { ticks: { font: { size: 10 }, color: '#64748b', maxTicksLimit: 6 }, grid: { display: false } },
      y: { ticks: { font: { size: 10 }, color: '#64748b' }, grid: { color: 'rgba(51, 65, 85, 0.3)', drawBorder: false } }
    },
    interaction: { mode: 'nearest', axis: 'x', intersect: false }
  };

  const makeFullChart = (canvasId, label, colorHex, yExtra = {}) => {
    const ctx = document.getElementById(canvasId).getContext('2d');
    return new Chart(ctx, {
      type: 'line',
      data: {
        labels: [],
        datasets: [{
          label: label,
          data: [],
          borderColor: colorHex,
          backgroundColor: createGradient(ctx, colorHex, 200),
          borderWidth: 2.5,
          tension: 0.4,
          pointRadius: 0,
          pointHoverRadius: 5,
          pointBackgroundColor: colorHex,
          fill: true
        }]
      },
      options: {
        ...fullOptions,
        scales: {
          ...fullOptions.scales,
          y: { ...fullOptions.scales.y, ...yExtra }
        }
      }
    });
  };

  fullPhChart = makeFullChart('fullPhChart', 'pH', '#34d399', { min: 4, max: 8 });
  fullTdsChart = makeFullChart('fullTdsChart', 'TDS (ppm)', '#38bdf8', { min: 0 });
  fullSuhuChart = makeFullChart('fullSuhuChart', 'Suhu (°C)', '#2dd4bf', { min: 15, max: 40 });
}

initCharts();

// ==========================================
// 4. UPDATE SENSOR & NAIVE BAYES (4 KELAS)
// ==========================================
function updateLatest(d) {
  const ph = parseFloat(d.ph), tds = parseFloat(d.tds), suhu = parseFloat(d.suhu);

  document.getElementById('valPH').textContent = ph.toFixed(2);
  document.getElementById('valTDS').textContent = Math.round(tds);
  document.getElementById('valSuhu').textContent = suhu.toFixed(1);

  const phOk = ph >= 5.5 && ph <= 6.5;
  const tdsOk = tds >= 800 && tds <= 1500;
  const suhuOk = suhu >= 20 && suhu <= 28;

  const setMiniBadge = (id, ok, okText, warnText) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = ok ? okText : warnText;
    el.className = ok
      ? 'text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-semibold truncate'
      : 'text-[10px] px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-400 font-semibold truncate';
  };

  setMiniBadge('stsPH', phOk, 'Ideal', 'Cek pH');
  setMiniBadge('stsTDS', tdsOk, 'Cukup', 'Cek PPM');
  setMiniBadge('stsSuhu', suhuOk, 'Ideal', 'Cek Suhu');

  const rawKlas = d.klasifikasi ? d.klasifikasi.trim() : 'Sedang';
  latestKlasifikasi = rawKlas;
  const statusLower = rawKlas.toLowerCase();
  const pill = document.getElementById('klasPill');

  if (statusLower === 'baik') {
    pill.className = 'text-[11px] font-bold px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 whitespace-nowrap';
  } else if (statusLower === 'sedang') {
    pill.className = 'text-[11px] font-bold px-3 py-1 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 whitespace-nowrap';
  } else if (statusLower === 'buruk') {
    pill.className = 'text-[11px] font-bold px-3 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 whitespace-nowrap';
  } else {
    pill.className = 'text-[11px] font-bold px-3 py-1 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40 whitespace-nowrap animate-pulse';
  }
  pill.textContent = rawKlas;

  const pBaik = d.prob_baik || 0;
  const pSedang = d.prob_sedang || 0;
  const pBuruk = d.prob_buruk || 0;
  const pSangatBuruk = d.prob_sangat_buruk || 0;

  document.getElementById('probBaikBar').style.width = pBaik + '%';
  document.getElementById('probBaikText').textContent = pBaik + '%';
  document.getElementById('probSedangBar').style.width = pSedang + '%';
  document.getElementById('probSedangText').textContent = pSedang + '%';
  document.getElementById('probBurukBar').style.width = pBuruk + '%';
  document.getElementById('probBurukText').textContent = pBuruk + '%';
  document.getElementById('probSangatBurukBar').style.width = pSangatBuruk + '%';
  document.getElementById('probSangatBurukText').textContent = pSangatBuruk + '%';
}

// ==========================================
// 5. COUNTDOWN DURASI PEMBUANGAN AIR (10 MENIT / MM:SS)
// ==========================================
function mulaiCountdownBuang(detik = DURASI_BUANG_DETIK) {
  if (sedangMenguras) {
    if (Math.abs(sisaDetikBuang - detik) > 3) {
      sisaDetikBuang = detik;
    }
    return;
  }

  sedangMenguras = true;
  sisaDetikBuang = detik;

  const badge = document.getElementById('drainCountdownBadge');
  const stsBuang = document.getElementById('stsPompaBuang');
  const iconBox = document.getElementById('iconBoxPompaBuang');
  const { desc } = getDrainAlertElements();

  if (badge) {
    badge.classList.remove('hidden');
    badge.textContent = `Menguras: ${formatDurasi(sisaDetikBuang)}`;
  }
  if (iconBox) iconBox.classList.add('animate-pulse', 'ring-2', 'ring-rose-500/50');

  clearInterval(drainTimerInterval);
  drainTimerInterval = setInterval(() => {
    sisaDetikBuang--;

    if (sisaDetikBuang > 0) {
      if (badge) badge.textContent = `Menguras: ${formatDurasi(sisaDetikBuang)}`;
      if (stsBuang) {
        stsBuang.textContent = `Menguras (${formatDurasi(sisaDetikBuang)} tersisa)`;
        stsBuang.className = 'text-[11px] font-semibold text-rose-400';
      }
      if (desc) {
        desc.textContent = `Pompa buang sedang aktif (${formatDurasi(sisaDetikBuang)} tersisa). Sirkulasi dihentikan sementara.`;
      }
    } else {
      hentikanCountdownBuang(true);
    }
  }, 1000);
}

function hentikanCountdownBuang(selesaiOtomatis = false) {
  clearInterval(drainTimerInterval);
  drainTimerInterval = null;
  sedangMenguras = false;
  sisaDetikBuang = 0;

  const badge = document.getElementById('drainCountdownBadge');
  const iconBox = document.getElementById('iconBoxPompaBuang');
  const btnReset = document.getElementById('btnResetBuang');
  const { title, desc, dismissBtn, alertBtn } = getDrainAlertElements();

  if (badge) badge.classList.add('hidden');
  if (iconBox) iconBox.classList.remove('animate-pulse', 'ring-2', 'ring-rose-500/50');

  if (selesaiOtomatis) {
    showToast('Pengurasan 10 menit selesai! Isi ulang tandon lalu tekan Konfirmasi Isi Ulang.', 'info', 5000);
    if (dismissBtn) dismissBtn.classList.add('hidden');
    if (title) {
      title.className = 'text-sm font-bold text-rose-300';
      title.textContent = 'Pembuangan Selesai — Menunggu Pengisian Ulang';
    }
    if (desc) {
      desc.textContent = 'Kedua pompa dimatikan untuk keamanan. Isi ulang tandon air baru lalu tekan Konfirmasi Isi Ulang.';
    }
    if (alertBtn) {
      alertBtn.className = 'px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-navy-950 font-bold text-xs text-center shrink-0 shadow-lg transition-all active:scale-95';
      alertBtn.textContent = 'Konfirmasi Isi Ulang';
      alertBtn.onclick = konfirmasiIsiUlang;
    }
    if (btnReset) {
      btnReset.className = 'w-full py-2.5 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-navy-950 text-xs font-bold flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 animate-pulse transition-all active:scale-98';
    }
  }
}

function resetStyleTombolIsiUlang() {
  const btnReset = document.getElementById('btnResetBuang');
  if (btnReset) {
    btnReset.className = 'w-full py-2.5 px-3 rounded-xl bg-navy-800 hover:bg-navy-700 border border-slate-700/80 text-xs font-semibold text-slate-200 flex items-center justify-center gap-2 transition-all active:scale-98';
  }
}

// ==========================================
// 6. KENDALI 2 POMPA, PEMERIKSAAN MANDIRI & ISI ULANG
// ==========================================
let currentMode = 'AUTO';
let pumpState = { pompa_air: 1, pompa_buang: 0 };
let isUpdatingControl = false;

function syncControlUI(ctrl) {
  if (!ctrl || isUpdatingControl) return;

  if (ctrl.mode) {
    const normMode = ctrl.mode.toUpperCase() === 'MANUAL' ? 'MANUAL' : 'AUTO';
    updateModeUI(normMode);
  }
  if (ctrl.pompa_air !== undefined) updatePumpUI('pompa_air', Number(ctrl.pompa_air));
  if (ctrl.pompa_buang !== undefined) updatePumpUI('pompa_buang', Number(ctrl.pompa_buang));

  const { banner, iconBox, title, desc, dismissBtn, alertBtn } = getDrainAlertElements();
  const btnReset = document.getElementById('btnResetBuang');

  if (!banner) return;

  const statusDrain = ctrl.status_drain || 'normal';
  const airSudahMembaik = latestKlasifikasi && latestKlasifikasi.toLowerCase() !== 'sangat buruk';
  const perluKonfirmasiBuang =
    currentMode === 'AUTO' &&
    !airSudahMembaik &&
    (statusDrain === 'waiting_drain_confirm' || Number(ctrl.permintaan_buang) === 1);

  if (statusDrain === 'draining' || (currentMode === 'AUTO' && Number(ctrl.pompa_buang) === 1)) {
    sudahNotifPermintaanBuang = false;
    banner.className = 'rounded-2xl p-4 bg-rose-500/15 border border-rose-500/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3';
    if (iconBox) iconBox.className = 'w-9 h-9 rounded-xl bg-rose-500/20 text-rose-400 flex items-center justify-center shrink-0 mt-0.5';
    if (title) {
      title.className = 'text-sm font-bold text-rose-300';
      title.textContent = 'Sedang Menguras Air';
    }
    if (dismissBtn) dismissBtn.classList.add('hidden');
    if (alertBtn) alertBtn.classList.add('hidden');

    const sisa = Number(ctrl.sisa_detik_buang) > 0 ? Number(ctrl.sisa_detik_buang) : DURASI_BUANG_DETIK;
    if (!sedangMenguras) {
      if (desc) desc.textContent = `Pompa buang aktif selama ${formatDurasi(sisa)}. Sirkulasi dihentikan sementara.`;
      mulaiCountdownBuang(sisa);
    }
  } else if (statusDrain === 'waiting_refill') {
    sudahNotifPermintaanBuang = false;
    if (sedangMenguras) hentikanCountdownBuang(false);

    banner.className = 'rounded-2xl p-4 bg-rose-500/15 border border-rose-500/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3';
    if (iconBox) iconBox.className = 'w-9 h-9 rounded-xl bg-rose-500/20 text-rose-400 flex items-center justify-center shrink-0 mt-0.5';
    if (title) {
      title.className = 'text-sm font-bold text-rose-300';
      title.textContent = 'Pembuangan Selesai — Menunggu Pengisian Ulang';
    }
    if (desc) {
      desc.textContent = 'Kedua pompa dimatikan untuk keamanan. Isi ulang tandon air baru lalu tekan Konfirmasi Isi Ulang.';
    }
    if (dismissBtn) dismissBtn.classList.add('hidden');
    if (alertBtn) {
      alertBtn.className = 'px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-navy-950 font-bold text-xs text-center shrink-0 shadow-lg transition-all active:scale-95';
      alertBtn.textContent = 'Konfirmasi Isi Ulang';
      alertBtn.onclick = konfirmasiIsiUlang;
    }
    if (btnReset) {
      btnReset.className = 'w-full py-2.5 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-navy-950 text-xs font-bold flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 animate-pulse transition-all active:scale-98';
    }
  } else if (perluKonfirmasiBuang) {
    if (sedangMenguras) hentikanCountdownBuang(false);
    resetStyleTombolIsiUlang();

    banner.className = 'rounded-2xl p-4 bg-amber-500/15 border border-amber-500/45 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3.5';
    if (iconBox) iconBox.className = 'w-9 h-9 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0 mt-0.5';
    if (title) {
      title.className = 'text-sm font-bold text-amber-300';
      title.textContent = 'Peringatan Kualitas Air Sangat Buruk — Cek Tandon!';
    }
    if (desc) {
      desc.innerHTML = 'Periksa kondisi air & nutrisi di tandon terlebih dahulu. Jika hanya kekurangan nutrisi atau pH bergeser, tambahkan nutrisi (AB Mix / pH adjuster) — peringatan otomatis hilang saat pembacaan kembali normal. Jika kondisi tetap buruk dan air perlu diganti, tekan <strong>Tetap Buang Air</strong>.';
    }
    if (dismissBtn) {
      dismissBtn.className = 'px-3.5 py-2.5 rounded-xl bg-navy-800 hover:bg-navy-700 border border-slate-600/80 text-slate-200 font-semibold text-xs text-center transition-all active:scale-95';
      dismissBtn.textContent = 'Sudah Diberi Nutrisi';
      dismissBtn.onclick = batalkanPermintaanBuang;
    }
    if (alertBtn) {
      alertBtn.className = 'px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-navy-950 font-bold text-xs text-center shadow-lg transition-all active:scale-95';
      alertBtn.textContent = 'Tetap Buang Air';
      alertBtn.onclick = konfirmasiPembuangan;
    }

    if (!sudahNotifPermintaanBuang) {
      sudahNotifPermintaanBuang = true;
      showToast('Kualitas air SANGAT BURUK! Cek tandon & coba tambahkan nutrisi dulu; jika tetap buruk, lakukan pembuangan air.', 'warning', 5000);
    }
  } else {
    sudahNotifPermintaanBuang = false;
    if (sedangMenguras) hentikanCountdownBuang(false);
    banner.classList.add('hidden');
    resetStyleTombolIsiUlang();
  }
}

async function fetchControlStatus() {
  try {
    const res = await fetch(API + '?action=pompa&source=dashboard');
    const data = await res.json();
    syncControlUI(data);
  } catch (err) {
    console.error('Gagal memuat status kontrol:', err);
  }
}

async function kirimUpdateKontrol(payload) {
  if (!isAdmin || !currentUser) {
    showToast('Login Admin terlebih dahulu untuk mengontrol pompa.', 'warning');
    openLoginModal();
    return null;
  }

  const token = await currentUser.getIdToken();
  const res = await fetch(API + '?action=pompa', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + token
    },
    body: JSON.stringify(payload)
  });

  if (res.status === 401) {
    await auth.signOut();
    showToast('Sesi admin berakhir. Silakan login kembali.', 'warning');
    openLoginModal();
    return null;
  }

  const result = await res.json();
  return result.status === 'ok' ? result.pompa : null;
}

function toggleModeSwitch() {
  const nextMode = currentMode === 'AUTO' ? 'MANUAL' : 'AUTO';
  ubahMode(nextMode);
}

async function ubahMode(modeInput) {
  if (!isAdmin) {
    showToast('Login Admin terlebih dahulu untuk mengubah mode.', 'warning');
    openLoginModal();
    return;
  }
  const targetMode = modeInput.toUpperCase() === 'MANUAL' ? 'MANUAL' : 'AUTO';
  if (currentMode === targetMode || isUpdatingControl) return;

  const prevMode = currentMode;
  isUpdatingControl = true;
  updateModeUI(targetMode);

  try {
    const updated = await kirimUpdateKontrol({ mode: targetMode });
    if (updated) {
      isUpdatingControl = false;
      sudahNotifPermintaanBuang = false;
      syncControlUI(updated);
      showToast(`Mode sistem diubah ke ${targetMode}.`, 'success');
    } else {
      updateModeUI(prevMode);
    }
  } catch (err) {
    updateModeUI(prevMode);
    showToast('Gagal mengubah mode sistem. Periksa koneksi Anda.', 'error');
  } finally {
    isUpdatingControl = false;
  }
}

async function togglePompa(pompaKey) {
  if (!isAdmin) {
    showToast('Login Admin terlebih dahulu untuk menyalakan pompa.', 'warning');
    openLoginModal();
    return;
  }
  if (currentMode !== 'MANUAL') {
    showToast('Ubah saklar ke mode MANUAL untuk mengontrol pompa secara manual.', 'info');
    return;
  }
  if (isUpdatingControl) return;

  const prevAir = pumpState.pompa_air;
  const prevBuang = pumpState.pompa_buang;
  const newValue = pumpState[pompaKey] === 1 ? 0 : 1;
  const namaPompa = pompaKey === 'pompa_air' ? 'Pompa Air (Sirkulasi)' : 'Pompa Buang';

  isUpdatingControl = true;
  updatePumpUI(pompaKey, newValue);

  if (newValue === 1) {
    const otherKey = pompaKey === 'pompa_air' ? 'pompa_buang' : 'pompa_air';
    updatePumpUI(otherKey, 0);
  }

  try {
    const updated = await kirimUpdateKontrol({ [pompaKey]: newValue });
    if (updated) {
      isUpdatingControl = false;
      syncControlUI(updated);
      showToast(`${namaPompa} ${newValue === 1 ? 'dinyalakan' : 'dimatikan'}.`, newValue === 1 ? 'success' : 'info');
    } else {
      updatePumpUI('pompa_air', prevAir);
      updatePumpUI('pompa_buang', prevBuang);
    }
  } catch (err) {
    updatePumpUI('pompa_air', prevAir);
    updatePumpUI('pompa_buang', prevBuang);
    showToast(`Gagal mengubah status ${namaPompa}.`, 'error');
  } finally {
    isUpdatingControl = false;
  }
}

async function batalkanPermintaanBuang() {
  if (!isAdmin) {
    showToast('Login Admin terlebih dahulu untuk menutup peringatan.', 'warning');
    openLoginModal();
    return;
  }
  if (isUpdatingControl) return;

  const { dismissBtn, alertBtn } = getDrainAlertElements();
  if (dismissBtn) dismissBtn.disabled = true;
  if (alertBtn) alertBtn.disabled = true;
  isUpdatingControl = true;

  try {
    const updated = await kirimUpdateKontrol({ reset_pembuangan: 1 });
    if (updated) {
      isUpdatingControl = false;
      sudahNotifPermintaanBuang = false;
      syncControlUI(updated);
      showToast('Peringatan ditutup. Sirkulasi tetap berjalan untuk mencampur nutrisi baru—pantau hingga sensor kembali normal.', 'info', 4500);
    }
  } catch (err) {
    showToast('Gagal memperbarui status peringatan.', 'error');
  } finally {
    isUpdatingControl = false;
    if (dismissBtn) dismissBtn.disabled = false;
    if (alertBtn) alertBtn.disabled = false;
  }
}

async function konfirmasiPembuangan() {
  if (!isAdmin) {
    showToast('Login Admin terlebih dahulu untuk menyetujui pembuangan air.', 'warning');
    openLoginModal();
    return;
  }
  if (isUpdatingControl) return;

  const { dismissBtn, alertBtn } = getDrainAlertElements();
  if (dismissBtn) dismissBtn.disabled = true;
  if (alertBtn) alertBtn.disabled = true;
  isUpdatingControl = true;

  try {
    const updated = await kirimUpdateKontrol({ konfirmasi_buang: 1 });
    if (updated) {
      isUpdatingControl = false;
      sudahNotifPermintaanBuang = false;
      syncControlUI(updated);
      showToast('Pembuangan air dikonfirmasi. Pompa buang aktif selama 10 menit.', 'warning', 4000);
    }
  } catch (err) {
    showToast('Gagal mengirim konfirmasi pembuangan air.', 'error');
  } finally {
    isUpdatingControl = false;
    if (dismissBtn) dismissBtn.disabled = false;
    if (alertBtn) alertBtn.disabled = false;
  }
}

async function konfirmasiIsiUlang() {
  if (!isAdmin) {
    showToast('Login Admin terlebih dahulu untuk konfirmasi pengisian ulang.', 'warning');
    openLoginModal();
    return;
  }
  if (isUpdatingControl) return;

  const btn = document.getElementById('btnResetBuang');
  const { alertBtn } = getDrainAlertElements();
  if (btn) btn.disabled = true;
  if (alertBtn) alertBtn.disabled = true;
  isUpdatingControl = true;

  try {
    const updated = await kirimUpdateKontrol({ reset_pembuangan: 1 });
    if (updated) {
      isUpdatingControl = false;
      hentikanCountdownBuang(false);
      resetStyleTombolIsiUlang();
      syncControlUI(updated);
      showToast('Pengisian ulang dikonfirmasi. Sistem kembali beroperasi normal.', 'success');
    }
  } catch (err) {
    showToast('Gagal mengirim konfirmasi pengisian ulang.', 'error');
  } finally {
    isUpdatingControl = false;
    if (btn) btn.disabled = false;
    if (alertBtn) alertBtn.disabled = false;
  }
}

function updateModeUI(mode) {
  currentMode = mode;
  const isAuto = mode === 'AUTO';
  const lblAuto = document.getElementById('lblAuto');
  const lblManual = document.getElementById('lblManual');
  const btnSwitch = document.getElementById('btnModeSwitch');
  const dotSwitch = document.getElementById('dotModeSwitch');
  const panelPompa = document.getElementById('panelPompaManual');
  const banner = document.getElementById('autoModeBanner');
  const bannerText = document.getElementById('autoModeText');

  if (!lblAuto || !lblManual || !dotSwitch || !panelPompa) return;

  if (isAuto) {
    lblAuto.className = 'text-[11px] font-bold tracking-wider cursor-pointer text-emerald-400 transition-colors';
    lblManual.className = 'text-[11px] font-bold tracking-wider cursor-pointer text-slate-400 transition-colors';
    if (btnSwitch) btnSwitch.className = 'w-11 h-6 rounded-full bg-emerald-500/20 border border-emerald-500/40 relative transition-colors duration-300 p-0.5';
    dotSwitch.classList.remove('translate-x-5', 'bg-amber-400');
    dotSwitch.classList.add('translate-x-0', 'bg-emerald-400');

    if (banner) {
      banner.className = 'mt-3 px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center gap-2 text-[11px] text-emerald-300 transition-all duration-300';
    }
    if (bannerText) {
      bannerText.textContent = 'Mode AI Aktif — Sirkulasi berjalan; pembuangan menunggu pengecekan & konfirmasi.';
    }
  } else {
    lblManual.className = 'text-[11px] font-bold tracking-wider cursor-pointer text-amber-400 transition-colors';
    lblAuto.className = 'text-[11px] font-bold tracking-wider cursor-pointer text-slate-400 transition-colors';
    if (btnSwitch) btnSwitch.className = 'w-11 h-6 rounded-full bg-amber-500/20 border border-amber-500/40 relative transition-colors duration-300 p-0.5';
    dotSwitch.classList.remove('translate-x-0', 'bg-emerald-400');
    dotSwitch.classList.add('translate-x-5', 'bg-amber-400');

    if (banner) {
      banner.className = 'mt-3 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-center gap-2 text-[11px] text-amber-300 transition-all duration-300';
    }
    if (bannerText) {
      bannerText.textContent = 'Mode Manual Aktif — Kendali penuh saklar pompa berada di tangan Anda.';
    }
  }

  panelPompa.style.pointerEvents = 'auto';
  if (!isAdmin) {
    panelPompa.style.opacity = '0.65';
  } else if (isAuto) {
    panelPompa.style.opacity = '0.6';
  } else {
    panelPompa.style.opacity = '1';
  }
}

function updatePumpUI(pompaKey, value) {
  pumpState[pompaKey] = Number(value);

  const isAir = (pompaKey === 'pompa_air');
  const btnEl = document.getElementById(isAir ? 'btnPompaAir' : 'btnPompaBuang');
  const dotEl = document.getElementById(isAir ? 'dotPompaAir' : 'dotPompaBuang');
  const stsEl = document.getElementById(isAir ? 'stsPompaAir' : 'stsPompaBuang');
  if (!btnEl || !dotEl || !stsEl) return;

  if (Number(value) === 1) {
    if (isAir) {
      btnEl.className = 'w-12 h-6 rounded-full bg-emerald-500/30 border border-emerald-500/40 relative transition-colors duration-300 shrink-0';
      dotEl.className = 'w-4 h-4 rounded-full bg-emerald-400 absolute left-1 top-1 translate-x-6 transition-all duration-300 shadow-sm shadow-emerald-400/50';
      stsEl.textContent = 'Nyala';
      stsEl.className = 'text-[11px] font-semibold text-emerald-400';
    } else {
      btnEl.className = 'w-12 h-6 rounded-full bg-rose-500/30 border border-rose-500/40 relative transition-colors duration-300 shrink-0';
      dotEl.className = 'w-4 h-4 rounded-full bg-rose-400 absolute left-1 top-1 translate-x-6 transition-all duration-300 shadow-sm shadow-rose-400/50';
      stsEl.textContent = sedangMenguras ? `Menguras (${formatDurasi(sisaDetikBuang)} tersisa)` : 'Menguras (Aktif)';
      stsEl.className = 'text-[11px] font-semibold text-rose-400';
    }
  } else {
    btnEl.className = 'w-12 h-6 rounded-full bg-slate-700/80 border border-transparent relative transition-colors duration-300 shrink-0';
    dotEl.className = 'w-4 h-4 rounded-full bg-slate-400 absolute left-1 top-1 translate-x-0 transition-all duration-300';
    stsEl.textContent = 'Mati';
    stsEl.className = 'text-[11px] text-slate-400';
  }
}

// ==========================================
// 7. HISTORY, CHARTS & CSV
// ==========================================
function updateHistory(rows) {
  const rev = [...rows].reverse();
  const labels = rev.map(r => r.waktu ? r.waktu.slice(11, 16) : '');
  const phData = rev.map(r => parseFloat(r.ph));
  const tdsData = rev.map(r => parseFloat(r.tds));
  const suhuData = rev.map(r => parseFloat(r.suhu));

  const sparkSlice = -12;
  sparkPhChart.data.labels = labels.slice(sparkSlice);
  sparkPhChart.data.datasets[0].data = phData.slice(sparkSlice);
  sparkPhChart.update();

  sparkTdsChart.data.labels = labels.slice(sparkSlice);
  sparkTdsChart.data.datasets[0].data = tdsData.slice(sparkSlice);
  sparkTdsChart.update();

  sparkSuhuChart.data.labels = labels.slice(sparkSlice);
  sparkSuhuChart.data.datasets[0].data = suhuData.slice(sparkSlice);
  sparkSuhuChart.update();

  fullPhChart.data.labels = labels;
  fullPhChart.data.datasets[0].data = phData;
  fullPhChart.update();

  fullTdsChart.data.labels = labels;
  fullTdsChart.data.datasets[0].data = tdsData;
  fullTdsChart.update();

  fullSuhuChart.data.labels = labels;
  fullSuhuChart.data.datasets[0].data = suhuData;
  fullSuhuChart.update();

  const tbody = document.getElementById('histBody');
  tbody.innerHTML = rows.map(r => {
    const k = (r.klasifikasi || '').toLowerCase();
    let badgeCls = 'bg-emerald-500/15 text-emerald-300';
    if (k === 'sedang') badgeCls = 'bg-cyan-500/15 text-cyan-300';
    else if (k === 'buruk') badgeCls = 'bg-amber-500/15 text-amber-300';
    else if (k === 'sangat buruk') badgeCls = 'bg-rose-500/20 text-rose-300';

    return `
      <tr class="hover:bg-slate-800/40 transition-colors">
        <td class="py-3 font-mono text-xs text-slate-400">${r.waktu ? r.waktu.slice(0, 19).replace('T', ' ') : '—'}</td>
        <td class="py-3 font-semibold text-slate-200">${parseFloat(r.ph).toFixed(2)}</td>
        <td class="py-3 font-semibold text-slate-200">${Math.round(r.tds)}</td>
        <td class="py-3 font-semibold text-slate-200">${parseFloat(r.suhu).toFixed(1)}°C</td>
        <td class="py-3 text-right"><span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold ${badgeCls}">${r.klasifikasi}</span></td>
      </tr>`;
  }).join('');
}

function updateStats(s) {
  document.getElementById('statBaik').textContent = s.baik || 0;
  document.getElementById('statSedang').textContent = s.sedang || 0;
  document.getElementById('statBuruk').textContent = s.buruk || 0;
  document.getElementById('statSangatBuruk').textContent = s.sangat_buruk || 0;
}

async function downloadCSV() {
  try {
    const response = await fetch(API + '?action=history&limit=500');
    const data = await response.json();
    if (!data || data.length === 0) {
      showToast('Belum ada data di database untuk diunduh.', 'warning');
      return;
    }

    let csvContent = "Waktu,pH,TDS (ppm),Suhu (C),Klasifikasi\n";
    data.forEach(row => {
      csvContent += `${row.waktu},${row.ph},${row.tds},${row.suhu},${row.klasifikasi}\n`;
    });

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "Dataset_Hidroponik_BlackSwan.csv";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('Dataset CSV berhasil diunduh.', 'success');
  } catch (error) {
    showToast('Gagal mengunduh data: ' + error.message, 'error');
  }
}

// ==========================================
// 8. NAVIGASI TAB (SINKRON ANDROID & DESKTOP)
// ==========================================
const pageTitles = {
  home: 'Dashboard Telemetri & Kendali',
  grafik: 'Grafik Tren & Statistik Historis',
  riwayat: 'Riwayat Data & Export CSV',
  setelan: 'Setelan Sistem & Koneksi'
};

function switchTab(tabName) {
  document.querySelectorAll('.tab-content').forEach(el => {
    el.classList.add('hidden');
    el.classList.remove('fade-in-active');
  });

  const target = document.getElementById(tabName + '-section');
  if (target) {
    target.classList.remove('hidden');
    void target.offsetWidth;
    target.classList.add('fade-in-active');
  }

  const titleEl = document.getElementById('desktopPageTitle');
  if (titleEl && pageTitles[tabName]) {
    titleEl.textContent = pageTitles[tabName];
  }

  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.className = 'nav-item flex flex-col items-center justify-center py-1.5 rounded-xl text-slate-400 hover:text-slate-200 transition-colors';
    const label = btn.querySelector('span');
    if (label) label.classList.replace('font-semibold', 'font-medium');
  });

  const activeNav = document.getElementById('nav-' + tabName);
  if (activeNav) {
    activeNav.className = 'nav-item active flex flex-col items-center justify-center py-1.5 rounded-xl text-emerald-400 transition-colors';
    const label = activeNav.querySelector('span');
    if (label) label.classList.replace('font-medium', 'font-semibold');
  }

  document.querySelectorAll('.side-item').forEach(btn => {
    btn.className = 'side-item w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-slate-400 hover:text-slate-200 hover:bg-slate-800/50 text-xs font-medium transition-all';
  });

  const activeSide = document.getElementById('side-' + tabName);
  if (activeSide) {
    activeSide.className = 'side-item active w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-xs font-semibold transition-all';
  }

  if (tabName === 'grafik') {
    fullPhChart?.resize();
    fullTdsChart?.resize();
    fullSuhuChart?.resize();
  }
}

// ==========================================
// 9. POLLING DATA REAL-TIME
// ==========================================
async function fetchNow() {
  try {
    const [latest, history, stats] = await Promise.all([
      fetch(API + '?action=latest').then(r => r.json()),
      fetch(API + '?action=history&limit=20').then(r => r.json()),
      fetch(API + '?action=stats').then(r => r.json())
    ]);

    if (latest && latest.ph !== undefined) updateLatest(latest);
    if (latest && latest.pompa) syncControlUI(latest.pompa);
    if (Array.isArray(history) && history.length) updateHistory(history);
    if (stats && stats.total !== undefined) updateStats(stats);

    const dots = document.querySelectorAll('.js-status-dot');
    const pulses = document.querySelectorAll('.js-status-ping');
    const subs = document.querySelectorAll('.js-status-sub');
    const statusTexts = document.querySelectorAll('.js-status-text');

    if (latest && latest.waktu) {
      const waktuData = new Date(latest.waktu.replace(' ', 'T')).getTime();
      const selisihDetik = (Date.now() - waktuData) / 1000;

      if (selisihDetik > 60) {
        dots.forEach(d => d.className = 'js-status-dot relative inline-flex rounded-full h-2 w-2 bg-amber-400');
        pulses.forEach(p => p.className = 'js-status-ping hidden');
        subs.forEach(s => s.textContent = 'ESP32 Terputus • Data terakhir tersimpan');
        statusTexts.forEach(t => {
          t.textContent = 'Terputus (> 60 dtk)';
          t.className = 'js-status-text text-xs font-bold text-amber-400';
        });
      } else {
        dots.forEach(d => d.className = 'js-status-dot relative inline-flex rounded-full h-2 w-2 bg-emerald-400');
        pulses.forEach(p => p.className = 'js-status-ping animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75');
        subs.forEach(s => s.textContent = 'Sensor Aktif • Live Telemetry');
        statusTexts.forEach(t => {
          t.textContent = 'Online (Aktif)';
          t.className = 'js-status-text text-xs font-bold text-emerald-400';
        });
      }
    }

    const timeStr = new Date().toLocaleTimeString('id-ID');
    document.querySelectorAll('.js-last-update').forEach(el => el.textContent = timeStr);

  } catch (e) {
    document.querySelectorAll('.js-status-dot').forEach(d => d.className = 'js-status-dot relative inline-flex rounded-full h-2 w-2 bg-rose-500');
    document.querySelectorAll('.js-status-ping').forEach(p => p.className = 'js-status-ping hidden');
    document.querySelectorAll('.js-status-sub').forEach(s => s.textContent = 'Gagal terhubung ke server');
    document.querySelectorAll('.js-status-text').forEach(t => {
      t.textContent = 'Server Error';
      t.className = 'js-status-text text-xs font-bold text-rose-400';
    });
  }
}

let intervalId;
function setRefresh(ms, btn) {
  document.querySelectorAll('.btn-refresh').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  clearInterval(intervalId);
  intervalId = setInterval(fetchNow, ms);
  showToast(`Interval auto-refresh diatur ke ${ms / 1000} detik.`, 'info', 2200);
}

fetchControlStatus();
fetchNow();
intervalId = setInterval(fetchNow, 3000);