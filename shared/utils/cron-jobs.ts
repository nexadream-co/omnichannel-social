/** Labels and plain descriptions for the scheduled jobs (admin "Cron job" page). Unknown names show their key. */
export const SCHEDULE_META: Record<string, { label: string, description: string }> = {
  'billing.daily': { label: 'Penagihan harian', description: 'Mengakhiri uji coba dan masa tenggang, menurunkan paket yang tidak diperpanjang.' },
  'billing.renewal-reminders': { label: 'Pengingat perpanjangan', description: 'Mengirim pengingat sebelum paket berakhir.' },
  'engagement.inactivity': { label: 'Sapaan pengguna pasif', description: 'Mengingatkan kreator yang lama tidak membuka aplikasi.' },
  'maintenance.purge': { label: 'Bersih-bersih data', description: 'Menghapus data sementara dan catatan lama yang sudah lewat masa simpan.' },
  'token.refresh': { label: 'Perbarui login akun sosial', description: 'Memperpanjang login akun sosial sebelum kedaluwarsa.' },
  'insights.daily': { label: 'Ambil statistik', description: 'Mengambil angka tayangan, suka dan komentar dari setiap platform.' },
  'planner.weekly': { label: 'Rencana mingguan', description: 'Ringkasan target dan ide konten untuk minggu depan.' },
  'planner.reminders': { label: 'Pengingat rencana konten', description: 'Mengingatkan ide yang dijadwalkan untuk besok.' },
  'news.refresh': { label: 'Perbarui kabar terbaru', description: 'Mengambil berita untuk kartu Kabar di Beranda.' },
  'links.milestones': { label: 'Pencapaian klik', description: 'Memberi tahu kreator saat link produknya melewati jumlah klik tertentu.' },
  'links.health': { label: 'Cek link mati', description: 'Membuka link produk sekali sehari dan menandai yang sudah tidak ada.' }
}

const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']
const pad = (n: string) => n.padStart(2, '0')

/** "Setiap hari 00.05", "Setiap jam menit ke-17", "Setiap Minggu 19.00"; anything else is shown as the expression. */
export function describeCron(cron: string): string {
  const parts = cron.trim().split(/\s+/)
  if (parts.length !== 5) return cron
  const [minute, hour, dom, month, dow] = parts as [string, string, string, string, string]
  const plain = (v: string) => /^\d+$/.test(v)
  if (dom !== '*' || month !== '*') return cron
  if (plain(minute) && hour === '*' && dow === '*') return minute === '0' ? 'Setiap jam' : `Setiap jam, menit ke-${minute}`
  if (plain(minute) && /^\*\/\d+$/.test(hour) && dow === '*') return `Setiap ${hour.slice(2)} jam, menit ke-${minute}`
  if (/^\*\/\d+$/.test(minute) && hour === '*' && dow === '*') return `Setiap ${minute.slice(2)} menit`
  if (minute === '*' && hour === '*' && dow === '*') return 'Setiap menit'
  if (plain(minute) && plain(hour)) {
    const time = `${pad(hour)}.${pad(minute)}`
    if (dow === '*') return `Setiap hari ${time}`
    if (plain(dow) && Number(dow) < 7) return `Setiap ${DAYS[Number(dow)]} ${time}`
  }
  return cron
}
