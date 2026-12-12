// Rendering helpers: chunk shader (light maps + shadow map + fog), sky, clouds, weather, particles, shadows.
import * as THREE from "three";
import { Noise, smoothstep, lerp } from "./noise";
import { World } from "./world";

// ---------------------------------------------------------------- chunk material
const VERT = /* glsl */ `
attribute vec3 aData;
centroid varying vec2 vUv;
varying vec3 vData;
varying vec3 vWorld;
varying vec3 vLocal;
varying float vDist;
void main(){
  vUv = uv;
  vData = aData;
  vLocal = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vDist = length(mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uAtlas;
uniform sampler2D uShadow;
uniform mat4 uShadowMat;
uniform float uSun, uShadowOn, uTexel, uAmb, uBright, uFogNear, uFogFar, uTime;
uniform vec3 uSkyTint, uTorch, uFogColor, uSunDir;
centroid varying vec2 vUv;
varying vec3 vData;
varying vec3 vWorld;
varying vec3 vLocal;
varying float vDist;
void main(){
  vec4 tex = texture2D(uAtlas, vUv);
  #ifdef TRANS_PASS
    if (tex.a < 0.02) discard;
  #else
    if (tex.a < 0.5) discard;
  #endif
  float sh = 1.0;
  if (uShadowOn > 0.5 && vData.y > 0.03) {
    vec3 n = normalize(cross(dFdx(vLocal), dFdy(vLocal)));
    if (dot(n, cameraPosition - vWorld) < 0.0) n = -n;
    float ndl = dot(n, uSunDir);
    vec4 sp = uShadowMat * vec4(vWorld + n * 0.09, 1.0);
    vec3 sc = sp.xyz / sp.w * 0.5 + 0.5;
    float lit = 1.0;
    if (sc.x > 0.0 && sc.x < 1.0 && sc.y > 0.0 && sc.y < 1.0 && sc.z < 1.0) {
      lit = 0.0;
      for (int i = -1; i <= 1; i++) {
        for (int j = -1; j <= 1; j++) {
          float d = texture2D(uShadow, sc.xy + vec2(float(i), float(j)) * uTexel).r;
          lit += (sc.z - 0.0006 <= d) ? 1.0 : 0.0;
        }
      }
      lit /= 9.0;
      float edge = smoothstep(0.7, 0.98, max(abs(sc.x - 0.5), abs(sc.y - 0.5)) * 2.0);
      lit = mix(lit, 1.0, edge);
    }
    sh = lit * smoothstep(0.0, 0.28, ndl);
  }
  float skyTerm = vData.y * (uAmb + (1.0 - uAmb) * sh);
  vec3 sunCol = uSkyTint * uSun * skyTerm;
  vec3 torchCol = uTorch * vData.z;
  vec3 light = sunCol + torchCol - sunCol * torchCol;
  light = max(light, vec3(0.03, 0.032, 0.04));
  light = pow(light, vec3(uBright));
  vec3 col = tex.rgb * vData.x * light;
  float f = smoothstep(uFogNear, uFogFar, vDist);
  col = mix(col, uFogColor, f);
  #ifdef TRANS_PASS
    gl_FragColor = vec4(col, tex.a);
  #else
    gl_FragColor = vec4(col, 1.0);
  #endif
}`;

export interface ChunkUniforms {
  [k: string]: THREE.IUniform;
  uAtlas: THREE.IUniform<THREE.Texture>;
  uSun: THREE.IUniform<number>;
  uSkyTint: THREE.IUniform<THREE.Vector3>;
  uTorch: THREE.IUniform<THREE.Vector3>;
  uFogColor: THREE.IUniform<THREE.Vector3>;
  uFogNear: THREE.IUniform<number>;
  uFogFar: THREE.IUniform<number>;
  uShadow: THREE.IUniform<THREE.Texture | null>;
  uShadowMat: THREE.IUniform<THREE.Matrix4>;
  uShadowOn: THREE.IUniform<number>;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uTexel: THREE.IUniform<number>;
  uAmb: THREE.IUniform<number>;
  uBright: THREE.IUniform<number>;
  uTime: THREE.IUniform<number>;
}

