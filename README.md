# Login Google + Form Data Diri

API sederhana (Node.js, Express, MongoDB) untuk **login dengan akun Google**. Setelah login, pengguna mengisi form **nama, no HP, dan alamat** yang disimpan di MongoDB, lalu bisa **booking studio (1-4) dan memilih jadwal**. Sudah termasuk halaman web kecil (`public/index.html`) supaya bisa langsung dicoba.

## Cara kerja

1. Browser menampilkan tombol *Sign in with Google* (Google Identity Services). Setelah pengguna memilih akun, Google memberi **ID token**.
2. Browser mengirim ID token itu ke `POST /api/auth/google`.
3. Server memverifikasi token ke Google, membuat atau memperbarui user di MongoDB, lalu membalas dengan **JWT** milik aplikasi (default berlaku 7 hari).
4. JWT dikirim lewat header `Authorization: Bearer <token>` untuk membaca dan menyimpan data diri.

## Yang dibutuhkan

- Node.js 18 atau lebih baru
- MongoDB (lokal atau MongoDB Atlas). Cara tercepat dengan Docker: `docker run -d --name mongo -p 27017:27017 mongo:7`
- Akun Google untuk membuat Client ID (gratis)

## 1. Buat Google Client ID

1. Buka [Google Cloud Console, halaman Clients](https://console.developers.google.com/auth/clients), lalu buat project baru atau pilih yang sudah ada.
2. Jika diminta mengatur layar persetujuan OAuth (Google Auth Platform), isi nama aplikasi, email dukungan, dan pilih audiens **External**. Halaman **Branding** dipakai untuk mengubahnya nanti.
3. Selama status aplikasi masih *Testing*, buka halaman **Audience** dan tambahkan email Google yang akan dipakai login di **Test users**.
4. Kembali ke **Clients**, klik **Create client**, lalu pilih *Application type*: **Web application**.
5. Di **Authorized JavaScript origins**, tambahkan **keduanya**: `http://localhost` dan `http://localhost:3000`. Bagian *Authorized redirect URIs* tidak perlu diisi.
6. Klik **Create**, lalu salin **Client ID** (berakhiran `.apps.googleusercontent.com`).

Kalau kamu mengganti `PORT`, daftarkan juga origin `http://localhost:<PORT>` di langkah 5.

## 2. Jalankan

```bash
npm install
cp .env.example .env        # Windows: copy .env.example .env
```

Buka `.env`, isi `GOOGLE_CLIENT_ID` (dan `MONGODB_URI` kalau bukan MongoDB lokal), lalu:

```bash
npm start
```

Buka **http://localhost:3000** (bukan `127.0.0.1`), klik tombol Google, lalu isi form. Panel **Respons API terakhir** di bawah kartu menampilkan balasan API yang barusan dipanggil.

## Endpoint API

| Method | Path | Login? | Fungsi |
|---|---|---|---|
| GET | `/api/health` | tidak | Cek server dan koneksi MongoDB |
| GET | `/api/config` | tidak | Client ID Google untuk frontend |
| POST | `/api/auth/google` | tidak | Body `{ "credential": "<ID token Google>" }`, membalas `{ token, user }` |
| GET | `/api/me` | ya | Data user yang login, termasuk isi form |
| PUT | `/api/profile` | ya | Simpan form. Body `{ "nama", "noHp", "alamat" }` |

"Login" berarti butuh header `Authorization: Bearer <token>`.

Contoh balasan `GET /api/me`:

```json
{
  "user": {
    "id": "665f1c0e2b7d4a0012ab34cd",
    "email": "budi@gmail.com",
    "name": "Budi Santoso",
    "picture": "https://lh3.googleusercontent.com/...",
    "profile": { "nama": "Budi Santoso", "noHp": "081234567890", "alamat": "Jl. Merdeka No. 10, Jakarta" },
    "profileComplete": true
  }
}
```

Aturan isian form (dicek di server):

- `nama`: 2 sampai 100 karakter
- `noHp`: nomor seluler Indonesia. Boleh `08...`, `628...`, atau `+628...` (spasi dan strip diabaikan), disimpan sebagai `08...`
- `alamat`: 5 sampai 500 karakter

Kalau ada yang tidak valid, balasannya `422` berisi pesan per kolom: `{ "error": "...", "fields": { "noHp": "..." } }`.

Mencoba dengan curl (ambil token dari browser: DevTools, Console, jalankan `localStorage.getItem('google_login_demo_token')`):

```bash
curl http://localhost:3000/api/me -H "Authorization: Bearer $TOKEN"

curl -X PUT http://localhost:3000/api/profile \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"nama":"Budi Santoso","noHp":"081234567890","alamat":"Jl. Merdeka No. 10, Jakarta"}'
```

## Booking studio

Setelah login dan data diri lengkap, buka tab **Booking**: pilih kategori dan paket pemotretan, pilih studio, tanggal, dan jam, lalu klik **Pesan**. Booking tersimpan di collection `bookings` atas nama akun yang login. Bagian **Booking saya** menampilkan riwayat dan tombol **Batalkan**; jika pembayaran Midtrans diaktifkan, booking menunggu pembayaran menampilkan tombol **Bayar**.

| Method | Path | Login? | Fungsi |
|---|---|---|---|
| GET | `/api/studios` | tidak | Daftar studio dan harga, jam sesi, zona waktu, batas tanggal |
| GET | `/api/studios/:id/availability?date=YYYY-MM-DD` | ya | Status tiap jam: `available`, `reason` (`booked` / `past`), `mine` |
| POST | `/api/bookings` | ya | Buat booking. Body `{ "shootTypeId": "family_premium", "studio": 2, "date": "2026-10-20", "startTime": "10:00" }` |
| POST | `/api/bookings/:id/payment` | ya | Buat atau gunakan kembali sesi pembayaran Snap untuk booking sendiri yang menunggu pembayaran |
| GET | `/api/bookings` | ya | Riwayat booking milik akun yang login |
| POST | `/api/bookings/:id/cancel` | ya | Batalkan booking milik sendiri |
| POST | `/api/bookings/:id/change-requests` | ya | Ajukan perubahan jadwal; body `{ "studio": 2, "date": "2026-10-21", "startTime": "11:00", "note": "Ada keperluan" }` |
| POST | `/api/payments/midtrans/notification` | tidak | Webhook Midtrans; tanda tangan dan status transaksi diverifikasi server |

Aturan (dicek di server):

- Data diri (nama, no HP, alamat) harus lengkap, kalau belum balasannya `422` dengan `code: "PROFILE_INCOMPLETE"`.
- Satu booking = satu sesi (bawaan 60 menit). Jam operasional 09:00-21:00 WIB. Tanggal maksimal 30 hari ke depan, dan jam yang sudah lewat tidak bisa dipesan.
- Satu jadwal (studio + tanggal + jam) hanya bisa dipegang satu booking aktif. Ini dijaga **index unik di MongoDB**, jadi tetap aman kalau dua orang menekan tombol bersamaan: yang kedua mendapat `409`. Booking yang dibatalkan melepas jadwalnya lagi.
- Begitu seseorang menekan **Pesan**, jam itu terkunci untuk semua orang: di layar pelanggan lain berubah menjadi **Terisi** dan tidak bisa diklik (lihat bagian berikutnya).
- Maksimal 5 booking aktif (belum lewat) per akun, supaya satu orang tidak memborong jadwal. Atur lewat `MAX_ACTIVE_BOOKINGS` di `config/booking.js` (`0` = tanpa batas). Batas ini juga dijaga kalau satu akun mengirim banyak permintaan sekaligus: kelebihannya dibatalkan otomatis, mulai dari yang paling baru.
- Booking hanya bisa dibatalkan sebelum jam mulai dan sebelum dibayar.
- Pengguna bisa mengajukan perubahan untuk booking terkonfirmasi yang belum lewat, termasuk booking yang sudah dibayar. Jadwal lama tetap berlaku sampai admin menyetujui permintaan; pembayaran dan harga booking tetap dipertahankan.

### Supaya tidak bentrok antar pelanggan (saat di-hosting)

- **Penjaga utama ada di database**, bukan di tampilan: index unik `studio + tanggal + jam` (hanya untuk booking `active`). Walau 20 orang menekan Pesan di milidetik yang sama, hanya satu yang lolos; yang lain menerima `409` dan daftar jamnya langsung disegarkan.
- **Jadwal terbarui sendiri.** Selama tab Booking terbuka, halaman menanyakan jadwal ke server tiap 8 detik (`POLL_MS` di `public/js/booking.js`), dan langsung saat pengguna kembali ke tab. Jam yang baru dipesan orang lain menjadi **Terisi**, tombolnya nonaktif, dan kalau jam itu sedang dipilih, pilihannya dibatalkan dengan pesan. Penyegaran berhenti saat tab tersembunyi, di tab Data diri, atau setelah keluar, jadi ringan untuk server. Jarak 8 detik adalah selisih terlama sebelum layar lain ikut berubah; selama jeda itu, yang menang tetap ditentukan database.
- **Jawaban API tidak boleh di-cache.** Semua `/api/*` dikirim dengan `Cache-Control: no-store`. Kalau memakai Cloudflare atau CDN lain, jangan buat aturan cache untuk path `/api/*`, kalau tidak pelanggan bisa melihat jadwal basi.
- Endpoint jadwal hanya membaca (tidak menulis ke database), karena dipanggil berkala oleh banyak halaman.
- **Uji di MongoDB-mu sendiri sebelum dibuka untuk umum:**

  ```bash
  npm run check:booking
  ```

  Skrip ini mengirim 20 permintaan sekaligus ke jadwal yang sama dan memastikan tepat satu yang berhasil. Ia memakai database terpisah `booking_concurrency_test` (boleh diganti lewat `TEST_MONGODB_URI`, nama database wajib berakhiran `_test`), jadi data aplikasimu tidak tersentuh. Kalau muncul `GAGAL`, jangan buka booking untuk umum.
- Kalau di-hosting dengan lebih dari satu proses atau server, tidak ada yang perlu diubah: kuncinya ada di MongoDB, bukan di memori server.

Pengaturan studio dan paket pemotretan ada di **`config/booking.js`**: daftar studio, harga dan detail paket (`SHOOT_TYPES`), jam buka dan tutup, lama sesi, serta batas hari. Ubah daftar paket di sana, lalu restart server.

### Pembayaran Midtrans Snap

Integrasi memakai Midtrans Snap. Dengan `PAYMENT_REQUIRED=false` (bawaan), booking tetap langsung terkonfirmasi seperti sebelumnya. Untuk meminta pembayaran:

1. Buat akun/merchant Midtrans dan ambil **Server Key** serta **Client Key** sandbox dari menu **Settings → Access Keys**.
2. Isi `.env`: `MIDTRANS_SERVER_KEY`, `MIDTRANS_CLIENT_KEY`, `MIDTRANS_IS_PRODUCTION=false`, dan `PAYMENT_REQUIRED=true`. Jangan masukkan Server Key ke frontend atau commit `.env`.
3. Atur URL notifikasi di Merchant Portal ke `https://domainmu/api/payments/midtrans/notification`. Gunakan domain HTTPS yang bisa dijangkau Midtrans; `localhost` tidak bisa menerima webhook dari Midtrans.
4. Agar pelanggan kembali ke halaman aplikasi setelah checkout, isi `MIDTRANS_FINISH_URL=https://domainmu/` di `.env`. Untuk tes lokal, gunakan `http://localhost:3000/`. URL ini berlaku untuk transaksi Snap dan mengesampingkan Finish URL di dashboard. Jika dikosongkan, Midtrans memakai Finish URL dari pengaturan Snap Preference.
5. Restart server. Pengguna akan melihat tombol **Bayar** pada booking yang berstatus `pending_payment`. Harga transaksi selalu diambil dari `config/booking.js`, bukan dari browser.
6. Setelah pengujian sandbox berhasil, isi key produksi dan ubah `MIDTRANS_IS_PRODUCTION=true` untuk menerima pembayaran riil.

Endpoint Snap server-to-server dibuat dengan API Midtrans. Server memverifikasi signature notifikasi dan meminta status terkini ke API Midtrans sebelum mengubah booking menjadi `confirmed`. Status gagal atau kedaluwarsa melepas jadwal dengan `active: false`. Pembayaran yang tiba setelah booking dilepas tidak mengunci kembali jadwal; tandanya disimpan pada `paymentIssue`, ditampilkan di dashboard admin, dan dicatat di log agar bisa ditindaklanjuti/refund manual.

Jika respons pembuatan Snap terputus setelah Midtrans menerima transaksi, retry memeriksa status order ID lama. Order ID baru hanya dibuat setelah transaksi lama batal/kedaluwarsa; transaksi yang masih aktif atau sudah dibayar tidak diduplikasi.

`HOLD_MINUTES` mengatur lama jadwal ditahan (bawaan 15 menit). Masa berlaku transaksi Snap dibatasi agar tidak melewati waktu tahan booking. Booking berbayar tetap tidak bisa dibatalkan dari halaman pengguna; proses pembatalan/refund perlu dilakukan admin di Midtrans terlebih dahulu.

### Email konfirmasi pembayaran

Setelah Midtrans memverifikasi pembayaran sebagai berhasil, aplikasi mengirim email konfirmasi ke alamat Gmail yang dipakai pelanggan untuk login. Untuk memakai Gmail sebagai pengirim, aktifkan Verifikasi 2 Langkah dan buat **App Password** di akun Google, lalu isi `.env`:

```env
GMAIL_USER=alamat-pengirim@gmail.com
GMAIL_APP_PASSWORD=app-password-16-digit
EMAIL_FROM_NAME=Booking Studio
```

Gunakan App Password, bukan password utama akun Google, dan jangan kirim atau commit nilai rahasia ini. Email tidak dikirim sebelum kedua variabel Gmail diisi. Setelah mengubah `.env`, restart server. [Panduan resmi Google tentang App Password](https://support.google.com/accounts/answer/185833?hl=id).

## Dipakai dari React atau React Native

Endpoint-nya sama. Kirim ID token Google ke `POST /api/auth/google`, simpan `token` dari balasannya, lalu sertakan di header `Authorization: Bearer`.

- React (web): ID token ada di `response.credential` pada callback Google Identity Services.
- React Native: ambil `idToken` dari library Google Sign-In (misalnya `@react-native-google-signin/google-signin`) dan isi `webClientId` dengan Client ID web yang sama dengan `GOOGLE_CLIENT_ID`, supaya token lolos verifikasi di server.
- Kalau frontend berjalan di origin lain (misalnya `http://localhost:5173`), isi `CORS_ORIGIN` di `.env`.

## Struktur proyek

```
google-login-api/
├── server.js                         # koneksi MongoDB dan mulai server
├── app.js                            # middleware Express dan pemasangan route
├── lib/
│   ├── auth.js                        # JWT, login Google, dan pemeriksaan admin
│   ├── booking.js                     # helper tanggal, jam, dan slot
│   ├── midtrans.js                    # pembayaran Snap dan verifikasi status
│   └── email.js                       # email konfirmasi pembayaran
├── routes/
│   ├── auth.js                        # POST /api/auth/google dan GET /api/me
│   ├── profile.js                     # PUT /api/profile dan validasi profil
│   ├── system.js                      # GET /api/config dan GET /api/health
│   ├── bookings.js                    # endpoint booking pelanggan
│   └── admin.js                       # endpoint dashboard admin
├── models/                            # skema MongoDB User, Booking, dan perubahan jadwal
├── config/booking.js                  # studio, paket pemotretan, harga, dan aturan booking
├── public/
│   ├── index.html                     # markup halaman pelanggan
│   ├── css/app.css                    # gaya halaman pelanggan
│   ├── js/app-core.js                 # state bersama, API, dan helper tampilan
│   ├── js/app.js                      # navigasi tab
│   ├── js/auth.js                     # login Google dan pemulihan sesi
│   ├── js/profile.js                  # simpan data diri
│   ├── js/booking.js                  # pilih studio/jam, pesan, dan refresh jadwal
│   ├── js/my-bookings.js              # riwayat dan pembatalan booking
│   ├── js/payments.js                 # checkout dan pemantauan pembayaran
│   ├── js/schedule-changes.js         # pengajuan perubahan jadwal
│   ├── admin.html / admin.js / admin.css  # dashboard admin
├── scripts/check-booking-concurrency.js
├── .env.example
└── package.json
```

Untuk mengubah satu fitur, mulai dari file yang sesuai di `public/js/` atau `routes/`. `public/index.html` memuat modul frontend tersebut; `app.js` memasang route backend. Helper lintas fitur ada di `public/js/app-core.js` dan `lib/auth.js`.

Modul browser dimuat otomatis oleh `public/index.html` dan berbagi namespace `window.StudioApp`. Contohnya, jadwal dapat dimuat lewat `StudioApp.booking.loadSlots()`, riwayat lewat `StudioApp.bookings.loadMyBookings()`, dan dialog perubahan jadwal lewat `StudioApp.scheduleChanges.openChangeRequest(booking)`.

## Masalah umum

- **`origin_mismatch` / "The given origin is not allowed"**: origin `http://localhost:3000` belum terdaftar di Authorized JavaScript origins, atau kamu membuka lewat `127.0.0.1` atau alamat IP. Buka lewat `http://localhost:3000`. Perubahan di Google kadang butuh beberapa menit.
- **"Access blocked" / `access_denied`**: emailmu belum ada di daftar **Test users** (langkah 3).
- **Tombol Google tidak muncul**: periksa koneksi internet dan pemblokir iklan, dan pastikan `GOOGLE_CLIENT_ID` sudah diisi lalu server dijalankan ulang.
- **"Token Google tidak valid"**: Client ID di `.env` harus sama dengan yang dipakai browser. Pesan detailnya ada di log server.
- **"Gagal terhubung ke MongoDB"**: jalankan MongoDB, atau isi `MONGODB_URI` (misalnya dari MongoDB Atlas).
- **"Maksimal 5 booking aktif per akun"**: batalkan salah satu booking di tab Booking, atau ubah `MAX_ACTIVE_BOOKINGS` di `config/booking.js`.
- **Tombol Pesan tidak aktif**: pilih studio dan jam dulu, dan pastikan data diri sudah lengkap (tab Data diri).
- **"Jadwal ini baru saja dipesan orang lain"**: normal; ada pelanggan lain yang menekan Pesan lebih dulu. Daftar jam sudah otomatis disegarkan, pilih jam lain.

## Dashboard admin

Dashboard admin tersedia di **http://localhost:3000/admin**. Admin login dengan tombol Google yang sama, tetapi server hanya memberi akses ke email yang ada di allowlist.

1. Di file **.env**, isi **ADMIN_EMAILS** dengan email Google admin. Beberapa email boleh dipisahkan dengan koma, misalnya **ADMIN_EMAILS=studio@gmail.com,manager@gmail.com**.
2. Restart server setelah mengubah .env.
3. Buka **/admin** dan login memakai salah satu akun yang terdaftar.

Tanpa ADMIN_EMAILS, endpoint admin menolak akses. Email lain yang berhasil login tetap mendapat 403; pemeriksaan akses dilakukan server, bukan hanya di tampilan dashboard.

Dashboard menampilkan ringkasan, daftar booking, dan akun online. Saat membuat booking, admin dapat memilih akun online yang sudah terdaftar atau mencatat pelanggan yang datang langsung. Untuk pelanggan langsung, nama dan nomor HP wajib diisi; email dan alamat boleh ditambahkan. Data pelanggan langsung disimpan bersama booking di collection `bookings`, jadi tidak memerlukan akun Google dan tetap muncul bersama booking online. Admin bisa mencari nama/no. HP/email, memfilter sumber booking, mengubah jadwal, atau membatalkan booking. Pembatalan melepas jadwal dari slot aktif, tetapi menyimpan catatan booking untuk riwayat. Booking yang sudah dibayar tidak bisa dibatalkan dari dashboard; proses refund perlu ditangani lebih dulu.

Di menu **Permintaan perubahan**, admin melihat nama, email, dan nomor HP pemohon beserta jadwal saat ini, jadwal yang diminta, dan catatan pengguna. Admin dapat menolak permintaan atau menyetujui perubahan dengan jadwal yang diminta maupun jadwal pengganti. Slot diperiksa kembali saat keputusan disimpan; bila slot sudah diambil, pilih jadwal lain. Permintaan yang belum diproses tidak mengunci slot tujuan.

| Method | Path | Fungsi |
|---|---|---|
| GET | /api/admin/me | Memastikan akun saat ini termasuk admin |
| GET | /api/admin/summary | Ringkasan jumlah pengguna dan booking |
| GET | /api/admin/users?q=...&page=1&limit=25 | Daftar/pencarian pengguna, termasuk profil |
| GET | /api/admin/bookings?date=YYYY-MM-DD&status=confirmed&scope=upcoming&source=onsite&q=...&userId=...&page=1&limit=25 | Daftar booking dan filter tanggal, status, jadwal, sumber, pelanggan, atau pengguna |
| POST | /api/admin/bookings | Buat booking atas nama akun online (`userId`) atau pelanggan langsung (`source: "onsite", customer: { "nama": "...", "noHp": "...", "email": "...", "alamat": "..." }`) |
| PUT | /api/admin/bookings/:id | Ubah jadwal atau batalkan booking |
| DELETE | /api/admin/bookings/:id | Batalkan booking dan lepaskan slot, riwayat tetap tersimpan |
| GET | /api/admin/schedule-change-requests?status=pending&page=1&limit=25 | Lihat pengajuan perubahan beserta data pemohon |
| PUT | /api/admin/schedule-change-requests/:id | Setujui (`action: "approve"`) dengan jadwal baru, atau tolak (`action: "reject"`); keduanya menerima `adminNote` opsional |

## Catatan sebelum dipakai di produksi

- Pakai HTTPS, isi `JWT_SECRET` dengan string acak yang panjang, dan batasi `CORS_ORIGIN`.
- Tambahkan rate limiting dan header keamanan (misalnya paket `express-rate-limit` dan `helmet`). Ini penting untuk booking: tanpa pembatas, satu orang dengan banyak akun Google bisa memborong jadwal. Pembayaran (`PAYMENT_REQUIRED=true`) dan batas `MAX_ACTIVE_BOOKINGS` membantu, tapi bukan pengganti rate limiting.
- Jalankan `npm run check:booking` sekali di MongoDB yang akan dipakai (lihat bagian *Supaya tidak bentrok antar pelanggan*).
- Token disimpan di `localStorage` supaya mudah dipakai juga dari aplikasi mobile. Untuk web saja, cookie `httpOnly` lebih aman terhadap XSS.
uji coba

## uji coba local
jalakan dulu npm start
buka cmd
cloudflared tunnel --url http://localhost:3000
