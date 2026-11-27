/** Peças visuais de anime para as cenas 3D: sombra chapada, contorno, textos e brilho. */
import * as THREE from 'three';

/** gradiente de 3 degraus: sombra chapada de anime */
export function toonGradient(): THREE.DataTexture {
  const t = new THREE.DataTexture(
    new Uint8Array([70, 70, 70, 255, 160, 160, 160, 255, 255, 255, 255, 255]),
    3,
    1,
  );
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

const OUTLINE = new THREE.MeshBasicMaterial({ color: 0x0d0a12, side: THREE.BackSide });

/** contorno preto: casca invertida um pouco maior, filha da malha */
export function outline<T extends THREE.Mesh>(mesh: T, scale = 1.05): T {
  const o = new THREE.Mesh(mesh.geometry, OUTLINE);
  o.scale.setScalar(scale);
  mesh.add(o);
  return mesh;
}

export function textSprite(text: string, color = '#fff', size = 64): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.font = `900 ${size}px Orbitron, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#0d0a12';
  ctx.strokeText(text, 128, 64);
  ctx.fillStyle = color;
  ctx.fillText(text, 128, 64);
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(c),
      transparent: true,
      depthTest: false,
    }),
  );
  s.scale.set(2, 1, 1);
  return s;
}

/** mancha redonda suave (flashes, faíscas) */
export function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.5)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** palheta de guitarra: as notas da Bocchi */
export function pickGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, -0.55);
  s.quadraticCurveTo(0.55, 0.0, 0.48, 0.32);
  s.quadraticCurveTo(0.0, 0.62, -0.48, 0.32);
  s.quadraticCurveTo(-0.55, 0.0, 0, -0.55);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.1,
    bevelEnabled: true,
    bevelSize: 0.04,
    bevelThickness: 0.03,
    bevelSegments: 2,
  });
  g.center();
  return g;
}

/**
 * Corpo de guitarra single-cut (estilo Les Paul, como a da Bocchi), deitado no
 * plano XZ: o encaixe do braço fica em z=0 e o corpo cresce para +z.
 */
export function guitarBodyGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-1.6, 0);
  s.bezierCurveTo(-3.4, -0.2, -3.6, 2.2, -2.4, 3.2);
  s.bezierCurveTo(-1.8, 3.8, -3.8, 4.4, -3.6, 6.0);
  s.bezierCurveTo(-3.4, 8.2, 3.4, 8.2, 3.6, 6.0);
  s.bezierCurveTo(3.8, 4.4, 2.4, 3.6, 2.6, 2.4);
  s.bezierCurveTo(2.8, 1.2, 2.4, -0.4, 1.2, 0.2);
  s.lineTo(-1.6, 0);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.6,
    bevelEnabled: true,
    bevelSize: 0.12,
    bevelThickness: 0.12,
    bevelSegments: 3,
    curveSegments: 24,
  });
  g.rotateX(Math.PI / 2); // forma em XY → deitada em XZ, crescendo para +z
  return g;
}
