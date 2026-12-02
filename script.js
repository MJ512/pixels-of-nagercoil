'use strict';
// The landscape image is sampled as a colour map for the micro-dot field, not rendered as a static photo.
const SOURCE = 'assets/landscape.webp';
const settings = { spacing: 1.8, exposure: 1.10, contrast: 1.035, saturation: 1.07, radius: 118, repulsion: 0.54, wind: 1.0, maxDPR: 2 };
const canvas = document.querySelector('#scene'), fallback = document.querySelector('#fallback');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const image = new Image();
const stats = { renderer: 'initializing', frames: 0, draws: 0, fps: 0, frameMs: 0, errors: [] };
window.landscapeStats = stats;
window.landscapeSettings = settings;
const pointer = { x: 0, y: 0, tx: 0, ty: 0, power: 0, target: 0 };
let w = 1, h = 1, ratio = 1, raf = 0, ready = false, paused = false, elapsed = 0, last = 0, dirty = true;

function point(e) {
  pointer.tx = e.clientX;
  pointer.ty = e.clientY;
  if (pointer.power < .015) {
    pointer.x = pointer.tx;
    pointer.y = pointer.ty;
  }
  pointer.target = 1;
  dirty = true;
  wake();
}

window.addEventListener('pointermove', point, { passive: true });
window.addEventListener('pointerdown', point, { passive: true });
window.addEventListener('pointerout', e => { if (!e.relatedTarget) { pointer.target = 0; dirty = true; wake(); } }, { passive: true });
window.addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') { pointer.target = 0; wake(); } }, { passive: true });
window.addEventListener('pointercancel', () => { pointer.target = 0; wake(); });
window.addEventListener('blur', () => { pointer.target = 0; wake(); });
window.addEventListener('keydown', e => { if (e.code === 'Space') { e.preventDefault(); paused = !paused; dirty = true; wake(); } });

const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
const VS = `#version 300 es
void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(p*2.0-1.0,0.,1.);}`;
const FS = `#version 300 es
precision highp float;
uniform sampler2D uImage;uniform vec2 uSize,uBuffer,uImageSize,uPointer;uniform float uTime,uPower,uSpacing,uExposure,uContrast,uSaturation,uRadius,uRepulsion,uWind;
out vec4 outColor;
vec2 cover(vec2 p){float s=max(uSize.x/uImageSize.x,uSize.y/uImageSize.y);return (p-uSize*.5)/(uImageSize*s)+.5;}
vec3 source(vec2 p){return texture(uImage,clamp(cover(p),vec2(.0005),vec2(.9995))).rgb;}
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
void main(){
 vec2 p=vec2(gl_FragCoord.x/uBuffer.x,1.-gl_FragCoord.y/uBuffer.y)*uSize;
 // A continuous inverse displacement field keeps every pixel occupied; no cut-out masks or moving tiles.
 vec2 d=p-uPointer;float r=length(d)/uRadius;float influence=exp(-r*r*3.2)*uPower;
 vec2 q=p-d*influence*uRepulsion;
 vec2 uv=cover(q);float t=uTime;float x=uv.x,y=uv.y;
 // Broad, smooth spatial weights prevent boundaries from splitting into patches.
 float sky=1.-smoothstep(.40,.57,y);
 float canopy=exp(-pow(abs((x-.53)/.25),4.)-pow(abs((y-.27)/.18),4.));
 float treeZone=exp(-pow(abs((x-.52)/.25),4.)-pow(abs((y-.36)/.29),4.));
 float anchored=1.-smoothstep(.26,.70,y);
 float meadow=smoothstep(.57,.73,y);
 float skyWeight=sky*(1.-.92*canopy);
 float drift=8.*sin(t*.105)+3.5*sin(t*.19+x*5.+y*3.);
 float sx=skyWeight*(drift+2.8*sin(x*9.+y*5.+t*.62));
 float sy=skyWeight*(1.4*sin(x*7.+y*4.+t*.34));
 float leaf=treeZone*anchored*(1.2*sin(x*13.+y*8.+t*1.15)+.65*sin(x*31.+y*21.+t*2.0));
 sx+=leaf*2.4;sy+=leaf*.65;
 float wave=sin(x*17.+y*10.+t*1.6)+.42*sin(x*33.-y*14.+t*2.3);
 sx+=meadow*(.7+1.6*smoothstep(.68,1.,y))*wave;
 sy+=meadow*.7*sin(x*17.+y*10.+t*1.6+.8);
 // Avoid edge clamping streaks by tapering only near the source boundaries.
 float edge=smoothstep(0.,.018,x)*(1.-smoothstep(.982,1.,x));
 q+=vec2(sx*edge,sy)*uWind;
 // The entire image is reconstructed from densely sampled, softly antialiased micro-dot cells.
 // Colour is constant within each cell. No unmodified photo layer is rendered.
 vec2 grid=q/uSpacing;vec2 cell=floor(grid);vec2 f=fract(grid)-.5;
 vec2 samplePos=(cell+.5)*uSpacing;
 vec3 c=source(samplePos);
 float l=dot(c,vec3(.2126,.7152,.0722));
 c=mix(vec3(l),c,uSaturation);c=(c-.5)*uContrast+.5;
 c=clamp(c*uExposure,0.,1.);
 float random=hash(cell);
 // A tiny period glyph with occasional slight radius variation, stable across frames.
 float radius=.33+.065*random;
 vec2 offset=vec2(hash(cell+11.7)-.5,hash(cell+37.1)-.5)*.12;
 float dist=length(f-offset);
 float aa=clamp(max(length(dFdx(grid)),length(dFdy(grid)))*.42,.07,.28);
 float dotMask=1.-smoothstep(radius-aa,radius+aa,dist);
 // Tonal compensation for dot coverage: each cell has its own subdued sampled colour.
 // This avoids black gaps, preserves the source's light, and keeps the dot texture delicate.
 vec3 base=c*.84;
 vec3 bright=min(vec3(1.),c*1.16+vec3(.018));
 vec3 result=mix(base,bright,dotMask);
 outColor=vec4(result,1.);
}`;