export function createChunkMaterials(atlas: THREE.Texture) {
  const dummy = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  dummy.needsUpdate = true;
  const uniforms: ChunkUniforms = {
    uAtlas: { value: atlas },
    uSun: { value: 1 },
    uSkyTint: { value: new THREE.Vector3(1, 1, 1) },
    uTorch: { value: new THREE.Vector3(1.0, 0.78, 0.5) },
    uFogColor: { value: new THREE.Vector3(0.7, 0.8, 1) },
    uFogNear: { value: 60 },
    uFogFar: { value: 120 },
    uShadow: { value: dummy },
    uShadowMat: { value: new THREE.Matrix4() },
    uShadowOn: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uTexel: { value: 1 / 2048 },
    uAmb: { value: 0.62 },
    uBright: { value: 1 },
    uTime: { value: 0 },
  };
  const opaque = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG });
  const trans = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    defines: { TRANS_PASS: "" },
    transparent: true,
    depthWrite: false,
  });
  return { uniforms, opaque, trans, dummy };
}

// ---------------------------------------------------------------- sky
export interface Env {
  sunDir: THREE.Vector3;
  day: number;
  sunBright: number;
  skyTint: [number, number, number];
  zenith: [number, number, number];
  horizon: [number, number, number];
  ambient: number;
}
type V3 = [number, number, number];
const mix3 = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

function makeSunTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 6, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,240,170,0.9)");
  grad.addColorStop(1, "rgba(255,200,80,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = "#fff6c2";
  g.fillRect(20, 20, 24, 24);
  g.fillStyle = "#ffe27a";
  g.fillRect(22, 22, 20, 20);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  return t;
}
function makeMoonTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d")!;
  g.fillStyle = "#dfe6f2";
  g.fillRect(6, 6, 20, 20);
  g.fillStyle = "#b9c2d4";
  for (const [x, y, w, h] of [[9, 9, 5, 4], [18, 14, 6, 6], [11, 19, 4, 4], [20, 8, 3, 3]]) g.fillRect(x, y, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  return t;
}
function makeCloudTexture(): THREE.Texture {
  const N = 64;
  const c = document.createElement("canvas");
  c.width = c.height = N;
  const g = c.getContext("2d")!;
  const n = new Noise(4242);
  const img = g.createImageData(N, N);
  const f = (x: number, y: number) => n.fbm2(x * 0.11, y * 0.11, 3);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const v = (f(x, y) * (N - x) * (N - y) + f(x - N, y) * x * (N - y) + f(x, y - N) * (N - x) * y + f(x - N, y - N) * x * y) / (N * N);
      const a = v > 0.04 ? 255 : 0;
      const i = (y * N + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = a;
    }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = t.minFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Sky {
  group = new THREE.Group();
  dome: THREE.Mesh;
  domeMat: THREE.ShaderMaterial;
  sun: THREE.Mesh;
  moon: THREE.Mesh;
  stars: THREE.Points;
  clouds: THREE.Mesh;
  cloudTex: THREE.Texture;
  env: Env = { sunDir: new THREE.Vector3(0, 1, 0), day: 1, sunBright: 1, skyTint: [1, 1, 1], zenith: [0.3, 0.55, 0.95], horizon: [0.65, 0.8, 1], ambient: 1 };
  private cloudSize = 2600;
  private cloudRepeat = 3.4;

  constructor() {
    this.domeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        uZenith: { value: new THREE.Vector3() },
        uHorizon: { value: new THREE.Vector3() },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uGlow: { value: 0 },
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        varying vec3 vDir; uniform vec3 uZenith, uHorizon, uSunDir; uniform float uGlow;
        void main(){
          vec3 d = normalize(vDir);
          float h = max(d.y, 0.0);
          vec3 col = mix(uHorizon, uZenith, pow(h, 0.5));
          float sd = max(dot(d, uSunDir), 0.0);
          col += vec3(1.0, 0.62, 0.3) * (pow(sd, 6.0) * 0.45 + pow(sd, 60.0) * 0.4) * uGlow;
          if (d.y < 0.0) col = mix(uHorizon, uHorizon * 0.85, clamp(-d.y * 4.0, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(500, 24, 14), this.domeMat);
    this.dome.renderOrder = -10;
    this.dome.frustumCulled = false;
    this.group.add(this.dome);

    const sunMat = new THREE.MeshBasicMaterial({ map: makeSunTexture(), transparent: true, depthWrite: false, fog: false });
    this.sun = new THREE.Mesh(new THREE.PlaneGeometry(110, 110), sunMat);
    this.sun.renderOrder = -9;
    this.sun.frustumCulled = false;
    const moonMat = new THREE.MeshBasicMaterial({ map: makeMoonTexture(), transparent: true, depthWrite: false, fog: false });
    this.moon = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), moonMat);
    this.moon.renderOrder = -9;
    this.moon.frustumCulled = false;
    this.group.add(this.sun, this.moon);

    const sg = new THREE.BufferGeometry();
    const sp = new Float32Array(900 * 3);
    for (let i = 0; i < 900; i++) {
      const u = Math.random() * 2 - 1,
        a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      sp[i * 3] = Math.cos(a) * r * 450;
      sp[i * 3 + 1] = u * 450;
      sp[i * 3 + 2] = Math.sin(a) * r * 450;
    }
    sg.setAttribute("position", new THREE.BufferAttribute(sp, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, color: 0xffffff, transparent: true, depthWrite: false, fog: false }));
    this.stars.renderOrder = -9;
    this.stars.frustumCulled = false;
    this.group.add(this.stars);

    this.cloudTex = makeCloudTexture();
    this.cloudTex.repeat.set(this.cloudRepeat, this.cloudRepeat);
    this.clouds = new THREE.Mesh(
      new THREE.PlaneGeometry(this.cloudSize, this.cloudSize),
      new THREE.MeshBasicMaterial({ map: this.cloudTex, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide, fog: false }),
    );
    this.clouds.rotation.x = -Math.PI / 2;
    this.clouds.frustumCulled = false;
    this.clouds.renderOrder = -8;
    this.group.add(this.clouds);
  }

  update(tod: number, camPos: THREE.Vector3, rain: number, flash: number, timeSec: number, showClouds: boolean) {
    const angle = tod * Math.PI * 2;
    const sunDir = this.env.sunDir.set(Math.cos(angle), Math.sin(angle), 0.28).normalize();
    const day = smoothstep(-0.14, 0.25, sunDir.y);
    const twi = Math.exp(-Math.pow(sunDir.y / 0.22, 2));
    let sunBright = 0.1 + 0.9 * day;
    sunBright *= 1 - 0.35 * rain;
    sunBright = Math.max(sunBright, flash);
    let tint: V3 = mix3([0.55, 0.65, 1.0], [1, 1, 1], day);
    tint = mix3(tint, [1.0, 0.72, 0.5], twi * 0.55);
    let zenith: V3 = mix3([0.012, 0.018, 0.06], [0.3, 0.55, 0.95], day);
    let horizon: V3 = mix3([0.03, 0.045, 0.1], [0.66, 0.8, 1.0], day);
    horizon = mix3(horizon, [1.0, 0.55, 0.3], twi * 0.7 * smoothstep(-0.3, 0.1, sunDir.y));
    const gray: V3 = [0.56 * (0.2 + 0.8 * day), 0.59 * (0.2 + 0.8 * day), 0.64 * (0.2 + 0.8 * day)];
    zenith = mix3(zenith, [gray[0] * 0.85, gray[1] * 0.85, gray[2] * 0.9], rain * 0.85);
    horizon = mix3(horizon, gray, rain * 0.9);
    if (flash > 0) {
      zenith = mix3(zenith, [0.9, 0.92, 1], flash * 0.6);
      horizon = mix3(horizon, [0.95, 0.95, 1], flash * 0.6);
    }
    Object.assign(this.env, { day, sunBright, skyTint: tint, zenith, horizon, ambient: 0.25 + 0.75 * sunBright });

    this.group.position.copy(camPos);
    (this.domeMat.uniforms.uZenith.value as THREE.Vector3).set(...zenith);
    (this.domeMat.uniforms.uHorizon.value as THREE.Vector3).set(...horizon);
    (this.domeMat.uniforms.uSunDir.value as THREE.Vector3).copy(sunDir);
    this.domeMat.uniforms.uGlow.value = twi * (1 - rain * 0.8);

    this.sun.position.copy(sunDir).multiplyScalar(420);
    this.sun.lookAt(camPos);
    this.moon.position.copy(sunDir).multiplyScalar(-420);
    this.moon.lookAt(camPos);
    (this.sun.material as THREE.MeshBasicMaterial).opacity = 1 - rain * 0.7;
    (this.moon.material as THREE.MeshBasicMaterial).opacity = 1 - rain * 0.7;
    const starOp = (1 - smoothstep(-0.2, 0.05, sunDir.y)) * (1 - rain);
    (this.stars.material as THREE.PointsMaterial).opacity = starOp;
    this.stars.visible = starOp > 0.01;
    this.stars.rotation.z = angle;

    this.clouds.visible = showClouds;
    this.clouds.position.set(0, 112 - camPos.y, 0);
    const cm = this.clouds.material as THREE.MeshBasicMaterial;
    const cc = mix3([0.11, 0.13, 0.2], [1, 1, 1], day);
    const cd = mix3(cc, [1, 0.72, 0.55], twi * 0.4);
    const dark = 1 - 0.4 * rain;
    cm.color.setRGB(cd[0] * dark, cd[1] * dark, cd[2] * dark, THREE.SRGBColorSpace);
    cm.opacity = 0.62 + rain * 0.3;
    this.cloudTex.offset.x = (camPos.x * this.cloudRepeat) / this.cloudSize - timeSec * 0.0009;
    this.cloudTex.offset.y = (-camPos.z * this.cloudRepeat) / this.cloudSize;
    return this.env;
  }
}

