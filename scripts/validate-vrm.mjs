// Validates a VRM model loads with three.js + @pixiv/three-vrm, prints metadata,
// expressions, humanoid bones, and bounding-box height. Run from repo root:
//   node scripts/validate-vrm.mjs <url> <label>
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";

const url = process.argv[2];
const label = process.argv[3] || url;

// Minimal DOM/Event shims so texture loading doesn't explode in Node (empty textures are fine).
if (typeof globalThis.ProgressEvent === "undefined") {
  class ProgressEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.lengthComputable = !!init.lengthComputable;
      this.loaded = init.loaded || 0;
      this.total = init.total || 0;
    }
  }
  globalThis.ProgressEvent = ProgressEvent;
}
if (typeof globalThis.Event === "undefined") {
  globalThis.Event = class Event {
    constructor(type) {
      this.type = type;
    }
  };
}
if (typeof globalThis.self === "undefined") {
  globalThis.self = { URL: globalThis.URL, webkitURL: undefined };
}
if (typeof globalThis.document === "undefined") {
  globalThis.document = {
    createElement: (tag) => {
      if (tag === "img") {
        return {
          style: {},
          addEventListener() {},
          removeEventListener() {},
          set src(_v) {
            setTimeout(() => this.onload && this.onload(), 0);
          },
          get src() {
            return "";
          },
        };
      }
      return {};
    },
  };
}

const loader = new GLTFLoader();
loader.register((parser) => new VRMLoaderPlugin(parser));

const gltf = await loader.loadAsync(url);
const vrm = gltf.userData.vrm;
if (!vrm) {
  console.log(`${label}: NOT A VRM`);
  process.exit(1);
}

const em = vrm.expressionManager;
const presets = em.expressions
  .filter((e) => e.preset)
  .map((e) => e.preset)
  .filter((p) => p !== "custom");

const has = (n) => em.getExpression(n) !== null;
const mouth = ["aa", "a", "o"].filter(has);
const box = new THREE.Box3().setFromObject(vrm.scene);
const size = box.getSize(new THREE.Vector3());
const center = box.getCenter(new THREE.Vector3());

// After removeUnnecessaryJoints (same as the app), re-measure.
VRMUtils.removeUnnecessaryJoints(gltf.scene);
const box2 = new THREE.Box3().setFromObject(gltf.scene);
const size2 = box2.getSize(new THREE.Vector3());

console.log(`=== ${label} ===`);
console.log("VRM meta title:", vrm.vrmMeta?.title || "(none)");
console.log("expressions:", presets.join(","));
console.log("mouth candidates present:", mouth.join(",") || "(none)");
console.log("blink present:", has("blink"));
console.log("humanoid head node:", !!vrm.humanoid.getNormalizedBoneNode("head"));
console.log("leftUpperArm:", !!vrm.humanoid.getNormalizedBoneNode("leftUpperArm"));
console.log("bbox size:", size.x.toFixed(3), size.y.toFixed(3), size.z.toFixed(3));
console.log("bbox min:", box.min.x.toFixed(3), box.min.y.toFixed(3), box.min.z.toFixed(3));
console.log("bbox center:", center.x.toFixed(3), center.y.toFixed(3), center.z.toFixed(3));
console.log("size after removeUnnecessaryJoints:", size2.x.toFixed(3), size2.y.toFixed(3), size2.z.toFixed(3));

// --- Real lip-sync test: set aa=1, blink=1, update, and check morph influences ---
em.setValue("aa", 1);
em.setValue("blink", 1);
em.update();
let active = [];
vrm.scene.traverse((o) => {
  if (o.isMesh && o.morphTargetInfluences) {
    o.morphTargetInfluences.forEach((w, i) => {
      if (w > 0.01) active.push(`${o.name || "mesh"}[${i}]=${w.toFixed(2)}`);
    });
  }
});
console.log("morphs moved by aa=1 + blink=1:", active.join(", ") || "(NONE — expressions are inert)");
process.exit(0);
