<?php
// ================================================
// api.php — Endpoint ESP32 & Dashboard (GaussianNB + Konfirmasi Admin)
// ================================================

ini_set('display_errors', 0);
error_reporting(E_ALL);
mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);

header("Access-Control-Allow-Origin: *");
header("Access-Control-Allow-Methods: GET, POST, OPTIONS");
header("Access-Control-Allow-Headers: Content-Type, Authorization");
header("Content-Type: application/json; charset=utf-8");
header("X-API-Version: BLACKSWAN-2026-01");

if ($_SERVER["REQUEST_METHOD"] === "OPTIONS") {
    http_response_code(200);
    exit;
}

// ================================================
// KONFIGURASI FIREBASE ADMIN TUNGGAL
// ================================================
define("FIREBASE_API_KEY", "AIzaSyABnpRn4p451CsSI_L--xj_lhYzXl9y_80");
define("ADMIN_UID",        "J4B92h7dgvOTFZRWKxyOtMYe2ok2");

$host   = "localhost:3306";
$user   = "root";
$pass   = "";
$dbname = "hidroponik";

try {
    $conn = new mysqli($host, $user, $pass, $dbname);
    $conn->set_charset("utf8mb4");
} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(["status" => "error", "message" => "Koneksi gagal: " . $e->getMessage()]);
    exit;
}

// Durasi pembuangan (samakan dengan DURASI_BUANG di ESP32 = 10 detik)
define("DURASI_BUANG_DETIK", 600);

// ------------------------------------------------
// Fungsi Keamanan: Verifikasi Token Admin Firebase
// ------------------------------------------------
function verifikasiAdminFirebase() {
    $authHeader = $_SERVER["HTTP_AUTHORIZATION"] ?? $_SERVER["REDIRECT_HTTP_AUTHORIZATION"] ?? "";
    if (!$authHeader && function_exists("apache_request_headers")) {
        $headers = apache_request_headers();
        $authHeader = $headers["Authorization"] ?? $headers["authorization"] ?? "";
    }

    if (!preg_match('/Bearer\s(\S+)/', $authHeader, $matches)) {
        return false;
    }

    $idToken = $matches[1];
    $url     = "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" . FIREBASE_API_KEY;
    $payload = json_encode(["idToken" => $idToken]);

    $response = false;
    if (function_exists("curl_init")) {
        $ch = curl_init($url);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($ch, CURLOPT_POST, true);
        curl_setopt($ch, CURLOPT_HTTPHEADER, ["Content-Type: application/json"]);
        curl_setopt($ch, CURLOPT_POSTFIELDS, $payload);
        curl_setopt($ch, CURLOPT_TIMEOUT, 10);
        $response = curl_exec($ch);
        curl_close($ch);
    } else {
        $context = stream_context_create([
            "http" => [
                "method"  => "POST",
                "header"  => "Content-Type: application/json\r\n",
                "content" => $payload,
                "timeout" => 10
            ]
        ]);
        $response = @file_get_contents($url, false, $context);
    }

    if (!$response) return false;

    $data = json_decode($response, true);
    $uid  = $data["users"][0]["localId"] ?? "";

    return ($uid !== "" && $uid === ADMIN_UID);
}

