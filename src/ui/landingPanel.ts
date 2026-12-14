import * as THREE from 'three';
import { ROLE_INFO } from '../ship/layout';
import { resourceName, type Landing } from '../landing/landing';
import type { CrewMember } from '../crew/crew';

export interface LandingPanelCallbacks {
  onDeploy: (team: CrewMember[]) => void;
  onSkip: () => void;
  onRecall: () => void;
  onDepart: () => void;
}

/** Left-side panel for the landing: pick the team, then watch exposure, noise and loot. */
export class LandingPanel {
  private readonly $ = (id: string) => document.getElementById(id)!;
  private readonly el = this.$('landing-panel');
  private readonly setup = this.$('lp-setup');
  private readonly live = this.$('lp-live');
  private readonly team = this.$('lp-team');
  private readonly expFill = this.$('lp-exp-fill');
  private readonly expNum = this.$('lp-exp');
  private readonly noiseFill = this.$('lp-noise-fill');
  private readonly waveNum = this.$('lp-wave');
  private readonly got = this.$('lp-got');
  private readonly recallBtn = this.$('lp-recall') as HTMLButtonElement;
  private readonly departBtn = this.$('lp-depart') as HTMLButtonElement;
  private readonly labelsRoot = this.$('node-labels');
  private readonly labels = new Map<number, HTMLElement>();
  private choices: { c: CrewMember; box: HTMLInputElement }[] = [];
  private readonly v = new THREE.Vector3();

  constructor(cb: LandingPanelCallbacks) {
    this.$('lp-go').addEventListener('click', () => {
      const team = this.choices.filter((x) => x.box.checked).map((x) => x.c);
      if (team.length) cb.onDeploy(team);
    });
    this.$('lp-skip').addEventListener('click', () => cb.onSkip());
    this.recallBtn.addEventListener('click', () => cb.onRecall());
    this.departBtn.addEventListener('click', () => cb.onDepart());
  }

  showSetup(crew: CrewMember[]): void {
    this.el.classList.remove('hidden');
    this.setup.classList.remove('hidden');
    this.live.classList.add('hidden');
    this.choices = crew.map((c) => {
      const label = document.createElement('label');
      const box = document.createElement('input');
      box.type = 'checkbox';
      // Default team: the guard plus whoever isn't needed at a turret or the boiler.
      box.checked = c.role === 'guard' || c.role === 'mechanic';
      const name = document.createElement('span');
      name.textContent = c.name;
      const rl = document.createElement('span');
      rl.className = 'rl';
      rl.textContent = ROLE_INFO[c.role].name;
      label.append(box, name, rl);
      return { c, box, label };
    }).map(({ c, box, label }) => {
      this.team.appendChild(label);
      return { c, box };
    });
  }

  showLive(): void {
    this.setup.classList.add('hidden');
    this.live.classList.remove('hidden');
    this.team.replaceChildren();
  }

  hide(): void {
    this.el.classList.add('hidden');
    this.team.replaceChildren();
    this.labelsRoot.replaceChildren();
    this.labels.clear();
  }

  update(landing: Landing, camera: THREE.Camera): void {
    if (!landing.active) return;
    const left = landing.exposureLeft;
    this.expNum.textContent = Math.ceil(left).toString();
    this.expFill.style.width = `${(left / landing.exposureMax) * 100}%`;
    this.noiseFill.style.width = `${(1 - landing.nextWaveIn / 30) * 100}%`;
    this.waveNum.textContent = `ระลอก ${landing.wave}`;
    const g = landing.gathered;
    this.got.textContent = `ได้แล้ว: เศษเหล็ก ${g.scrap} · น้ำมัน ${g.fuel} · Relic ${g.relic} · บนพื้น ${landing.groundCount} คน`;
    this.recallBtn.disabled = landing.recalled || landing.groundCount === 0;
    this.recallBtn.classList.toggle('hidden', landing.allAboard);
    this.departBtn.classList.toggle('hidden', !landing.allAboard);

    // Labels over each resource node with its queue position and what's left.
    const w = window.innerWidth;
    const h = window.innerHeight;
    for (const n of landing.nodes) {
      let el = this.labels.get(n.id);
      if (!el) {
        el = document.createElement('div');
        el.className = `node-label ${n.kind}`;
        this.labelsRoot.appendChild(el);
        this.labels.set(n.id, el);
      }
      if (n.amount <= 0) {
        el.style.display = 'none';
        continue;
      }
      this.v.copy(n.pos);
      this.v.y += n.kind === 'fuel' ? 3 : 2;
      this.v.project(camera);
      el.style.display = 'block';
      el.style.left = `${((this.v.x + 1) / 2) * w}px`;
      el.style.top = `${((1 - this.v.y) / 2) * h}px`;
      const order = landing.queue.indexOf(n.id);
      const text = `${resourceName(n.kind)} ${n.amount}`;
      const key = `${order}|${text}`;
      if (el.dataset.key !== key) {
        el.dataset.key = key;
        el.replaceChildren();
        if (order >= 0) {
          const o = document.createElement('span');
          o.className = 'ord';
          o.textContent = String(order + 1);
          el.appendChild(o);
        }
        el.appendChild(document.createTextNode(text));
      }
    }
  }
}
