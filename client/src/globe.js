// Globen: satellitbild, landsgränser som linjer, hovring och mjuk kamerastyrning.
import Globe from 'globe.gl';
import * as THREE from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { mesh } from 'topojson-client';
import { geoBounds, geoContains, geoDistance, geoInterpolate } from 'd3-geo';

const TEXTURES = '/textures/';
const MIN_ALT = 0.1;
const MAX_ALT = 4;
const ZOOM_PER_PIXEL = 0.0022; // ett vanligt scrollsteg (100 px) ger cirka 25 % zoom
const WHEEL_SMOOTH = 0.11; // sekunder, kortare = kvickare
const FLY_SMOOTH = 0.42;
const MAX_SEGMENT_RAD = (1 * Math.PI) / 180; // långa linjer delas så att de följer jordytan

const COLORS = {
  border: '#fff4c8',
  coast: '#cfe6ff',
  hover: '#ffd84d',
};

/** Kritiskt dämpad fjäder (Unitys SmoothDamp): mjuk start och mjukt stopp. */
function smoothDamp(current, target, state, smoothTime, dt) {
  const omega = 2 / smoothTime;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = current - target;
  const temp = (state.v + omega * change) * dt;
  state.v = (state.v - omega * temp) * exp;
  return target + (change + temp) * exp;
}