// ------------------------------------------------
// Machine Learning: Gaussian Naive Bayes (Log-Space)
// Parameter diekstrak langsung dari model_gaussian_naive_bayes_terbaik.pkl
// Urutan fitur: [pH, TDS, water_temp]
// ------------------------------------------------
function prediksiKualitasAir($ph, $tds, $suhu) {
    $modelParams = [
        'classes' => ['Baik', 'Buruk', 'Sangat Buruk', 'Sedang'],
        'priors'  => [
            0.5150113760015828,
            0.028019586507072904,
            0.007097635770105846,
            0.4498714017212385
        ],
        'theta' => [
            [5.71413301320525,  1177.4350761104445, 21.536316446578752], // Baik
            [6.320741394527878, 1095.967160635483,  21.458172992056486], // Buruk
            [4.629163763066195, 828.8244599303157,  17.14247386759582 ], // Sangat Buruk
            [6.338417349238192, 1136.9174097081038, 21.510859765818246]  // Sedang
        ],
        'variance' => [
            [0.02401609289706954, 24105.705573515803, 4.10317236483284 ], // Baik
            [0.46083306371641786, 251303.44253135636, 3.810142102432181], // Buruk
            [3.56801096502326,    116168.48634699975, 72.85754665927708], // Sangat Buruk
            [0.30028164954652437, 86481.08296833043,  4.085246831107647]  // Sedang
        ]
    ];

    $classes  = $modelParams['classes'];
    $priors   = $modelParams['priors'];
    $theta    = $modelParams['theta'];
    $variance = $modelParams['variance'];

    $inputs    = [floatval($ph), floatval($tds), floatval($suhu)];
    $jointLogL = [];

    // Hitung log-posterior (identik dengan sklearn GaussianNB.predict_proba)
    for ($i = 0; $i < count($classes); $i++) {
        $logPrior      = log(max($priors[$i], 1e-15));
        $logLikelihood = 0.0;

        for ($j = 0; $j < 3; $j++) {
            $var  = max($variance[$i][$j], 1e-12);
            $mean = $theta[$i][$j];
            $diff = $inputs[$j] - $mean;

            $logLikelihood += -0.5 * log(2.0 * M_PI * $var) - (($diff * $diff) / (2.0 * $var));
        }

        $jointLogL[$i] = $logPrior + $logLikelihood;
    }

    // Normalisasi Log-Sum-Exp agar bebas underflow pada nilai ekstrem
    $maxLogL = max($jointLogL);
    $sumExp  = 0.0;
    $probs   = [];

    for ($i = 0; $i < count($classes); $i++) {
        $probs[$i] = exp($jointLogL[$i] - $maxLogL);
        $sumExp   += $probs[$i];
    }

    $persentase    = [];
    $probTertinggi = -1.0;
    $prediksiKelas = 'Sedang';

    for ($i = 0; $i < count($classes); $i++) {
        $kelas       = $classes[$i];
        $nilaiPersen = ($sumExp > 0) ? ($probs[$i] / $sumExp) * 100.0 : 0.0;
        $persentase[$kelas] = round($nilaiPersen, 1);

        if ($nilaiPersen > $probTertinggi) {
            $probTertinggi = $nilaiPersen;
            $prediksiKelas = $kelas;
        }
    }

    return [
        'klasifikasi'       => $prediksiKelas,
        'prob_baik'         => $persentase['Baik'] ?? 0,
        'prob_sedang'       => $persentase['Sedang'] ?? 0,
        'prob_buruk'        => $persentase['Buruk'] ?? 0,
        'prob_sangat_buruk' => $persentase['Sangat Buruk'] ?? 0
    ];
}

function parseBoolInt($val) {
    if (is_bool($val)) return $val ? 1 : 0;
    if (is_int($val) || is_float($val)) return ($val != 0) ? 1 : 0;
    if (is_string($val)) {
        $v = strtolower(trim($val));
        if (in_array($v, ["1", "true", "on", "aktif", "nyala"], true)) return 1;
        if (in_array($v, ["0", "false", "off", "nonaktif", "mati"], true)) return 0;
    }
    return $val ? 1 : 0;
}

