// 휴대폰 사진을 Firestore 문서 하나(1MiB 한도)에 들어가는 JPEG로 줄인다.
const PHOTO = { side: 1800, max: 900_000 };
const THUMB = { side: 480, max: 60_000 };

export async function shrink(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    return { photo: await toJpeg(bmp, PHOTO), thumb: await toJpeg(bmp, THUMB) };
  } finally {
    bmp.close();
  }
}

async function toJpeg(bmp, { side, max }) {
  for (let s = side; s >= 200; s *= 0.8) {
    const k = Math.min(1, s / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, c.width, c.height);
    for (const q of [0.85, 0.75, 0.65]) {
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', q));
      if (blob && blob.size <= max) return new Uint8Array(await blob.arrayBuffer());
    }
  }
  throw new Error('사진을 줄이지 못했습니다');
}
