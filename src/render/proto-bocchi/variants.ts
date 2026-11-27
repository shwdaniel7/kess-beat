/**
 * PROTÓTIPO (descartável) — as três variantes da gameplay da Bocchi.
 * A: braço na diagonal (visão por cima do ombro)
 * B: palco — o braço vira uma estrada até a plateia
 * C: vista lateral — cordas na horizontal, a palheta dedilha
 */
import * as THREE from 'three';
import { GuitarScene, parallelLanes } from './guitarScene';

const UP = new THREE.Vector3(0, 1, 0);

/** A — braço de guitarra na diagonal, corpo da guitarra embaixo à direita */
export class VariantA extends GuitarScene {
  static label = 'Braço na diagonal';

  protected build() {
    const dir = new THREE.Vector3(-0.95, 0, -1).normalize();
    const across = new THREE.Vector3(-dir.z, 0, dir.x); // perpendicular no chão
    const origin = new THREE.Vector3(2.4, 0, 2.6);
    const length = 22;
    this.noteSize = 0.5;
    this.lanes = parallelLanes(origin, dir, length, across, 0.62, UP);

    // escala (madeira escura) por baixo das cordas
    const neck = new THREE.Mesh(
      new THREE.BoxGeometry(3.1, 0.25, length + 3),
      this.toonMat(0x3a2418),
    );
    neck.position
      .copy(origin)
      .addScaledVector(dir, length / 2 - 1)
      .add(new THREE.Vector3(0, -0.2, 0));
    neck.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir);
    this.scene.add(this.outline(neck, 1.01));

    // corpo preto da guitarra (Les Paul da Bocchi) com captadores
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 3.2, 0.6, 40),
      this.toonMat(0x17161c),
    );
    body.scale.set(1, 1, 1.25);
    body.position
      .copy(origin)
      .addScaledVector(dir, -3.4)
      .add(new THREE.Vector3(0, -0.45, 0));
    this.scene.add(this.outline(body, 1.02));
    for (const k of [-1.0, -2.4]) {
      const pu = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.2, 0.7), this.toonMat(0xe8e2d2));
      pu.position
        .copy(origin)
        .addScaledVector(dir, k)
        .add(new THREE.Vector3(0, -0.05, 0));
      pu.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir);
      this.scene.add(pu);
    }

    this.camera.position.set(7.5, 8.5, 10.5);
    this.camera.lookAt(-0.8, 0, -2.6);
    this.baseBg = new THREE.Color(0x1a1016);
    this.scene.fog = new THREE.Fog(0x1a1016, 14, 30);
  }
}

/** B — câmera atrás da Bocchi; o braço segue até um palco com plateia */
export class VariantB extends GuitarScene {
  static label = 'Palco com plateia';
  // sem inicializadores: build() roda dentro do construtor da base, antes deles
  declare private crowd: THREE.InstancedMesh;
  declare private sticks: THREE.InstancedMesh;
  declare private crowdPos: THREE.Vector3[];
  declare private beat: number;
  declare private m: THREE.Matrix4;

  protected build() {
    this.crowdPos = [];
    this.beat = 0;
    this.m = new THREE.Matrix4();
    const origin = new THREE.Vector3(0, 0, 4);
    const dir = new THREE.Vector3(0, 0, -1);
    this.noteSize = 0.46;
    this.lanes = parallelLanes(origin, dir, 24, new THREE.Vector3(1, 0, 0), 0.7, UP);

    const neck = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.25, 30), this.toonMat(0x2c1c14));
    neck.position.set(0, -0.2, -9);
    this.scene.add(neck);

    // palco lá no fundo
    const stage = new THREE.Mesh(new THREE.BoxGeometry(30, 0.4, 8), this.toonMat(0x251b24));
    stage.position.set(0, -0.5, -25);
    this.scene.add(stage);

    // plateia: silhuetas em instancing (uma chamada de desenho)
    const n = 90;
    this.crowd = new THREE.InstancedMesh(
      new THREE.CapsuleGeometry(0.45, 1.0, 4, 8),
      this.toonMat(0x3a2f45),
      n,
    );
    this.sticks = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.06, 0.06, 0.7, 6),
      new THREE.MeshBasicMaterial({ color: this.opts.theme }),
      n,
    );
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / 18);
      const x = ((i % 18) - 8.5) * 1.5 + (row % 2) * 0.6;
      this.crowdPos.push(new THREE.Vector3(x, 0.6, -29 - row * 1.6));
    }
    this.scene.add(this.crowd, this.sticks);

    // holofotes (cones aditivos)
    for (const x of [-7, 0, 7]) {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(2.6, 14, 24, 1, true),
        new THREE.MeshBasicMaterial({
          color: this.opts.theme,
          transparent: true,
          opacity: 0.07,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      cone.position.set(x, 6, -24);
      this.scene.add(cone);
    }

    this.camera.position.set(0, 3.4, 9);
    this.camera.lookAt(0, 0, -7);
    this.baseBg = new THREE.Color(0x0e0a14);
    this.scene.fog = new THREE.Fog(0x0e0a14, 24, 60);
  }

  protected override onFrame(dt: number) {
    this.beat += dt;
    // com ansiedade alta a plateia se aproxima e encara a Bocchi
    const loom = this.anxiety * 8;
    this.crowdPos.forEach((p, i) => {
      const bob = Math.abs(Math.sin(this.beat * 6 + i)) * this.energy * 0.6;
      this.m.makeTranslation(p.x, p.y + bob, p.z + loom);
      this.crowd.setMatrixAt(i, this.m);
      const waving = i % 3 === 0;
      this.m.makeTranslation(p.x + 0.35, waving ? p.y + 1.2 + bob : -50, p.z + loom);
      this.sticks.setMatrixAt(i, this.m);
    });
    this.crowd.instanceMatrix.needsUpdate = true;
    this.sticks.instanceMatrix.needsUpdate = true;
  }
}