// ------------------------------------------------
// Ambil Status Pompa + Klasifikasi Terakhir
// ------------------------------------------------
function getStatusPompa($conn, $clearResetFlag = false) {
    $res = $conn->query("SELECT * FROM kontrol_pompa WHERE id = 1");

    if (!$res || $res->num_rows === 0) {
        $conn->query("INSERT IGNORE INTO kontrol_pompa (id, mode, pompa_air, pompa_buang, permintaan_buang, reset_pembuangan) VALUES (1, 'AUTO', 1, 0, 0, 0)");
        $res = $conn->query("SELECT * FROM kontrol_pompa WHERE id = 1");
    }

    $row = $res->fetch_assoc();
    $mode             = (strtoupper(trim($row["mode"])) === "MANUAL") ? "MANUAL" : "AUTO";
    $pompaAir        = intval($row["pompa_air"]);
    $pompaBuang      = intval($row["pompa_buang"]);
    $permintaanBuang  = intval($row["permintaan_buang"] ?? 0);
    $resetPembuangan = intval($row["reset_pembuangan"]);
    $waktuMulaiBuang = $row["waktu_mulai_buang"];
    $statusDrain     = "normal"; // normal | waiting_drain_confirm | draining | waiting_refill
    $sisaDetikBuang  = 0;

    // Ambil klasifikasi terakhir untuk dibaca Dashboard & ESP32
    $klasTerakhir = "BAIK";
    $resSensor = $conn->query("SELECT klasifikasi FROM sensor_data ORDER BY waktu DESC LIMIT 1");
    if ($resSensor && $resSensor->num_rows > 0) {
        $sRow = $resSensor->fetch_assoc();
        $klasTerakhir = strtoupper(trim($sRow["klasifikasi"]));
    }

    // Sinkronisasi status pembuangan hanya pada mode AUTO
    if ($mode === "AUTO") {
        if ($waktuMulaiBuang !== null) {
            // Admin sudah mengonfirmasi pembuangan: pantau durasi 10 detik
            $elapsed = time() - strtotime($waktuMulaiBuang);
            if ($elapsed >= DURASI_BUANG_DETIK) {
                if ($pompaBuang === 1 || $pompaAir === 1 || $permintaanBuang === 1) {
                    $conn->query("UPDATE kontrol_pompa SET pompa_air = 0, pompa_buang = 0, permintaan_buang = 0 WHERE id = 1");
                    $pompaAir        = 0;
                    $pompaBuang      = 0;
                    $permintaanBuang = 0;
                }
                $statusDrain = "waiting_refill";
            } else {
                if ($pompaBuang !== 1 || $pompaAir !== 0) {
                    $conn->query("UPDATE kontrol_pompa SET pompa_air = 0, pompa_buang = 1, permintaan_buang = 0 WHERE id = 1");
                    $pompaAir        = 0;
                    $pompaBuang      = 1;
                    $permintaanBuang = 0;
                }
                $statusDrain    = "draining";
                $sisaDetikBuang = max(1, DURASI_BUANG_DETIK - $elapsed);
            }
        } else {
            // Belum ada konfirmasi pembuangan dari admin:
            // Pompa sirkulasi WAJIB menyala (1) dan pompa pembuangan WAJIB mati (0)
            $perluKonfirmasi = ($permintaanBuang === 1 || $klasTerakhir === "SANGAT BURUK") ? 1 : 0;

            if ($pompaAir !== 1 || $pompaBuang !== 0 || $permintaanBuang !== $perluKonfirmasi) {
                $conn->query("UPDATE kontrol_pompa SET pompa_air = 1, pompa_buang = 0, permintaan_buang = $perluKonfirmasi WHERE id = 1");
                $pompaAir        = 1;
                $pompaBuang      = 0;
                $permintaanBuang = $perluKonfirmasi;
            }

            $statusDrain = ($permintaanBuang === 1) ? "waiting_drain_confirm" : "normal";
        }
    } else {
        // Mode MANUAL: tidak menjalankan otomatisasi pompa
        $permintaanBuang = 0;
        $statusDrain     = "normal";
    }

    // Jika dipanggil ESP32 dan reset_pembuangan == 1, kembalikan 1 sekali lalu reset ke 0
    if ($clearResetFlag && $resetPembuangan === 1) {
        $conn->query("UPDATE kontrol_pompa SET reset_pembuangan = 0, waktu_mulai_buang = NULL, permintaan_buang = 0 WHERE id = 1");
    }

    return [
        "mode"             => $mode,
        "klasifikasi"      => $klasTerakhir,
        "pompa_air"        => $pompaAir,
        "pompa_buang"      => $pompaBuang,
        "permintaan_buang" => $permintaanBuang,
        "konfirmasi_buang" => ($statusDrain === "draining") ? 1 : 0,
        "reset_pembuangan" => $resetPembuangan,
        "status_drain"     => $statusDrain,
        "sisa_detik_buang" => $sisaDetikBuang,
        "updated_at"       => $row["updated_at"]
    ];
}

