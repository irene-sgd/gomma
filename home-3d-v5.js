import * as THREE from "three";

const canvas = document.querySelector("#scene");
if (!canvas) throw new Error("Homepage scene canvas is missing.");

let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: "low-power",
  });
} catch (error) {
  console.warn("3D scene unavailable; using the black background fallback.", error);
}

if (renderer) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
  camera.position.set(0, 0, 5.3);

  // A small hand-authored light environment gives the metal a real reflection source.
  const environmentCanvas = document.createElement("canvas");
  environmentCanvas.width = 1024;
  environmentCanvas.height = 512;
  const context = environmentCanvas.getContext("2d");
  const background = context.createLinearGradient(0, 0, 0, 512);
  background.addColorStop(0, "#080713");
  background.addColorStop(0.48, "#13111e");
  background.addColorStop(0.52, "#05070c");
  background.addColorStop(1, "#090611");
  context.fillStyle = background;
  context.fillRect(0, 0, 1024, 512);

  const lightBand = context.createLinearGradient(0, 130, 0, 380);
  lightBand.addColorStop(0, "rgba(255,255,255,0)");
  lightBand.addColorStop(0.38, "rgba(255,255,255,.34)");
  lightBand.addColorStop(0.46, "rgba(137,255,242,.46)");
  lightBand.addColorStop(0.54, "rgba(255,112,229,.5)");
  lightBand.addColorStop(0.63, "rgba(255,255,255,.12)");
  lightBand.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = lightBand;
  context.fillRect(0, 130, 1024, 250);

  const paintLight = (x, y, radius, color) => {
    const glow = context.createRadialGradient(x, y, 0, x, y, radius);
    glow.addColorStop(0, color);
    glow.addColorStop(1, "rgba(0,0,0,0)");
    context.fillStyle = glow;
    context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  };
  paintLight(175, 245, 190, "rgba(14, 234, 255, .62)");
  paintLight(790, 230, 220, "rgba(255, 34, 189, .58)");
  paintLight(500, 260, 150, "rgba(255, 215, 90, .35)");

  const environment = new THREE.CanvasTexture(environmentCanvas);
  environment.mapping = THREE.EquirectangularReflectionMapping;
  environment.colorSpace = THREE.SRGBColorSpace;
  scene.environment = environment;

  const sculpture = new THREE.Group();
  scene.add(sculpture);

  const material = new THREE.MeshPhysicalMaterial({
    color: 0xd8f8ff,
    metalness: 0.02,
    roughness: 0.055,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    transmission: 0.9,
    thickness: 0.42,
    ior: 1.22,
    clearcoat: 0.9,
    clearcoatRoughness: 0.04,
    iridescence: 0.72,
    iridescenceIOR: 1.32,
    iridescenceThicknessRange: [100, 500],
    envMapIntensity: 1.35,
  });
  const geometry = new THREE.TorusKnotGeometry(1.04, 0.34, 420, 48, 2, 5);
  const knot = new THREE.Mesh(geometry, material);
  sculpture.add(knot);

  const keyLight = new THREE.DirectionalLight(0xfff5fc, 1.5);
  keyLight.position.set(-3.5, 3.5, 5);
  scene.add(keyLight);
  const cyanLight = new THREE.PointLight(0x2de8ff, 13, 9);
  cyanLight.position.set(3, -1.5, 2.5);
  scene.add(cyanLight);
  const violetLight = new THREE.PointLight(0xb632ff, 10, 8);
  violetLight.position.set(-3, 1, -1.5);
  scene.add(violetLight);

  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const pointer = new THREE.Vector2();
  const target = new THREE.Vector2();
  let lastTime = 0;

  function resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.position.z = width < 700 ? 6.3 : 5.3;
    camera.updateProjectionMatrix();
    sculpture.scale.setScalar(width < 700 ? 0.52 : 0.72);
    renderer.render(scene, camera);
  }

  function onPointerMove(event) {
    target.x = (event.clientX / window.innerWidth - 0.5) * 0.5;
    target.y = (event.clientY / window.innerHeight - 0.5) * 0.3;
  }

  function render(time) {
    if (document.hidden) return;
    const elapsed = Math.min((time - lastTime) / 1000, 0.05);
    lastTime = time;

    if (!reducedMotion.matches) {
      pointer.lerp(target, 1 - Math.exp(-elapsed * 2.2));
      sculpture.rotation.y += elapsed * 0.13;
      sculpture.rotation.y += pointer.x * elapsed * 0.55;
      sculpture.rotation.x = Math.sin(time * 0.00022) * 0.11 - pointer.y * 0.25;
      sculpture.rotation.z = Math.sin(time * 0.00016) * 0.045;
    }

    renderer.render(scene, camera);
    if (!reducedMotion.matches) requestAnimationFrame(render);
  }

  function start() {
    if (reducedMotion.matches) {
      renderer.render(scene, camera);
    } else {
      lastTime = performance.now();
      requestAnimationFrame(render);
    }
  }

  window.addEventListener("resize", resize, { passive: true });
  window.addEventListener("pointermove", onPointerMove, { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) start();
  });
  reducedMotion.addEventListener("change", start);
  resize();
  start();
}