export function createGlobe(container, { onClick }) {
  const material = new THREE.MeshPhongMaterial({
    color: '#0e2a4a',
    shininess: 22,
    specular: new THREE.Color('#000000'),
  });
  const sun = new THREE.DirectionalLight(0xffffff, 0.5 * Math.PI);
  const ambient = new THREE.AmbientLight(0xffffff, 0.85 * Math.PI);

  const globe = new Globe(container, { animateIn: false, waitForGlobeReady: false })
    .backgroundColor('rgba(0,0,0,0)')
    .globeMaterial(material)
    .lights([ambient, sun])
    .showAtmosphere(true)
    .atmosphereColor('#8ab8ff')
    .atmosphereAltitude(0.15)
    .polygonGeoJsonGeometry('geometry')
    .polygonCapColor('fill')
    .polygonStrokeColor('stroke')
    .polygonSideColor(() => 'rgba(0,0,0,0)')
    .polygonAltitude(0.003)
    .polygonsTransitionDuration(0)
    .onPolygonClick((_d, _ev, coords) => onClick(coords))
    .onGlobeClick((coords) => onClick(coords))
    .pointColor('color')
    .pointAltitude(0.01)
    .pointRadius(0.22)
    .htmlElement((d) => {
      const pin = document.createElement('div');
      pin.className = 'globe-pin';
      const label = document.createElement('div');
      label.className = 'globe-label';
      label.textContent = d.text;
      pin.append(label);
      return pin;
    });

  const R = globe.getGlobeRadius();
  const renderer = globe.renderer();
  const camera = globe.camera();
  const controls = globe.controls();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  controls.minDistance = R * (1 + MIN_ALT);
  controls.maxDistance = R * (1 + MAX_ALT);
  controls.dampingFactor = 0.08;
  controls.autoRotateSpeed = 0.35;

  // --- Texturer ---------------------------------------------------------------
  // 4096 px laddas först (cirka 1 MB). Datorer med stöd för det får sedan 8192 px.
  const loader = new THREE.TextureLoader();
  const anisotropy = renderer.capabilities.getMaxAnisotropy();
  const wantsLarge =
    renderer.capabilities.maxTextureSize >= 8192 &&
    !matchMedia('(pointer: coarse)').matches &&
    Math.min(screen.width, screen.height) >= 700;

  function useColorMap(tex) {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = anisotropy;
    material.map?.dispose();
    material.map = tex;
    material.color.set('#ffffff');
    material.needsUpdate = true;
  }
  const ready = new Promise((resolve) => {
    loader.load(`${TEXTURES}earth-4096.jpg`, (tex) => {
      useColorMap(tex);
      resolve();
      if (wantsLarge) loader.load(`${TEXTURES}earth-8192.jpg`, useColorMap);
    }, undefined, resolve);
  });
  loader.load(`${TEXTURES}elevation-4096.jpg`, (tex) => {
    tex.anisotropy = anisotropy;
    material.bumpMap = tex;
    material.bumpScale = 6;
    material.needsUpdate = true;
  });
  loader.load(`${TEXTURES}water-4096.png`, (tex) => {
    material.specularMap = tex;
    material.specular.set('#4a6582');
    material.needsUpdate = true;
  });

  // --- Linjer -------------------------------------------------------------------

  function toVec(lat, lng, alt = 0) {
    const { x, y, z } = globe.getCoords(lat, lng, alt);
    return new THREE.Vector3(x, y, z);
  }

  function linePositions(lines, alt) {
    const pos = [];
    const push = ([lng, lat]) => {
      const { x, y, z } = globe.getCoords(lat, lng, alt);
      pos.push(x, y, z);
    };
    for (const line of lines) {
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1];
        const b = line[i];
        const steps = Math.max(1, Math.ceil(geoDistance(a, b) / MAX_SEGMENT_RAD));
        const interp = steps > 1 ? geoInterpolate(a, b) : null;
        let prev = a;
        for (let s = 1; s <= steps; s++) {
          const next = s === steps ? b : interp(s / steps);
          push(prev);
          push(next);
          prev = next;
        }
      }
    }
    return pos;
  }

  function lineSegments(lines, color, opacity, alt) {
    const pos = linePositions(lines, alt);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const obj = new THREE.LineSegments(
      geometry,
      new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false })
    );
    obj.raycast = () => {}; // linjerna ska inte stjäla klick från globen
    obj.renderOrder = 2;
    return obj;
  }

  const ringsOf = (geometry) =>
    geometry.type === 'Polygon' ? geometry.coordinates : geometry.type === 'MultiPolygon' ? geometry.coordinates.flat() : [];

  let features = [];
  let hoverOutline = null;
  const outlineCache = new WeakMap();
  // Tjock linje (i pixlar) för konturen man hovrar över.
  const hoverMaterial = new LineMaterial({ color: COLORS.hover, linewidth: 3, transparent: true, depthWrite: false });

  function thickOutline(f) {
    const geometry = new LineSegmentsGeometry().setPositions(linePositions(ringsOf(f.geometry), 0.0025));
    const obj = new LineSegments2(geometry, hoverMaterial);
    obj.raycast = () => {};
    obj.renderOrder = 3;
    return obj;
  }

  function setMap(topology, extra) {
    const obj = topology.objects.countries;
    const borders = mesh(topology, obj, (a, b) => a !== b).coordinates;
    const coasts = [...mesh(topology, obj, (a, b) => a === b).coordinates, ...extra.flatMap((f) => ringsOf(f.geometry))];
    globe.scene().add(lineSegments(coasts, COLORS.coast, 0.35, 0.0012));
    globe.scene().add(lineSegments(borders, COLORS.border, 0.75, 0.0015));
  }

  function setFeatures(list) {
    features = list.map((f) => {
      const [[x0, y0], [x1, y1]] = geoBounds(f);
      return { f, x0, y0, x1, y1 };
    });
  }

  function featureAt(lat, lng) {
    for (const { f, x0, y0, x1, y1 } of features) {
      if (lat < y0 || lat > y1) continue;
      if (x0 <= x1 ? lng < x0 || lng > x1 : lng < x0 && lng > x1) continue;
      if (geoContains(f, [lng, lat])) return f;
    }
    return null;
  }

  function showHover(f) {
    if (hoverOutline) globe.scene().remove(hoverOutline);
    hoverOutline = null;
    if (!f) return;
    if (!outlineCache.has(f)) outlineCache.set(f, thickOutline(f));
    hoverOutline = outlineCache.get(f);
    globe.scene().add(hoverOutline);
  }

  // Hovring räknas mot kartdatan i stället för mot 3D-objekt, vilket är mycket billigare.
  let hoverEnabled = false;
  let hovered = null;
  let pendingPointer = null;
  container.addEventListener('pointermove', (e) => {
    if (!hoverEnabled || e.pointerType === 'touch' || e.buttons) return;
    if (!pendingPointer) requestAnimationFrame(updateHover);
    pendingPointer = { x: e.clientX, y: e.clientY };
  });
  container.addEventListener('pointerleave', () => setHovered(null));

  function updateHover() {
    const p = pendingPointer;
    pendingPointer = null;
    if (!p || !hoverEnabled) return;
    const c = globe.toGlobeCoords(p.x, p.y);
    setHovered(c ? featureAt(c.lat, c.lng) : null);
  }

  function setHovered(f) {
    if (f === hovered) return;
    hovered = f;
    showHover(f);
    container.style.cursor = f ? 'pointer' : '';
  }

  // --- Kamera -------------------------------------------------------------------
  // Egen zoom och egna flygningar med fjäderdämpning. OrbitControls sköter bara
  // rotation med musen och nypzoom på touchskärmar.

  const cam = {
    alt: null, // målhöjd
    dir: null, // målriktning (enhetsvektor)
    altVel: { v: 0 },
    angVel: { v: 0 },
    smooth: WHEEL_SMOOTH,
  };
  const currentAlt = () => camera.position.length() / R - 1;
  const clampAlt = (a) => Math.min(MAX_ALT, Math.max(MIN_ALT, a));

  container.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      e.stopPropagation(); // nå aldrig OrbitControls egen stegvisa zoom
      if (!controls.enabled) return;
      let dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
      dy = Math.max(-250, Math.min(250, dy));
      const base = cam.alt ?? currentAlt();
      const target = clampAlt(base * Math.exp(dy * ZOOM_PER_PIXEL));
      if (cam.smooth !== WHEEL_SMOOTH) cam.dir = null; // användaren tar över från en flygning
      cam.smooth = WHEEL_SMOOTH;
      cam.alt = target;

      // Zooma mot pekaren: flytta mittpunkten mot punkten under muspekaren.
      if (target < base) {
        const p = globe.toGlobeCoords(e.clientX, e.clientY);
        if (p) {
          const from = (cam.dir ?? camera.position.clone()).clone().normalize();
          const to = toVec(p.lat, p.lng).normalize();
          const q = new THREE.Quaternion().setFromUnitVectors(from, to);
          const part = new THREE.Quaternion().slerp(q, 1 - target / base);
          cam.dir = from.applyQuaternion(part);
        }
      }
    },
    { capture: true, passive: false }
  );

  // När användaren börjar dra släpper vi målriktningen så att vi inte drar emot.
  controls.addEventListener('start', () => {
    cam.dir = null;
    cam.angVel.v = 0;
  });

  let last = performance.now();
  const tmp = new THREE.Vector3();
  function tick(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    let moved = false;

    if (cam.alt !== null) {
      const cur = Math.log(currentAlt());
      const goal = Math.log(cam.alt);
      const next = smoothDamp(cur, goal, cam.altVel, cam.smooth, dt);
      if (Math.abs(next - goal) < 0.0005 && Math.abs(cam.altVel.v) < 0.001) {
        camera.position.setLength(R * (1 + cam.alt));
        cam.alt = null;
        cam.altVel.v = 0;
      } else {
        camera.position.setLength(R * (1 + Math.exp(next)));
      }
      moved = true;
    }

    if (cam.dir !== null) {
      const len = camera.position.length();
      const cur = tmp.copy(camera.position).normalize();
      const angle = cur.angleTo(cam.dir);
      const nextAngle = smoothDamp(angle, 0, cam.angVel, cam.smooth, dt);
      if (nextAngle < 0.0003 && Math.abs(cam.angVel.v) < 0.001) {
        camera.position.copy(cam.dir).multiplyScalar(len);
        cam.dir = null;
        cam.angVel.v = 0;
      } else if (angle > 1e-6) {
        const q = new THREE.Quaternion().setFromUnitVectors(cur, cam.dir);
        const part = new THREE.Quaternion().slerp(q, 1 - nextAngle / angle);
        camera.position.copy(cur.applyQuaternion(part)).multiplyScalar(len);
      }
      moved = true;
    }

    if (moved) {
      camera.lookAt(0, 0, 0);
      controls.dispatchEvent({ type: 'change' });
    }
    // Ljuset följer kameran, lite snett uppifrån så att bergen får skuggor.
    sun.position.copy(camera.position).add(tmp.copy(camera.up).multiplyScalar(R * 0.8));
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  function flyTo({ lat, lng, altitude }) {
    cam.smooth = FLY_SMOOTH;
    if (lat !== undefined && lng !== undefined) cam.dir = toVec(lat, lng).normalize();
    if (altitude !== undefined) cam.alt = clampAlt(altitude);
  }

  function resize() {
    globe.width(window.innerWidth).height(window.innerHeight);
    hoverMaterial.resolution.set(window.innerWidth, window.innerHeight);
  }
  window.addEventListener('resize', resize);
  resize();

  return {
    globe,
    controls,
    ready,
    setMap,
    setFeatures,
    flyTo,
    jumpTo: (pov) => globe.pointOfView(pov),
    setHoverEnabled(on) {
      hoverEnabled = on;
      if (!on) setHovered(null);
    },
    /** Fyller länder med färg. `items` är [{ feature, fill, stroke }]. */
    highlight(items) {
      globe.polygonsData(items.map(({ feature, fill, stroke }) => ({ geometry: feature.geometry, fill, stroke })));
    },
    setMarkers({ label = null, click = null } = {}) {
      globe.htmlElementsData(label ? [label] : []);
      globe.pointsData(click ? [click] : []);
    },
  };
}