// ------------------------------------------------
// Logika Otomatis Berdasarkan Klasifikasi Naive Bayes
// (Hanya memberi permintaan pembuangan jika SANGAT BURUK; tidak menyalakan pompa buang tanpa konfirmasi admin)
// ------------------------------------------------
function updatePompaOtomatis($conn, $klasifikasi) {
    $res = $conn->query("SELECT waktu_mulai_buang FROM kontrol_pompa WHERE id = 1");
    $row = $res ? $res->fetch_assoc() : null;
    $waktuMulaiBuang = $row["waktu_mulai_buang"] ?? null;

    // Jika proses pembuangan sudah dikonfirmasi admin dan sedang berjalan / menunggu isi ulang:
    // Tahan siklus pengurasan dan tahan kedua pompa mati setelah selesai hingga admin konfirmasi isi ulang
    if ($waktuMulaiBuang !== null) {
        $elapsed = time() - strtotime($waktuMulaiBuang);
        if ($elapsed >= DURASI_BUANG_DETIK) {
            $conn->query("UPDATE kontrol_pompa SET pompa_air = 0, pompa_buang = 0, permintaan_buang = 0 WHERE id = 1");
        } else {
            $conn->query("UPDATE kontrol_pompa SET pompa_air = 0, pompa_buang = 1, permintaan_buang = 0 WHERE id = 1");
        }
        return;
    }

    if (strtoupper(trim($klasifikasi)) === "SANGAT BURUK") {
        // Berikan permintaan pembuangan ke admin, tetapi pertahankan sirkulasi menyala & pembuangan mati
        $conn->query("UPDATE kontrol_pompa SET pompa_air = 1, pompa_buang = 0, permintaan_buang = 1 WHERE id = 1");
    } else {
        // Kondisi bukan SANGAT BURUK: batalkan permintaan pembuangan jika sebelumnya tertunda, sirkulasi tetap menyala
        $conn->query("UPDATE kontrol_pompa SET pompa_air = 1, pompa_buang = 0, permintaan_buang = 0 WHERE id = 1");
    }
}

