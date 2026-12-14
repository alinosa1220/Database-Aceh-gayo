import { getStore } from "@netlify/blobs";

const json = (o, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json" } });
const T = (v, n = 100) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const STATUS = ["Hadir", "Izin", "Sakit", "Alpa"];
const TGL = /^\d{4}-\d{2}-\d{2}$/;

export default async (req) => {
  const pass = Netlify.env.get("ADMIN_PASSWORD"), passGuru = Netlify.env.get("GURU_PASSWORD");
  const kirim = req.headers.get("x-admin-password") || "";
  const role = pass && kirim === pass ? "admin" : passGuru && kirim === passGuru ? "guru" : null;
  if (!role) return json({ error: "Password salah." }, 401);

  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api\//, "");
  const S = getStore({ name: "santri", consistency: "strong" });
  const A = getStore({ name: "absensi-tpa", consistency: "strong" });

  let b = {};
  if (req.method !== "GET") {
    try { b = await req.json(); } catch { return json({ error: "Data tidak valid." }, 400); }
  }
  const semuaSantri = async () => {
    const { blobs } = await S.list();
    return (await Promise.all(blobs.map(async (x) => ({ id: x.key, ...(await S.get(x.key, { type: "json" })) })))).filter((x) => x.nama);
  };

  if (path === "login") return json({ ok: true, role });

  if (path === "santri") {
    if (req.method === "GET") {
      const semua = await semuaSantri();
      // Guru hanya melihat data minimal untuk absensi (tanpa alamat, orang tua, tanggal lahir)
      if (role !== "admin")
        return json({ santri: semua.map(({ id, nama, induk, kelompok, desa, kelas }) => ({ id, nama, induk, kelompok, desa, kelas })) });
      return json({ santri: semua });
    }
    if (role !== "admin") return json({ error: "Hanya pengurus utama yang boleh mengubah data santri." }, 403);
    if (req.method === "DELETE") { await S.delete(String(b.id || "")); return json({ ok: true }); }
    if (req.method === "POST") {
      const d = {
        nama: T(b.nama), induk: T(b.induk, 30), kelompok: T(b.kelompok), desa: T(b.desa), kelas: T(b.kelas),
        tempat: T(b.tempat), lahir: T(b.lahir, 10), alamat: T(b.alamat, 200), ayah: T(b.ayah), hp: T(b.hp, 20),
      };
      if (!d.nama || !d.induk || !d.kelompok || !d.desa || !d.kelas)
        return json({ error: "Nama, nomor induk, kelompok, desa, dan kelas wajib diisi." }, 400);
      if (d.lahir && !TGL.test(d.lahir)) return json({ error: "Tanggal lahir tidak valid." }, 400);
      if (d.hp && !/^[0-9+\-\s]+$/.test(d.hp)) return json({ error: "Nomor HP hanya boleh angka, + dan -." }, 400);
      const semua = await semuaSantri();
      const id = b.id && semua.some((x) => x.id === b.id) ? b.id : crypto.randomUUID();
      if (semua.some((x) => x.id !== id && x.induk.toLowerCase() === d.induk.toLowerCase()))
        return json({ error: "Nomor induk sudah dipakai santri lain." }, 409);
      await S.setJSON(id, d);
      return json({ ok: true, id });
    }
  }

  if (path === "absensi") {
    if (req.method === "GET") {
      const dari = url.searchParams.get("from") || "0000-00-00", sampai = url.searchParams.get("to") || "9999-99-99";
      const { blobs } = await A.list();
      const keys = blobs.map((x) => x.key).filter((k) => TGL.test(k) && k >= dari && k <= sampai).sort();
      const data = {};
      await Promise.all(keys.map(async (k) => { data[k] = (await A.get(k, { type: "json" })) || {}; }));
      return json({ data });
    }
    if (req.method === "PUT") {
      const tgl = T(b.tanggal, 10);
      if (!TGL.test(tgl)) return json({ error: "Tanggal tidak valid." }, 400);
      const bersih = {};
      for (const [id, v] of Object.entries(b.data || {})) if (STATUS.includes(v)) bersih[T(id, 60)] = v;
      await A.setJSON(tgl, bersih);
      return json({ ok: true });
    }
  }
  return json({ error: "Tidak ditemukan." }, 404);
};

export const config = { path: "/api/*" };