let program, tex, uniforms = {}, vao;

function shader(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
  return s;
}

function initGL() {
  program = gl.createProgram();
  const vs = shader(gl.VERTEX_SHADER, VS), fs = shader(gl.FRAGMENT_SHADER, FS);
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  gl.useProgram(program);
  vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  for (const name of ['uImage', 'uSize', 'uBuffer', 'uImageSize', 'uPointer', 'uTime', 'uPower', 'uSpacing', 'uExposure', 'uContrast', 'uSaturation', 'uRadius', 'uRepulsion', 'uWind']) {
    uniforms[name] = gl.getUniformLocation(program, name);
  }
  tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.uniform1i(uniforms.uImage, 0);
  gl.disable(gl.BLEND);
  stats.renderer = 'WebGL2 / continuous micro-dot field';
}

function resize() {
  w = Math.max(1, innerWidth);
  h = Math.max(1, innerHeight);
  ratio = Math.min(devicePixelRatio || 1, settings.maxDPR, Math.sqrt(6500000 / (w * h)));
  ratio = Math.max(.5, ratio);
  let bw = Math.round(w * ratio), bh = Math.round(h * ratio);
  if (canvas.width !== bw || canvas.height !== bh) {
    canvas.width = bw;
    canvas.height = bh;
  }
  dirty = true;
  if (ready) {
    if (stats.renderer.startsWith('WebGL')) {
      draw();
      wake();
    } else {
      initFallback();
      drawCPU();
      wake();
    }
  }
}

function draw() {
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.useProgram(program);
  gl.uniform2f(uniforms.uSize, w, h);
  gl.uniform2f(uniforms.uBuffer, canvas.width, canvas.height);
  gl.uniform2f(uniforms.uImageSize, image.width, image.height);
  gl.uniform2f(uniforms.uPointer, pointer.x, pointer.y);
  for (const [k, v] of [['uTime', elapsed], ['uPower', pointer.power], ['uSpacing', settings.spacing], ['uExposure', settings.exposure], ['uContrast', settings.contrast], ['uSaturation', settings.saturation], ['uRadius', settings.radius], ['uRepulsion', settings.repulsion], ['uWind', reduced.matches ? 0 : settings.wind]]) {
    gl.uniform1f(uniforms[k], v);
  }
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  stats.draws++;
  dirty = false;
}

let fpsStart = 0, fpsFrames = 0;

