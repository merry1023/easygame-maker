// パーティクルの計算と描画。エディタのプレビューと再生の両方で使う。1つの源は点の集まり1つで描く
import * as THREE from "three";
import type { KindValue } from "../core/objectkinds";
import { MAX_PARTICLES } from "../core/particles";

interface Particle {
  position: THREE.Vector3; velocity: THREE.Vector3;
  age: number; life: number; size: number; angle: number; seed: number;
}

const vertexShader = `
attribute vec4 tint;
attribute float size;
attribute float angle;
uniform float height;
varying vec4 vTint;
varying float vAngle;
void main() {
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * view;
  float depth = projectionMatrix[2][3] == -1.0 ? max(-view.z, 0.001) : 1.0;
  gl_PointSize = size * projectionMatrix[1][1] * height * 0.5 / depth;
  vTint = tint;
  vAngle = angle;
}`;
const fragmentShader = `
uniform sampler2D map;
varying vec4 vTint;
varying float vAngle;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float c = cos(vAngle), s = sin(vAngle);
  p = mat2(c, -s, s, c) * p + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) discard;
  vec4 color = texture2D(map, vec2(p.x, 1.0 - p.y)) * vTint;
  if (color.a < 0.004) discard;
  gl_FragColor = color;
  #include <colorspace_fragment>
}`;