try {
    $method = $_SERVER["REQUEST_METHOD"];
    $action = $_GET["action"] ?? "";

    // ================================================
    // POST → Kontrol Pompa (Dashboard) atau Data Sensor (ESP32)
    // ================================================
    if ($method === "POST") {
        $rawInput = file_get_contents("php://input");
        $body = json_decode($rawInput, true);

        if (!is_array($body) && !empty($_POST)) {
            $body = $_POST;
        }

        if (!is_array($body)) {
            echo json_encode(["status" => "error", "message" => "Format JSON tidak valid"]);
            exit;
        }

        // === A. Kontrol Pompa, Konfirmasi Pembuangan & Konfirmasi Isi Ulang (Wajib Admin Firebase) ===
        if ($action === "pompa" || $action === "update_control") {
            if (!verifikasiAdminFirebase()) {
                http_response_code(401);
                echo json_encode(["status" => "error", "message" => "Akses ditolak: Login admin diperlukan"]);
                exit;
            }

            $saatIni         = getStatusPompa($conn, false);
            $mode            = $saatIni["mode"];
            $pompaAir        = $saatIni["pompa_air"];
            $pompaBuang      = $saatIni["pompa_buang"];
            $permintaanBuang = $saatIni["permintaan_buang"];

            // Cek apakah admin menekan konfirmasi pembuangan air
            $isKonfirmasiBuang = (
                (isset($body["konfirmasi_buang"]) && parseBoolInt($body["konfirmasi_buang"]) === 1) ||
                (isset($body["confirm_drain"]) && parseBoolInt($body["confirm_drain"]) === 1) ||
                (isset($body["mulai_pembuangan"]) && parseBoolInt($body["mulai_pembuangan"]) === 1)
            );

            // 1. Konfirmasi pengisian ulang setelah pembuangan selesai
            if (isset($body["reset_pembuangan"]) && parseBoolInt($body["reset_pembuangan"]) === 1) {
                $pompaBuang      = 0;
                $permintaanBuang = 0;
                $pompaAir        = ($mode === "AUTO") ? 1 : $pompaAir;

                $stmt = $conn->prepare("
                    UPDATE kontrol_pompa
                    SET reset_pembuangan = 1, waktu_mulai_buang = NULL, permintaan_buang = 0, pompa_air = ?, pompa_buang = 0
                    WHERE id = 1
                ");
                $stmt->bind_param("i", $pompaAir);
                $stmt->execute();
                $stmt->close();
            }
            // 2. Konfirmasi pembuangan air oleh admin (satu-satunya pemicu pompa buang di mode AUTO)
            elseif ($isKonfirmasiBuang) {
                $conn->query("
                    UPDATE kontrol_pompa
                    SET mode = 'AUTO', pompa_air = 0, pompa_buang = 1, permintaan_buang = 0, waktu_mulai_buang = IFNULL(waktu_mulai_buang, NOW())
                    WHERE id = 1
                ");
            }
            // 3. Kontrol saklar pompa manual atau pergantian mode AUTO / MANUAL
            else {
                if (array_key_exists("pompa_air", $body)) {
                    $pompaAir = parseBoolInt($body["pompa_air"]);
                    if ($pompaAir === 1) $pompaBuang = 0; // Pengaman kedua pompa
                    $mode = "MANUAL";
                    $permintaanBuang = 0;
                }

                if (array_key_exists("pompa_buang", $body)) {
                    $pompaBuang = parseBoolInt($body["pompa_buang"]);
                    if ($pompaBuang === 1) $pompaAir = 0; // Pengaman kedua pompa
                    $mode = "MANUAL";
                    $permintaanBuang = 0;
                }

                if (isset($body["mode"])) {
                    $rawMode = strtoupper(trim((string)$body["mode"]));
                    if ($rawMode === "MANUAL") {
                        $mode = "MANUAL";
                        $permintaanBuang = 0;
                    } elseif ($rawMode === "AUTO") {
                        $mode = "AUTO";
                        // Perubahan ke mode AUTO TIDAK BOLEH langsung menyalakan pompa pembuangan.
                        // Pastikan sirkulasi menyala (1), pembuangan mati (0), dan reset timer yang tertinggal.
                        $klasNow         = $saatIni["klasifikasi"];
                        $pompaAir        = 1;
                        $pompaBuang      = 0;
                        $permintaanBuang = ($klasNow === "SANGAT BURUK") ? 1 : 0;
                        $conn->query("UPDATE kontrol_pompa SET waktu_mulai_buang = NULL WHERE id = 1");
                    }
                }

                $stmt = $conn->prepare("
                    UPDATE kontrol_pompa
                    SET mode = ?, pompa_air = ?, pompa_buang = ?, permintaan_buang = ?
                    WHERE id = 1
                ");
                $stmt->bind_param("siii", $mode, $pompaAir, $pompaBuang, $permintaanBuang);
                $stmt->execute();
                $stmt->close();
            }

            $pompaTerbaru = getStatusPompa($conn, false);

            echo json_encode(array_merge([
                "status" => "ok",
                "pompa"  => $pompaTerbaru
            ], $pompaTerbaru));
        }

        // === B. ESP32 Mengirim Data Sensor ===
        else {
            if (!isset($body["ph"]) && !isset($body["tds"]) && !isset($body["suhu"])) {
                echo json_encode(["status" => "error", "message" => "Tidak ada data sensor"]);
                exit;
            }

            // Ambil data terakhir sebagai cadangan jika ESP32 hanya mengirim sebagian sensor
            $lastPh = 6.0; $lastTds = 1050.0; $lastSuhu = 24.0;
            $resLast = $conn->query("SELECT ph, tds, suhu FROM sensor_data ORDER BY waktu DESC LIMIT 1");
            if ($resLast && $resLast->num_rows > 0) {
                $rLast    = $resLast->fetch_assoc();
                $lastPh   = floatval($rLast["ph"]);
                $lastTds  = floatval($rLast["tds"]);
                $lastSuhu = floatval($rLast["suhu"]);
            }

            $ph   = isset($body["ph"])   ? floatval($body["ph"])   : $lastPh;
            $tds  = isset($body["tds"])  ? floatval($body["tds"])  : $lastTds;
            $suhu = isset($body["suhu"]) ? floatval($body["suhu"]) : $lastSuhu;

            $hasilML = prediksiKualitasAir($ph, $tds, $suhu);
            $klas    = $hasilML['klasifikasi'];

            $stmt = $conn->prepare("INSERT INTO sensor_data (ph, tds, suhu, klasifikasi) VALUES (?, ?, ?, ?)");
            $stmt->bind_param("ddds", $ph, $tds, $suhu, $klas);
            $stmt->execute();
            $insertId = $conn->insert_id;
            $stmt->close();

            $statusPompa = getStatusPompa($conn, false);
            if ($statusPompa["mode"] === "AUTO") {
                updatePompaOtomatis($conn, $klas);
                $statusPompa = getStatusPompa($conn, true);
            } else {
                $statusPompa = getStatusPompa($conn, true);
            }

            // Sertakan field datar di root JSON agar langsung terbaca oleh ESP32
            echo json_encode([
                "status"           => "ok",
                "id"               => $insertId,
                "klasifikasi"      => strtoupper($klas),
                "mode"             => $statusPompa["mode"],
                "pompa_air"        => $statusPompa["pompa_air"],
                "pompa_buang"      => $statusPompa["pompa_buang"],
                "permintaan_buang" => $statusPompa["permintaan_buang"],
                "konfirmasi_buang" => $statusPompa["konfirmasi_buang"],
                "reset_pembuangan" => $statusPompa["reset_pembuangan"],
                "status_drain"     => $statusPompa["status_drain"],
                "ai_detail"        => $hasilML,
                "pompa"            => $statusPompa
            ]);
        }
    }

    // ================================================
    // GET → Pengambilan Data Publik Dashboard & Polling ESP32
    // ================================================
    elseif ($method === "GET") {
        $action = $_GET["action"] ?? "latest";

        if ($action === "latest") {
            $res = $conn->query("SELECT * FROM sensor_data ORDER BY waktu DESC LIMIT 1");
            if ($res->num_rows > 0) {
                $row       = $res->fetch_assoc();
                $ai_detail = prediksiKualitasAir($row['ph'], $row['tds'], $row['suhu']);
                $pompa     = getStatusPompa($conn, false);

                echo json_encode(array_merge($row, $ai_detail, ["pompa" => $pompa]));
            } else {
                echo json_encode([
                    "status" => "empty",
                    "pompa"  => getStatusPompa($conn, false)
                ]);
            }
        }

        elseif ($action === "pompa" || $action === "get_control") {
            // Jika parameter ?source=dashboard dikirim web, jangan hapus flag reset; jika dari ESP32, baca & hapus flag
            $isDashboard = (($_GET["source"] ?? "") === "dashboard");
            echo json_encode(getStatusPompa($conn, !$isDashboard));
        }

        elseif ($action === "history") {
            $limit = intval($_GET["limit"] ?? 20);
            $limit = max(1, min($limit, 500));
            $res   = $conn->query("SELECT * FROM sensor_data ORDER BY waktu DESC LIMIT $limit");
            $rows  = [];
            while ($row = $res->fetch_assoc()) $rows[] = $row;
            echo json_encode($rows);
        }

        elseif ($action === "stats") {
            $res = $conn->query("
                SELECT
                    COUNT(*) as total,
                    AVG(ph) as avg_ph, MIN(ph) as min_ph, MAX(ph) as max_ph,
                    AVG(tds) as avg_tds,
                    AVG(suhu) as avg_suhu,
                    COALESCE(SUM(klasifikasi='Baik'), 0) as baik,
                    COALESCE(SUM(klasifikasi='Sedang'), 0) as sedang,
                    COALESCE(SUM(klasifikasi='Buruk'), 0) as buruk,
                    COALESCE(SUM(klasifikasi='Sangat Buruk'), 0) as sangat_buruk
                FROM sensor_data
            ");
            echo json_encode($res->fetch_assoc());
        }

        else {
            echo json_encode(["status" => "error", "message" => "Action tidak dikenal"]);
        }
    }
} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(["status" => "error", "message" => $e->getMessage()]);
}

$conn->close();
?>