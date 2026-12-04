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

// ตัดทุกรูปลายเซ็น (data URL) ในเอกสาร — เรียกก่อนพิมพ์/ก่อนทำ PDF
export async function trimSigs(doc) {
  const imgs = [...doc.querySelectorAll('img[src^="data:image/"]')];
  await Promise.all(imgs.map(async i => { const u = await trimSig(i.getAttribute("src")); if (u !== i.getAttribute("src")) i.setAttribute("src", u); }));
}
