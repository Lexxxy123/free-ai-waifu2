import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { VRM, VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";

export interface AvatarHandle {
  /** Play encoded audio (mp3/wav) and move the mouth in sync with its loudness. Resolves when playback ends. */
  speak(audio: ArrayBuffer): Promise<void>;
  /** Stop current speech immediately. */
  stop(): void;
  isSpeaking(): boolean;
  dispose(): void;
}

/**
 * Loads a VRM model into `container` and runs the render loop.
 * Lip sync: the audio is routed through an AnalyserNode; its loudness drives the VRM "aa" (mouth open) blendshape.
 */
export async function createAvatar(container: HTMLElement, modelUrl: string): Promise<AvatarHandle> {
  // ---- Three.js scene ----
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(25, 1, 0.1, 20);
  // Framing tuned for a full-height (~1.6m) anime-girl VRM; move back/up if a model is taller.
  camera.position.set(0, 1.35, 4.0);
  camera.lookAt(0, 0.85, 0);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x8899bb, 2.0));
  const keyLight = new THREE.DirectionalLight(0xffffff, 1.4);
  keyLight.position.set(1, 2, 2);
  scene.add(keyLight);

  // ---- Load the VRM ----
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await loader.loadAsync(modelUrl);
  const vrm = gltf.userData.vrm as VRM | undefined;
  if (!vrm) throw new Error("The model file is not a valid VRM.");
  VRMUtils.removeUnnecessaryJoints(gltf.scene);

  // ---- Pivot + facing ----
  // This model is exported facing away from the camera (-z), so turn it 180° to face the viewer.
  // The pivot also lets the user drag to spin the model.
  const pivot = new THREE.Group();
  pivot.rotation.y = Math.PI;
  scene.add(pivot);
  pivot.add(vrm.scene);

  // Drag-to-spin: pointer drag rotates the pivot, with inertia after release.
  const el = renderer.domElement;
  const spin = { dragging: false, lastX: 0, lastY: 0, velX: 0, velY: 0 };
  const onPointerDown = (e: PointerEvent) => {
    spin.dragging = true;
    spin.lastX = e.clientX;
    spin.lastY = e.clientY;
    spin.velX = 0;
    spin.velY = 0;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // pointer already released
    }
    el.style.cursor = "grabbing";
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!spin.dragging) return;
    const dx = e.clientX - spin.lastX;
    const dy = e.clientY - spin.lastY;
    spin.lastX = e.clientX;
    spin.lastY = e.clientY;
    pivot.rotation.y += dx * 0.01;
    spin.velY = dx * 0.01;
    pivot.rotation.x = Math.max(-0.5, Math.min(0.5, pivot.rotation.x + dy * 0.008));
    spin.velX = dy * 0.008;
  };
  const onPointerUp = (e: PointerEvent) => {
    if (!spin.dragging) return;
    spin.dragging = false;
    try {
      el.releasePointerCapture(e.pointerId);
    } catch {
      // pointer already released
    }
    el.style.cursor = "grab";
  };
  el.addEventListener("pointerdown", onPointerDown);
  el.addEventListener("pointermove", onPointerMove);
  el.addEventListener("pointerup", onPointerUp);
  el.addEventListener("pointercancel", onPointerUp);
  el.style.cursor = "grab";

  // Lower the arms from the T-pose to a relaxed stance. Each upper arm is rotated so that
  // its bone direction (shoulder -> elbow) points down and slightly outward, computed from
  // the real bone positions so it works for any model's arm proportions.
  scene.updateMatrixWorld(true);
  const down = new THREE.Vector3(0, -1, 0);
  const relaxArm = (upperName: "leftUpperArm" | "rightUpperArm", lowerName: "leftLowerArm" | "rightLowerArm") => {
    const upper = vrm.humanoid.getNormalizedBoneNode(upperName);
    const lower = vrm.humanoid.getNormalizedBoneNode(lowerName);
    if (!upper || !lower || !upper.parent) return;
    const upperPos = upper.getWorldPosition(new THREE.Vector3());
    const lowerPos = lower.getWorldPosition(new THREE.Vector3());
    const dir = lowerPos.sub(upperPos).normalize();
    const side = Math.sign(dir.x) || 1;
    const target = new THREE.Vector3(side * 0.35, -1, 0).normalize();
    const worldQ = upper.getWorldQuaternion(new THREE.Quaternion());
    const parentQ = upper.parent.getWorldQuaternion(new THREE.Quaternion());
    const newWorldQ = new THREE.Quaternion().setFromUnitVectors(dir, target).multiply(worldQ);
    upper.quaternion.copy(parentQ.invert().multiply(newWorldQ));
    upper.updateMatrixWorld(true);
  };
  relaxArm("leftUpperArm", "leftLowerArm");
  relaxArm("rightUpperArm", "rightLowerArm");
  const head = vrm.humanoid.getNormalizedBoneNode("head");

  // Pick the blend shape that actually drives the mouth on this model. VRM models use
  // "aa" for a wide-open mouth, but some (e.g. VRM 0.x) expose it as "a" or "o" instead.
  // getValue() returns null for expressions the model doesn't have, so test each candidate.
  const em0 = vrm.expressionManager;
  const MOUTH_CANDIDATES = ["aa", "a", "oh", "o"];
  const mouthExpr =
    em0 ? MOUTH_CANDIDATES.find((name) => em0.getValue(name) !== null) ?? "aa" : "aa";

  // ---- Resizing ----
  const resize = () => {
    const w = Math.max(container.clientWidth, 1);
    const h = Math.max(container.clientHeight, 1);
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);

  // ---- Audio: playback + analysis for lip sync ----
  const audioCtx = new AudioContext();
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.3;
  analyser.connect(audioCtx.destination);
  const samples = new Uint8Array(new ArrayBuffer(analyser.fftSize));
  let activeSource: AudioBufferSourceNode | null = null;

  const currentLevel = (): number => {
    if (!activeSource) return 0;
    analyser.getByteTimeDomainData(samples);
    let sum = 0;
    for (let i = 0; i < samples.length; i++) {
      const x = (samples[i] - 128) / 128;
      sum += x * x;
    }
    const rms = Math.sqrt(sum / samples.length);
    return Math.min(1, Math.max(0, (rms - 0.01) * 5));
  };

  // ---- Animation loop ----
  let lastTime = performance.now();
  let elapsed = 0;
  let mouth = 0;
  let nextBlinkAt = 2 + Math.random() * 3;
  let blinkTime = -1;
  let frameId = 0;

  const tick = () => {
    frameId = requestAnimationFrame(tick);
    const now = performance.now();
    const delta = Math.min((now - lastTime) / 1000, 0.1);
    lastTime = now;
    elapsed += delta;
    const em = vrm.expressionManager;

    // Mouth: open fast on loud sounds, close more slowly.
    const target = currentLevel();
    mouth += (target - mouth) * (target > mouth ? 0.6 : 0.25);
    em?.setValue(mouthExpr, mouth);
    // Round the lips slightly when the model has a separate "oh" shape (no-op otherwise).
    if (mouthExpr !== "oh" && em && em.getValue("oh") !== null) {
      em.setValue("oh", mouth * 0.15);
    }

    // Blink every few seconds.
    if (blinkTime < 0 && elapsed >= nextBlinkAt) blinkTime = 0;
    let blink = 0;
    if (blinkTime >= 0) {
      blinkTime += delta;
      const p = blinkTime / 0.2;
      blink = p < 0.5 ? p * 2 : Math.max(0, (1 - p) * 2);
      if (p >= 1) {
        blinkTime = -1;
        nextBlinkAt = elapsed + 2 + Math.random() * 4;
      }
    }
    em?.setValue("blink", blink);

    // Idle motion: gentle head sway.
    if (head) {
      head.rotation.y = Math.sin(elapsed * 0.6) * 0.06;
      head.rotation.x = Math.sin(elapsed * 0.9) * 0.02;
    }

    // Spin inertia: keep rotating a little after the user lets go, then settle.
    if (!spin.dragging) {
      pivot.rotation.y += spin.velY * 60 * delta;
      pivot.rotation.x = Math.max(-0.5, Math.min(0.5, pivot.rotation.x + spin.velX * 60 * delta));
      spin.velY *= 0.92;
      spin.velX *= 0.92;
    }

    vrm.update(delta);
    renderer.render(scene, camera);
  };
  tick();

  // ---- Speech ----
  const speak = async (audio: ArrayBuffer): Promise<void> => {
    stop();
    if (audioCtx.state === "suspended") await audioCtx.resume();
    const buffer = await audioCtx.decodeAudioData(audio.slice(0));
    return new Promise<void>((resolve) => {
      const source = audioCtx.createBufferSource();
      source.buffer = buffer;
      source.connect(analyser);
      source.onended = () => {
        if (activeSource === source) activeSource = null;
        resolve();
      };
      activeSource = source;
      source.start();
    });
  };

  function stop() {
    if (!activeSource) return;
    const source = activeSource;
    activeSource = null;
    try {
      source.stop();
    } catch {
      // already ended
    }
  }

  const dispose = () => {
    cancelAnimationFrame(frameId);
    resizeObserver.disconnect();
    el.removeEventListener("pointerdown", onPointerDown);
    el.removeEventListener("pointermove", onPointerMove);
    el.removeEventListener("pointerup", onPointerUp);
    el.removeEventListener("pointercancel", onPointerUp);
    stop();
    void audioCtx.close();
    renderer.dispose();
    renderer.domElement.remove();
    VRMUtils.deepDispose(vrm.scene);
  };

  return {
    speak,
    stop,
    isSpeaking: () => activeSource !== null,
    dispose,
  };
}
