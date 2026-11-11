// Gera o ícone do launcher (tv/assets/image/app_icon.png, 512x512): fundo azul-escuro e uma
// grade de cartas, uma delas virada em amarelo com uma "palavra" (traço) dentro.
// Desenhado com supersampling 4x para bordas suaves. Uso: node tools/gen-icon.ts
import {mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {PNG} from 'pngjs';

const SIZE = 512;
const SS = 4; // amostras por eixo
const BG = [0x0f, 0x12, 0x22];
const CARD = [0x25, 0x2b, 0x55];
const OPEN = [0xff, 0xc1, 0x45];
const INK = [0x1a, 0x14, 0x00];
const NUM = [0x9a, 0xa0, 0xc3];

interface Shape {
  color: number[];
  inside: (x: number, y: number) => boolean;
}

const roundRect = (x0: number, y0: number, w: number, h: number, r: number) => (x: number, y: number) => {
  if (x < x0 || y < y0 || x > x0 + w || y > y0 + h) return false;
  const cx = Math.min(Math.max(x, x0 + r), x0 + w - r);
  const cy = Math.min(Math.max(y, y0 + r), y0 + h - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};

// Grade 3 x 3 de cartas.
const shapes: Shape[] = [];
const cols = 3;
const rows = 3;
const gap = 26;
const margin = 70;
const cw = (SIZE - 2 * margin - gap * (cols - 1)) / cols;
const ch = (SIZE - 2 * margin - gap * (rows - 1)) / rows;
const openIndex = 4; // a do meio
for (let r = 0; r < rows; r++) {
  for (let c = 0; c < cols; c++) {
    const i = r * cols + c;
    const x = margin + c * (cw + gap);
    const y = margin + r * (ch + gap);
    shapes.push({color: i === openIndex ? OPEN : CARD, inside: roundRect(x, y, cw, ch, 18)});
    if (i === openIndex) {
      // "Palavra" revelada: dois traços.
      shapes.push({color: INK, inside: roundRect(x + cw * 0.18, y + ch * 0.36, cw * 0.64, ch * 0.12, 6)});
      shapes.push({color: INK, inside: roundRect(x + cw * 0.18, y + ch * 0.56, cw * 0.4, ch * 0.12, 6)});
    } else {
      // Cartas escondidas: um ponto discreto no lugar do número.
      shapes.push({color: NUM, inside: roundRect(x + cw / 2 - 9, y + ch / 2 - 9, 18, 18, 9)});
    }
  }
}

const png = new PNG({width: SIZE, height: SIZE});
for (let py = 0; py < SIZE; py++) {
  for (let px = 0; px < SIZE; px++) {
    const acc = [0, 0, 0];
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const x = px + (sx + 0.5) / SS;
        const y = py + (sy + 0.5) / SS;
        let color = BG;
        for (const s of shapes) if (s.inside(x, y)) color = s.color;
        acc[0] += color[0];
        acc[1] += color[1];
        acc[2] += color[2];
      }
    }
    const o = (py * SIZE + px) * 4;
    png.data[o] = Math.round(acc[0] / (SS * SS));
    png.data[o + 1] = Math.round(acc[1] / (SS * SS));
    png.data[o + 2] = Math.round(acc[2] / (SS * SS));
    png.data[o + 3] = 255;
  }
}

// O mesmo desenho serve de ícone do launcher da TV e da página do celular.
const bytes = PNG.sync.write(png);
for (const rel of [['tv', 'assets', 'image', 'app_icon.png'], ['phone', 'public', 'icon.png']]) {
  const file = join(import.meta.dirname, '..', ...rel);
  mkdirSync(join(file, '..'), {recursive: true});
  writeFileSync(file, bytes);
  console.log(rel.join('/'));
}
