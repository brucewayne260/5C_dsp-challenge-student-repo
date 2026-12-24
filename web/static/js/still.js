// Ảnh đã chụp sẵn cho bản tĩnh: content/still.json liệt kê, ảnh nằm ở content/img/still/. Tạo bằng web/tools/capture_still.mjs.
import { toUrl } from './site.js';

let index = null;
export function stillIndex() {
  index ??= fetch('/content/still.json').then((res) => {
    if (!res.ok) throw new Error('still.json');
    return res.json();
  }).catch((err) => { index = null; throw err; });
  return index;
}

export const stillUrl = (file) => toUrl(`/content/img/still/${file}`);