/** C — de lado: cordas na horizontal, notas vêm da direita, a palheta dedilha à esquerda */
export class VariantC extends GuitarScene {
  static label = 'Vista lateral (dedilhado)';
  declare private hand: THREE.Mesh;
  declare private handY: number;

  protected build() {
    this.handY = 0;
    // corda 0 (tecla D) em cima, como na guitarra vista de frente pelo jogador
    const origin = new THREE.Vector3(-4.2, 0, 0);
    this.noteSize = 0.55;
    this.lanes = parallelLanes(
      origin,
      new THREE.Vector3(1, 0, 0),
      15,
      new THREE.Vector3(0, -1, 0),
      0.85,
      new THREE.Vector3(0, 0, 1),
    );

    // corpo da guitarra atrás da zona de palheta
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(3.4, 3.4, 0.5, 40),
      this.toonMat(0x17161c),
    );
    body.rotation.x = Math.PI / 2;
    body.position.set(-6.4, 0, -0.6);
    this.scene.add(this.outline(body, 1.02));
    const guard = new THREE.Mesh(
      new THREE.CylinderGeometry(1.6, 1.6, 0.52, 30),
      this.toonMat(0xe8e2d2),
    );
    guard.rotation.x = Math.PI / 2;
    guard.position.set(-6.9, -1.2, -0.55);
    this.scene.add(guard);
    const neck = new THREE.Mesh(new THREE.BoxGeometry(17, 3.6, 0.3), this.toonMat(0x3a2418));
    neck.position.set(4.3, 0, -0.45);
    this.scene.add(neck);

    // tábuas do armário ao fundo (a Bocchi tocando escondida)
    for (let i = -6; i <= 6; i++) {
      const plank = new THREE.Mesh(
        new THREE.BoxGeometry(2.3, 30, 0.2),
        this.toonMat(i % 2 ? 0x1b1410 : 0x17110e),
      );
      plank.position.set(i * 2.4, 0, -6);
      this.scene.add(plank);
    }

    // a "mão" com a palheta
    this.hand = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.9, 3), this.toonMat(this.opts.theme));
    this.hand.rotation.z = Math.PI / 2;
    this.scene.add(this.outline(this.hand, 1.12));

    this.camera.position.set(2.5, 1.4, 11.5);
    this.camera.lookAt(1.8, 0, 0);
    this.baseBg = new THREE.Color(0x120d0b);
  }

  protected override onFrame(dt: number, lanesDown: (l: number) => boolean) {
    // a palheta vai até a corda tocada e dá um tranco
    let target = this.handY;
    let striking = false;
    this.lanes.forEach((l, i) => {
      if (lanesDown(i)) {
        target = l.pick.y;
        striking = true;
      }
    });
    this.handY += (target - this.handY) * Math.min(1, dt * 30);
    this.hand.position.set(this.lanes[0]!.pick.x - 0.9 + (striking ? 0.35 : 0), this.handY, 0.4);
  }
}

