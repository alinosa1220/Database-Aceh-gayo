const json = (o, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json" } });
const T = (v, n = 100) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const STATUS = ["Hadir", "Izin", "Sakit", "Alpa"];
const TGL = /^\d{4}-\d{2}-\d{2}$/;

export async function onRequest({ request, env }) {
  const kirim = request.headers.get("x-admin-password") || "";
  const role = env.ADMIN_PASSWORD && kirim === env.ADMIN_PASSWORD ? "admin"
    : env.GURU_PASSWORD && kirim === env.GURU_PASSWORD ? "guru" : null;
  if (!role) return json({ error: "Password salah." }, 401);
  const DB = env.DB;
  if (!DB) return json({ error: "Penyimpanan (KV) belum terhubung." }, 500);

  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\//, "");
  let b = {};
  if (request.method !== "GET") {
    try { b = await request.json(); } catch { return json({ error: "Data tidak valid." }, 400); }
  }
  const ambil = async () => (await DB.get("santri", "json")) || [];

  if (path === "login") return json({ ok: true, role });

  if (path === "santri") {
    if (request.method === "GET") {
      const semua = await ambil();
      // Pengurus biasa hanya melihat data minimal untuk absensi
      if (role !== "admin")
        return json({ santri: semua.map(({ id, nama, induk, kelompok, desa, kelas }) => ({ id, nama, induk, kelompok, desa, kelas })) });
      return json({ santri: semua });
    }
    if (role !== "admin") return json({ error: "Hanya pengurus utama yang boleh mengubah data santri." }, 403);
    if (request.method === "DELETE") {
      const semua = await ambil();
      await DB.put("santri", JSON.stringify(semua.filter((x) => x.id !== String(b.id || ""))));
      return json({ ok: true });
    }
    if (request.method === "POST") {
      const d = {
        nama: T(b.nama), induk: T(b.induk, 30), kelompok: T(b.kelompok), desa: T(b.desa), kelas: T(b.kelas),
        tempat: T(b.tempat), lahir: T(b.lahir, 10), alamat: T(b.alamat, 200), ayah: T(b.ayah), hp: T(b.hp, 20),
      };
      if (!d.nama || !d.induk || !d.kelompok || !d.desa || !d.kelas)
        return json({ error: "Nama, nomor induk, kelompok, desa, dan kelas wajib diisi." }, 400);
      if (d.lahir && !TGL.test(d.lahir)) return json({ error: "Tanggal lahir tidak valid." }, 400);
      if (d.hp && !/^[0-9+\-\s]+$/.test(d.hp)) return json({ error: "Nomor HP hanya boleh angka, + dan -." }, 400);
      const semua = await ambil();
      const ada = b.id && semua.some((x) => x.id === b.id);
      const id = ada ? b.id : crypto.randomUUID();
      if (semua.some((x) => x.id !== id && String(x.induk).toLowerCase() === d.induk.toLowerCase()))
        return json({ error: "Nomor induk sudah dipakai santri lain." }, 409);
      const baru = ada ? semua.map((x) => (x.id === id ? { id, ...d } : x)) : [...semua, { id, ...d }];
      await DB.put("santri", JSON.stringify(baru));
      return json({ ok: true, id });
    }
  }

  if (path === "absensi") {
    if (request.method === "GET") {
      const dari = url.searchParams.get("from") || "0000-00-00", sampai = url.searchParams.get("to") || "9999-99-99";
      const data = {};
      if (dari === sampai && TGL.test(dari)) {
        const v = await DB.get("abs:" + dari, "json");
        if (v) data[dari] = v;
        return json({ data });
      }
      const tanggal = [];
      let cursor;
      do {
        const l = await DB.list({ prefix: "abs:", cursor });
        for (const k of l.keys) { const t = k.name.slice(4); if (TGL.test(t) && t >= dari && t <= sampai) tanggal.push(t); }
        cursor = l.list_complete ? undefined : l.cursor;
      } while (cursor);
      await Promise.all(tanggal.sort().map(async (t) => { data[t] = (await DB.get("abs:" + t, "json")) || {}; }));
      return json({ data });
    }
    if (request.method === "PUT") {
      const tgl = T(b.tanggal, 10);
      if (!TGL.test(tgl)) return json({ error: "Tanggal tidak valid." }, 400);
      const bersih = {};
      for (const [id, v] of Object.entries(b.data || {})) if (STATUS.includes(v)) bersih[T(id, 60)] = v;
      await DB.put("abs:" + tgl, JSON.stringify(bersih));
      return json({ ok: true });
    }
  }
  return json({ error: "Tidak ditemukan." }, 404);
                                }
