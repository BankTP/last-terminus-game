import { ROLE_INFO, ROOM_BY_ID } from '../ship/layout';
import type { CrewManager } from '../crew/crewManager';
import type { CrewMember } from '../crew/crew';

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

export interface CrewBarCallbacks {
  onSelect: (c: CrewMember) => void;
  /** Called when a portrait is dropped at a screen point. */
  onDrop: (c: CrewMember, clientX: number, clientY: number) => void;
}

/** Portrait strip along the bottom: click to select, drag onto a room to send. */
export class CrewBar {
  private readonly el = document.getElementById('crew-bar')!;
  private readonly ghost = document.getElementById('drag-ghost')!;
  private readonly cards = new Map<string, { card: HTMLElement; where: HTMLElement }>();

  constructor(private readonly mgr: CrewManager, cb: CrewBarCallbacks) {
    for (const c of mgr.crew) {
      const info = ROLE_INFO[c.role];
      const card = document.createElement('div');
      card.className = 'crew-card';
      const hat = document.createElement('div');
      hat.className = 'hat';
      hat.style.background = hex(info.hat);
      const nm = document.createElement('div');
      nm.className = 'nm';
      nm.textContent = c.name;
      const rl = document.createElement('div');
      rl.className = 'rl';
      rl.textContent = info.name;
      const where = document.createElement('div');
      where.className = 'where';
      card.append(hat, nm, rl, where);
      this.el.appendChild(card);
      this.cards.set(c.id, { card, where });

      let start: { x: number; y: number } | null = null;
      let dragging = false;
      card.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        start = { x: e.clientX, y: e.clientY };
        dragging = false;
        card.setPointerCapture(e.pointerId);
      });
      card.addEventListener('pointermove', (e) => {
        if (!start) return;
        if (!dragging && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) {
          dragging = true;
          cb.onSelect(c);
          this.ghost.style.background = hex(info.hat);
          this.ghost.classList.remove('hidden');
        }
        if (dragging) {
          this.ghost.style.left = `${e.clientX}px`;
          this.ghost.style.top = `${e.clientY}px`;
        }
      });
      card.addEventListener('pointerup', (e) => {
        if (!start) return;
        card.releasePointerCapture(e.pointerId);
        this.ghost.classList.add('hidden');
        if (dragging) cb.onDrop(c, e.clientX, e.clientY);
        else cb.onSelect(c);
        start = null;
        dragging = false;
      });
    }
  }

  update(): void {
    for (const c of this.mgr.crew) {
      const ui = this.cards.get(c.id)!;
      ui.card.classList.toggle('selected', this.mgr.selected === c);
      const roomName = ROOM_BY_ID[c.room].name;
      const text = c.atPost ? roomName : `→ ${roomName}`;
      if (ui.where.textContent !== text) ui.where.textContent = text;
    }
  }
}