function frame(now) {
  raf = 0;
  if (!ready || document.hidden) return;
  const dt = last ? Math.min(.12, (now - last) / 1000) : 1 / 60;
  last = now;
  if (!paused && !reduced.matches) elapsed += dt;
  const a = 1 - Math.exp(-dt * 17), b = 1 - Math.exp(-dt * 8);
  pointer.x += (pointer.tx - pointer.x) * a;
  pointer.y += (pointer.ty - pointer.y) * a;
  pointer.power += (pointer.target - pointer.power) * b;
  const moving = Math.abs(pointer.power - pointer.target) > .002 || Math.abs(pointer.tx - pointer.x) + Math.abs(pointer.ty - pointer.y) > .1;
  if (!paused && !reduced.matches || dirty || moving) {
    const start = performance.now();
    if (stats.renderer.startsWith('WebGL')) draw();
    else drawCPU();
    stats.frameMs = stats.frameMs * .92 + (performance.now() - start) * .08;
    stats.frames++;
  }
  if (!fpsStart) fpsStart = now;
  fpsFrames++;
  if (now - fpsStart >= 1000) {
    stats.fps = Math.round(fpsFrames * 1000 / (now - fpsStart));
    fpsStart = now;
    fpsFrames = 0;
  }
  if ((!paused && !reduced.matches) || moving || dirty) wake();
}

function wake() {
  if (ready && !raf && !document.hidden) raf = requestAnimationFrame(frame);
}

// CPU fallback: cache the micro-dot mosaic once, then warp it with a smooth interpolated displacement grid.
// No repeated drawText, no moving tiles, no partial frames. Canvas2D fallback caps its internal resolution.
let cpu = null;

function initFallback() {
  canvas.hidden = true;
  fallback.hidden = false;
  const scale = Math.min(1, Math.sqrt(1350000 / (w * h)));
  const W = Math.max(1, Math.round(w * scale)), H = Math.max(1, Math.round(h * scale));
  fallback.width = W;
  fallback.height = H;
  const ctx = fallback.getContext('2d', { alpha: false });
  const step = 1.8, cols = Math.ceil(W / step), rows = Math.ceil(H / step), sample = document.createElement('canvas');
  sample.width = cols;
  sample.height = rows;
  const sc = sample.getContext('2d', { willReadFrequently: true });
  const cover = Math.max(cols / image.width, rows / image.height);
  sc.drawImage(image, (cols - image.width * cover) / 2, (rows - image.height * cover) / 2, image.width * cover, image.height * cover);
  const src = sc.getImageData(0, 0, cols, rows).data, base = new Uint8ClampedArray(W * H * 4);
  const clamp = (v) => Math.min(255, Math.max(0, v));
  for (let y = 0; y < H; y++) {
    const gy = (y + .5) / step, j = Math.min(rows - 1, Math.floor(gy)), fy = gy - j - .5;
    for (let x = 0; x < W; x++) {
      const gx = (x + .5) / step, i = Math.min(cols - 1, Math.floor(gx)), fx = gx - i - .5, k = (j * cols + i) * 4, o = (y * W + x) * 4;
      const dot = Math.max(0, Math.min(1, (.55 - Math.hypot(fx, fy)) * 3));
      const mul = .89 + .31 * dot, l = .2126 * src[k] + .7152 * src[k + 1] + .0722 * src[k + 2];
      for (let c = 0; c < 3; c++) base[o + c] = clamp(((l + (src[k + c] - l) * settings.saturation - 127.5) * settings.contrast + 127.5) * settings.exposure * mul);
      base[o + 3] = 255;
    }
  }
  const N = 20, nx = Math.ceil(W / N) + 1, ny = Math.ceil(H / N) + 1;
  cpu = { W, H, ctx, base, out: ctx.createImageData(W, H), N, nx, ny, dx: new Float32Array(nx * ny), dy: new Float32Array(nx * ny) };
  stats.renderer = 'Canvas2D animated fallback';
}

function smooth(a, b, v) {
  v = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return v * v * (3 - 2 * v);
}

