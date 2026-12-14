import {
  ACESFilmicToneMapping, AmbientLight, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture,
  Color, DirectionalLight, DoubleSide, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  OrthographicCamera, PlaneGeometry, Scene, SRGBColorSpace, Vector3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const TO_RADIANS = Math.PI / 180;
const PASSIVE_WHITE = new Color('#f5ecda');
const SIGNATURE = 0x31444c46; // FLD1

export async function readFold(url) {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error('模型数据暂时无法读取');
  const decompressed = response.body.pipeThrough(new DecompressionStream('gzip'));
  const buffer = await new Response(decompressed).arrayBuffer();
  const header = new Uint32Array(buffer, 0, 4);
  const [signature, vertexCount, indexCount, frameCount] = header;
  if (signature !== SIGNATURE || !vertexCount || !indexCount || frameCount < 2) {
    throw new Error('无效的开合数据');
  }

  const angles = new Float32Array(buffer, 16, frameCount);
  const colorStart = 16 + frameCount * 4;
  const colors = new Uint8Array(buffer, colorStart, vertexCount * 3);
  const indexStart = Math.ceil((colorStart + colors.length) / 4) * 4;
  const indices = new Uint32Array(buffer, indexStart, indexCount);
  const frameStart = indexStart + indexCount * 4;
  const frames = new Int16Array(buffer, frameStart, vertexCount * 3 * frameCount);
  return { angles, colors, indices, frames, vertexCount };
}

function createShadow() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(64, 64, 12, 64, 64, 63);
  gradient.addColorStop(0, 'rgba(8,9,5,.8)');
  gradient.addColorStop(.55, 'rgba(8,9,5,.56)');
  gradient.addColorStop(1, 'rgba(8,9,5,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  return new CanvasTexture(canvas);
}

export class Viewer {
  constructor(host) {
    this.host = host;
    this.renderer = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.14;
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    host.append(this.renderer.domElement);

    this.scene = new Scene();
    this.camera = new OrthographicCamera(-220, 220, 155, -155, 1, 1800);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.enablePan = false;
    this.controls.enableZoom = false;
    this.controls.rotateSpeed = .63;
    this.controls.minPolarAngle = .37;
    this.controls.maxPolarAngle = 1.48;
    this.controls.addEventListener('change', () => this.render());
    this.renderer.domElement.style.touchAction = 'pan-y';

    const key = new DirectionalLight('#fff1d3', 2.5);
    key.position.set(-200, 350, 420);
    const fill = new DirectionalLight('#ddf2e5', 1.05);
    fill.position.set(220, 160, -360);
    this.scene.add(new HemisphereLight('#f5eee0', '#797451', 1.4), new AmbientLight('#d5cbb1', .35), key, fill);

    this.material = new MeshStandardMaterial({
      vertexColors: true, color: '#ffffff', side: DoubleSide, roughness: .92, flatShading: true,
    });
    this.paper = new MeshBasicMaterial({ color: '#f1e4c6', side: DoubleSide, toneMapped: false });
    const coverGeometry = new BoxGeometry(244, 3.2, 204);
    const coverMaterial = new MeshStandardMaterial({ color: '#51564c', roughness: .84 });
    this.rightCover = new Mesh(coverGeometry, [coverMaterial, coverMaterial, this.paper, coverMaterial, coverMaterial, coverMaterial]);
    this.leftCover = new Mesh(coverGeometry, coverMaterial);
    this.rightCover.position.set(120.7, -1.8, 0);
    this.spine = new Mesh(new BoxGeometry(4.2, 2.8, 204), new MeshStandardMaterial({ color: '#756d58', roughness: .87 }));
    this.spine.position.y = -.9;
    this.shadow = new Mesh(new PlaneGeometry(652, 323), new MeshBasicMaterial({
      map: createShadow(), transparent: true, depthWrite: false, opacity: .71,
    }));
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.set(12, -4.4, 0);
    this.scene.add(this.rightCover, this.leftCover, this.spine, this.shadow);

    this.angle = 180;
    this.white = false;
    this.data = null;
    this.mesh = null;
    this.layout = new ResizeObserver(() => this.resize());
    this.layout.observe(host);
    this.reset('hall');
  }

  resize() {
    const { clientWidth: width, clientHeight: height } = this.host;
    if (!width || !height) return;
    const aspect = width / height;
    const radius = Math.max(159, 260 / aspect);
    this.camera.left = -radius * aspect;
    this.camera.right = radius * aspect;
    this.camera.top = radius;
    this.camera.bottom = -radius;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.render();
  }

  setModel(data, key) {
    if (this.mesh) {
      this.scene.remove(this.mesh);
      this.mesh.geometry.dispose();
    }
    this.data = data;
    this.geometry = new BufferGeometry();
    this.positions = new Float32Array(data.vertexCount * 3);
    this.ink = new Float32Array(data.colors.length);
    const srgb = new Color();
    for (let i = 0; i < data.colors.length; i += 3) {
      srgb.setRGB(data.colors[i] / 255, data.colors[i + 1] / 255, data.colors[i + 2] / 255, SRGBColorSpace);
      this.ink[i] = srgb.r;
      this.ink[i + 1] = srgb.g;
      this.ink[i + 2] = srgb.b;
    }
    this.paint = new Float32Array(this.ink.length);
    this.geometry.setAttribute('position', new BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('color', new BufferAttribute(this.paint, 3));
    this.geometry.setIndex(new BufferAttribute(data.indices, 1));
    // Both demo packs start with two four-corner paper pages (four triangles).
    this.geometry.addGroup(0, 12, 0);
    this.geometry.addGroup(12, data.indices.length - 12, 1);
    this.mesh = new Mesh(this.geometry, [this.paper, this.material]);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    this.reset(key);
    this.setAngle(this.angle);
    this.setWhite(this.white);
  }

  reset(key) {
    this.controls.target.set(22, 43, 0);
    const view = key === 'gate' ? [.75, .58, 1] : [1, .57, .63];
    this.camera.position.copy(new Vector3(...view).normalize().multiplyScalar(635).add(this.controls.target));
    this.controls.update();
    this.resize();
  }

  setWhite(enabled) {
    this.white = enabled;
    if (!this.mesh) return;
    if (enabled) {
      for (let i = 0; i < this.paint.length; i += 3) {
        this.paint[i] = PASSIVE_WHITE.r;
        this.paint[i + 1] = PASSIVE_WHITE.g;
        this.paint[i + 2] = PASSIVE_WHITE.b;
      }
    } else {
      this.paint.set(this.ink);
    }
    this.geometry.attributes.color.needsUpdate = true;
    this.render();
  }

  setAngle(value) {
    this.angle = value;
    if (!this.data) return;
    const { angles, frames, vertexCount } = this.data;
    const clamped = Math.max(angles[0], Math.min(value, angles.at(-1)));
    const right = Math.max(1, angles.findIndex((angle) => angle >= clamped));
    const left = right - 1;
    const weight = (clamped - angles[left]) / (angles[right] - angles[left]);
    const stride = vertexCount * 3;
    const a = left * stride;
    const b = right * stride;
    for (let i = 0; i < stride; i += 3) {
      this.positions[i] = (frames[a + i] * (1 - weight) + frames[b + i] * weight) / 100;
      this.positions[i + 1] = (frames[a + i + 2] * (1 - weight) + frames[b + i + 2] * weight) / 100;
      this.positions[i + 2] = 100 - (frames[a + i + 1] * (1 - weight) + frames[b + i + 1] * weight) / 100;
    }
    this.geometry.attributes.position.needsUpdate = true;

    const pivot = (180 - clamped) * TO_RADIANS;
    this.leftCover.rotation.z = pivot;
    this.leftCover.position.set(120.7 * Math.cos(pivot) - 1.84 * Math.sin(pivot),
      120.7 * Math.sin(pivot) + 1.84 * Math.cos(pivot), 0);
    this.shadow.scale.x = .61 + .39 * clamped / 180;
    this.shadow.position.x = 75 * (1 - clamped / 180);
    this.render();
  }

  render() {
    if (this.host.clientWidth && this.host.clientHeight) this.renderer.render(this.scene, this.camera);
  }
}