// ---------------------------------------------------------------- precipitation
export class Precip {
  private N = 1100;
  private pos: Float32Array;
  private seg: Float32Array;
  rain: THREE.LineSegments;
  snow: THREE.Points;
  private snowPos: Float32Array;
  constructor() {
    this.pos = new Float32Array(this.N * 3);
    for (let i = 0; i < this.N; i++) {
      this.pos[i * 3] = (Math.random() - 0.5) * 26;
      this.pos[i * 3 + 1] = (Math.random() - 0.5) * 20;
      this.pos[i * 3 + 2] = (Math.random() - 0.5) * 26;
    }
    this.seg = new Float32Array(this.N * 6);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.seg, 3));
    this.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xa8c0ff, transparent: true, opacity: 0.55, depthWrite: false, fog: false }));
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.snowPos = new Float32Array(this.N * 3);
    const g2 = new THREE.BufferGeometry();
    g2.setAttribute("position", new THREE.BufferAttribute(this.snowPos, 3));
    this.snow = new THREE.Points(g2, new THREE.PointsMaterial({ color: 0xffffff, size: 0.13, sizeAttenuation: true, transparent: true, opacity: 0.9, depthWrite: false, fog: false }));
    this.snow.frustumCulled = false;
    this.snow.visible = false;
  }
  update(dt: number, cam: THREE.Vector3, amount: number, snowing: boolean, world: World, t: number) {
    const active = Math.floor(this.N * Math.min(1, amount));
    this.rain.visible = !snowing && active > 0;
    this.snow.visible = snowing && active > 0;
    if (active === 0) return;
    const fall = snowing ? 2.4 : 22;
    for (let i = 0; i < active; i++) {
      let y = this.pos[i * 3 + 1] - fall * dt * (0.85 + (i % 7) * 0.04);
      if (y < -9) {
        y = 11 + Math.random() * 4;
        this.pos[i * 3] = (Math.random() - 0.5) * 26;
        this.pos[i * 3 + 2] = (Math.random() - 0.5) * 26;
      }
      this.pos[i * 3 + 1] = y;
      const wx = cam.x + this.pos[i * 3] + (snowing ? Math.sin(t * 0.8 + i) * 0.6 : 0);
      const wy = cam.y + y;
      const wz = cam.z + this.pos[i * 3 + 2];
      const covered = world.topY(Math.floor(wx), Math.floor(wz)) + 1 > wy;
      if (snowing) {
        this.snowPos[i * 3] = covered ? 0 : wx;
        this.snowPos[i * 3 + 1] = covered ? -500 : wy;
        this.snowPos[i * 3 + 2] = covered ? 0 : wz;
      } else {
        const o = i * 6;
        if (covered) {
          this.seg[o] = this.seg[o + 3] = 0;
          this.seg[o + 1] = this.seg[o + 4] = -500;
          this.seg[o + 2] = this.seg[o + 5] = 0;
        } else {
          this.seg[o] = wx;
          this.seg[o + 1] = wy;
          this.seg[o + 2] = wz;
          this.seg[o + 3] = wx - 0.06;
          this.seg[o + 4] = wy + 0.75;
          this.seg[o + 5] = wz;
        }
      }
    }
    if (snowing) {
      this.snow.geometry.setDrawRange(0, active);
      (this.snow.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    } else {
      this.rain.geometry.setDrawRange(0, active * 2);
      (this.rain.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
  }
}

// ---------------------------------------------------------------- particles
export class Particles {
  points: THREE.Points;
  private N = 700;
  private pos: Float32Array;
  private col: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private next = 0;
  constructor() {
    this.pos = new Float32Array(this.N * 3).fill(-1000);
    this.col = new Float32Array(this.N * 3);
    this.vel = new Float32Array(this.N * 3);
    this.life = new Float32Array(this.N);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute("color", new THREE.BufferAttribute(this.col, 3));
    this.points = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.13, vertexColors: true, sizeAttenuation: true }));
    this.points.frustumCulled = false;
  }
  burst(x: number, y: number, z: number, hex: number, n: number, speed = 3, spread = 0.5, up = 2) {
    const c = new THREE.Color().setHex(hex);
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.N;
      this.pos[i * 3] = x + (Math.random() - 0.5) * spread;
      this.pos[i * 3 + 1] = y + (Math.random() - 0.5) * spread;
      this.pos[i * 3 + 2] = z + (Math.random() - 0.5) * spread;
      this.vel[i * 3] = (Math.random() - 0.5) * speed;
      this.vel[i * 3 + 1] = Math.random() * speed * 0.7 + up;
      this.vel[i * 3 + 2] = (Math.random() - 0.5) * speed;
      const sh = 0.75 + Math.random() * 0.4;
      this.col[i * 3] = c.r * sh;
      this.col[i * 3 + 1] = c.g * sh;
      this.col[i * 3 + 2] = c.b * sh;
      this.life[i] = 0.6 + Math.random() * 0.6;
    }
  }
  update(dt: number) {
    for (let i = 0; i < this.N; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.pos[i * 3 + 1] = -1000;
        continue;
      }
      this.vel[i * 3 + 1] -= 14 * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
    }
    (this.points.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.points.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }
}