function textSprite(text: string, color = '#fff', size = 64) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.font = `900 ${size}px Orbitron, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#0d0a12';
  ctx.strokeText(text, 64, 64);
  ctx.fillStyle = color;
  ctx.fillText(text, 64, 64);
  return new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(c),
      transparent: true,
      depthTest: false,
    }),
  );
}

/**
 * D — meio-termo pedido: palco da B, guitarra presente e ângulo levemente inclinado
 * (da A, sem a diagonal forte que dava tontura). No trecho de SOLO a câmera gira e a
 * pista vira as cordas vistas de cima (a C): a lane da esquerda vira a corda de cima,
 * então as teclas continuam no mesmo lugar.
 */
export class VariantD extends GuitarScene {
  static label = 'Palco + solo';
  declare private crowd: THREE.InstancedMesh;
  declare private sticks: THREE.InstancedMesh;
  declare private crowdPos: THREE.Vector3[];
  declare private m: THREE.Matrix4;
  declare private beat: number;
  declare private blend: number;
  declare private solo: { start: number; end: number };
  declare private hand: THREE.Mesh;
  declare private labels: THREE.Sprite[];
  declare private cones: THREE.Mesh[];
  declare private soloEl: HTMLDivElement;

  // poses da câmera: normal (palco) e solo (de cima, girada 90°)
  private static readonly NORMAL = {
    pos: new THREE.Vector3(2.4, 3.9, 9.8),
    at: new THREE.Vector3(-0.3, 0, -7),
    up: UP,
  };
  private static readonly SOLO = {
    pos: new THREE.Vector3(0, 11.5, 0.6),
    at: new THREE.Vector3(0, 0, 0.6),
    up: new THREE.Vector3(-1, 0, 0),
  };

  protected build() {
    this.crowdPos = [];
    this.m = new THREE.Matrix4();
    this.beat = 0;
    this.blend = 0;
    this.cones = [];
    this.labels = [];

    const origin = new THREE.Vector3(0, 0, 4);
    this.noteSize = 0.46;
    // vibram de lado: aparece tanto na vista do palco quanto na de cima
    this.lanes = parallelLanes(
      origin,
      new THREE.Vector3(0, 0, -1),
      24,
      new THREE.Vector3(1, 0, 0),
      0.7,
      new THREE.Vector3(1, 0, 0),
    );

    // braço + corpo preto da guitarra (Les Paul) aparecendo embaixo
    const neck = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.25, 30), this.toonMat(0x2c1c14));
    neck.position.set(0, -0.2, -9);
    this.scene.add(neck);
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(3.8, 3.8, 0.6, 48),
      this.toonMat(0x17161c),
    );
    body.scale.set(1.15, 1, 1);
    body.position.set(0, -0.55, 7.6);
    this.scene.add(this.outline(body, 1.02));
    for (const z of [5.4, 6.8]) {
      const pu = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.22, 0.75), this.toonMat(0xe8e2d2));
      pu.position.set(0, -0.12, z);
      this.scene.add(this.outline(pu, 1.04));
    }

    // palco: chão, amplificadores, letreiro da Starry
    const stage = new THREE.Mesh(new THREE.BoxGeometry(32, 0.4, 9), this.toonMat(0x2a1f28));
    stage.position.set(0, -0.5, -25);
    this.scene.add(stage);
    for (const x of [-9, 9]) {
      const amp = new THREE.Mesh(new THREE.BoxGeometry(3, 4.2, 2), this.toonMat(0x1a1818));
      amp.position.set(x, 1.6, -24);
      this.scene.add(this.outline(amp, 1.02));
      const grille = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 2.6), this.toonMat(0x3b3536));
      grille.position.set(x, 1.3, -22.98);
      this.scene.add(grille);
    }
    const sign = textSprite('STARRY', '#ffd84d', 30);
    sign.scale.set(9, 9, 1);
    sign.position.set(0, 8.5, -30);
    this.scene.add(sign);

    // plateia
    const n = 90;
    this.crowd = new THREE.InstancedMesh(
      new THREE.CapsuleGeometry(0.45, 1.0, 4, 8),
      this.toonMat(0x3a2f45),
      n,
    );
    this.sticks = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.06, 0.06, 0.7, 6),
      new THREE.MeshBasicMaterial({ color: this.opts.theme }),
      n,
    );
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / 18);
      this.crowdPos.push(
        new THREE.Vector3(((i % 18) - 8.5) * 1.5 + (row % 2) * 0.6, 0.6, -31 - row * 1.6),
      );
    }
    this.scene.add(this.crowd, this.sticks);
    for (const x of [-7, 0, 7]) {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(2.6, 14, 24, 1, true),
        new THREE.MeshBasicMaterial({
          color: this.opts.theme,
          transparent: true,
          opacity: 0.08,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      cone.position.set(x, 6, -24);
      this.scene.add(cone);
      this.cones.push(cone);
    }

    // peças do solo: palheta na mão e o nome das teclas em cada corda
    this.hand = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.8, 3), this.toonMat(this.opts.theme));
    this.hand.visible = false;
    this.scene.add(this.outline(this.hand, 1.12));
    this.lanes.forEach((l, i) => {
      const s = textSprite(this.opts.keyLabels?.[i] ?? String(i + 1));
      s.scale.setScalar(0.9);
      s.position.copy(l.pick).add(new THREE.Vector3(0, 0.3, 2.3));
      s.material.opacity = 0;
      this.scene.add(s);
      this.labels.push(s);
    });

    // ?solo=10 força o solo aos 10 s (para testar sem esperar a música)
    const forced = Number(new URLSearchParams(location.search).get('solo'));
    this.solo = forced
      ? { start: forced, end: forced + 12 }
      : findSolo(this.chart.notes.map((n) => n.time));
    this.soloEl = document.createElement('div');
    this.soloEl.textContent = 'SOLO!';
    this.soloEl.style.cssText =
      'position:absolute;left:6%;top:12%;font:400 64px "Permanent Marker",cursive;color:#ffd84d;-webkit-text-stroke:2px #0d0a12;transform:rotate(-8deg);opacity:0';
    this.overlay.appendChild(this.soloEl);

    this.baseBg = new THREE.Color(0x0e0a14);
    this.scene.fog = new THREE.Fog(0x0e0a14, 24, 60);
    this.setPose(0);
  }

  private setPose(k: number) {
    const a = VariantD.NORMAL;
    const b = VariantD.SOLO;
    this.camera.position.copy(a.pos).lerp(b.pos, k);
    this.camera.up.copy(a.up).lerp(b.up, k).normalize();
    this.camera.lookAt(a.at.clone().lerp(b.at, k));
  }

  protected override onFrame(dt: number, lanesDown: (l: number) => boolean) {
    // plateia pulando com o grave (some no solo: holofote só na Bocchi)
    this.beat += dt;
    const loom = this.anxiety * 8;
    this.crowdPos.forEach((p, i) => {
      const bob = Math.abs(Math.sin(this.beat * 6 + i)) * this.energy * 0.6;
      this.m.makeTranslation(p.x, p.y + bob, p.z + loom);
      this.crowd.setMatrixAt(i, this.m);
      this.m.makeTranslation(p.x + 0.35, i % 3 === 0 ? p.y + 1.2 + bob : -50, p.z + loom);
      this.sticks.setMatrixAt(i, this.m);
    });
    this.crowd.instanceMatrix.needsUpdate = true;
    this.sticks.instanceMatrix.needsUpdate = true;

    // entra no solo 0,8 s antes, para dar tempo de a câmera girar
    const inSolo = this.time >= this.solo.start - 0.8 && this.time < this.solo.end;
    this.blend += ((inSolo ? 1 : 0) - this.blend) * Math.min(1, dt * 2.5);
    const k = this.blend * this.blend * (3 - 2 * this.blend);
    this.setPose(k);
    // tremor de ansiedade mais leve que nas outras (evita enjoo) e nenhum no solo
    const shake = Math.max(0, this.anxiety - 0.6) * 0.12 * (1 - k);
    this.camera.position.x += (Math.random() - 0.5) * shake;
    this.camera.position.y += (Math.random() - 0.5) * shake;

    for (const c of this.cones) (c.material as THREE.MeshBasicMaterial).opacity = 0.08 * (1 - k);
    this.ambient.intensity = Math.min(this.ambient.intensity, 0.9 - 0.45 * k);
    this.labels.forEach((s) => (s.material.opacity = k));
    this.soloEl.style.opacity = String(k);

    // palheta vai até a corda tocada e dá um tranco
    this.hand.visible = k > 0.5;
    let x = this.hand.position.x;
    let strike = false;
    this.lanes.forEach((l, i) => {
      if (lanesDown(i)) {
        x = l.pick.x;
        strike = true;
      }
    });
    this.hand.position.set(
      this.hand.position.x + (x - this.hand.position.x) * Math.min(1, dt * 30),
      0.5,
      this.lanes[0]!.pick.z + (strike ? 0.6 : 0.95),
    );
    this.hand.rotation.set(-Math.PI / 2, 0, 0);
  }
}

/**
 * shortcut: o solo é o trecho de 12 s com mais notas (heurística do protótipo);
 * na versão final vira uma seção marcada no chart/editor.
 */
export function findSolo(times: number[], len = 12): { start: number; end: number } {
  let best = { start: Infinity, end: Infinity };
  let bestCount = 0;
  for (let i = 0, j = 0; i < times.length; i++) {
    while (j < times.length && times[j]! < times[i]! + len) j++;
    if (j - i > bestCount) {
      bestCount = j - i;
      best = { start: times[i]!, end: times[i]! + len };
    }
  }
  return best;
}

export const VARIANTS = { D: VariantD, A: VariantA, B: VariantB, C: VariantC } as const;
export type VariantKey = keyof typeof VARIANTS | 'off';