function drawCPU() {
  if (!cpu) return;
  const { W, H, ctx, base, out, N, nx, ny, dx, dy } = cpu, t = elapsed, scale = W / w, cover = Math.max(w / image.width, h / image.height), wind = reduced.matches ? 0 : settings.wind;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const px = i * N / scale, py = j * N / scale, rx = px - pointer.x, ry = py - pointer.y, inf = Math.exp(-(rx * rx + ry * ry) / (settings.radius * settings.radius) * 3.2) * pointer.power * settings.repulsion;
      const qx = px - rx * inf, qy = py - ry * inf, x = (qx - w / 2) / (image.width * cover) + .5, y = (qy - h / 2) / (image.height * cover) + .5;
      const sky = (1 - smooth(.40, .57, y)) * (1 - .92 * Math.exp(-Math.pow((x - .53) / .25, 4) - Math.pow((y - .27) / .18, 4))), tree = Math.exp(-Math.pow((x - .52) / .25, 4) - Math.pow((y - .36) / .29, 4)) * (1 - smooth(.26, .70, y)), meadow = smooth(.57, .73, y);
      const leaf = tree * (1.2 * Math.sin(x * 13 + y * 8 + t * 1.15) + .65 * Math.sin(x * 31 + y * 21 + t * 2)), wave = Math.sin(x * 17 + y * 10 + t * 1.6) + .42 * Math.sin(x * 33 - y * 14 + t * 2.3), edge = smooth(0, .018, x) * (1 - smooth(.982, 1, x));
      const sx = sky * (8 * Math.sin(t * .105) + 3.5 * Math.sin(t * .19 + x * 5 + y * 3) + 2.8 * Math.sin(x * 9 + y * 5 + t * .62)) + leaf * 2.4 + meadow * (.7 + 1.6 * smooth(.68, 1, y)) * wave, sy = sky * 1.4 * Math.sin(x * 7 + y * 4 + t * .34) + leaf * .65 + meadow * .7 * Math.sin(x * 17 + y * 10 + t * 1.6 + .8);
      const k = j * nx + i;
      dx[k] = (qx - px + sx * edge * wind) * scale;
      dy[k] = (qy - py + sy * wind) * scale;
    }
  }
  const dest = out.data;
  let outIndex = 0;
  for (let y = 0; y < H; y++) {
    const row = Math.floor(y / N), fy = y / N - row, top = row * nx, bot = top + nx;
    for (let i = 0; i < nx - 1; i++) {
      const a = top + i, b = bot + i, x0 = i * N, x1 = Math.min(W, x0 + N);
      let ox = dx[a] + (dx[b] - dx[a]) * fy, oy = dy[a] + (dy[b] - dy[a]) * fy;
      const ddx = (dx[a + 1] + (dx[b + 1] - dx[a + 1]) * fy - ox) / N, ddy = (dy[a + 1] + (dy[b + 1] - dy[a + 1]) * fy - oy) / N;
      for (let x = x0; x < x1; x++, ox += ddx, oy += ddy) {
        const sx = Math.min(W - 1, Math.max(0, x + ox)), sy = Math.min(H - 1, Math.max(0, y + oy));
        const ix = sx | 0, iy = sy | 0, fx = sx - ix, fy2 = sy - iy;
        const k = (iy * W + ix) * 4, kx = ix < W - 1 ? 4 : 0, ky = iy < H - 1 ? W * 4 : 0;
        const w00 = (1 - fx) * (1 - fy2), w10 = fx * (1 - fy2), w01 = (1 - fx) * fy2, w11 = fx * fy2;
        dest[outIndex++] = base[k] * w00 + base[k + kx] * w10 + base[k + ky] * w01 + base[k + ky + kx] * w11;
        dest[outIndex++] = base[k + 1] * w00 + base[k + kx + 1] * w10 + base[k + ky + 1] * w01 + base[k + ky + kx + 1] * w11;
        dest[outIndex++] = base[k + 2] * w00 + base[k + kx + 2] * w10 + base[k + ky + 2] * w01 + base[k + ky + kx + 2] * w11;
        dest[outIndex++] = 255;
      }
    }
  }
  ctx.putImageData(out, 0, 0);
  stats.draws++;
  dirty = false;
}

window.addEventListener('resize', resize, { passive: true });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    cancelAnimationFrame(raf);
    raf = 0;
    last = 0;
  } else {
    wake();
  }
});
reduced.addEventListener('change', () => { dirty = true; wake(); });
canvas.addEventListener('webglcontextlost', e => {
  e.preventDefault();
  cancelAnimationFrame(raf);
  raf = 0;
  initFallback();
  drawCPU();
  wake();
});
canvas.addEventListener('webglcontextrestored', () => {
  try {
    initGL();
    canvas.hidden = false;
    fallback.hidden = true;
    resize();
    wake();
  } catch (e) {
    stats.errors.push(String(e));
  }
});

image.onload = () => {
  try {
    if (!gl) throw Error('WebGL2 unavailable');
    initGL();
    ready = true;
    resize();
    draw();
    wake();
  } catch (e) {
    stats.errors.push(String(e));
    console.warn(e);
    ready = true;
    resize();
    wake();
  }
};

image.onerror = () => {
  const status = document.querySelector('#status');
  status.hidden = false;
  status.textContent = 'Unable to load artwork.';
};

image.src = SOURCE;