// ---------------------------------------------------------------- shadows
export class ShadowMapper {
  rt: THREE.WebGLRenderTarget | null = null;
  cam = new THREE.OrthographicCamera(-56, 56, 56, -56, 1, 420);
  depthMat: THREE.MeshBasicMaterial;
  size = 0;
  half = 56;
  private tmpR = new THREE.Vector3();
  private tmpU = new THREE.Vector3();
  private target = new THREE.Vector3();
  constructor(atlas: THREE.Texture) {
    this.depthMat = new THREE.MeshBasicMaterial({ map: atlas, alphaTest: 0.5, colorWrite: false });
    this.cam.layers.set(1);
  }
  setSize(size: number) {
    if (size === this.size) return;
    this.size = size;
    this.rt?.dispose();
    this.rt = null;
    if (size > 0) {
      this.rt = new THREE.WebGLRenderTarget(size, size, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: new THREE.DepthTexture(size, size) });
    }
  }
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, center: THREE.Vector3, sunDir: THREE.Vector3, u: ChunkUniforms) {
    if (!this.rt) return;
    const cam = this.cam;
    this.target.copy(center);
    cam.position.copy(this.target).addScaledVector(sunDir, 180);
    cam.lookAt(this.target);
    cam.updateMatrixWorld();
    // snap to texel grid to avoid shimmering
    const texel = (2 * this.half) / this.size;
    this.tmpR.setFromMatrixColumn(cam.matrixWorld, 0);
    this.tmpU.setFromMatrixColumn(cam.matrixWorld, 1);
    const rx = this.target.dot(this.tmpR),
      ry = this.target.dot(this.tmpU);
    this.target.addScaledVector(this.tmpR, Math.round(rx / texel) * texel - rx);
    this.target.addScaledVector(this.tmpU, Math.round(ry / texel) * texel - ry);
    cam.position.copy(this.target).addScaledVector(sunDir, 180);
    cam.lookAt(this.target);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    const prevFog = scene.fog;
    scene.fog = null;
    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    scene.overrideMaterial = this.depthMat;
    renderer.render(scene, cam);
    scene.overrideMaterial = null;
    renderer.setRenderTarget(prevTarget);
    scene.fog = prevFog;
    u.uShadow.value = this.rt.depthTexture;
    u.uShadowMat.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    u.uTexel.value = 1 / this.size;
  }
}