function drawn(shape: string) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#fff";
  if (shape === "square") c.fillRect(8, 8, 48, 48);
  else if (shape === "star") {
    c.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 12 : 31;
      c.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
    }
    c.fill();
  } else {
    if (shape === "soft") {
      const gradient = c.createRadialGradient(32, 32, 0, 32, 32, 32);
      gradient.addColorStop(0, "#ffff");
      gradient.addColorStop(1, "#fff0");
      c.fillStyle = gradient;
    }
    c.beginPath();
    c.arc(32, 32, shape === "soft" ? 32 : 30, 0, Math.PI * 2);
    c.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const between = (percent: number) => 1 + (Math.random() * 2 - 1) * (percent / 100);

/** image は画像の名前から中身(data URL)を探す */
export function createParticles(image: (name: string) => string | undefined) {
  const geometry = new THREE.BufferGeometry();
  const attribute = (name: string, size: number) => {
    const a = new THREE.BufferAttribute(new Float32Array(MAX_PARTICLES * size), size).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, a);
    return a;
  };
  const position = attribute("position", 3), tint = attribute("tint", 4), size = attribute("size", 1), angle = attribute("angle", 1);
  geometry.setDrawRange(0, 0);
  const uniforms = { map: { value: null as THREE.Texture | null }, height: { value: 600 } };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  const buffer = new THREE.Vector2();
  points.onBeforeRender = (renderer) => { uniforms.height.value = renderer.getDrawingBufferSize(buffer).y; };

  let list: Particle[] = [], waiting = 0, elapsed = 0, pending = 0, textureKey = "";
  let running = false;
  const textures = new Map<string, THREE.Texture>();
  const textureOf = (d: Record<string, KindValue>) => {
    const data = d.texture === "image" ? image(String(d.image)) : undefined;
    const key = data ?? (d.texture === "image" ? "soft" : String(d.texture));
    if (key === textureKey) return;
    textureKey = key;
    let texture = textures.get(key);
    if (!texture) {
      texture = data ? new THREE.TextureLoader().load(data) : drawn(key);
      texture.colorSpace = THREE.SRGBColorSpace;
      textures.set(key, texture);
    }
    uniforms.map.value = texture;
  };

  const spawn = (d: Record<string, KindValue>, matrix: THREE.Matrix4) => {
    const at = new THREE.Vector3(), r = Number(d.areaSize) / 2;
    if (d.area === "box") at.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).multiplyScalar(r);
    else if (d.area === "sphere") at.randomDirection().multiplyScalar(r * Math.cbrt(Math.random()));
    else if (d.area === "circle") {
      const a = Math.random() * Math.PI * 2, k = r * Math.sqrt(Math.random());
      at.set(Math.cos(a) * k, 0, Math.sin(a) * k);
    }
    // 向きを中心にした円錐の中へ飛ばす
    const axis = new THREE.Vector3(Number(d.dirX), Number(d.dirY), Number(d.dirZ));
    if (!axis.lengthSq()) axis.set(0, 1, 0);
    axis.normalize();
    const z = 1 - Math.random() * (1 - Math.cos(THREE.MathUtils.degToRad(Number(d.spread))));
    const a = Math.random() * Math.PI * 2, k = Math.sqrt(1 - z * z);
    const velocity = new THREE.Vector3(Math.cos(a) * k, Math.sin(a) * k, z)
      .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis))
      .multiplyScalar(Number(d.emitSpeed) * between(Number(d.speedRandom)));
    if (!d.local) {
      at.applyMatrix4(matrix);
      velocity.applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(matrix)));
    }
    list.push({
      position: at, velocity, age: 0, life: Math.max(0.05, Number(d.lifetime) * between(Number(d.lifeRandom))),
      size: between(Number(d.sizeRandom)), angle: Number(d.spin) ? Math.random() * Math.PI * 2 : 0, seed: Math.random() * 100,
    });
  };

  const from = new THREE.Color(), to = new THREE.Color(), mixed = new THREE.Color();
  return {
    points,
    get count() { return list.length; },
    /** 次の更新で n 個まとめて出す */
    emit(n: number) { pending += Math.max(0, n); },
    clear() { list = []; waiting = elapsed = pending = 0; running = false; geometry.setDrawRange(0, 0); },
    /** 次の更新で最初から出し始める(出ている粒は残す) */
    restart() { running = false; },
    /** emitting の間は設定どおりに出し続ける。出た粒は止めても最後まで動く */
    update(dt: number, d: Record<string, KindValue>, matrix: THREE.Matrix4, emitting: boolean) {
      textureOf(d);
      const blending = d.blend === "add" ? THREE.AdditiveBlending : THREE.NormalBlending;
      if (material.blending !== blending) { material.blending = blending; material.needsUpdate = true; }
      if (d.local) matrix.decompose(points.position, points.quaternion, points.scale);
      else { points.position.set(0, 0, 0); points.quaternion.identity(); points.scale.set(1, 1, 1); }

      if (emitting && !running) { elapsed = waiting = 0; pending += Number(d.burst); }
      running = emitting;
      if (emitting && (!Number(d.duration) || elapsed < Number(d.duration))) {
        waiting += Number(d.rate) * dt;
        elapsed += dt;
      }
      const max = Number(d.maxCount);
      let n = Math.floor(waiting) + Math.floor(pending);
      waiting %= 1;
      pending = 0;

      const slow = Math.max(0, 1 - Number(d.drag) * dt), gravity = Number(d.gravity) * dt, sway = Number(d.turbulence) * dt * 3;
      const windX = Number(d.windX) * dt, windZ = Number(d.windZ) * dt, spin = THREE.MathUtils.degToRad(Number(d.spin)) * dt;
      list = list.filter((p) => {
        p.age += dt;
        if (p.age >= p.life) return false;
        p.velocity.multiplyScalar(slow);
        p.velocity.y += gravity;
        if (sway) {
          p.velocity.x += Math.sin(p.age * 3 + p.seed) * sway;
          p.velocity.z += Math.cos(p.age * 2.3 + p.seed * 1.7) * sway;
        }
        p.position.addScaledVector(p.velocity, dt);
        p.position.x += windX;
        p.position.z += windZ;
        p.angle += spin;
        return true;
      });
      for (n = Math.min(n, max - list.length); n > 0; n--) spawn(d, matrix);

      from.set(String(d.colorStart));
      to.set(String(d.colorEnd));
      const fadeIn = Number(d.fadeIn);
      list.forEach((p, i) => {
        const t = p.age / p.life;
        position.setXYZ(i, p.position.x, p.position.y, p.position.z);
        mixed.lerpColors(from, to, t);
        const alpha = THREE.MathUtils.lerp(Number(d.alphaStart), Number(d.alphaEnd), t) * (fadeIn ? Math.min(1, t / fadeIn) : 1);
        tint.setXYZW(i, mixed.r, mixed.g, mixed.b, alpha);
        size.setX(i, THREE.MathUtils.lerp(Number(d.sizeStart), Number(d.sizeEnd), t) * p.size);
        angle.setX(i, p.angle);
      });
      for (const a of [position, tint, size, angle]) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, list.length * a.itemSize);
        a.needsUpdate = true;
      }
      geometry.setDrawRange(0, list.length);
    },
    dispose() {
      points.removeFromParent();
      geometry.dispose();
      material.dispose();
      textures.forEach((t) => t.dispose());
    },
  };
}
export type Particles = ReturnType<typeof createParticles>;
