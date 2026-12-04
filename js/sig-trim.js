// ตัดพื้นที่ว่างรอบลายเซ็น (รูป PNG จากช่องเซ็นบนจอ) ให้เหลือแค่หมึก — user 2026-12-04:
// ช่องเซ็นบันทึกทั้งกรอบ 600×200 พอพนักงานเซ็นเล็ก ๆ มุมบน ลายเซ็นในใบพิมพ์จึงเล็กและลอยเหนือเส้น
// ใช้ทั้งตอนบันทึก (connect/me.js) และตอนพิมพ์/ทำ PDF (ลายเซ็นที่ส่งมาก่อนหน้านี้) · ไม่ import อะไร
export function trimSig(url) {
  if (!/^data:image\/(png|jpeg);base64,/.test(url || "")) return Promise.resolve(url);
  return new Promise(res => {
    const im = new Image();
    im.onload = () => {
      try {
        const W = im.naturalWidth, H = im.naturalHeight, c = document.createElement("canvas"); c.width = W; c.height = H;
        const g = c.getContext("2d"); g.drawImage(im, 0, 0);
        const px = g.getImageData(0, 0, W, H).data;
        let x0 = W, y0 = H, x1 = -1, y1 = -1;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4;
          if (px[i + 3] > 40 && px[i] + px[i + 1] + px[i + 2] < 600) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        }
        if (x1 < 0) return res(url);
        const m = Math.max(4, Math.round((y1 - y0) * 0.06)), cx = Math.max(0, x0 - m), cy = Math.max(0, y0 - m);
        const cw = Math.min(W, x1 + m + 1) - cx, ch = Math.min(H, y1 + m + 1) - cy;
        if (cw >= W * 0.95 && ch >= H * 0.95) return res(url);          // เต็มกรอบอยู่แล้ว
        const o = document.createElement("canvas"); o.width = cw; o.height = ch;
        o.getContext("2d").drawImage(c, cx, cy, cw, ch, 0, 0, cw, ch);
        res(o.toDataURL("image/png"));
      } catch { res(url); }
    };
    im.onerror = () => res(url); im.src = url;
  });
}

const K = 1.4;   // กว้าง:สูง ที่ยังสูงเต็มช่องได้ — เกินนี้ย่อความสูงให้พื้นที่หมึกเท่ากัน
const ratio = url => new Promise(res => { const im = new Image(); im.onload = () => res(im.naturalWidth / Math.max(1, im.naturalHeight)); im.onerror = () => res(0); im.src = url; });

// ตัดทุกรูปลายเซ็น (data URL) ในเอกสาร — เรียกก่อนพิมพ์/ก่อนทำ PDF
// ขนาดให้ "หนักเท่ากัน" ไม่ว่าเซ็นใหญ่/เล็ก/สั้น/ยาว (user 2026-12-04): ลายเซ็นบนเส้น (.sg-l) ใช้พื้นที่ประมาณเท่ากัน —
// สูงเต็มช่องเมื่อกว้าง:สูง ≤ K · ยาวกว่านั้นเตี้ยลงตาม √ (ลายเซ็นสั้นอ้วนไม่ดูใหญ่กว่าลายเซ็นยาว) · ยาวมากกว้างได้เกือบเต็มเส้น
export async function trimSigs(doc) {
  const imgs = [...doc.querySelectorAll('img[src^="data:image/"]')];
  await Promise.all(imgs.map(async i => {
    const src = i.getAttribute("src"), u = await trimSig(src);
    if (u !== src) i.setAttribute("src", u);
    if (!i.closest(".sg-l") || i.style.height) return;          // ลายเซ็นที่กำหนดความสูงเองแล้ว (พยาน PVD) ไม่ยุ่ง
    const r = await ratio(u), H = parseFloat((doc.defaultView || window).getComputedStyle(i).height), W = i.closest(".sg-l").clientWidth;
    if (!(r > 0 && H > 0 && W > 0)) return;
    let h = H * 0.9 * (r > K ? Math.pow(K / r, 0.3) : 1), w = h * r;   // สั้น-อ้วนเตี้ยลง ยาวไม่หดเกินไป (ระหว่าง "สูงเท่ากัน" กับ "พื้นที่เท่ากัน")
    if (w > W * 0.96) { w = W * 0.96; h = w / r; }                   // ยาวมาก → เต็มเส้นพอดี
    Object.assign(i.style, { width: `${w.toFixed(1)}px`, height: `${h.toFixed(1)}px`, maxWidth: "none" });
  }));
}
